// The live scanner. It watches the camera, waits until the card is lined up, sharp and
// still, then measures that frame. Frames stay in this tab: nothing is uploaded or saved.
import { cardGuide, cornerGuide, frameQuality, measureStation, movement, thumbprint } from "./vision.js";
import { STATIONS } from "./estimate.js";
import { DEMO_CARDS, renderFrame } from "./synth-card.js";

export const STATION_NAMES = {
  front: "Front", back: "Back", topLeft: "Top left corner", topRight: "Top right corner",
  bottomRight: "Bottom right corner", bottomLeft: "Bottom left corner",
};
const ASK = {
  front: "Lay the card face up and fill the outline.", back: "Flip it over and fill the outline.",
  topLeft: "Face up again. Move in on the top left corner.", topRight: "Now the top right corner.",
  bottomRight: "Now the bottom right corner.", bottomLeft: "Last one: the bottom left corner.",
};
const W = 720, H = 960;
const SIDE_WORDS = { left: "left edge", right: "right edge", top: "top edge", bottom: "bottom edge", side: "long edge", end: "short edge" };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export class Scanner {
  constructor({ canvas, outline, status, onScan, onState }) {
    Object.assign(this, { canvas, outline, status, onScan, onState });
    canvas.width = W; canvas.height = H;
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    this.video = document.createElement("video");
    this.video.playsInline = true; this.video.muted = true;
    this.run = 0; this.station = "front"; this.mode = "idle";
  }
  say(text, tone = "") { if (this.status.textContent !== text) this.status.textContent = text; this.status.dataset.tone = tone; }
  setMode(mode) { this.mode = mode; this.onState(this); }
  goTo(station) { this.station = station; this.drawOutline(); this.calm = 0; this.onState(this); }

  async start(station = "front") {
    this.stop();
    const run = ++this.run;
    this.goTo(station);
    this.setMode("starting");
    this.say("Allow the camera to start scanning.");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("none");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
      if (run !== this.run) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
    } catch (error) {
      if (run !== this.run) return;
      this.stop();
      this.say(error.name === "NotAllowedError"
        ? "The camera is blocked. Allow it in your browser's site settings, then press Start scan."
        : "No camera found here. Open this page on your phone, or try a demo card.", "warn");
      return;
    }
    this.lastShot = null; this.previous = null; this.calm = 0;
    this.setMode("live");
    this.loop(run);
  }
  stop() {
    this.run++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.video.srcObject = null;
    this.setMode("idle");
  }

  /** Copy the camera picture into a 3:4 frame. Corners use the middle half, a 2x zoom, so
      the phone can stay far enough away to focus. */
  grab(ctx, width, height) {
    const v = this.video, zoom = this.isCorner() ? 2 : 1;
    let sw = v.videoWidth, sh = v.videoHeight;
    if (sw / sh > W / H) sw = (sh * W) / H; else sh = (sw * H) / W;
    sw /= zoom; sh /= zoom;
    ctx.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  }
  isCorner() { return this.station !== "front" && this.station !== "back"; }

  async loop(run) {
    while (run === this.run) {
      if (this.video.videoWidth) this.look();
      await wait(140);
    }
  }
  look() {
    const frame = this.grab(this.ctx, W, H), print = thumbprint(frame);
    const moved = movement(print, this.previous);
    this.previous = print;
    // After a scan, the picture must change first, so one view never counts twice.
    if (this.lastShot && movement(print, this.lastShot) < 9) { this.say(ASK[this.station], "ask"); return; }
    this.lastShot = null;
    const seen = measureStation(frame, this.station);
    this.outline.dataset.found = seen.ok ? "yes" : "no";
    if (!seen.ok) {
      // One unlucky frame while holding still shouldn't start the count again.
      if (this.calm > 0) { this.calm--; return; }
      if (seen.missing[0] === "bright") { this.say("This surface is too bright. Put the card on something dark and plain.", "warn"); return; }
      if (seen.missing[0] === "contrast") { this.say("The card blends into the surface. Try a different color underneath.", "warn"); return; }
      const parts = seen.missing.filter((m) => SIDE_WORDS[m]);
      const many = parts.length > 2 || !parts.length;
      this.say(many ? ASK[this.station] : `I can't see the ${parts.map((m) => SIDE_WORDS[m]).join(" or ")}. Line it up, on a plain dark background.`, "ask");
      return;
    }
    const q = frameQuality(frame);
    if (q.glare > 0.03) { this.calm = 0; this.say("Too much glare. Tilt the light away from the card.", "warn"); return; }
    if (q.sharpness < 14) { this.calm = 0; this.say("Blurry. Back up a little and let it focus.", "warn"); return; }
    if (moved > 3) { this.calm = 0; this.say("Got it. Hold still.", "good"); return; }
    this.say("Hold still.", "good");
    if (++this.calm < 3) return;
    this.capture(frame, seen, print);
  }
  capture(frame, seen, print) {
    let shot = frame, result = seen;
    const v = this.video, short = Math.min(v.videoWidth, v.videoHeight * (W / H)) / (this.isCorner() ? 2 : 1);
    if (short >= 1000) {
      // Measure again at twice the detail when the camera has it.
      const big = Object.assign(document.createElement("canvas"), { width: W * 2, height: H * 2 });
      const fine = this.grab(big.getContext("2d", { willReadFrequently: true }), W * 2, H * 2);
      const again = measureStation(fine, this.station);
      if (again.ok) { shot = fine; result = again; }
    }
    this.lastShot = print; this.calm = 0;
    navigator.vibrate?.(40);
    this.finish(shot, result);
  }
  finish(shot, measured) {
    const done = this.station;
    this.canvas.parentElement.classList.remove("flash");
    void this.canvas.offsetWidth;
    this.canvas.parentElement.classList.add("flash");
    const next = this.onScan(done, measured.result, measured.flat || cornerCrop(shot, done));
    if (next) { this.goTo(next); this.say(`${STATION_NAMES[done]} done. ${ASK[next]}`, "ask"); }
    else { this.stop(); this.say("All six scans done. Check the answer below.", "good"); }
  }

  /** Play a made-up card through the same measuring code. */
  async demo(key) {
    this.stop();
    const run = ++this.run, spec = DEMO_CARDS[key];
    this.setMode("demo");
    for (const station of STATIONS) {
      if (run !== this.run) return;
      this.goTo(station);
      this.say(`Demo: ${ASK[station]}`, "ask");
      const frame = renderFrame(spec, station, { tilt: 0.008, shift: [3, -4] });
      this.ctx.putImageData(new ImageData(frame.data, W, H), 0, 0);
      const seen = measureStation(frame, station);
      this.outline.dataset.found = seen.ok ? "yes" : "no";
      await wait(matchMedia("(prefers-reduced-motion: reduce)").matches ? 250 : 750);
      if (run !== this.run) return;
      const done = this.station;
      this.onScan(done, seen.result, seen.flat || cornerCrop(frame, done));
      this.canvas.parentElement.classList.remove("flash"); void this.canvas.offsetWidth;
      this.canvas.parentElement.classList.add("flash");
      await wait(220);
    }
    this.setMode("idle");
    this.say("Demo card scanned. Check the answer below.", "good");
  }

  drawOutline() {
    let path;
    if (this.isCorner()) {
      const g = cornerGuide(this.station, W, H), sx = g.right ? -1 : 1, sy = g.bottom ? -1 : 1, L = W * 0.6;
      path = `M${g.x} ${g.y + sy * L}V${g.y}H${g.x + sx * L}`;
    } else {
      const g = cardGuide(W, H);
      path = `M${g.x0} ${g.y0}H${g.x1}V${g.y1}H${g.x0}Z`;
    }
    this.outline.innerHTML = `<path class="under" d="${path}"/><path class="over" d="${path}"/>`;
    this.outline.dataset.found = "no";
  }
}

/** The part of a close-up around the corner, for its small picture on the page. */
function cornerCrop(img, station) {
  const g = cornerGuide(station, img.width, img.height), size = Math.round(12 * g.pxPerMm), pad = Math.round(1.5 * g.pxPerMm);
  const x0 = Math.round(g.right ? g.x + pad - size : g.x - pad), y0 = Math.round(g.bottom ? g.y + pad - size : g.y - pad);
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx = Math.max(0, Math.min(img.width - 1, x0 + x)), sy = Math.max(0, Math.min(img.height - 1, y0 + y));
    const i = (y * size + x) * 4, j = (sy * img.width + sx) * 4;
    for (let c = 0; c < 4; c++) data[i + c] = img.data[j + c];
  }
  return { data, width: size, height: size };
}
