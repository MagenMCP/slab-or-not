// Measures a trading card from camera frames. Pure functions on {data, width, height}
// images (RGBA bytes), so the same code runs in the page and in the Node tests.
// Nothing here uses AI and nothing here sends a picture anywhere.

export const CARD_MM = { width: 63, height: 88 };
export const RECT_PX_PER_MM = 10;
export const CORNER_FRAME_MM = 40; // what the corner guide's full width covers

const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const median = (list) => {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b);
  return s[s.length >> 1];
};

export function sample(img, x, y) {
  const x0 = Math.max(0, Math.min(img.width - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(img.height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const i = (y0 * img.width + x0) * 4, j = i + img.width * 4, d = img.data;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    out[c] = (d[i + c] * (1 - fx) + d[i + 4 + c] * fx) * (1 - fy)
      + (d[j + c] * (1 - fx) + d[j + 4 + c] * fx) * fy;
  }
  return out;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const medianColor = (list) => [0, 1, 2].map((c) => median(list.map((p) => p[c])));
const saturation = (p) => Math.max(...p) - Math.min(...p);

/** Fit a line through points, ignoring outliers. Returns {p, d, inliers} or null. */
export function fitLine(points, tolerance) {
  if (points.length < 8) return null;
  let best = null;
  for (let i = 0; i < points.length; i += 2) {
    for (let j = i + 4; j < points.length; j += 3) {
      const a = points[i], b = points[j];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1) continue;
      const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
      const near = points.filter((p) => Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]) < tolerance);
      if (!best || near.length > best.length) best = near;
    }
  }
  if (!best || best.length < 6) return null;
  const mx = best.reduce((s, p) => s + p[0], 0) / best.length;
  const my = best.reduce((s, p) => s + p[1], 0) / best.length;
  let xx = 0, xy = 0, yy = 0;
  for (const [x, y] of best) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  return { p: [mx, my], d: [Math.cos(angle), Math.sin(angle)], inliers: best.length / points.length };
}

export function intersect(a, b) {
  const det = a.d[0] * b.d[1] - a.d[1] * b.d[0];
  if (Math.abs(det) < 1e-6) return null;
  const t = ((b.p[0] - a.p[0]) * b.d[1] - (b.p[1] - a.p[1]) * b.d[0]) / det;
  return [a.p[0] + t * a.d[0], a.p[1] + t * a.d[1]];
}

/**
 * Walk one scan line from the background toward the card. Returns the step where the card
 * starts. A card edge is a sharp jump. A shadow is a slow fade, so it is followed as part
 * of the background and never taken for the edge.
 */
function cardStart(img, from, dir, length) {
  const reach = Math.max(3, Math.round(img.width / 240)), hold = 7;
  const line = [];
  for (let t = 0; t < length + reach + hold; t++) line.push(sample(img, from[0] + dir[0] * t, from[1] + dir[1] * t));
  for (let t = 8 + reach; t < length; t++) {
    const before = line.slice(t - reach - 8, t - reach + 1), ref = medianColor(before);
    const limit = Math.max(26, median(before.map((p) => dist(p, ref))) * 5);
    if (dist(line[t + reach], ref) <= limit) continue;
    // The far side must stay different, so a thin line on the mat doesn't count.
    let stays = true;
    for (let k = reach; k < reach + hold; k++) if (dist(line[t + k], ref) <= limit) { stays = false; break; }
    if (!stays) continue;
    // Put the edge where the colour is halfway between the two sides.
    const after = medianColor(line.slice(t + reach, t + reach + hold)), full = dist(after, ref);
    for (let k = t - reach; k < t + reach + hold; k++) {
      const a = dist(line[k - 1], ref), b = dist(line[k], ref);
      if (b >= full / 2) return k - 1 + (b > a ? Math.max(0, Math.min(1, (full / 2 - a) / (b - a))) : 0.5);
    }
    return t;
  }
  return null;
}

/** Say why the surface under the card can't be used, or null when it is fine. */
function surfaceProblem(colors) {
  return lum(...medianColor(colors)) > 125 ? "bright" : null;
}

function edgeLine(img, starts, dir, length, tolerance) {
  const points = [];
  for (const s of starts) {
    const t = cardStart(img, s, dir, length);
    if (t !== null) points.push([s[0] + dir[0] * t, s[1] + dir[1] * t]);
  }
  if (points.length < starts.length * 0.55) return null;
  const line = fitLine(points, tolerance);
  return line && line.inliers > 0.6 ? line : null;
}

