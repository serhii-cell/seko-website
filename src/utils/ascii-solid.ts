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
import { HALF, KEY, LIGHT, mix, pickGlyph, toRgb, type Rgb } from "@/utils/ascii.ts";

export type Glyph = { x: number; y: number; gx: number; gy: number; c: string; col: Rgb };
export type SolidLook = {
  green: Rgb;
  ramp: string[];
  coverage: number[];
  cw: number;
  ch: number;
  font: string;
  /** Colours to run the solid through, top left to bottom right, instead
      of plain green; and the colour its highlights catch. */
  palette?: Rgb[];
  highlight?: Rgb;
  /** The paint's colours, deep to pale, for solids drawn with paint. */
  paint?: Rgb[];
};

/** A scene's colours from its canvas: `--scene-palette` (colours, top left
    to bottom right of each solid) and `--scene-highlight`, if set. */
export function sceneColours(canvas: HTMLElement): Pick<SolidLook, "palette" | "highlight" | "paint"> {
  const style = getComputedStyle(canvas);
  const list = (name: string) => style.getPropertyValue(name).trim().split(/[\s,]+/).filter(Boolean).map(toRgb);
  const palette = list("--scene-palette");
  const paint = list("--scene-paint");
  const highlight = style.getPropertyValue("--scene-highlight").trim();
  return {
    ...(palette.length > 0 && { palette }),
    ...(paint.length > 0 && { paint }),
    ...(highlight && { highlight: toRgb(highlight) }),
  };
}

/** A scene's ground from its canvas's `--scene-ground`, else the panel's
    usual near-black. */
export const sceneGround = (canvas: HTMLElement) =>
  getComputedStyle(canvas).getPropertyValue("--scene-ground").trim() || "#181818";

/** The site's liquid colours (`--ascii-paint`, deep to pale), read from an
    element or the page. */
export const readPaint = (element: Element = document.documentElement) =>
  getComputedStyle(element)
    .getPropertyValue("--ascii-paint")
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(toRgb);

/** How bright a glyph is where the liquid is at `value` (0 to 1): its
    brightness from the light, times this, so the glyphs thicken where the
    liquid is bright. */
export const paintLight = (value: number) => 0.72 + 0.44 * value;

/** The colour `at` (0 to 1) of the way through a palette. */
export function through(palette: Rgb[], at: number): Rgb {
  if (palette.length === 1) return palette[0];
  const place = clamp01(at) * (palette.length - 1);
  const index = Math.min(palette.length - 2, Math.floor(place));
  return mix(palette[index], palette[index + 1], place - index);
}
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

/* A box `x` × `y` × `z` across, its edges rounded by `r`. */
function sdBlock(px: number, py: number, pz: number, x: number, y: number, z: number, r: number) {
  const qx = Math.abs(px) - x / 2 + r;
  const qy = Math.abs(py) - y / 2 + r;
  const qz = Math.abs(pz) - z / 2 + r;
  return (
    Math.sqrt(Math.max(qx, 0) ** 2 + Math.max(qy, 0) ** 2 + Math.max(qz, 0) ** 2) +
    Math.min(Math.max(qx, Math.max(qy, qz)), 0) -
    r
  );
}

/* A cross of three bars, one along each axis, like a jack. */
function sdCross(px: number, py: number, pz: number) {
  const long = 1.05;
  const thin = 0.3;
  return Math.min(
    sdBlock(px, py, pz, long, thin, thin, 0.03),
    sdBlock(px, py, pz, thin, long, thin, 0.03),
    sdBlock(px, py, pz, thin, thin, long, 0.03),
  );
}

/* A pill lying on its side: a rod with round ends, 1.1 long. */
function sdPill(px: number, py: number, pz: number) {
  const half = 0.3;
  const r = 0.25;
  const x = px - Math.max(-half, Math.min(half, px));
  return Math.sqrt(x * x + py * py + pz * pz) - r;
}

function sdSphere(px: number, py: number, pz: number) {
  return Math.sqrt(px * px + py * py + pz * pz) - 0.56;
}

