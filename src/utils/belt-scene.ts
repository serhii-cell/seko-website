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
 * The belt is an endless loop running up to the right, in at the frame's
 * lower left and out at its upper right: a top run with slats across it, a
 * bottom run, and between them long rollers spanning its whole width, edge
 * to edge, turning as it moves; the top run covers them, so they show
 * through its open side.
 *
 * 1. The frame starts empty; the belt draws in from the left.
 * 2. In the middle of the frame a 3D ASCII shape gathers out of scattered
 *    glyphs (the cards' dissolve, played backwards): each glyph flies in
 *    from below and to the left, grey and flickering, and settles green.
 * 3. The belt moves everything one spot along, the rollers turning with it,
 *    carrying the shape up and out to the right, and the next shape (a
 *    different one: cube, sphere, pyramid, cross, diamond, pill, then round
 *    again) gathers in the middle. Each turns about its upright as it rides;
 *    under its glyphs, a Quake-style liquid runs sideways across it, its
 *    outline a window onto it. For good.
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
  paintAt,
  sceneColours,
  sceneGround,
  type SolidLook,
} from "@/utils/ascii-solid.ts";

/** The view: turned 48.2° and tilted so the ground squashes to 0.4536, as
    the Problem 2 drawing is. */
const VIEW = { yaw: 0.8413, tilt: Math.asin(0.4536) };
/** Sizes in shape units (a shape is about one across). The belt runs along
    x, its top run at y = 0 and its bottom run `thick` below, `depth` across
    in z, each run a `band` thick, and `reach` each way from the middle, well
    past the frame. Px to a unit is a share of the frame's width, capped by
    its height. */
const UNIT = { width: 0.1, height: 0.12 };
const BELT = { reach: 40, thick: 0.8, depth: 2.8, band: 0.08 };
/** The spots along the belt, `apart` from each other: a shape is made at
    the `first`, the middle of the frame, and rides on from there, up and
    out to the right. */
const SPOT = { first: 0, apart: 4.2 };
/** Slats across the top. */
const SLAT = { apart: 0.7 };
/** The rollers: one every `apart` along the belt, between its runs, as
    long as it is wide. */
const ROLLER = { apart: 2.35 };
/** How big the shapes are, in units (a solid is about one across at 1). */
const SIZE = 1.4;
/** How fast the shapes turn about their upright, radians a second. */
const SPIN = 0.5;
/** Timing, in seconds. */
const TIME = {
  /* The belt draws in, and the first shape comes while it finishes (half
     a second sooner since 2026-12-06, on the user's ask). */
  draw: 0.9,
  start: 0.5,
  /* Each round: a shape gathers, a beat, then the belt moves one spot. */
  form: 1.5,
  hold: 0.4,
  move: 1.3,
  /* A glyph waits up to `spread` before flying in, and flies for `fly`. */
  spread: 0.55,
  fly: 0.75,
};
const ROUND = TIME.form + TIME.hold + TIME.move;
/** Every line of the belt, its slats and its rollers: dashed 3 on, 3 off,
    as the site's dashed rules and the Research boxes are, in one grey (the
    boxes' 22% white over the ground, mixed down to a solid colour, so lines
    that cross or overlap don't come out lighter). */
const DASH = [3, 3];
const INK = 0.22;
/** The characters a gathering glyph flickers through, and its first grey. */
const SCATTER = "@%#*+=-:.xoMWqtc$&";
const GREY: Rgb = [92, 92, 92];
const SEED = 11;

const move = bezier(0.4, 0, 0.15, 1);

/* How high each shape's centre sits, so its lowest point rests on the
   belt: the lowest of its points inside, sampled on a grid, worked out the
   first time each shape is needed. */
