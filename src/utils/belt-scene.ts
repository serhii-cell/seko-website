/**
 * A conveyor belt that makes shapes, on a canvas: the Exploration tab's
 * picture of AI turning out one direction after another.
 *
 * Drawn in the same view as the page's other illustrations (the Problem 2
 * gear and people): looking down so a circle on the ground is squashed to
 * 0.4536 of its width, turned so the people's sides run down to the right.
 * The belt, its rollers and the ASCII shapes all go through that one view,
 * so they sit together.
 *
 * The belt is an endless slab running up to the right, in at the frame's
 * lower left and out at its upper right, with slats across its top and
 * rollers, short cylinders, poking out of its near side and turning as it
 * moves.
 *
 * 1. The frame starts empty; the belt draws in from the left.
 * 2. At the first spot a 3D ASCII shape gathers out of scattered glyphs
 *    (the cards' dissolve, played backwards): each glyph flies in from
 *    below and to the left, grey and flickering, and settles green.
 * 3. The belt moves everything one spot along, the rollers turning with it,
 *    and the next shape (a different one: cube, pyramid, sphere, cylinder,
 *    cone, torus, octahedron, then round again) gathers at the first spot.
 *    The shapes ride on out of the frame. For good.
 *
 * Everything follows from the clock, so a still frame or a new size never
 * loses its place. Around the frame's edges a few cells drop out and come
 * back, as in the Research scene.
 *
 * `beltScene(canvas)` returns `play`, `pause` and `stop`. With reduced
 * motion it draws one still frame: shapes along the belt.
 */
import { GLYPH, measureRamp, mix, rotation, toRgb, type Rgb } from "@/utils/ascii.ts";
import {
  bezier,
  clamp01,
  deadEdges,
  easeOut,
  multiply,
  SOLIDS,
  solidGlyphs,
  turnY,
  type SolidLook,
} from "@/utils/ascii-solid.ts";

/** The view: turned 48.2° and tilted so the ground squashes to 0.4536, as
    the Problem 2 drawing is. */
const VIEW = { yaw: 0.8413, tilt: Math.asin(0.4536) };
/** Sizes in shape units (a shape is about one across). The belt runs along
    x, its top at y = 0, `depth` across in z, `thick` deep, and `reach` each
    way from the middle, well past the frame. Px to a unit is a share of the
    frame's width, capped by its height. */
const UNIT = { width: 0.1, height: 0.12 };
const BELT = { reach: 40, thick: 0.7, depth: 2.2 };
/** The spots along the belt, `apart` from each other: a shape is made at
    the `first` and rides on from there. */
const SPOT = { first: -3, apart: 3 };
/** Slats across the top. */
const SLAT = { apart: 0.7 };
/** The rollers: one every `apart` along the belt, `r` of its thickness
    round, poking `out` of its near side. */
const ROLLER = { apart: 2.35, r: 0.4, out: 0.22 };
/** How far each shape's centre sits above its base, in units, and how fast
    the shapes turn about their upright. */
const HEIGHT = [0.5, 0.5, 0.56, 0.5, 0.5, 0.19, 0.66];
const SPIN = 0.45;
/** Timing, in seconds. */
const TIME = {
  /* The belt draws in, then the first shape comes. */
  draw: 0.9,
  start: 1,
  /* Each round: a shape gathers, a beat, then the belt moves one spot. */
  form: 1.5,
  hold: 0.4,
  move: 1.3,
  /* A glyph waits up to `spread` before flying in, and flies for `fly`. */
  spread: 0.55,
  fly: 0.75,
};
const ROUND = TIME.form + TIME.hold + TIME.move;
/** The faint lines: the belt, its slats and its rollers. */
const INK = { belt: 0.22, slat: 0.07, roller: 0.2 };
/** The characters a gathering glyph flickers through, and its first grey. */
const SCATTER = "@%#*+=-:.xoMWqtc$&";
const GREY: Rgb = [92, 92, 92];
const SEED = 11;

const move = bezier(0.4, 0, 0.15, 1);

/* A fixed number in [0, 1) for any three integers. */
function hash(i: number, j: number, k: number) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k + SEED, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

type Point = [number, number];