function sdOctahedron(px: number, py: number, pz: number) {
  return (Math.abs(px) + Math.abs(py) + Math.abs(pz) - 0.66) * 0.57735;
}

/** The basic shapes, in the order the belt makes them, chosen so no two
    look alike in ASCII at a small size, all of a like weight: a cube, a
    sphere, a pyramid, a cross, a diamond and a pill. */
export const SOLIDS: Solid[] = [sdBox, sdSphere, sdPyramid, sdCross, sdOctahedron, sdPill];

/* ---------- Paint: marbled colour flowing over a solid ---------- */

/* A fixed number in [0, 1) for a lattice point. */
function lattice(i: number, j: number, k: number) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* Smooth value noise in 3D, 0 to 1. */
function noise(x: number, y: number, z: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (k: number) =>
    lerp(
      lerp(lattice(xi, yi, k), lattice(xi + 1, yi, k), u),
      lerp(lattice(xi, yi + 1, k), lattice(xi + 1, yi + 1, k), u),
      v,
    );
  return lerp(plane(zi), plane(zi + 1), w);
}

/* Four octaves of it, 0 to 1: a cloudy texture, big soft blotches with
   finer grain in them. */
function clouds(x: number, y: number, z: number) {
  return (
    noise(x, y, z) * 0.53 +
    noise(x * 2.03 + 17.1, y * 2.03, z * 2.03) * 0.27 +
    noise(x * 4.07, y * 4.07 + 9.3, z * 4.07) * 0.13 +
    noise(x * 8.11, y * 8.11, z * 8.11 + 4.7) * 0.07
  );
}

/** Paint at time `time` (seconds): for a point on a solid, as seen (the
    view's own space, x to the right, y up, centred on the solid), how far
    through the paint's colours it is, 0 to 1.

    The way Quake made its liquids: a cloudy texture, its coordinates
    rippled by slow sine waves (each axis pushed by a wave along the next),
    so the blotches stretch, fold and wobble like hot liquid. The whole
    texture also slides sideways, fast and for good, so the solid's outline
    is a window onto a liquid running past behind it. Stretched just enough
    that it reads as soft blotches rather than an even mist. */
export function paintAt(time: number) {
  const scale = 1.9;
  const wave = { size: 0.2, along: 2.6, speed: 0.92 };
  /* Units a second: a solid is about one across, so the liquid crosses it
     in well under a second. */
  const flow = { x: 1.28, y: 0, z: 0.04 };
  const t = time;
  return (x: number, y: number, z: number) => {
    /* The ripple, then the drift. */
    const rx = x + wave.size * Math.sin(y * wave.along + t * wave.speed);
    const ry = y + wave.size * Math.sin(z * wave.along + t * wave.speed * 1.13);
    const rz = z + wave.size * Math.sin(x * wave.along + t * wave.speed * 0.91);
    const v = clouds((rx + t * flow.x) * scale, (ry + t * flow.y) * scale, (rz + t * flow.z) * scale);
    /* Stretched, but gently, so the colours blend into each other. */
    return clamp01((v - 0.24) / 0.52);
  };
}

/* ---------- Drawing a solid in glyphs ---------- */

const CAM = 9;
const HIGHLIGHT: Rgb = [255, 255, 250];

/** The glyphs of `solid` turned by `R`, `scale` px to a unit, centred on
    (cx, cy), on a grid of the glyph cells around it. Each glyph keeps its
    cell (`gx`, `gy`, from the centre), the same from frame to frame.

    With `paint` (see `paintAt`) and the look's `paint` colours, the surface
    is painted: each glyph takes the paint's colour where it lands on the
    solid, as seen (in the view's space, so the solid's outline is a window
    onto it and the paint does not turn with the solid); and the paint also
    thins the glyphs in its darker streaks and thickens them in its bright
    ones, so it shows in the ASCII itself. */
