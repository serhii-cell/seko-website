/**
 * Exploring a large, hidden network on a canvas, one stop at a time:
 *
 * 1. A mini ASCII cube (the loader's cube, drawn the same way, smaller)
 *    grows out of nothing in an empty frame, turning slowly.
 * 2. Barely visible dashed connections grow out of it along the network,
 *    past the frame's edges.
 * 3. The camera follows one of them a long way, leaving the cube and the
 *    other connections where they are, out of view behind it.
 * 4. A new cube grows at the next point and new connections grow from it,
 *    never back the way it came.
 *
 * Nothing disappears: every cube keeps turning and every connection stays,
 * so the map fills in as it is explored.
 *
 * The network and every choice come from a fixed seed, so each page load
 * plays the same journey, starting from the first cube.
 *
 * Around the frame's edges a few cells (the 6 × 9 px of the cards' dissolve)
 * drop out and come back, like dead pixels, more of them toward the corners.
 *
 * `networkScene(canvas)` returns `play`, `pause` and `stop`. With reduced
 * motion it draws one still frame: a cube with its connections grown.
 */
import {
  GLYPH,
  HALF,
  KEY,
  LIGHT,
  measureRamp,
  mix,
  pickGlyph,
  rotation,
  toRgb,
  type Rgb,
} from "@/utils/ascii.ts";

/** A dead pixel: the cards' dissolve cell, in CSS px. */
const CELL = { w: 6, h: 9 };
/** How many cells in from the edge a cell can go dead. */
const BAND = 4;
/** The most of the edge cells dead at once, at the corners (share). */
const DEAD = { edge: 0.1, corner: 0.32 };
/** How often some of the edge cells re-roll, and how many (share) each time. */
const FLICKER = { every: 0.12, share: 0.05 };
/** How far the camera is zoomed in: everything is drawn this much larger. */
const ZOOM = 1.5;
/** The network's spacing, as a share of the frame's longer side (before the
    zoom). */
const SPACING = 0.42;
/** Timing, in seconds, and speeds in px per second before the zoom. */
const TIME = {
  spawn: 1,
  grow: 210,
  stagger: 0.12,
  hold: 0.6,
  /* A trip takes about as long as the short ones first did (~1.8s), however
     far it goes. */
  trip: 1.9,
};
/** Connections run on this far past the frame (share of its longer side),
    and the camera travels at least this far (same) to the next stop. */
const REACH = { lines: 1.5, trip: 1.15 };
/** How strong the connections are: barely there. */
const LINE = 0.13;
/** Stops kept on the map; those further back are long out of view. */
const KEEP = 24;
/** Connections that grow from a cube. */
const FRONTS = { min: 3, max: 4 };
/** New connections keep at least this far (radians) from the way back. */
const AWAY = (80 * Math.PI) / 180;
/** The mini cube: its size as a share of the frame's shorter side, and how
    fast it turns about each axis (radians per second). */
const CUBE = { size: 0.095, spin: [0.55, 0.9, 0.35] };
const SEED = 7;

type Point = { x: number; y: number };
type Node = Point & { key: string; i: number; j: number };
/* A connection growing out of a cube: the points it passes, in order. */
type Front = { path: Node[]; length: number; start: number; edge: number };
/* A cube on the journey: where, when it lit, and its connections. */
type Stop = { node: Node; at: number; fronts: Front[] };
type Glyph = { x: number; y: number; c: string; col: Rgb };