/* The convex hull of points on screen (Andrew's monotone chain). */
function hull(points: Point[]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export function beltScene(canvas: HTMLCanvasElement) {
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
  const g = GLYPH.min;
  const cw = g * GLYPH.cellW;
  const ch = g * GLYPH.cellH;
  const font = `${g}px ${glyphFont}`;
  let look: SolidLook | null = null;
  const view = rotation(VIEW.yaw, VIEW.tilt);
  const edges = deadEdges(SEED + 1);

  let width = 0;
  let height = 0;
  let dpr = 1;
  let frame = 0;
  let running = false;
  let last = 0;
  let clock = 0;
  /* Px to a unit, and where the world's origin lands on screen. */
  let unit = 60;
  let origin: Point = [0, 0];

  /* ---------- The view ---------- */

  /** A point in the world on screen: turned by the view, seen from the
      front, y down. */
  const project = (x: number, y: number, z: number): Point => [
    origin[0] + unit * (view[0] * x + view[1] * y + view[2] * z),
    origin[1] - unit * (view[3] * x + view[4] * y + view[5] * z),
  ];

  const { reach, thick, depth } = BELT;
  const near = depth / 2;
  const far = -depth / 2;

  /** How far the belt has moved, in spots. */
  const travelled = () => {
    const t = clock - TIME.start;
    if (t <= 0) return 0;
    const round = Math.floor(t / ROUND);
    const into = t - round * ROUND;
    return round + move(clamp01((into - TIME.form - TIME.hold) / TIME.move));
  };

  /* The middle of the belt's top at the frame's centre, a little low, so
     the shapes have room above it. */
  const layOut = () => {
    unit = Math.min(UNIT.width * width, UNIT.height * height);
    origin = [0, 0];
    const [x, y] = project(0, 0, 0);
    origin = [width / 2 - x, height * 0.56 - y];
  };

  /* ---------- Drawing ---------- */

  const path = (points: Point[], close = true) => {
    if (!context) return;
    context.beginPath();
    points.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    if (close) context.closePath();
  };
  const line = (a: Point, b: Point) => {
    if (!context) return;
    context.moveTo(a[0], a[1]);
    context.lineTo(b[0], b[1]);
  };

  /* A roller at x: a short cylinder across the belt, its end poking out of
     the near side, with a spoke on that end turning `angle`. */
  const drawRoller = (x: number, angle: number) => {
    if (!context) return;
    const r = thick * ROLLER.r;
    const ring = (z: number) => {
      const points: Point[] = [];
      for (let k = 0; k < 24; k++) {
        const a = (Math.PI * 2 * k) / 24;
        points.push(project(x + Math.cos(a) * r, -thick / 2 + Math.sin(a) * r, z));
      }
      return points;
    };
    const inner = ring(near);
    const end = ring(near + ROLLER.out);
    /* Its body, from the belt's side to its end, then the end itself. */
    path(hull([...inner, ...end]));
    context.fillStyle = ground;
    context.fill();
    context.stroke();
    path(end);
    context.stroke();
    /* The axle and a spoke, turning. */
    const hub: Point[] = [];
    for (let k = 0; k < 12; k++) {
      const a = (Math.PI * 2 * k) / 12;
      hub.push(project(x + Math.cos(a) * r * 0.22, -thick / 2 + Math.sin(a) * r * 0.22, near + ROLLER.out));
    }
    path(hub);
    context.stroke();
    context.beginPath();
    line(
      project(x + Math.cos(angle) * r * 0.22, -thick / 2 + Math.sin(angle) * r * 0.22, near + ROLLER.out),
      project(x + Math.cos(angle) * r * 0.85, -thick / 2 + Math.sin(angle) * r * 0.85, near + ROLLER.out),
    );
    context.stroke();
  };

  const draw = () => {
    if (!context || !look) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);
    context.lineWidth = 1;

    const spots = travelled();
    const belt = spots * SPOT.apart;
    /* What of the belt is in the frame, give or take: its x from the
       frame's left edge to its right. */
    const span = width / (unit * view[0]) / 2 + 4;

    /* The belt draws in from the left. */
    const drawn = width * easeOut(clamp01(clock / TIME.draw)) * 1.15;
    context.save();
    context.beginPath();
    context.rect(0, 0, drawn, height);
    context.clip();

    /* The belt: a long slab, its outline filled, then its far top edge,
       near top edge and near foot. */
    const corners: Point[] = [];
    for (const x of [-reach, reach])
      for (const y of [0, -thick]) for (const z of [near, far]) corners.push(project(x, y, z));
    path(hull(corners));
    context.fillStyle = ground;
    context.fill();
    context.strokeStyle = `rgba(255,255,255,${INK.belt})`;
    context.beginPath();
    line(project(-reach, 0, far), project(reach, 0, far));
    line(project(-reach, 0, near), project(reach, 0, near));
    line(project(-reach, -thick, near), project(reach, -thick, near));
    context.stroke();

    /* Slats across the top, moving with it. */
    context.strokeStyle = `rgba(255,255,255,${INK.slat})`;
    context.beginPath();
    const offset = ((belt % SLAT.apart) + SLAT.apart) % SLAT.apart;
    for (let x = Math.floor(-span / SLAT.apart) * SLAT.apart + offset; x < span; x += SLAT.apart) {
      line(project(x, 0, near), project(x, 0, far));
    }
    context.stroke();

    /* The rollers, fixed in place, turning as the belt runs over them. */
    context.strokeStyle = `rgba(255,255,255,${INK.roller})`;
    const turn = -belt / (thick * ROLLER.r);
    const first = Math.ceil(-span / ROLLER.apart) * ROLLER.apart;
    for (let x = first; x < span; x += ROLLER.apart) drawRoller(x, turn);
    context.restore();

    /* The shapes: shape n gathers at the first spot as round n begins and
       rides one spot along each round, on out of the frame. The farthest
       along (furthest back) are drawn first. */
    context.font = font;
    context.textBaseline = "top";
    const begun = clock < TIME.start ? -1 : Math.floor((clock - TIME.start) / ROUND);
    const size = unit * 1.05;
    for (let n = Math.max(0, begun - 8); n <= begun; n++) {
      const born = TIME.start + n * ROUND;
      const age = clock - born;
      const along = spots - n;
      const kind = n % SOLIDS.length;
      const [x, y] = project(SPOT.first + SPOT.apart * along, HEIGHT[kind], 0);
      if (x - size > width || y + size < 0) continue;
      const R = multiply(view, turnY(SPIN * age + n * 0.9));
      const gathering = age < TIME.spread + TIME.fly;
      for (const glyph of solidGlyphs(SOLIDS[kind], R, unit, x, y, look)) {
        if (!gathering) {
          context.fillStyle = ground;
          context.fillRect(glyph.x, glyph.y, cw, ch);
          context.fillStyle = `rgb(${glyph.col[0] | 0},${glyph.col[1] | 0},${glyph.col[2] | 0})`;
          context.fillText(glyph.c, glyph.x, glyph.y);
          continue;
        }
        /* Each cell keeps its own wait, direction and flicker, flying in
           from below and to the left. */
        const wait = hash(glyph.gx, glyph.gy, n * 3) * TIME.spread;
        const p = clamp01((age - wait) / TIME.fly);
        if (p <= 0) continue;
        const k = easeOut(p);
        const angle = Math.PI * (0.62 + 0.45 * hash(glyph.gx, glyph.gy, n * 3 + 1));
        const away = unit * (0.6 + hash(glyph.gx, glyph.gy, n * 3 + 2)) * (1 - k);
        const gx = glyph.x + Math.cos(angle) * away;
        const gy = glyph.y + Math.sin(angle) * away;
        if (p >= 1) {
          context.fillStyle = ground;
          context.fillRect(gx, gy, cw, ch);
        }
        const c =
          p < 0.8 ? SCATTER[Math.floor(hash(glyph.gx, glyph.gy, Math.floor(age / 0.06)) * SCATTER.length)] : glyph.c;
        const col = mix(GREY, glyph.col, k);
        context.globalAlpha = Math.min(1, p * 1.6);
        context.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
        context.fillText(c, gx, gy);
        context.globalAlpha = 1;
      }
    }

    /* Dead pixels round the edge: the panel shows through. */
    edges.draw(context);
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
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    look ??= { green, cw, ch, font, ...measureRamp(font, cw, ch) };
    edges.layout(width, height);
    layOut();
    return true;
  };

  const tick = (now: number) => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    clock += dt;
    edges.flicker(clock);
    draw();
  };

  /* With reduced motion, one still frame: shapes along the belt, the
     newest just made. */
  const still = () => {
    clock = TIME.start + 4 * ROUND + TIME.form + TIME.hold / 2;
    draw();
  };

  /* A new size clears the canvas, so it is drawn again at once, playing or
     not (until it plays the clock is at 0 and the frame empty, so the belt
     always draws in from nothing). */
  const resize = new ResizeObserver(() => {
    if (!size()) return;
    if (reduce.matches) still();
    else draw();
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
