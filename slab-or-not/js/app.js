// The page: connects the scanner, the form and the answer to the desk.
import { Desk } from "./desk.js";
import { Scanner, STATION_NAMES } from "./scanner.js";
import { STATIONS, SURFACE_FLAWS } from "./estimate.js";
import { centering, RECT_PX_PER_MM } from "./vision.js";
import { FEE_SITE } from "./partner.js";

const $ = (s) => document.querySelector(s);
const usd = (v) => (v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
const round = (v) => (v < 0 ? "−" : "") + "$" + Math.round(Math.abs(v)).toLocaleString("en-US");
const pct = (v) => (v > 0.95 ? "over 95%" : v > 0 && v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
const gradeName = (g) => (g === "low" ? "6 or lower" : String(g));
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export class App {
  static page = null;
  static async loadFees() {
    const res = await fetch(`${FEE_SITE}/fees.json`, { credentials: "omit" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return App.page.setServices(data.services, { source: "Slab Fees", checked: data.checked });
  }
}

function paint(canvas, img) {
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext("2d").putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
}

// Saving an AI key reloads the page, so the desk and its small pictures are kept in this
// browser tab until it closes. Nothing is sent anywhere.
const KEEP = "slab-or-not";
function keepable(img) {
  const full = document.createElement("canvas"); paint(full, img);
  const small = document.createElement("canvas"), k = Math.min(1, 420 / img.width);
  small.width = Math.round(img.width * k); small.height = Math.round(img.height * k);
  small.getContext("2d").drawImage(full, 0, 0, small.width, small.height);
  return small.toDataURL("image/jpeg", 0.8);
}
async function reopen(url, station) {
  const img = new Image(); img.src = url; await img.decode();
  // Whole cards go back to 10 pixels per mm, so the border lines land in the right place.
  const whole = station === "front" || station === "back", c = document.createElement("canvas");
  c.width = whole ? 630 : img.naturalWidth; c.height = whole ? 880 : img.naturalHeight;
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.getContext("2d").getImageData(0, 0, c.width, c.height);
}

async function startPage() {
  const desk = new Desk(), pictures = {}, small = {};
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEEP));
    if (kept) {
      for (const s of STATIONS) if (kept.desk.scans[s] && String(kept.small[s]).startsWith("data:image/jpeg")) { pictures[s] = await reopen(kept.small[s], s); small[s] = kept.small[s]; } else delete kept.desk.scans[s];
      desk.restore(kept.desk);
    }
  } catch { for (const s of STATIONS) delete pictures[s]; }
  const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify({ desk: desk.save(), small })); } catch { /* Works without it. */ } };
  App.page = desk;
  const form = $("#desk-form");

  const scanner = new Scanner({
    canvas: $("#view"), outline: $("#outline"), status: $("#scan-status"),
    onScan(station, result, picture) {
      pictures[station] = picture; small[station] = keepable(picture);
      desk.setScan(station, result);
      return STATIONS.find((s) => !desk.scans[s]) || null;
    },
    onState(s) {
      $("#start").hidden = s.mode === "live" || s.mode === "starting";
      $("#stop").hidden = !$("#start").hidden;
      $("#stage").dataset.mode = s.mode;
      for (const b of document.querySelectorAll(".shot")) b.toggleAttribute("data-now", s.mode !== "idle" && b.dataset.station === s.station);
    },
  });
  scanner.drawOutline();
  const showStage = () => $(".stage-wrap").scrollIntoView({ block: "nearest" });

  const fresh = () => { for (const s of STATIONS) { delete pictures[s]; delete small[s]; } desk.clearScans(); };
  $("#start").onclick = () => {
    if (desk.demo || STATIONS.every((s) => desk.scans[s])) { const was = desk.demo; fresh(); if (was) { desk.setPrices({ raw: null, g10: null, g9: null, g8: null }); desk.setCard({ name: "" }); } }
    scanner.start(STATIONS.find((s) => !desk.scans[s]) || "front");
    showStage();
  };
  $("#stop").onclick = () => { scanner.stop(); scanner.say("Camera off. Your scans are still here."); };
  const demo = async (key) => {
    showStage();
    fresh();
    desk.setCard({ kind: "pokemon", name: "Comet Runner (made-up card)", goal: "sell" });
    desk.setPrices({ raw: 60, g10: 320, g9: 110, g8: 70 });
    desk.demo = true;
    await scanner.demo(key);
  };
  $("#demo-clean").onclick = () => demo("clean");
  $("#demo-worn").onclick = () => demo("worn");
  for (const b of document.querySelectorAll(".shot")) b.onclick = () => {
    if (desk.demo) return;
    if (scanner.mode === "live") scanner.goTo(b.dataset.station); else scanner.start(b.dataset.station);
    showStage();
  };

  // Form. The assistant can change the same values, so the form always redraws from the desk.
  const problem = (r) => { $("#form-error").textContent = r.ok ? "" : r.reason; };
  form.onsubmit = (e) => e.preventDefault();
  form.oninput = (e) => {
    const { name, value, type } = e.target;
    if (["kind", "goal", "name"].includes(name)) problem(desk.setCard({ [name]: value }));
    else if (["raw", "g10", "g9", "g8"].includes(name)) problem(desk.setPrices({ [name]: value === "" ? null : Number(value) }));
    else if (name in desk.costs && value !== "") problem(desk.setCosts({ [name]: Number(value) }));
    else if (e.target.id === "typed-fee") {
      if (value === "") { desk.picked = null; desk.changed(); } else problem(desk.setService({ name: "Typed fee", price: Number(value) }));
    } else if (e.target.id === "service") {
      $("#typed-fee").value = "";
      if (value) problem(desk.setService({ name: value })); else { desk.picked = null; desk.changed(); }
    } else if (type === "checkbox") {
      const on = [...form.querySelectorAll("#surface input:checked")].map((i) => i.value);
      problem(desk.setSurface(!on.length ? null : e.target.value === "none" && e.target.checked ? ["none"] : on.filter((f) => f !== "none")));
    }
  };
  $("#surface").append(...Object.entries(SURFACE_FLAWS).map(([value, f]) => el("label", {}, el("input", { type: "checkbox", value }), " " + f.label)));
  $("#fee-site").href = `${FEE_SITE}/`;
  $("#get-fees").onclick = async () => {
    $("#fee-status").textContent = "Getting fees…";
    try { const r = await App.loadFees(); $("#fee-status").textContent = r.ok ? "" : r.reason; }
    catch { $("#fee-status").textContent = "Couldn't reach the fee site. Type a fee instead."; }
  };

  desk.onChange(() => { drawForm(desk, form); drawShots(desk, pictures); drawNudge(desk); drawAnswer(desk); keep(); });
  desk.changed();
}