export function solidGlyphs(
  solid: Solid,
  R: number[],
  scale: number,
  cx: number,
  cy: number,
  look: SolidLook,
  paint?: (x: number, y: number, z: number) => number,
  surface?: (x: number, y: number, z: number) => Rgb | null,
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
  const painted = paint && look.paint ? new Float32Array(n) : null;
  /* Parts with a colour of their own (`surface`, asked in the solid's own
     space): they keep it, unpainted. */
  const own: (Rgb | null)[] | null = surface ? new Array(n).fill(null) : null;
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
      if (own && surface) {
        own[i] = surface(
          R[0] * px + R[3] * py + R[6] * z,
          R[1] * px + R[4] * py + R[7] * z,
          R[2] * px + R[5] * py + R[8] * z,
        );
      }
      if (painted && paint && !own?.[i]) {
        const v = paint(px, py, z);
        painted[i] = v;
        bright[i] = Math.min(1, bright[i] * paintLight(v));
      }
    }
  }
  return emitGlyphs({ w, rows: half.y * 2, half, cx, cy, look, hit, bright, spec, depth, painted, own });
}

/** A solid given as triangles, not a distance: `points` (x, y, z, in the
    solid's own units), `triangles` (three point indices each) and, if set,
    each triangle's `part`, passed to `surface` and used by `MeshShade`. */
export type Mesh = { points: ArrayLike<number>; triangles: ArrayLike<number>; parts?: ArrayLike<number> };

/** How a mesh's parts are shaded (each list indexed by part). */
export type MeshShade = {
  /** How far each facet's normal is lifted toward the key light before it is
      shaded, so a part that faces away still reads in mid-tones (0: none). */
  lift?: ArrayLike<number>;
  /** 1: the part is drawn in even glyphs, each shade one glyph, with no
      dither (for a flat, clean surface such as paper). */
  even?: ArrayLike<number>;
  /** How much brighter (above 1) or darker each part is drawn. */
  gain?: ArrayLike<number>;
  /** How much each facet's brightness differs at random from its
      neighbours' (the whole spread), so facets read apart. */
  jitter?: number;
  /** A cell is left empty where a neighbour of another part is this much
      nearer (in the solid's units), a one-cell dark outline that keeps the
      parts apart (0: none). */
  gap?: number;
};

/** A colour of a part's own, from `surface`; with a fourth number, the
    brightness it is drawn at, too. */
export type OwnColour = Rgb | [number, number, number, number];

/** The camera's distance, for anyone placing a solid on screen. */
export const CAMERA = CAM;

/* A fixed number in [0, 1) for a facet. */
const facetNoise = (t: number) => {
  let h = Math.imul(t + 1, 2654435761) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
};

/** `solidGlyphs` for a mesh: the same camera, lights, paint, edge rule and
    glyph ramp, but the shape is a low-poly mesh, each triangle a flat facet
    of its own shade, so its facets show as they would in a 3D package.
    Each cell is sampled at four points (2 × 2): it takes the part most of
    them land on and that part's nearest triangle, lit by the triangle's
    own normal (two-sided, so open plates such as wings and feathers work),
    and a cell only partly covered draws fainter, so thin tips and edges
    stay smooth. `surface` is asked, in the solid's own space, for a cell's
    own colour, with the triangle's part. The grid is sized to the mesh. */
