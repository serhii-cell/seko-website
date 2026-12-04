/**
 * Pieces the workflow section's canvas scenes share, so their ASCII solids
 * and edges match:
 *
 * - `solidGlyphs()` draws any solid given as a distance field the way the
 *   loader and hero draw their cube (see PageTransition.astro): the same
 *   camera, lights, edge rule and glyph ramp, on a small grid of its own.
 * - `SOLIDS` are the basic shapes, each about a unit across.
 * - `deadEdges()` drops cells out round a frame's edges and brings them back,
 *   like dead pixels, more of them toward the corners.
 * - small helpers: seeded random numbers, a CSS cubic-bezier, 3 × 3 turns.
 */
import { HALF, KEY, LIGHT, mix, pickGlyph, type Rgb } from "@/utils/ascii.ts";

export type Glyph = { x: number; y: number; gx: number; gy: number; c: string; col: Rgb };
export type SolidLook = { green: Rgb; ramp: string[]; coverage: number[]; cw: number; ch: number; font: string };
/** A solid as a signed distance, in its own units, from a point. */
export type Solid = (x: number, y: number, z: number) => number;

/* ---------- Helpers ---------- */

/** Small deterministic random numbers. */
export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** cubic-bezier(x1, y1, x2, y2), as in CSS. */
export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const x = (s: number) => ((ax * s + bx) * s + cx) * s;
  const dx = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  return (t: number) => {
    let s = t;
    for (let i = 0; i < 8; i++) {
      const error = x(s) - t;
      const slope = dx(s);
      if (Math.abs(error) < 1e-6 || Math.abs(slope) < 1e-6) break;
      s -= error / slope;
    }
    if (Math.abs(x(s) - t) > 1e-5) {
      let lo = 0;
      let hi = 1;
      s = t;
      for (let i = 0; i < 30; i++) {
        if (x(s) < t) lo = s;
        else hi = s;
        s = (lo + hi) / 2;
      }
    }
    return ((ay * s + by) * s + cy) * s;
  };
}

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export const multiply = (a: number[], b: number[]) => {
  const out: number[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return out;
};
export const turnX = (a: number) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
export const turnY = (a: number) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
export const turnZ = (a: number) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];

/* ---------- Solids, each about a unit across, centred ---------- */

const length2 = (x: number, y: number) => Math.sqrt(x * x + y * y);

export function sdBox(px: number, py: number, pz: number) {
  const qx = Math.abs(px) - 0.5;
  const qy = Math.abs(py) - 0.5;
  const qz = Math.abs(pz) - 0.5;
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  const az = Math.max(qz, 0);
  return Math.sqrt(ax * ax + ay * ay + az * az) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - 0.02;
}

/* A square pyramid, base 1 × 1, 1 tall (Inigo Quilez's). */
function sdPyramid(px: number, py: number, pz: number) {
  const h = 1;
  const m2 = h * h + 0.25;
  let x = Math.abs(px);
  let z = Math.abs(pz);
  const y = py + 0.5;
  /* Below the base the formula overshoots: the distance is to the base
     square itself (the pyramid lies inside the prism over it). */
  if (y < 0) return Math.hypot(Math.max(x - 0.5, 0), y, Math.max(z - 0.5, 0));
  if (z > x) [x, z] = [z, x];
  x -= 0.5;
  z -= 0.5;
  const qx = z;
  const qy = h * y - 0.5 * x;
  const qz = h * x + 0.5 * y;
  const s = Math.max(-qx, 0);
  const t = clamp01((qy - 0.5 * z) / (m2 + 0.25));
  const a = m2 * (qx + s) * (qx + s) + qy * qy;
  const b = m2 * (qx + 0.5 * t) * (qx + 0.5 * t) + (qy - m2 * t) * (qy - m2 * t);
  const d2 = Math.min(qy, -qx * m2 - qy * 0.5) > 0 ? 0 : Math.min(a, b);
  return Math.sqrt((d2 + qz * qz) / m2) * Math.sign(Math.max(qz, -y));
}

function sdSphere(px: number, py: number, pz: number) {
  return Math.sqrt(px * px + py * py + pz * pz) - 0.56;
}