const spread = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

/** The on-screen outline for a whole card, in pixels. */
export function cardGuide(width, height) {
  const h = height * (800 / 960), w = (h * CARD_MM.width) / CARD_MM.height;
  return { x0: (width - w) / 2, y0: (height - h) / 2, x1: (width + w) / 2, y1: (height + h) / 2 };
}

/** Find the four corners of a card held near the outline, or say what is missing. */
export function findCard(img) {
  const g = cardGuide(img.width, img.height);
  const m = Math.min(g.x0, g.y0) * 0.92, len = m * 2;
  const tol = Math.max(1.5, img.width / 360);
  const ys = spread(g.y0 + (g.y1 - g.y0) * 0.12, g.y1 - (g.y1 - g.y0) * 0.12, 36);
  const xs = spread(g.x0 + (g.x1 - g.x0) * 0.14, g.x1 - (g.x1 - g.x0) * 0.14, 30);
  const sides = {
    left: edgeLine(img, ys.map((y) => [g.x0 - m, y]), [1, 0], len, tol),
    right: edgeLine(img, ys.map((y) => [g.x1 + m, y]), [-1, 0], len, tol),
    top: edgeLine(img, xs.map((x) => [x, g.y0 - m]), [0, 1], len, tol),
    bottom: edgeLine(img, xs.map((x) => [x, g.y1 + m]), [0, -1], len, tol),
  };
  const around = [];
  for (const y of ys) around.push(sample(img, g.x0 - m, y), sample(img, g.x1 + m, y));
  const problem = surfaceProblem(around);
  if (problem) return { ok: false, missing: [problem] };
  const missing = Object.keys(sides).filter((k) => !sides[k]);
  if (missing.length) return { ok: false, missing };
  const quad = [
    intersect(sides.top, sides.left), intersect(sides.top, sides.right),
    intersect(sides.bottom, sides.right), intersect(sides.bottom, sides.left),
  ];
  if (quad.some((q) => !q)) return { ok: false, missing: ["shape"] };
  const side = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w = (side(quad[0], quad[1]) + side(quad[3], quad[2])) / 2;
  const h = (side(quad[1], quad[2]) + side(quad[0], quad[3])) / 2;
  const ratio = w / h;
  if (Math.abs(ratio - CARD_MM.width / CARD_MM.height) > 0.05) return { ok: false, missing: ["shape"] };
  return { ok: true, quad };
}

/** Homography that maps the unit square to a quad (tl, tr, br, bl). */
export function squareToQuad(q) {
  const [a, b, c, d] = q;
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dx3 = a[0] - b[0] + c[0] - d[0];
  const dy1 = b[1] - c[1], dy2 = d[1] - c[1], dy3 = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  return [
    b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0],
    b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h, 1,
  ];
}
export const applyH = (H, u, v) => {
  const w = H[6] * u + H[7] * v + H[8];
  return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w];
};

/** Flatten the card to a straight-on picture at 10 pixels per millimetre. */
export function rectify(img, quad) {
  const width = CARD_MM.width * RECT_PX_PER_MM, height = CARD_MM.height * RECT_PX_PER_MM;
  const data = new Uint8ClampedArray(width * height * 4);
  const H = squareToQuad(quad);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sx, sy] = applyH(H, (x + 0.5) / width, (y + 0.5) / height);
      const p = sample(img, sx, sy), i = (y * width + x) * 4;
      data[i] = p[0]; data[i + 1] = p[1]; data[i + 2] = p[2]; data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

const SIDES = ["left", "right", "top", "bottom"];
/** Pixel at a depth from one side and a position along it, on a flattened card. */
function sidePixel(rect, side, along, depth) {
  const x = side === "left" ? depth : side === "right" ? rect.width - 1 - depth : along;
  const y = side === "top" ? depth : side === "bottom" ? rect.height - 1 - depth : along;
  const i = (Math.round(y) * rect.width + Math.round(x)) * 4;
  return [rect.data[i], rect.data[i + 1], rect.data[i + 2]];
}