export function meshGlyphs(
  mesh: Mesh,
  R: number[],
  scale: number,
  cx: number,
  cy: number,
  look: SolidLook,
  paint?: (x: number, y: number, z: number) => number,
  surface?: (x: number, y: number, z: number, part: number) => OwnColour | null,
  shade: MeshShade = {},
): Glyph[] {
  const { cw, ch } = look;
  const { points, triangles, parts } = mesh;
  /* The points as seen, and where they fall (px from the centre). */
  const count = points.length / 3;
  const view = new Float32Array(points.length);
  const px0 = new Float32Array(count);
  const py0 = new Float32Array(count);
  let reachX = 0;
  let reachY = 0;
  for (let k = 0; k < count; k++) {
    const x = points[k * 3];
    const y = points[k * 3 + 1];
    const z = points[k * 3 + 2];
    const vx = R[0] * x + R[1] * y + R[2] * z;
    const vy = R[3] * x + R[4] * y + R[5] * z;
    const vz = R[6] * x + R[7] * y + R[8] * z;
    view[k * 3] = vx;
    view[k * 3 + 1] = vy;
    view[k * 3 + 2] = vz;
    const f = (CAM / (CAM - vz)) * scale;
    px0[k] = vx * f;
    py0[k] = -vy * f;
    reachX = Math.max(reachX, Math.abs(px0[k]));
    reachY = Math.max(reachY, Math.abs(py0[k]));
  }
  const half = { x: Math.ceil(reachX / cw) + 2, y: Math.ceil(reachY / ch) + 2 };
  const w = half.x * 2;
  const rows = half.y * 2;
  const n = w * rows;
  /* The sample grid, two by two in each cell: sample (sx, sy) sits at
     cell ((sx − 0.5) / 2, (sy − 0.5) / 2). */
  const sw = w * 2;
  const sh = rows * 2;
  const sdepth = new Float32Array(sw * sh).fill(-Infinity);
  const swhich = new Int32Array(sw * sh).fill(-1);
  const sx = new Float32Array(count);
  const sy = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    sx[k] = 2 * (px0[k] / cw + half.x - 0.5) + 0.5;
    sy[k] = 2 * (py0[k] / ch + half.y - 0.5) + 0.5;
  }
  const tris = triangles.length / 3;
  for (let t = 0; t < tris; t++) {
    const a = triangles[t * 3];
    const b = triangles[t * 3 + 1];
    const c = triangles[t * 3 + 2];
    const ax = sx[a], ay = sy[a], bx = sx[b], by = sy[b], qx = sx[c], qy = sy[c];
    const area = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, qx)));
    const x1 = Math.min(sw - 1, Math.floor(Math.max(ax, bx, qx)));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, qy)));
    const y1 = Math.min(sh - 1, Math.floor(Math.max(ay, by, qy)));
    const za = view[a * 3 + 2], zb = view[b * 3 + 2], zc = view[c * 3 + 2];
    const inv = 1 / area;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((bx - x) * (qy - y) - (by - y) * (qx - x)) * inv;
        const v = ((qx - x) * (ay - y) - (qy - y) * (ax - x)) * inv;
        const s = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || s < -1e-6) continue;
        const z = u * za + v * zb + s * zc;
        const i = y * sw + x;
        if (z > sdepth[i]) {
          sdepth[i] = z;
          swhich[i] = t;
        }
      }
    }
  }
  const bright = new Float32Array(n);
  const spec = new Float32Array(n);
  const depth = new Float32Array(n);
  const hit = new Uint8Array(n);
  const cover = new Float32Array(n);
  const part = new Int16Array(n).fill(-1);
  const even = shade.even ? new Uint8Array(n) : null;
  const painted = paint && look.paint ? new Float32Array(n) : null;
  const own: (OwnColour | null)[] | null = surface ? new Array(n).fill(null) : null;
  const jitter = shade.jitter ?? 0;
  const samples = [0, 1, 0, 0];
  const sampleZ = [0, 0, 0, 0];
  const sampleP = [0, 0, 0, 0];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      /* The cell's four samples: the part most land on, its nearest. */
      let hits = 0;
      for (let k = 0; k < 4; k++) {
        const j = (2 * y + (k >> 1)) * sw + 2 * x + (k & 1);
        const t = swhich[j];
        if (t < 0) continue;
        samples[hits] = t;
        sampleZ[hits] = sdepth[j];
        sampleP[hits] = parts ? parts[t] : 0;
        hits++;
      }
      if (!hits) continue;
      let best = -1;
      let bestVotes = 0;
      for (let k = 0; k < hits; k++) {
        let votes = 0;
        for (let m = 0; m < hits; m++) if (sampleP[m] === sampleP[k]) votes++;
        if (votes > bestVotes || (votes === bestVotes && sampleZ[k] > sampleZ[best])) {
          best = k;
          bestVotes = votes;
        }
      }
      const t = samples[best];
      const p = sampleP[best];
      const a = triangles[t * 3] * 3;
      const b = triangles[t * 3 + 1] * 3;
      const c = triangles[t * 3 + 2] * 3;
      const e1x = view[b] - view[a], e1y = view[b + 1] - view[a + 1], e1z = view[b + 2] - view[a + 2];
      const e2x = view[c] - view[a], e2y = view[c + 1] - view[a + 1], e2z = view[c + 2] - view[a + 2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const X = ((x - half.x) * cw + cw / 2) / scale;
      const Y = -((y - half.y) * ch + ch / 2) / scale;
      /* The ray from (0, 0, CAM) along (X, Y, -CAM) to the facet's plane;
         where it grazes the plane, the sample's own depth. */
      const along = nx * X + ny * Y - nz * CAM;
      const reachT = nx * view[a] + ny * view[a + 1] + nz * (view[a + 2] - CAM);
      let k = Math.abs(along) > 1e-9 ? reachT / along : 1 - sampleZ[best] / CAM;
      if (Math.abs(CAM - CAM * k - sampleZ[best]) > 0.1) k = 1 - sampleZ[best] / CAM;
      const px = X * k;
      const py = Y * k;
      const pz = CAM - CAM * k;
      /* Two-sided: the side facing us. */
      if (nx * -px + ny * -py + nz * (CAM - pz) < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      hit[i] = 1;
      depth[i] = sampleZ[best];
      part[i] = p;
      cover[i] = hits / 4;
      const diffuse = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
      const sp = Math.pow(Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]), 16);
      let wnx = R[0] * nx + R[3] * ny + R[6] * nz;
      let wny = R[1] * nx + R[4] * ny + R[7] * nz;
      let wnz = R[2] * nx + R[5] * ny + R[8] * nz;
      const lift = shade.lift?.[p] ?? 0;
      if (lift) {
        wnx += lift * KEY[0];
        wny += lift * KEY[1];
        wnz += lift * KEY[2];
        const wl = Math.sqrt(wnx * wnx + wny * wny + wnz * wnz) || 1;
        wnx /= wl;
        wny /= wl;
        wnz /= wl;
      }
      const tone = 0.5 + 0.5 * (wnx * KEY[0] + wny * KEY[1] + wnz * KEY[2]);
      const nudge = shade.even?.[p] ? 0 : jitter * (facetNoise(t) - 0.5);
      const gain = shade.gain?.[p] ?? 1;
      bright[i] = Math.max(0, Math.min(1, (0.1 + 0.62 * tone + 0.18 * diffuse + 0.3 * sp + nudge) * gain));
      spec[i] = sp;
      if (even && shade.even?.[p]) even[i] = 1;
      if (own && surface) {
        const mine = surface(
          R[0] * px + R[3] * py + R[6] * pz,
          R[1] * px + R[4] * py + R[7] * pz,
          R[2] * px + R[5] * py + R[8] * pz,
          p,
        );
        own[i] = mine;
        if (mine && mine.length === 4) bright[i] = mine[3];
      }
      if (painted && paint && !own?.[i]) {
        const v = paint(px, py, pz);
        painted[i] = v;
        bright[i] = Math.min(1, bright[i] * paintLight(v));
      }
    }
  }
  /* The outline between parts: a cell next to a much nearer part drops. */
  const gap = shade.gap ?? 0;
  if (gap > 0) {
    const drop: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!hit[i]) continue;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || !hit[j] || part[j] === part[i]) continue;
        if (depth[j] - depth[i] > gap) {
          drop.push(i);
          break;
        }
      }
    }
    for (const i of drop) hit[i] = 0;
  }
  return emitGlyphs({ w, rows, half, cx, cy, look, hit, bright, spec, depth, painted, own, cover, even });
}

