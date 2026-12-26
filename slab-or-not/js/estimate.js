// Turns scan measurements into rough grade odds. Every rule is written out here so anyone
// can check it. This is an estimate, not a grade: only a grading company gives a grade.

/** Published centering limits: the larger side's share, in percent, front then back. */
export const CENTERING_LIMITS = [
  { grade: 10, front: 55, back: 75 }, { grade: 9, front: 60, back: 90 },
  { grade: 8, front: 65, back: 90 }, { grade: 7, front: 70, back: 90 },
  { grade: 6, front: 80, back: 90 },
];
/** How far a phone scan can be off, in percentage points, before a limit counts as missed. */
export const CENTERING_TOLERANCE = 1;

export const SURFACE_FLAWS = {
  none: { label: "Clean under the light", cost: 0 },
  light_scratches: { label: "Faint scratches", cost: 0.9 },
  print_line: { label: "Print line or dots", cost: 0.8 },
  stain: { label: "Stain or residue", cost: 2 },
  dent: { label: "Dent or dimple", cost: 3 },
  crease: { label: "Crease or bend", cost: 4.5 },
};
const CORNER_NAMES = { topLeft: "top left", topRight: "top right", bottomRight: "bottom right", bottomLeft: "bottom left" };
export const STATIONS = ["front", "back", "topLeft", "topRight", "bottomRight", "bottomLeft"];

/** Best grade the centering allows. */
export function centeringCeiling(front, back) {
  for (const row of CENTERING_LIMITS) {
    const frontOk = front === null || front <= row.front + CENTERING_TOLERANCE;
    const backOk = back === null || back <= row.back + CENTERING_TOLERANCE;
    if (frontOk && backOk) return row.grade;
  }
  return 5;
}

const whiteLevel = (w) => (w === null ? null : w < 0.05 ? 0 : w < 0.18 ? 1 : w < 0.4 ? 2 : 3);
const WHITE_WORDS = ["clean", "a touch of white", "clear whitening", "heavy whitening"];
const WHITE_COST = [0, 0.5, 1.2, 2.2];

const cdf = (z) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
};

/**
 * Work out the grade odds from the six scans.
 *
 * A clean scan starts near the share of modern cards that really came back a 10 in 2026
 * (about one in three), because a camera cannot see everything a grader can.
 */
export function estimate({ kind, scans, surface }) {
  const missing = STATIONS.filter((s) => !scans[s]);
  const notes = [], limits = [];
  if (missing.length) return { ready: false, missing, notes, limits };
  const front = scans.front.centering.worst, back = scans.back.centering.worst;
  const ceiling = centeringCeiling(front, back);
  let doubt = 0;
  if (front === null) { doubt += 0.15; limits.push("The front has no border I could measure, so front centering is unknown."); }
  if (back === null) { doubt += 0.1; limits.push("The back has no border I could measure, so back centering is unknown."); }
  if (ceiling < 10) notes.push({ part: "Centering", text: `Off-center enough to cap this card at ${ceiling === 8 ? "an" : "a"} ${ceiling}.`, cost: 10 - ceiling });
  else if (front !== null) notes.push({ part: "Centering", text: "Inside the limit for a 10.", cost: 0 });

  const costs = [];
  let hiddenCorners = 0, unsureShape = 0;
  for (const name of Object.keys(CORNER_NAMES)) {
    const c = scans[name], level = whiteLevel(c.whitening);
    // Game cards are cut round and most sports cards square, so roundness means wear
    // only on a square-cut card.
    const soft = kind === "football" ? (c.radius > 1.4 ? 1.4 : c.radius > 0.7 ? 0.5 : 0) : (c.radius > 4.3 ? 0.8 : 0);
    if (level === null) hiddenCorners++;
    // A game card with a square corner usually means the scan caught an inner line.
    if (c.radius === null || (kind === "pokemon" && c.radius < 1)) unsureShape++;
    const cost = (level === null ? 0 : WHITE_COST[level]) + soft;
    costs.push(cost);
    if (cost) {
      const words = [level ? WHITE_WORDS[level] : "", soft ? "rounded off" : ""].filter(Boolean).join(", ");
      notes.push({ part: "Corner", text: `${CORNER_NAMES[name][0].toUpperCase()}${CORNER_NAMES[name].slice(1)}: ${words}.`, cost });
    }
  }
  costs.sort((a, b) => b - a);
  let wear = costs[0] + 0.3 * (costs[1] + costs[2] + costs[3]);
  if (!costs[0] && !hiddenCorners) notes.push({ part: "Corners", text: "All four look clean.", cost: 0 });
  if (hiddenCorners) { doubt += 0.2; limits.push("The border is light, so white wear on it can't be seen by camera. Check the corners by eye."); }

  if (unsureShape) { doubt += 0.1; limits.push(`The shape of ${unsureShape === 4 ? "the corners" : unsureShape === 1 ? "one corner" : `${unsureShape} corners`} wasn't clear. Scan again on a surface that stands out from the card.`); }

  const edges = [scans.front.edges, scans.back.edges].filter((e) => e !== null);
  if (edges.length) {
    const worst = Math.max(...edges);
    const cost = worst < 0.012 ? 0 : worst < 0.05 ? 0.5 : worst < 0.12 ? 1.1 : 2;
    wear += cost;
    notes.push({ part: "Edges", text: cost ? `Chips along about ${Math.round(worst * 100)}% of the edges.` : "No chips seen.", cost });
  } else { doubt += 0.1; limits.push("The edges are too light to check for chips by camera."); }

  let surfaceCost = 0;
  const known = Array.isArray(surface) && surface.length > 0;
  if (known) {
    surfaceCost = surface.reduce((s, k) => s + SURFACE_FLAWS[k].cost, 0);
    notes.push({ part: "Surface", text: `You reported: ${surface.map((k) => SURFACE_FLAWS[k].label.toLowerCase()).join(", ")}.`, cost: surfaceCost });
  } else limits.push("The surface hasn't been checked. A camera misses fine scratches, so tilt the card under a lamp and answer the surface question.");

  const mean = Math.min(ceiling, 10) - wear - surfaceCost - (known ? 0.6 : 0.9) - doubt * 0.6;
  const sd = (known ? 0.8 : 0.9) + doubt * 0.5;
  const top = ceiling;
  const at = (g) => cdf((g - mean) / sd);
  const raw = { 10: 1 - at(9.5), 9: at(9.5) - at(8.5), 8: at(8.5) - at(7.5), 7: at(7.5) - at(6.5), low: at(6.5) };
  // Centering caps the grade, so any odds above the cap move down to it.
  let above = 0;
  const odds = {};
  for (const g of [10, 9, 8, 7]) {
    if (g > top) { above += raw[g]; odds[g] = 0; } else { odds[g] = raw[g] + above; above = 0; }
  }
  odds.low = raw.low + above;
  for (const k of Object.keys(odds)) odds[k] = Math.round(odds[k] * 1000) / 1000;
  const likely = [10, 9, 8, 7, "low"].reduce((a, b) => (odds[b] > odds[a] ? b : a));
  return { ready: true, missing, ceiling, odds, likely, notes, limits, surfaceChecked: known };
}