function sdCylinder(px: number, py: number, pz: number) {
  const dx = length2(px, pz) - 0.42;
  const dy = Math.abs(py) - 0.48;
  return Math.min(Math.max(dx, dy), 0) + length2(Math.max(dx, 0), Math.max(dy, 0)) - 0.02;
}

/* A cone, base radius 0.52, 1 tall (a capped cone with a point). */
function sdCone(px: number, py: number, pz: number) {
  const h = 0.5;
  const r1 = 0.52;
  const r2 = 0;
  const qx = length2(px, pz);
  const qy = py;
  const k2x = r2 - r1;
  const k2y = 2 * h;
  const cax = qx - Math.min(qx, qy < 0 ? r1 : r2);
  const cay = Math.abs(qy) - h;
  const t = clamp01(((r2 - qx) * k2x + (h - qy) * k2y) / (k2x * k2x + k2y * k2y));
  const cbx = qx - r2 + k2x * t;
  const cby = qy - h + k2y * t;
  const s = cbx < 0 && cay < 0 ? -1 : 1;
  return s * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby));
}

function sdTorus(px: number, py: number, pz: number) {
  return length2(length2(px, pz) - 0.36, py) - 0.17;
}

function sdOctahedron(px: number, py: number, pz: number) {
  return (Math.abs(px) + Math.abs(py) + Math.abs(pz) - 0.66) * 0.57735;
}

/** The basic shapes, in the order the belt makes them. */
export const SOLIDS: Solid[] = [sdBox, sdPyramid, sdSphere, sdCylinder, sdCone, sdTorus, sdOctahedron];

/* ---------- Drawing a solid in glyphs ---------- */

const CAM = 9;
const HIGHLIGHT: Rgb = [255, 255, 250];

/** The glyphs of `solid` turned by `R`, `scale` px to a unit, centred on
    (cx, cy), on a grid of the glyph cells around it. Each glyph keeps its
    cell (`gx`, `gy`, from the centre), the same from frame to frame. */
export function solidGlyphs(
  solid: Solid,
  R: number[],
  scale: number,
  cx: number,
  cy: number,
  look: SolidLook,
): Glyph[] {
  const { cw, ch } = look;
  const reach = 1.05 * scale;
  const half = { x: Math.ceil(reach / cw), y: Math.ceil(reach / ch) };
  const w = half.x * 2;
  const n = w * half.y * 2;
  const bright = new Float32Array(n);
  const spec = new Float32Array(n);
  const depth = new Float32Array(n);
  const hit = new Uint8Array(n);
  const sdf = (x: number, y: number, z: number) =>
    solid(R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z);
  for (let gy = 0; gy < half.y * 2; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const X = ((gx - half.x) * cw + cw / 2) / scale;
      const Y = -((gy - half.y) * ch + ch / 2) / scale;
      const rl = Math.sqrt(X * X + Y * Y + CAM * CAM);
      const rx = X / rl;
      const ry = Y / rl;
      const rz = -CAM / rl;
      let t = CAM - 3.4;
      let found = false;
      let px = 0;
      let py = 0;
      let z = 0;
      for (let step = 0; step < 48; step++) {
        px = rx * t;
        py = ry * t;
        z = CAM + rz * t;
        const d = sdf(px, py, z);
        if (d < 0.004) {
          found = true;
          break;
        }
        if (t > CAM + 3.4) break;
        t += Math.max(d * 0.95, 0.006);
      }
      if (!found) continue;
      const i = gy * w + gx;
      const e = 0.008;
      hit[i] = 1;
      depth[i] = z;
      let nx = sdf(px + e, py, z) - sdf(px - e, py, z);
      let ny = sdf(px, py + e, z) - sdf(px, py - e, z);
      let nz = sdf(px, py, z + e) - sdf(px, py, z - e);
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const diffuse = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
      const sp = Math.pow(Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]), 16);
      const wnx = R[0] * nx + R[3] * ny + R[6] * nz;
      const wny = R[1] * nx + R[4] * ny + R[7] * nz;
      const wnz = R[2] * nx + R[5] * ny + R[8] * nz;
      const tone = 0.5 + 0.5 * (wnx * KEY[0] + wny * KEY[1] + wnz * KEY[2]);
      bright[i] = Math.min(1, 0.1 + 0.62 * tone + 0.18 * diffuse + 0.3 * sp);
      spec[i] = sp;
    }
  }
  /* The silhouette and the solid's own edges read brighter. */
  for (let i = 0; i < n; i++) {
    if (!hit[i]) continue;
    for (const j of [i - 1, i + 1, i - w, i + w]) {
      if (j < 0 || j >= n) continue;
      if (!hit[j] || Math.abs(depth[j] - depth[i]) > 0.12) {
        bright[i] = Math.max(bright[i], 0.5);
        break;
      }
    }
  }
  const glyphs: Glyph[] = [];
  for (let gy = 0; gy < half.y * 2; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const i = gy * w + gx;
      const b = bright[i];
      if (!hit[i] || b <= 0.003) continue;
      const c = pickGlyph(look.ramp, look.coverage, b, gx, gy);
      if (c === " ") continue;
      let color = look.green;
      if (spec[i] > 0.3) color = mix(color, HIGHLIGHT, Math.min(1, (spec[i] - 0.3) * 1.3) * 0.7);
      const lum = Math.min(1.25, 0.55 + 0.45 * b);
      glyphs.push({
        x: cx + (gx - half.x) * cw,
        y: cy + (gy - half.y) * ch,
        gx: gx - half.x,
        gy: gy - half.y,
        c,
        col: color.map((v) => Math.min(255, v * lum)) as Rgb,
      });
    }
  }
  return glyphs;
}