/** The glyph whose ink is nearest brightness `b`, with no dither. */
function evenGlyph(ramp: string[], coverage: number[], b: number) {
  let best = 0;
  for (let k = 1; k < ramp.length; k++) if (Math.abs(coverage[k] - b) < Math.abs(coverage[best] - b)) best = k;
  return ramp[best];
}

/** The second half of `solidGlyphs` (and `meshGlyphs`): from each cell's
    hit, brightness, shine, depth, paint and own colour, the glyphs. The
    silhouette and the solid's own edges read brighter. */
function emitGlyphs({
  w,
  rows,
  half,
  cx,
  cy,
  look,
  hit,
  bright,
  spec,
  depth,
  painted,
  own,
  cover,
  even,
}: {
  w: number;
  rows: number;
  half: { x: number; y: number };
  cx: number;
  cy: number;
  look: SolidLook;
  hit: Uint8Array;
  bright: Float32Array;
  spec: Float32Array;
  depth: Float32Array;
  painted: Float32Array | null;
  own: (OwnColour | null)[] | null;
  /** How much of each cell the solid covers (0 to 1), if not all. */
  cover?: Float32Array;
  /** Cells drawn in even glyphs, with no dither. */
  even?: Uint8Array | null;
}): Glyph[] {
  const n = w * rows;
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
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < w; gx++) {
      const i = gy * w + gx;
      /* A cell only partly covered draws fainter. */
      const b = cover && cover[i] < 1 ? bright[i] * (0.3 + 0.7 * cover[i]) : bright[i];
      if (!hit[i] || b <= 0.003) continue;
      const c = even?.[i] ? evenGlyph(look.ramp, look.coverage, b) : pickGlyph(look.ramp, look.coverage, b, gx, gy);
      if (c === " ") continue;
      const mine = own?.[i];
      let color =
        (mine ? ([mine[0], mine[1], mine[2]] as Rgb) : null) ??
        (painted && look.paint
          ? through(look.paint, painted[i])
          : look.palette
            ? through(look.palette, 0.5 + 0.25 * ((gx - half.x) / half.x + (gy - half.y) / half.y))
            : look.green);
      if (spec[i] > 0.3) color = mix(color, look.highlight ?? HIGHLIGHT, Math.min(1, (spec[i] - 0.3) * 1.3) * 0.7);
      const lum = Math.min(1.25, 0.55 + 0.45 * b);
      glyphs.push({
        x: cx + (gx - half.x) * look.cw,
        y: cy + (gy - half.y) * look.ch,
        gx: gx - half.x,
        gy: gy - half.y,
        c,
        col: color.map((v) => Math.min(255, v * lum)) as Rgb,
      });
    }
  }
  return glyphs;
}