const rests: number[] = [];
const rest = (kind: number) => {
  if (rests[kind] !== undefined) return rests[kind];
  const solid = SOLIDS[kind];
  let lowest = 0;
  for (let i = -30; i <= 30; i++)
    for (let j = -30; j <= 30; j++)
      for (let k = -30; k <= 30; k += 3) {
        const x = i / 34;
        const y = j / 34;
        const z = k / 34;
        if (solid(x, y, z) < 0) lowest = Math.min(lowest, y);
      }
  return (rests[kind] = -lowest);
};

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
  const ground = sceneGround(canvas);
  const ink = (() => {
    const [r, g, b] = toRgb(ground);
    const up = (v: number) => Math.round(v + (255 - v) * INK);
    return `rgb(${up(r)},${up(g)},${up(b)})`;
  })();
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

  const { reach, thick, depth, band } = BELT;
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

  /* A roller at x: a cylinder between the belt's runs, from its far edge to
     its near one, its near end showing a spoke turning `angle`. Its body is
     filled so the bottom run hides behind it; the top run, drawn after,
     covers what is under it. */
  const drawRoller = (x: number, angle: number) => {
    if (!context) return;
    const r = thick / 2 - band;
    const y = -thick / 2;
    const ring = (z: number, radius = r) => {
      const points: Point[] = [];
      for (let k = 0; k < 24; k++) {
        const a = (Math.PI * 2 * k) / 24;
        points.push(project(x + Math.cos(a) * radius, y + Math.sin(a) * radius, z));
      }
      return points;
    };
    const end = ring(near);
    const body = hull([...ring(far), ...end]);
    path(body);
    context.fillStyle = ground;
    context.fill();
    /* The body's outline, but not where it runs along the near end: that
       end is drawn on its own below, with turning dashes, and two dash
       patterns over the same arc came out as a doubled line. */
    const onEnd = new Set(end);
    const skip = (k: number) => onEnd.has(body[k]) && onEnd.has(body[(k + 1) % body.length]);
    const from = body.findIndex((_, k) => skip((k + body.length - 1) % body.length) && !skip(k));
    context.beginPath();
    for (let step = 0, pen = false; step < body.length; step++) {
      const k = (Math.max(0, from) + step) % body.length;
      const [px, py] = body[k];
      const [qx, qy] = body[(k + 1) % body.length];
      if (skip(k)) {
        pen = false;
        continue;
      }
      if (!pen) context.moveTo(px, py);
      context.lineTo(qx, qy);
      pen = true;
    }
    context.stroke();
    /* Its end's dashes turn with it: moved along the ring by the arc the
       roller has turned through, measured on screen. */
    const around = (points: Point[]) =>
      points.reduce((sum, [px, py], k) => {
        const [qx, qy] = points[(k + 1) % points.length];
        return sum + Math.hypot(qx - px, qy - py);
      }, 0);
    context.lineDashOffset = (-angle * around(end)) / (Math.PI * 2);
    path(end);
    context.stroke();
    /* The axle and a spoke, turning. */
    const axle = ring(near, r * 0.22);
    context.lineDashOffset = (-angle * around(axle)) / (Math.PI * 2);
    path(axle);
    context.stroke();
    context.lineDashOffset = 0;
    context.beginPath();
    line(
      project(x + Math.cos(angle) * r * 0.22, y + Math.sin(angle) * r * 0.22, near),
      project(x + Math.cos(angle) * r * 0.85, y + Math.sin(angle) * r * 0.85, near),
    );
    context.stroke();
  };

  const draw = () => {
    if (!context || !look) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);
    context.lineWidth = 1;
    context.setLineDash(DASH);
    context.strokeStyle = ink;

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

    /* Back to front: the bottom run's near edge (one line, as the top
       run's), the rollers over it, then the top run over them. */
    /* The runs' dashes travel with the belt: the top run's forward, the
       bottom run's back, by how far it has moved on screen. */
    const [ax, ay] = project(0, 0, near);
    const [bx, by] = project(1, 0, near);
    const moved = belt * Math.hypot(bx - ax, by - ay);
    context.lineDashOffset = moved;
    context.beginPath();
    line(project(-reach, -thick, near), project(reach, -thick, near));
    context.stroke();
    context.lineDashOffset = 0;

    /* The rollers, fixed in place, turning as the belt runs over them. */
    const turn = -belt / (thick / 2 - band);
    const first = Math.ceil(-span / ROLLER.apart) * ROLLER.apart;
    for (let x = first; x < span; x += ROLLER.apart) drawRoller(x, turn);

    /* The top run, filled, so it covers the rollers under it, with a
       single line along its near edge, so it reads as one thin belt. */
    const top: Point[] = [];
    for (const x of [-reach, reach]) for (const y of [0, -band]) for (const z of [near, far]) top.push(project(x, y, z));
    path(hull(top));
    context.fillStyle = ground;
    context.fill();
    context.lineDashOffset = -moved;
    context.beginPath();
    line(project(-reach, 0, far), project(reach, 0, far));
    line(project(-reach, 0, near), project(reach, 0, near));
    context.stroke();
    context.lineDashOffset = 0;

    /* Slats across the top, moving with it. */
    context.beginPath();
    const offset = ((belt % SLAT.apart) + SLAT.apart) % SLAT.apart;
    for (let x = Math.floor(-span / SLAT.apart) * SLAT.apart + offset; x < span; x += SLAT.apart) {
      line(project(x, 0, near), project(x, 0, far));
    }
    context.stroke();
    context.restore();
    context.setLineDash([]);

    /* The shapes: shape n gathers at the first spot as round n begins and
       rides one spot along each round, on out of the frame. The farthest
       along (furthest back) are drawn first. */
    context.font = font;
    context.textBaseline = "top";
    const begun = clock < TIME.start ? -1 : Math.floor((clock - TIME.start) / ROUND);
    const size = unit * 1.05 * SIZE;
    for (let n = Math.max(0, begun - 8); n <= begun; n++) {
      const born = TIME.start + n * ROUND;
      const age = clock - born;
      const along = spots - n;
      const kind = n % SOLIDS.length;
      const [x, y] = project(SPOT.first + SPOT.apart * along, rest(kind) * SIZE, 0);
      if (x - size > width || y + size < 0) continue;
      const R = multiply(view, turnY(SPIN * age + n * 0.9));
      /* Its own liquid, running on its own clock. */
      const paint = paintAt(clock + n * 7.3);
      const gathering = age < TIME.spread + TIME.fly;
      const glyphs = solidGlyphs(SOLIDS[kind], R, unit * SIZE, x, y, look, paint);
      for (const glyph of glyphs) {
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
    look ??= { green, cw, ch, font, ...measureRamp(font, cw, ch), ...sceneColours(canvas) };
    /* Edge cells at the size the Design tab's drawing (558 × 464, fitted
       to its box) gives them, so every tab's match. */
    edges.layout(width, height, Math.min(width / 558, height / 464));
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
