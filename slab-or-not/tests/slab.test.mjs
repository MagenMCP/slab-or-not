// node --test "tests/*.test.mjs"
import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
import * as V from "../js/vision.js"; import { renderFrame, DEMO_CARDS } from "../js/synth-card.js";
import { estimate, centeringCeiling } from "../js/estimate.js"; import { compare, breakEven, serviceFor, DEFAULT_COSTS } from "../js/money.js"; import { Desk } from "../js/desk.js";
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m || ""} got ${a}, wanted ${b} within ${t}`);
const FEES = JSON.parse(readFileSync(new URL("./fees-sample.json", import.meta.url))).services;
const views = [{}, { tilt: 0.02, shift: [9, -12], noise: 9, light: 0.25 }];
const scanAll = (spec, o) => Object.fromEntries(["front", "back", ...V.CORNERS].map((s) => [s, V.measureStation(renderFrame(spec, s, o), s).result]));

test("borders and centering match cards with known borders", () => {
  for (const spec of Object.values(DEMO_CARDS)) for (const o of views) for (const side of ["front", "back"]) {
    const r = V.measureStation(renderFrame(spec, side, o), side); assert.ok(r.ok);
    for (const e of ["left", "right", "top", "bottom"]) near(r.result.borders[e], spec[side][e], 0.2, `${side} ${e}`);
    const t = spec[side], want = (Math.max(t.left, t.right) / (t.left + t.right)) * 100;
    near(r.result.centering.leftRight, want, 1.6, `${side} centering`);
  }
});
test("corner wear and corner cut are told apart", () => {
  const square = { ...DEMO_CARDS.clean, radius: 0 }, worn = DEMO_CARDS.worn;
  for (const o of views) for (const c of V.CORNERS) {
    const s = V.measureStation(renderFrame(square, c, o), c).result; assert.ok(s.radius < 0.5 && s.whitening < 0.02, c);
    const r = V.measureStation(renderFrame(DEMO_CARDS.clean, c, o), c).result; 
    // In dim light this border nearly matches the mat, so "can't tell" is the right answer.
    if (r.radius === null) assert.ok(o.light, "only the dim view may be unsure"); else near(r.radius, 3, 0.7, c);
    const w = V.measureStation(renderFrame(worn, c, o), c).result; near(w.whitening, worn.wear[c] || 0, 0.12, c);
  }
});
test("says so when something can't be measured", () => {
  const white = { ...DEMO_CARDS.worn, border: [238, 238, 234] }, bare = { ...DEMO_CARDS.clean, front: null };
  assert.equal(V.measureStation(renderFrame(white, "front"), "front").result.edges, null);
  assert.equal(V.measureStation(renderFrame(white, "topRight"), "topRight").result.whitening, null);
  assert.equal(V.measureStation(renderFrame(bare, "front"), "front").result.centering.worst, null);
  const blank = { data: new Uint8ClampedArray(720 * 960 * 4).fill(90), width: 720, height: 960 };
  assert.equal(V.measureStation(blank, "front").ok, false); assert.equal(V.measureStation(blank, "topLeft").ok, false);
});
/** Four passes of a plain box blur, close to an out-of-focus lens. */
function blur(f, r) {
  let src = f.data; const { width: w, height: h } = f;
  for (let pass = 0; pass < 4; pass++) {
    const d = new Uint8ClampedArray(src.length), across = pass % 2 === 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) { const X = across ? Math.min(w - 1, Math.max(0, x + k)) : x, Y = across ? y : Math.min(h - 1, Math.max(0, y + k)); sum += src[(Y * w + X) * 4 + c]; }
      d[(y * w + x) * 4 + c] = sum / (2 * r + 1);
    }
    src = d;
  }
  return { data: src, width: w, height: h };
}
test("the blur limit (14) refuses frames too soft to measure, and keeps slightly soft ones", () => {
  const f = renderFrame(DEMO_CARDS.worn, "front", { noise: 0 });
  assert.ok(V.frameQuality(blur(f, 1)).sharpness >= 14); assert.ok(V.frameQuality(blur(f, 5)).sharpness < 14);
});
test("centering limits cap the grade on both sides of each line", () => {
  assert.equal(centeringCeiling(55, 75), 10); assert.equal(centeringCeiling(56, 75), 10); assert.equal(centeringCeiling(56.1, 60), 9);
  assert.equal(centeringCeiling(50, 77), 9); assert.equal(centeringCeiling(61.5, 50), 8); assert.equal(centeringCeiling(67, 50), 7); assert.equal(centeringCeiling(85, 50), 5);
});
test("odds add up, start near one in three, and fall with wear", () => {
  const clean = estimate({ kind: "pokemon", scans: scanAll(DEMO_CARDS.clean), surface: null }); near(Object.values(clean.odds).reduce((a, b) => a + b, 0), 1, 0.003); near(clean.odds[10], 0.33, 0.03);
  const worn = estimate({ kind: "pokemon", scans: scanAll(DEMO_CARDS.worn), surface: null }); assert.equal(worn.odds[10], 0); assert.equal(worn.odds[9], 0);
  const bent = estimate({ kind: "pokemon", scans: scanAll(DEMO_CARDS.clean), surface: ["crease"] }); assert.ok(bent.odds[10] < 0.001);
  assert.deepEqual(estimate({ kind: "football", scans: {}, surface: null }).ready, false);
  // A square-cut football card with rounded corners is worn; a round-cut game card is not.
  assert.ok(estimate({ kind: "football", scans: scanAll(DEMO_CARDS.clean), surface: null }).odds[10] < clean.odds[10]);
});
test("money matches a hand-worked example", () => {
  // Raw 60: 60 - 7.95 - 0.40 - 5 = 46.65. As a 10 at 320: 320 - 42.40 - 0.40 - 5 - 39.99 - 27.99 = 204.22.
  const p = { raw: 60, g10: 320, g9: 110, g8: null }, odds = { 10: 0.5, 9: 0.5, 8: 0, 7: 0, low: 0 };
  const m = compare({ odds, prices: p, service: FEES[1], services: FEES, costs: DEFAULT_COSTS, goal: "sell" });
  assert.equal(m.rawNet, 46.65); assert.equal(m.rows[0].net, 204.22); assert.equal(m.rows[0].gain, 157.57); assert.equal(m.rows[1].gain, -24.61);
  near(m.average, (157.57 - 24.61) / 2, 0.02); near(m.tenNeeded, 24.61 / (157.57 + 24.61), 0.001); assert.equal(m.chanceOfLoss, 0.5); assert.equal(m.lowestGoodGrade, 10);
  const four = compare({ odds, prices: p, service: FEES[1], services: FEES, costs: { ...DEFAULT_COSTS, boxCount: 4 }, goal: "sell" }); assert.equal(four.mail, 7);
  const keep = compare({ odds, prices: p, service: FEES[1], services: FEES, costs: DEFAULT_COSTS, goal: "keep" }); assert.equal(keep.rawNet, 60);
  assert.equal(breakEven({ raw: 60, g10: 320, g9: 110, fee: 39.99 }).chanceOfTenNeededIfMissesAre9s, 0.135);
});
test("a soft shadow is never taken for the card's edge, and bright surfaces are refused", () => {
  const f = renderFrame(DEMO_CARDS.clean, "front", { noise: 1 }), clean = V.findCard(f).quad;
  const shaded = { data: new Uint8ClampedArray(f.data), width: 720, height: 960 };
  for (let y = 0; y < 960; y++) for (let x = 0; x < 720; x++) {
    // A fading shadow, 40 px wide, just outside the right and bottom edges.
    const out = Math.max(x - 646, y - 880); if (out <= 1 || out > 40) continue;
    const i = (y * 720 + x) * 4, k = 1 - 0.6 * (1 - out / 40); for (let c = 0; c < 3; c++) shaded.data[i + c] *= k;
  }
  const seen = V.findCard(shaded); assert.ok(seen.ok);
  seen.quad.forEach((p, i) => near(Math.hypot(p[0] - clean[i][0], p[1] - clean[i][1]), 0, 2.5, `corner ${i}`));
  const pale = { data: f.data.map((v, i) => (i % 4 === 3 ? 255 : v + 90)), width: 720, height: 960 };
  assert.deepEqual(V.measureStation(pale, "front").missing, ["bright"]); assert.deepEqual(V.measureStation({ ...pale, data: renderFrame(DEMO_CARDS.clean, "topLeft").data.map((v) => v + 90) }, "topLeft").missing, ["bright"]);
});
test("a high grade bumps the card to the service that covers it", () => {
  assert.equal(serviceFor(500, FEES).name, "Value"); assert.equal(serviceFor(500.01, FEES).name, "Standard"); assert.equal(serviceFor(400, FEES).membersOnly, false);
  const m = compare({ odds: null, prices: { raw: 100, g10: 900, g9: 300 }, service: FEES[1], services: FEES, costs: DEFAULT_COSTS, goal: "sell" });
  assert.equal(m.rows[0].bumped, "Standard"); assert.equal(m.rows[0].fee, 59.99); assert.equal(m.rows[1].bumped, null);
});
test("the desk refuses bad input and changes nothing", () => {
  const d = new Desk(); d.setPrices({ raw: 5, g10: 50, g9: 20 }); const before = JSON.stringify(d.view());
  for (const r of [d.setPrices({ raw: -1 }), d.setPrices({ raw: 9, g10: NaN }), d.setCard({ kind: "baseball" }), d.setSurface(["none", "dent"]), d.setSurface(["x"]), d.setCosts({ boxCount: 5 }), d.setService({ name: "a", price: -3 }), d.setServices([{ name: "x" }], {})]) assert.equal(r.ok, false);
  assert.equal(JSON.stringify(d.view()), before);
  d.view({ prices: { raw: 999 }, fee: 10 }); assert.equal(JSON.stringify(d.view()), before, "a what-if changes nothing");
  assert.ok(!/data:image|Uint8/.test(before));
});