/* Small deterministic random numbers. */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* A fixed number in [0, 1) for any pair of integers. */
function hash(i: number, j: number, salt = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt + SEED, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/* ---------- The mini cube, drawn as the loader and hero draw theirs ----------
   The same camera, box, lights, edge rule and glyph ramp (see
   PageTransition.astro), on a small grid of its own. */

const CAM = 9;
const HIGHLIGHT: Rgb = [255, 255, 250];

const multiply = (a: number[], b: number[]) => {
  const out: number[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return out;
};
const turnX = (a: number) => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const turnY = (a: number) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const turnZ = (a: number) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];

function sdBox(px: number, py: number, pz: number) {
  const qx = Math.abs(px) - 0.5;
  const qy = Math.abs(py) - 0.5;
  const qz = Math.abs(pz) - 0.5;
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  const az = Math.max(qz, 0);
  return Math.sqrt(ax * ax + ay * ay + az * az) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - 0.02;
}

type Look = { green: Rgb; ramp: string[]; coverage: number[]; cw: number; ch: number; font: string };

/** The glyphs of a unit cube turned by `R`, `scale` px to a unit, centred on
    (cx, cy), on a grid of the glyph cells around it. */
function cubeGlyphs(R: number[], scale: number, cx: number, cy: number, look: Look): Glyph[] {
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
    sdBox(R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z);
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
  /* The silhouette and the cube's own edges read brighter. */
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
        c,
        col: color.map((v) => Math.min(255, v * lum)) as Rgb,
      });
    }
  }
  return glyphs;
}