/* ---------- A glow of ASCII round a solid ---------- */

/** The glow: how far it reaches past the empty ring kept round the solid
    (px), how strong it is where it starts, the characters from faint to
    strong, and how fast it flickers (re-rolls a second). */
const GLOW = { reach: 66, strength: 0.6, chars: ".:-=+", flicker: 7 };

/** Draws a glow of ASCII round a solid's glyphs (from `solidGlyphs`, centred
    on cx, cy), on the same grid: every cell near the solid gets a faint
    character, fainter and sparser the further it is, flickering a little.
    The cells touching the solid stay empty, a one-glyph ring that keeps its
    outline clear. Draw it before the solid. `strength` (0 to 1) fades it,
    as the solid grows in; `seed` keeps each solid's flicker its own;
    `reach` (px) shortens or lengthens it; the colour is the brightest of
    the look's paint, else its green. */
export function drawGlow(
  context: CanvasRenderingContext2D,
  glyphs: { gx: number; gy: number }[],
  cx: number,
  cy: number,
  look: SolidLook,
  {
    strength,
    seed,
    time,
    reach = GLOW.reach,
  }: { strength: number; seed: [number, number]; time: number; reach?: number },
) {
  if (glyphs.length === 0 || strength <= 0.02) return;
  const { cw, ch } = look;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const { gx, gy } of glyphs) {
    x0 = Math.min(x0, gx);
    x1 = Math.max(x1, gx);
    y0 = Math.min(y0, gy);
    y1 = Math.max(y1, gy);
  }
  const ring = cw;
  const rx = Math.ceil((reach + ring) / cw) + 1;
  const ry = Math.ceil((reach + ring) / ch) + 1;
  x0 -= rx;
  x1 += rx;
  y0 -= ry;
  y1 += ry;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  /* Distance in px from each cell to the nearest solid cell (a two-pass
     chamfer over the grid, cells being cw wide and ch tall), and the cells
     touching it. */
  const dist = new Float32Array(w * h).fill(1e9);
  const touching = new Uint8Array(w * h);
  for (const { gx, gy } of glyphs) {
    const x = gx - x0;
    const y = gy - y0;
    dist[y * w + x] = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) touching[(y + dy) * w + (x + dx)] = 1;
  }
  const dg = Math.hypot(cw, ch);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + cw);
      if (y > 0) {
        d = Math.min(d, dist[i - w] + ch);
        if (x > 0) d = Math.min(d, dist[i - w - 1] + dg);
        if (x < w - 1) d = Math.min(d, dist[i - w + 1] + dg);
      }
      dist[i] = d;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let d = dist[i];
      if (x < w - 1) d = Math.min(d, dist[i + 1] + cw);
      if (y < h - 1) {
        d = Math.min(d, dist[i + w] + ch);
        if (x < w - 1) d = Math.min(d, dist[i + w + 1] + dg);
        if (x > 0) d = Math.min(d, dist[i + w - 1] + dg);
      }
      dist[i] = d;
    }
  const beat = Math.floor(time * GLOW.flicker);
  const [r, g, b] = look.paint?.[look.paint.length - 1] ?? look.green;
  const [si, sj] = seed;
  context.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const d = dist[i];
      if (touching[i] || d >= ring + reach) continue;
      const fall = 1 - (d - ring) / reach;
      /* Each cell its own flicker, re-rolled a few times a second. */
      const flick = lattice(si * 97 + x + x0, sj * 89 + y + y0, beat);
      const v = fall * fall * GLOW.strength * strength * (0.55 + 0.45 * flick);
      /* Sparse at the edge of the glow: a cell only lights if it beats a
         random bar, so the glow breaks up as it fades. */
      if (v < 0.04 || lattice(x + x0, y + y0, si * 7 + sj + 911) > v * 2.2) continue;
      const c = GLOW.chars[Math.min(GLOW.chars.length - 1, Math.floor(v * GLOW.chars.length * 1.6))];
      context.globalAlpha = Math.min(1, 0.25 + v * 1.2);
      context.fillText(c, cx + (x + x0) * cw, cy + (y + y0) * ch);
    }
  context.globalAlpha = 1;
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
/** The colour showing behind an element: the first ancestor with a fill
    that is actually drawn (one set to `display: contents`, like the AI
    folder's panels on a phone, draws none). For a scene that paints its
    dead cells rather than clearing them. */