/* ---------- Dead pixels round a frame's edges ---------- */

/** A dead pixel: the cards' dissolve cell, in CSS px. */
const CELL = { w: 6, h: 9 };
/** How many cells in from the edge a cell can go dead. */
const BAND = 8;
/** The most of the edge cells dead at once, at the corners (share). */
const DEAD = { edge: 0.45, corner: 0.5 };
/** How fast the chance fades going in: lower reaches further. */
const FALLOFF = 2.2;
/** How often some of the edge cells re-roll, and how many (share) each time. */
const FLICKER = { every: 0.12, share: 0.05 };

/** Cells round a frame's edges that drop out and come back. `layout` on
    each new size, `flicker` with the scene's clock, `draw` last, to clear
    the dead cells so the panel shows through. */
export function deadEdges(seed: number) {
  let columns = 0;
  let rows = 0;
  let chance = new Float32Array(0);
  let dead = new Uint8Array(0);
  let cells: number[] = [];
  let flickered = 0;
  let random = mulberry(seed);
  return {
    layout(width: number, height: number) {
      columns = Math.ceil(width / CELL.w);
      rows = Math.ceil(height / CELL.h);
      chance = new Float32Array(columns * rows);
      dead = new Uint8Array(columns * rows);
      cells = [];
      flickered = 0;
      random = mulberry(seed);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < columns; c++) {
          const dx = Math.min(c, columns - 1 - c);
          const dy = Math.min(r, rows - 1 - r);
          const near = Math.min(dx, dy);
          if (near >= BAND) continue;
          const edge = (1 - near / BAND) ** FALLOFF;
          const corner = Math.max(0, 1 - dx / (BAND * 2.5)) * Math.max(0, 1 - dy / (BAND * 2.5));
          const k = r * columns + c;
          chance[k] = Math.min(0.9, edge * DEAD.edge + corner * DEAD.corner);
          dead[k] = random() < chance[k] ? 1 : 0;
          cells.push(k);
        }
      }
    },
    flicker(clock: number) {
      if (clock - flickered < FLICKER.every || cells.length === 0) return;
      flickered = clock;
      const count = Math.max(1, Math.round(cells.length * FLICKER.share));
      for (let n = 0; n < count; n++) {
        const k = cells[Math.floor(random() * cells.length)];
        dead[k] = random() < chance[k] ? 1 : 0;
      }
    },
    draw(context: CanvasRenderingContext2D) {
      for (const k of cells) {
        if (!dead[k]) continue;
        context.clearRect((k % columns) * CELL.w, Math.floor(k / columns) * CELL.h, CELL.w, CELL.h);
      }
    },
  };
}