/** Width of the printed border on each side, in mm. null where no steady border shows. */
export function measureBorders(rect) {
  const mm = RECT_PX_PER_MM, out = {};
  for (const side of SIDES) {
    const span = side === "left" || side === "right" ? rect.height : rect.width;
    const found = [];
    const lines = spread(span * 0.18, span * 0.82, 60);
    for (const along of lines) {
      const near = [];
      for (let d = 0.7 * mm; d <= 1.3 * mm; d++) near.push(sidePixel(rect, side, along, d));
      const ref = medianColor(near);
      const limit = Math.max(34, median(near.map((p) => dist(p, ref))) * 5);
      let run = 0;
      for (let d = 1.3 * mm; d < 12 * mm; d++) {
        run = dist(sidePixel(rect, side, along, d), ref) > limit ? run + 1 : 0;
        if (run === 4) { found.push(d - 3); break; }
      }
    }
    const mid = median(found);
    const steady = found.filter((d) => Math.abs(d - mid) <= 3).length / lines.length;
    out[side] = steady >= 0.5 ? Math.round((mid / mm) * 100) / 100 : null;
  }
  return out;
}

const share = (a, b) => Math.round((Math.max(a, b) / (a + b)) * 1000) / 10;
/** Centering as the larger side's share, such as 55 for 55/45. */
export function centering(borders) {
  const leftRight = borders.left && borders.right ? share(borders.left, borders.right) : null;
  const topBottom = borders.top && borders.bottom ? share(borders.top, borders.bottom) : null;
  const known = [leftRight, topBottom].filter((v) => v !== null);
  return { leftRight, topBottom, worst: known.length === 2 ? Math.max(...known) : null };
}

const isWhitened = (p, ref) => lum(...p) > lum(...ref) + 34 && saturation(p) < saturation(ref) + 12;

/** Share of the card's long edges with light chips showing. null on light borders. */
export function measureEdges(rect) {
  const mm = RECT_PX_PER_MM;
  let chipped = 0, total = 0, light = 0;
  for (const side of SIDES) {
    const span = side === "left" || side === "right" ? rect.height : rect.width;
    for (let along = 7 * mm; along < span - 7 * mm; along += 2) {
      const ref = medianColor([1.1, 1.3, 1.5].map((d) => sidePixel(rect, side, along, d * mm)));
      total++;
      if (lum(...ref) > 195) { light++; continue; }
      const hits = [0.3, 0.4, 0.5].filter((d) => isWhitened(sidePixel(rect, side, along, d * mm), ref));
      if (hits.length >= 2) chipped++;
    }
  }
  if (light > total * 0.4) return null;
  return Math.round((chipped / (total - light)) * 1000) / 1000;
}

export const CORNERS = ["topLeft", "topRight", "bottomRight", "bottomLeft"];
/** Where the corner guide puts the card's corner, in pixels. */
export function cornerGuide(which, width, height) {
  const off = width * 0.25;
  const right = which === "topRight" || which === "bottomRight";
  const bottom = which === "bottomLeft" || which === "bottomRight";
  return { x: right ? width - off : off, y: bottom ? height - off : off, right, bottom, pxPerMm: width / CORNER_FRAME_MM };
}

/** Turn any corner into a top-left one, so one set of rules measures all four. */
function toTopLeft(img, which) {
  const { right, bottom } = cornerGuide(which, img.width, img.height);
  if (!right && !bottom) return img;
  const data = new Uint8ClampedArray(img.data.length);
  for (let y = 0; y < img.height; y++) {
    const sy = bottom ? img.height - 1 - y : y;
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4, j = (sy * img.width + (right ? img.width - 1 - x : x)) * 4;
      data[i] = img.data[j]; data[i + 1] = img.data[j + 1]; data[i + 2] = img.data[j + 2]; data[i + 3] = 255;
    }
  }
  return { data, width: img.width, height: img.height };
}