export function colourBehind(element: Element, fallback = "#0d0d0d") {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "contents") continue;
    const colour = style.backgroundColor;
    if (colour && colour !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(colour)) return colour;
  }
  return fallback;
}

export function deadEdges(seed: number) {
  let columns = 0;
  let rows = 0;
  /* A cell's size: the dissolve's 6 × 9, times the scale it is laid out
     at (a scene drawn straight at its box's size passes the scale the
     Design tab's 558 × 464 drawing gets in that box, so every tab's cells
     match). */
  let cw: number = CELL.w;
  let ch: number = CELL.h;
  let chance = new Float32Array(0);
  let dead = new Uint8Array(0);
  let cells: number[] = [];
  let flickered = 0;
  let random = mulberry(seed);
  return {
    layout(width: number, height: number, scale = 1) {
      cw = CELL.w * scale;
      ch = CELL.h * scale;
      columns = Math.ceil(width / cw);
      rows = Math.ceil(height / ch);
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
        context.clearRect((k % columns) * cw, Math.floor(k / columns) * ch, cw, ch);
      }
    },
    /** For a scene drawn under the canvas rather than on it: paints the
        dead cells in `colour` (the panel's), so they look the same. */
    cover(context: CanvasRenderingContext2D, colour: string) {
      context.fillStyle = colour;
      for (const k of cells) {
        if (!dead[k]) continue;
        context.fillRect((k % columns) * cw, Math.floor(k / columns) * ch, cw, ch);
      }
    },
  };
}
