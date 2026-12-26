// Draws made-up cards on a cutting mat, as a camera would see them. The page uses it for
// the demo scan, and the tests use it because every measurement is known in advance.
import { CARD_MM, cardGuide, cornerGuide, squareToQuad } from "./vision.js";

export const DEMO_CARDS = {
  clean: {
    label: "Comet Runner (made-up card)", radius: 3, border: [28, 74, 104],
    front: { left: 3.1, right: 2.9, top: 3.1, bottom: 3.0 }, back: { left: 3.2, right: 2.8, top: 3.0, bottom: 3.2 },
    wear: {}, chips: 0,
  },
  worn: {
    label: "Comet Runner, played with (made-up card)", radius: 3, border: [28, 74, 104],
    front: { left: 3.9, right: 2.1, top: 3.2, bottom: 2.8 }, back: { left: 3.4, right: 2.6, top: 2.7, bottom: 3.3 },
    wear: { topRight: 0.55, bottomLeft: 0.3, bottomRight: 0.12 }, chips: 0.05,
  },
};

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function art(x, y, w, h, side) {
  const u = x / w, v = y / h;
  if (side === "back") {
    const d = Math.hypot(u - 0.5, (v - 0.5) * 1.4);
    return Math.floor(d * 14) % 2 ? [232, 190, 120] : [214, 120, 72];
  }
  if (v > 0.6) {
    const line = Math.floor(v * 40) % 3 === 0 && u > 0.08 && u < 0.86 - hash(Math.floor(v * 40), 2) * 0.3;
    return line ? [70, 66, 80] : [240, 226, 200];
  }
  const cx = 0.66, cy = 0.24, d = Math.hypot(u - cx, (v - cy) * 1.4);
  if (d < 0.11) return [255, 246, 214];
  const along = (u - cx) * -0.8 + (v - cy) * 0.75, off = Math.abs((u - cx) * 0.75 + (v - cy) * 0.8 * 1.2);
  if (along > 0 && along < 0.55 && off < 0.09 * (1 - along)) return [255, 176, 92];
  if (v > 0.44 + 0.06 * Math.sin(u * 9)) return [54, 38, 84];
  return mix([246, 132, 96], [120, 62, 128], v * 1.8);
}

/** Card colour at a point in millimetres, or null off the card. */
export function cardColor(x, y, spec, side) {
  const { width: W, height: H } = CARD_MM, r = spec.radius;
  if (x < 0 || y < 0 || x > W || y > H) return null;
  const cx = Math.min(x, W - x), cy = Math.min(y, H - y);
  const inCorner = cx < r && cy < r;
  const depth = inCorner ? r - Math.hypot(r - cx, r - cy) : Math.min(cx, cy);
  if (depth < 0) return null;
  const name = (y < H / 2 ? "top" : "bottom") + (x < W / 2 ? "Left" : "Right");
  const wear = (spec.wear && spec.wear[name]) || 0;
  if (wear && cx < 6 && cy < 6 && depth < 0.8 && hash(Math.floor(x * 3), Math.floor(y * 3)) < wear) return [226, 222, 212];
  if (spec.chips && depth < 0.7 && Math.max(cx, cy) > 7
    && hash(Math.floor((cx < cy ? y : x) * 1.2), name.length + (cx < cy ? 1 : 2)) < spec.chips) return [226, 222, 212];
  const b = spec[side];
  if (b && (x < b.left || x > W - b.right || y < b.top || y > H - b.bottom)) return spec.border;
  const f = b || { left: 0, right: 0, top: 0, bottom: 0 };
  return art(x - f.left, y - f.top, W - f.left - f.right, H - f.top - f.bottom, side);
}

function mat(x, y) {
  const line = Math.min(((x % 10) + 10) % 10, ((y % 10) + 10) % 10) < 0.18;
  return line ? [84, 112, 94] : [60, 88, 72];
}

function invert(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = c * h - b * i, C = b * f - c * e;
  const D = f * g - d * i, E = a * i - c * g, F = c * d - a * f;
  const G = d * h - e * g, I = b * g - a * h, J = a * e - b * d;
  return [A, B, C, D, E, F, G, I, J];
}

/**
 * Render one camera frame. view is front, back or a corner name. tilt skews the card,
 * shift moves it in pixels, noise adds sensor grain, light fades across the frame.
 */
export function renderFrame(spec, view, { width = 720, height = 960, tilt = 0, shift = [0, 0], noise = 3, light = 0.06 } = {}) {
  const { width: W, height: H } = CARD_MM;
  let quad;
  if (view === "front" || view === "back") {
    const g = cardGuide(width, height), k = tilt * width;
    quad = [[g.x0 + k, g.y0 + k * 0.4], [g.x1 - k * 0.3, g.y0 - k * 0.2], [g.x1 + k * 0.2, g.y1 - k * 0.5], [g.x0 - k * 0.1, g.y1 + k * 0.3]];
  } else {
    const g = cornerGuide(view, width, height), s = g.pxPerMm;
    const x0 = g.right ? g.x - W * s : g.x, y0 = g.bottom ? g.y - H * s : g.y;
    const c = Math.cos(tilt * 2), n = Math.sin(tilt * 2);
    quad = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => {
      const px = x0 + x * s - g.x, py = y0 + y * s - g.y;
      return [g.x + px * c - py * n, g.y + px * n + py * c];
    });
  }
  quad = quad.map(([x, y]) => [x + shift[0], y + shift[1]]);
  const M = invert(squareToQuad(quad));
  const data = new Uint8ClampedArray(width * height * 4);
  const side = view === "back" ? "back" : "front";
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const px = x + 0.25 + (k & 1) * 0.5, py = y + 0.25 + (k >> 1) * 0.5;
        const w = M[6] * px + M[7] * py + M[8];
        const cx = ((M[0] * px + M[1] * py + M[2]) / w) * W, cy = ((M[3] * px + M[4] * py + M[5]) / w) * H;
        const c = cardColor(cx, cy, spec, side) || mat(cx, cy);
        sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
      }
      const shade = 1 - light * ((x / width + y / height) / 2), g = (hash(x * 0.37, y * 0.91) - 0.5) * 2 * noise;
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = (sum[c] / 4) * shade + g;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}