/** Measure one corner close-up: how round it is and how much white shows on its rim. */
export function measureCorner(source, which) {
  const img = toTopLeft(source, which);
  const g = cornerGuide("topLeft", img.width, img.height), mm = g.pxPerMm;
  const m = g.x * 0.94, tol = Math.max(1.5, img.width / 360);
  const left = edgeLine(img, spread(g.y + 7 * mm, g.y + 26 * mm, 34).map((y) => [g.x - m, y]), [1, 0], m * 1.9, tol);
  const top = edgeLine(img, spread(g.x + 7 * mm, g.x + 26 * mm, 34).map((x) => [x, g.y - m]), [0, 1], m * 1.9, tol);
  if (!left || !top) return { ok: false, missing: [!left && "side", !top && "end"].filter(Boolean) };
  const apex = intersect(top, left);
  if (!apex) return { ok: false, missing: ["shape"] };
  const u = top.d[0] < 0 ? top.d.map((v) => -v) : top.d;
  const v = left.d[1] < 0 ? left.d.map((k) => -k) : left.d;
  if (Math.abs(u[0] * v[0] + u[1] * v[1]) > 0.12) return { ok: false, missing: ["shape"] };
  const at = (a, b) => sample(img, apex[0] + (u[0] * a + v[0] * b) * mm, apex[1] + (u[1] * a + v[1] * b) * mm);
  const back = [];
  for (let k = 1; k < 5; k += 0.5) back.push(at(-1.2, k), at(k, -1.2), at(-1.2, -k / 2));
  const mat = medianColor(back);
  const problem = surfaceProblem(back);
  if (problem) return { ok: false, missing: [problem] };
  const limit = Math.max(30, median(back.map((p) => dist(p, mat))) * 5);
  // A dark card on a dark mat needs the card's own border colour too, taken along both
  // sides, away from the corner.
  const along = [];
  for (let k = 5; k < 9; k += 0.4) along.push(at(0.9, k), at(1.2, k), at(k, 0.9), at(k, 1.2));
  const border = medianColor(along);
  if (dist(border, mat) < Math.max(34, limit)) return { ok: false, missing: ["contrast"] };
  // Bare mat inside the square corner is what rounding took away.
  const step = 0.08;
  let missing = 0;
  for (let a = step / 2; a < 5; a += step) {
    for (let b = step / 2; b < 5 - a; b += step) {
      const p = at(a, b), toMat = dist(p, mat);
      if (toMat < limit && toMat < dist(p, border)) missing++;
    }
  }
  const radius = Math.sqrt((missing * step * step) / (1 - Math.PI / 4));
  const depth = (a, b) => (a < radius && b < radius
    ? radius - Math.hypot(radius - a, radius - b) : Math.min(a, b));
  const rim = [], inner = [];
  for (let a = 0; a < 6; a += step) {
    for (let b = 0; b < 6; b += step) {
      const d = depth(a, b);
      if (d >= 0.22 && d <= 0.75) rim.push(at(a, b));
      else if (d >= 1.1 && d <= 1.7) inner.push(at(a, b));
    }
  }
  const ref = medianColor(inner);
  const whitening = lum(...ref) > 195 ? null
    : Math.round((rim.filter((p) => isWhitened(p, ref)).length / rim.length) * 1000) / 1000;
  // With little contrast, shadow and border blend, so the shape would be a guess.
  const shape = dist(border, mat) < 45 ? null : Math.round(radius * 10) / 10;
  return { ok: true, radius: shape, whitening };
}

/** Is the frame sharp, and is glare washing out part of it? */
export function frameQuality(img) {
  const { data, width, height } = img, step = Math.max(1, Math.round(width / 360));
  const L = (x, y) => { const i = (y * width + x) * 4; return lum(data[i], data[i + 1], data[i + 2]); };
  const strong = [];
  let glare = 0, n = 0;
  for (let y = (height * 0.1) | 0; y < height * 0.9; y += step * 2) {
    for (let x = (width * 0.1) | 0; x < width * 0.9; x += step * 2) {
      const c = L(x, y);
      strong.push(Math.abs(4 * c - L(x - step, y) - L(x + step, y) - L(x, y - step) - L(x, y + step)));
      if (c > 252) glare++;
      n++;
    }
  }
  strong.sort((a, b) => a - b);
  return { sharpness: Math.round(strong[(strong.length * 0.985) | 0]), glare: Math.round((glare / n) * 1000) / 1000 };
}

/** Tiny grey copy of a frame, for telling whether the picture moved. */
export function thumbprint(img) {
  const out = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 18; x++) {
    const p = sample(img, ((x + 0.5) * img.width) / 18, ((y + 0.5) * img.height) / 24);
    out.push(lum(...p));
  }
  return out;
}
export const movement = (a, b) => (!a || !b ? 255 : a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length);

/** Measure one of the six scans. Returns {ok, result, flat} or {ok: false, missing}. */
export function measureStation(img, station) {
  if (station !== "front" && station !== "back") {
    const c = measureCorner(img, station);
    return c.ok ? { ok: true, result: { radius: c.radius, whitening: c.whitening } } : c;
  }
  const card = findCard(img);
  if (!card.ok) return card;
  const flat = rectify(img, card.quad), borders = measureBorders(flat);
  return { ok: true, flat, result: { borders, centering: centering(borders), edges: measureEdges(flat) } };
}