function drawForm(desk, form) {
  const put = (name, v) => { const i = form.elements[name]; if (i && i !== document.activeElement) i.value = v ?? ""; };
  form.elements.kind.value = desk.card.kind; form.elements.goal.value = desk.card.goal;
  put("name", desk.card.name);
  for (const [k, v] of Object.entries({ ...desk.prices, ...desk.costs })) put(k, v);
  for (const i of form.querySelectorAll("#surface input")) i.checked = Boolean(desk.surface?.includes(i.value));
  const select = $("#service");
  if (desk.services && select.dataset.from !== JSON.stringify(desk.services)) {
    select.dataset.from = JSON.stringify(desk.services);
    select.replaceChildren(el("option", { value: "", textContent: "Pick for me" }), ...desk.services.map((s) => el("option", { value: s.name, textContent: `${s.name}, ${usd(s.price)}${s.membersOnly ? " (members)" : ""}` })));
    select.disabled = false;
  }
  if (desk.services) select.value = desk.services.some((s) => s === desk.picked) ? desk.picked.name : "";
  const { service } = desk.answer();
  $("#fee-line").textContent = service
    ? `${service.name}: ${usd(service.price)}${service.maxValue ? `, for cards worth up to ${usd(service.maxValue)}` : ""}${service.days ? `, about ${service.days} business days` : ""}.${desk.feeInfo && desk.services?.includes(service) ? ` Prices checked ${desk.feeInfo.checked}.` : service.source ? ` From ${service.source}.` : ""}`
    : "No fee yet.";
}