export function networkScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(document.documentElement);
  const accentHex = style.getPropertyValue("--brand-500").trim() || "#7bd52d";
  const hero = document.querySelector<HTMLElement>(".ascii-stage_wrap");
  const heroStyle = hero ? getComputedStyle(hero) : null;
  const glyphFont =
    heroStyle?.getPropertyValue("--_glyph-font").trim() ||
    style.getPropertyValue("--mono-family").trim() ||
    "monospace";
  const green = toRgb(heroStyle?.getPropertyValue("--_accent").trim() || accentHex);
  const ground = "#181818";
  /* The smallest glyphs the hero uses, for a cube this size. */
  const g = GLYPH.min;
  const cw = g * GLYPH.cellW;
  const ch = g * GLYPH.cellH;
  const font = `${g}px ${glyphFont}`;
  let look: Look | null = null;
  const base = rotation(0.66, 0.44);

  let width = 0;
  let height = 0;
  /* The frame in the network's own units, before the zoom. */
  let viewW = 0;
  let viewH = 0;
  let dpr = 1;
  let spacing = 200;
  let frame = 0;
  let running = false;
  let last = 0;
  let clock = 0;
  let random = mulberry(SEED);

  /* ---------- The network: a jittered hex grid, endless, never drawn whole ---------- */

  const nodes = new Map<string, Node>();
  const nodeAt = (i: number, j: number): Node => {
    const key = `${i},${j}`;
    let node = nodes.get(key);
    if (!node) {
      const row = spacing * 0.866;
      node = {
        key,
        i,
        j,
        x: (i + (j & 1 ? 0.5 : 0)) * spacing + (hash(i, j, 1) - 0.5) * spacing * 0.56,
        y: j * row + (hash(i, j, 2) - 0.5) * row * 0.56,
      };
      nodes.set(key, node);
    }
    return node;
  };
  /* Its six hex neighbours, less the odd missing link. */
  const neighbours = (node: Node) => {
    const { i, j } = node;
    const odd = j & 1;
    const around = [
      [i - 1, j],
      [i + 1, j],
      [i - 1 + odd, j - 1],
      [i + odd, j - 1],
      [i - 1 + odd, j + 1],
      [i + odd, j + 1],
    ];
    return around
      .map(([a, b]) => nodeAt(a, b))
      .filter((other) => {
        const [p, q] = [node.key, other.key].sort();
        const [pi, pj] = p.split(",").map(Number);
        const [qi, qj] = q.split(",").map(Number);
        return hash(pi * 31 + qi, pj * 17 + qj, 3) > 0.16;
      });
  };
  const heading = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
  /* Each stretch of the network is drawn once at most: a connection that
     meets one already drawn stops there and joins it, so no two dashed
     lines ever run over each other. */
  const used = new Set<string>();
  /* The points lines pass through, where a new one can join. */
  const usedNode = new Set<string>();
  const link = (a: Node, b: Node) => (a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`);

  /* ---------- The journey ---------- */

  const camera: Point = { x: 0, y: 0 };
  let stops: Stop[] = [];
  let trip: { path: Node[]; length: number; start: number; duration: number } | null = null;

  const inFrame = (point: Point, from: Point, margin = 0) =>
    Math.abs(point.x - from.x) < viewW / 2 + margin && Math.abs(point.y - from.y) < viewH / 2 + margin;

  const lengthOf = (path: Point[]) =>
    path.reduce((sum, p, k) => (k ? sum + Math.hypot(p.x - path[k - 1].x, p.y - path[k - 1].y) : 0), 0);

  const along = (path: Point[], distance: number): Point => {
    let left = distance;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1];
      const b = path[k];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (left <= d) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
      left -= d;
    }
    return path[path.length - 1];
  };

  /* From a cube, a few connections set off in different directions, none
     back the way the camera came, and run on through the network, each
     keeping roughly to its heading, until they are out of the frame. */
  const grow = (node: Node, cameFrom: Node | null, at: number): Front[] => {
    const back = cameFrom ? heading(node, cameFrom) : null;
    let options = neighbours(node).filter((n) => n !== cameFrom && !used.has(link(node, n)));
    /* Hemmed in by lines already drawn (rare): set off along one anyway,
       rather than stall. */
    if (options.length === 0) options = neighbours(node).filter((n) => n !== cameFrom);
    if (back !== null) {
      const away = options.filter((n) => turn(heading(node, n), back) > AWAY);
      if (away.length >= 2) options = away;
    }
    for (let k = options.length - 1; k > 0; k--) {
      const r = Math.floor(random() * (k + 1));
      [options[k], options[r]] = [options[r], options[k]];
    }
    const count = Math.min(options.length, FRONTS.min + Math.floor(random() * (FRONTS.max - FRONTS.min + 1)));
    return options.slice(0, count).map((first, index) => {
      const path = [node, first];
      const way = heading(node, first);
      const far = Math.max(viewW, viewH) * REACH.lines;
      while (Math.hypot(path[path.length - 1].x - node.x, path[path.length - 1].y - node.y) < far && path.length < 14) {
        const here = path[path.length - 1];
        const before = path[path.length - 2];
        let best: Node | null = null;
        let bestTurn = Math.PI / 2.2;
        for (const next of neighbours(here)) {
          if (next === before || path.includes(next) || used.has(link(here, next))) continue;
          const t = turn(heading(here, next), way);
          if (t < bestTurn) {
            bestTurn = t;
            best = next;
          }
        }
        if (!best) break;
        path.push(best);
        /* It has met a line already drawn: it joins it there. */
        if (usedNode.has(best.key)) break;
      }
      for (let k = 1; k < path.length; k++) {
        used.add(link(path[k - 1], path[k]));
        usedNode.add(path[k].key);
      }
      usedNode.add(node.key);
      /* How far along it leaves the frame. */
      let edge = 0;
      for (let k = 1; k < path.length; k++) {
        edge += Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y);
        if (!inFrame(path[k], node)) break;
      }
      return { path, length: lengthOf(path), edge, start: at + TIME.spawn * 0.7 + index * TIME.stagger };
    });
  };

  const light = (node: Node, cameFrom: Node | null, at: number) => {
    const stop: Stop = { node, at, fronts: grow(node, cameFrom, at) };
    stops.push(stop);
    if (stops.length > KEEP) stops = stops.slice(-KEEP);
    /* Once every connection has reached the frame's edge and a beat has
       passed, the camera sets off along one of them, a long way, the
       connection still growing ahead of it. */
    const grown = Math.max(...stop.fronts.map((f) => f.start + f.edge / TIME.grow));
    const reachOf = (f: Front) =>
      Math.max(...f.path.map((p) => Math.hypot(p.x - node.x, p.y - node.y)));
    const far = stop.fronts.filter((f) => reachOf(f) >= Math.max(viewW, viewH) * REACH.trip);
    const pool = far.length > 0 ? far : [...stop.fronts].sort((a, b) => reachOf(b) - reachOf(a)).slice(0, 1);
    const pick = pool[Math.floor(random() * pool.length)];
    let end = 1;
    const min = Math.max(viewW, viewH) * REACH.trip;
    while (end < pick.path.length - 1 && Math.hypot(pick.path[end].x - node.x, pick.path[end].y - node.y) < min) end++;
    const path = pick.path.slice(0, end + 1);
    const length = lengthOf(path);
    trip = { path, length, start: grown + TIME.hold, duration: TIME.trip };
  };

  const begin = () => {
    nodes.clear();
    random = mulberry(SEED);
    stops = [];
    used.clear();
    usedNode.clear();
    clock = 0;
    const first = nodeAt(0, 0);
    camera.x = first.x;
    camera.y = first.y;
    light(first, null, 0.3);
  };

  const step = () => {
    if (!trip) return;
    const t = (clock - trip.start) / trip.duration;
    if (t <= 0) return;
    const where = along(trip.path, trip.length * ease(Math.min(1, t)));
    camera.x = where.x;
    camera.y = where.y;
    if (t >= 1) {
      const path = trip.path;
      trip = null;
      light(path[path.length - 1], path[path.length - 2], clock);
    }
  };

  /* ---------- Dead pixels ---------- */

  let columns = 0;
  let rows = 0;
  let chance: Float32Array = new Float32Array(0);
  let dead: Uint8Array = new Uint8Array(0);
  let edgeCells: number[] = [];
  let flickered = 0;
  let deadRandom = mulberry(SEED + 1);

  const layOutCells = () => {
    columns = Math.ceil(width / CELL.w);
    rows = Math.ceil(height / CELL.h);
    chance = new Float32Array(columns * rows);
    dead = new Uint8Array(columns * rows);
    edgeCells = [];
    deadRandom = mulberry(SEED + 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const dx = Math.min(c, columns - 1 - c);
        const dy = Math.min(r, rows - 1 - r);
        const near = Math.min(dx, dy);
        if (near >= BAND) continue;
        const edge = (1 - near / BAND) ** 2;
        const corner = Math.max(0, 1 - dx / (BAND * 2.5)) * Math.max(0, 1 - dy / (BAND * 2.5));
        const k = r * columns + c;
        chance[k] = Math.min(0.9, edge * DEAD.edge + corner * DEAD.corner);
        dead[k] = deadRandom() < chance[k] ? 1 : 0;
        edgeCells.push(k);
      }
    }
  };

  const flicker = () => {
    if (clock - flickered < FLICKER.every) return;
    flickered = clock;
    const count = Math.max(1, Math.round(edgeCells.length * FLICKER.share));
    for (let n = 0; n < count; n++) {
      const k = edgeCells[Math.floor(deadRandom() * edgeCells.length)];
      dead[k] = deadRandom() < chance[k] ? 1 : 0;
    }
  };

  /* ---------- Drawing ---------- */

  const draw = () => {
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);
    /* World to screen: the zoom, centred on the camera. */
    const toScreen = (p: Point) => ({
      x: (p.x - camera.x) * ZOOM + width / 2,
      y: (p.y - camera.y) * ZOOM + height / 2,
    });

    /* Every connection found so far, dashed and barely there. */
    context.lineWidth = 1.5;
    context.setLineDash([6, 6]);
    context.strokeStyle = `rgba(255,255,255,${LINE})`;
    const pad = Math.max(width, height);
    for (const stop of stops) {
      for (const front of stop.fronts) {
        const reach = Math.min(front.length, Math.max(0, (clock - front.start) * TIME.grow));
        if (reach <= 0) continue;
        context.beginPath();
        const first = toScreen(front.path[0]);
        context.moveTo(first.x, first.y);
        let walked = 0;
        let seen = Math.abs(first.x - width / 2) < pad && Math.abs(first.y - height / 2) < pad;
        for (let k = 1; k < front.path.length; k++) {
          const d = Math.hypot(front.path[k].x - front.path[k - 1].x, front.path[k].y - front.path[k - 1].y);
          const p = toScreen(walked + d <= reach ? front.path[k] : along(front.path, reach));
          context.lineTo(p.x, p.y);
          seen ||= Math.abs(p.x - width / 2) < pad && Math.abs(p.y - height / 2) < pad;
          walked += d;
          if (walked >= reach) break;
        }
        if (seen) context.stroke();
      }
    }
    context.setLineDash([]);

    /* The cubes: growing out of nothing and turning, for good. A soft glow
       behind; the lines run behind the cube itself. */
    if (look) {
      context.font = font;
      context.textBaseline = "top";
      const size = Math.min(width, height) * CUBE.size;
      for (const stop of stops) {
        const k = easeOut(clamp01((clock - stop.at) / TIME.spawn));
        if (k <= 0.02) continue;
        const at = toScreen(stop.node);
        if (Math.abs(at.x - width / 2) > width / 2 + size * 2 || Math.abs(at.y - height / 2) > height / 2 + size * 2) continue;
        const glow = size * 2.2 * k;
        const gradient = context.createRadialGradient(at.x, at.y, 0, at.x, at.y, glow);
        gradient.addColorStop(0, accentHex);
        gradient.addColorStop(1, "transparent");
        context.globalAlpha = 0.28 * k;
        context.fillStyle = gradient;
        context.fillRect(at.x - glow, at.y - glow, glow * 2, glow * 2);
        context.globalAlpha = 1;
        const t = clock - stop.at;
        const R = multiply(
          base,
          multiply(turnX(CUBE.spin[0] * t), multiply(turnY(CUBE.spin[1] * t), turnZ(CUBE.spin[2] * t))),
        );
        for (const glyph of cubeGlyphs(R, size * k, at.x, at.y, look)) {
          context.fillStyle = ground;
          context.fillRect(glyph.x, glyph.y, cw, ch);
          context.fillStyle = `rgb(${glyph.col[0] | 0},${glyph.col[1] | 0},${glyph.col[2] | 0})`;
          context.fillText(glyph.c, glyph.x, glyph.y);
        }
      }
    }

    /* Dead pixels round the edge: the panel shows through. */
    for (const k of edgeCells) {
      if (!dead[k]) continue;
      context.clearRect((k % columns) * CELL.w, Math.floor(k / columns) * CELL.h, CELL.w, CELL.h);
    }
  };

  /* ---------- Running ---------- */

  const size = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === width && h === height && nextDpr === dpr) return true;
    width = w;
    height = h;
    viewW = w / ZOOM;
    viewH = h / ZOOM;
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    spacing = Math.max(w, h) * SPACING;
    look ??= { green, cw, ch, font, ...measureRamp(font, cw, ch) };
    layOutCells();
    /* The network is laid out from the frame's size: start over. */
    begin();
    return true;
  };

  const tick = (now: number) => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    clock += dt;
    step();
    flicker();
    draw();
  };

  /* With reduced motion, one still frame: a cube, its connections grown. */
  const still = () => {
    clock = trip ? trip.start - 0.01 : 3;
    draw();
  };

  /* A new size starts the journey over; until it plays, the frame is empty,
     so the first cube always grows out of nothing. */
  const resize = new ResizeObserver(() => {
    if (!size()) return;
    if (reduce.matches) still();
    else if (!running) draw();
  });
  resize.observe(canvas);

  return {
    /** Starts, or carries on from where it paused. */
    play() {
      if (running || !context) return;
      if (!width && !size()) return;
      if (reduce.matches) {
        still();
        return;
      }
      running = true;
      last = 0;
      frame = requestAnimationFrame(tick);
    },
    pause() {
      running = false;
      cancelAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
      resize.disconnect();
    },
  };
}