const cornerWord = (w) => (w === null ? "can't see wear" : w < 0.05 ? "clean" : w < 0.18 ? "a little white" : w < 0.4 ? "whitening" : "heavy white");
function drawShots(desk, pictures) {
  for (const box of document.querySelectorAll(".shot")) {
    const s = box.dataset.station, scan = desk.scans[s], canvas = box.querySelector("canvas"), label = box.querySelector("span");
    box.toggleAttribute("data-done", Boolean(scan));
    const short = STATION_NAMES[s].replace(" corner", "");
    if (!scan) { canvas.width = canvas.height = 1; label.textContent = short; continue; }
    paint(canvas, pictures[s]);
    if (scan.centering) {
      const c = canvas.getContext("2d"), mm = RECT_PX_PER_MM, b = scan.borders;
      c.strokeStyle = "#ff5a1f"; c.lineWidth = 5;
      const line = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
      if (b.left) line(b.left * mm, 0, b.left * mm, canvas.height);
      if (b.right) line(canvas.width - b.right * mm, 0, canvas.width - b.right * mm, canvas.height);
      if (b.top) line(0, b.top * mm, canvas.width, b.top * mm);
      if (b.bottom) line(0, canvas.height - b.bottom * mm, canvas.width, canvas.height - b.bottom * mm);
      const r = (v) => (v === null ? "no border" : `${Math.round(v)}/${100 - Math.round(v)}`);
      label.textContent = scan.centering.worst === null ? `${short}: no border to measure` : `${short}: ${r(scan.centering.leftRight)} across, ${r(scan.centering.topBottom)} down`;
    } else label.textContent = `${short}: ${cornerWord(scan.whitening)}`;
  }
}

function drawNudge(desk) {
  const box = $("#nudge"), rows = $("#nudge-rows");
  const sides = ["front", "back"].filter((s) => desk.scans[s]);
  box.hidden = !sides.length;
  if (rows.contains(document.activeElement)) return;
  rows.replaceChildren(...sides.map((side) => el("fieldset", {}, el("legend", { textContent: STATION_NAMES[side] }),
    ...["left", "right", "top", "bottom"].map((edge) => {
      const input = el("input", { type: "range", min: 0.5, max: 12, step: 0.1 });
      input.value = desk.scans[side].borders[edge] ?? 3;
      input.oninput = () => {
        const scan = desk.scans[side], borders = { ...scan.borders, [edge]: Number(input.value) };
        desk.setScan(side, { ...scan, borders, centering: centering(borders), adjustedByHand: true });
      };
      return el("label", {}, edge[0].toUpperCase() + edge.slice(1), input);
    }))));
}

function drawAnswer(desk) {
  const { est, money, service } = desk.answer(), label = $("#label"), side = $("#label-side");
  const title = $("#answer-title"), line = $("#answer-line"), odds = $("#odds"), findings = $("#findings");
  odds.replaceChildren(); findings.replaceChildren(); side.replaceChildren();
  label.dataset.verdict = money.verdict || "";
  if (!est.ready || !money.ready) {
    const left = est.missing.length, need = money.ready ? [] : money.need;
    title.textContent = left === 6 && need.length > 2 ? "Scan the card and add prices" : "Almost there";
    const bits = [left ? `${left} more scan${left > 1 ? "s" : ""}` : "", need.length ? `the ${need.join(", ").replace(/, ([^,]*)$/, " and $1")}` : ""].filter(Boolean);
    line.textContent = left === 6 && need.length > 2 ? "You'll get a grade-it-or-not answer here, with the math." : `Still needed: ${bits.join(", plus ")}.`;
  } else {
    const loses = Math.round(money.chanceOfLoss * 100), sell = money.selling;
    if (money.verdict === "grade") {
      title.textContent = loses > 50 ? "Grade it, but it's a gamble" : "Grade it";
      line.textContent = `Grading comes out about ${round(money.average)} ahead on average.` + (loses > 50 ? ` It still loses money about ${loses} times in 100. The high grades pay for the rest.` : ` It loses money about ${loses} times in 100.`);
    } else if (money.verdict === "raw") {
      title.textContent = sell ? "Sell it raw" : "Leave it raw";
      line.textContent = `Grading would cost you about ${round(Math.abs(money.average))} on average, after fees and mail.`;
    } else {
      title.textContent = "Too close to call";
      line.textContent = `Grading comes out only about ${round(money.average)} ahead on average, and it loses money about ${loses} times in 100.`;
    }
    const low = money.lowestGoodGrade;
    side.append(el("p", {}, el("b", { textContent: low ? (low === "low" ? "Any" : low) : "None" }), el("span", { textContent: "lowest grade that pays" })));
    if (money.tenNeeded !== null && money.tenNeeded > 0) side.append(el("p", {}, el("b", { textContent: `${Math.round(money.tenNeeded * 100)}%` }), el("span", { textContent: `chance of a 10 to break even. Yours: ${pct(est.odds[10])}` })));
  }
  if (est.ready || money.ready) {
    const table = el("table"), rows = money.ready ? money.rows : [10, 9, 8, 7, "low"].map((grade) => ({ grade }));
    table.append(el("caption", { textContent: est.ready ? "Rough odds and what each grade would earn" : "What each grade would earn" }));
    table.append(el("thead", {}, el("tr", {}, ...["Grade", "Odds", "Compared with raw"].map((t) => el("th", { textContent: t, scope: "col" })))));
    const body = el("tbody");
    for (const r of rows) {
      const o = est.ready ? est.odds[r.grade] : null, bar = el("i"); bar.style.setProperty("--w", `${Math.round((o || 0) * 100)}%`);
      const gain = el("td", { textContent: r.gain === undefined ? "–" : (r.gain > 0 ? "+" : "") + round(r.gain), className: r.gain > 0 ? "up" : r.gain < 0 ? "down" : "" });
      if (r.bumped) gain.append(el("small", { textContent: `includes a bump to ${r.bumped}, ${usd(r.fee)}` }));
      else if (r.assumed) gain.append(el("small", { textContent: "assumes it sells at the raw price" }));
      body.append(el("tr", {}, el("th", { scope: "row", textContent: gradeName(r.grade) }), el("td", { className: "odds" }, bar, el("span", { textContent: o === null ? "–" : pct(o) })), gain));
    }
    table.append(body); odds.append(table);
    if (money.ready) odds.append(el("p", { className: "note", textContent: `Counts ${usd(service.price)} grading and ${usd(money.mail)} mail per card${money.selling ? ", plus selling costs" : ""}.` }));
  }
  if (est.ready) {
    findings.append(el("h3", { textContent: "What the scan found" }), el("ul", { className: "found" }, ...est.notes.map((n) => el("li", { className: n.cost ? "bad" : "good" }, el("b", { textContent: n.part }), " " + n.text))));
    if (est.limits.length) findings.append(el("h3", { textContent: "What it can't tell you" }), el("ul", { className: "limits" }, ...est.limits.map((t) => el("li", { textContent: t }))));
  }
}

if (typeof document !== "undefined" && document.querySelector("#desk-form")) await startPage();
