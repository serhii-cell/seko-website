/**
 * A walk through a fixed net, on a canvas. The net is a set of points far
 * apart, each marked by an empty square box, joined by faint dotted paths,
 * three or four from each point.
 *
 * 1. The frame starts empty; the first box appears, then a spinning ASCII
 *    cube (the loader's cube, drawn the same way, smaller) inside it.
 * 2. The paths from that first box grow out past the frame's edges: the only
 *    time anything grows. From then on the net simply exists.
 * 3. The camera follows one path to the next box, already there, empty, and
 *    a cube appears in it, like a checkpoint. Then it picks another path, and
 *    so on, for good. Points are spaced so that mid-way between two, the
 *    path being followed is the only line in view.
 *
 * The net and every choice come from a fixed seed, so each page load plays
 * the same walk, starting from the empty frame.
 *
 * Around the frame's edges a few cells (the 6 × 9 px of the cards' dissolve)
 * drop out and come back, like dead pixels, more of them toward the corners.
 *
 * `networkScene(canvas)` returns `play`, `pause` and `stop`. With reduced
 * motion it draws one still frame: the first box with its cube and paths.
 */
import { GLYPH, measureRamp, rotation, toRgb } from "@/utils/ascii.ts";
import {
  bezier,
  mulberry,
  clamp01,
  deadEdges,
  drawGlow,
  easeOut,
  multiply,
  paintAt,
  sdBox,
  solidGlyphs,
  turnX,
  turnY,
  turnZ,
  sceneColours,
  sceneGround,
  type SolidLook,
} from "@/utils/ascii-solid.ts";

/** The net's spacing, as a multiple of the frame's width plus height: far
    enough apart that mid-way between two points only one path is in view. */
const SPACING = 1.35;
/** How far each point is nudged off its grid place (share of the spacing). */
const JITTER = 0.2;
/** Share of the grid's links that may be left out. A link only goes if it
    is the one picked at both its ends, so a point loses at most one and
    always keeps three or four paths. */
const GAPS = 0.35;
/** The box at each point: its side as a share of the frame's shorter side.
    The cube (its size a multiple of the box's side) grows over it and, at
    full size, covers it completely. */
const BOX = 0.0775;
const CUBE = { size: 1.65, spin: [0.55, 0.9, 0.35] };
/** Timing, in seconds; the paths grow at `grow` px per second. */
const TIME = {
  /* The first box fades in, and its cube comes (half a second sooner
     since 2026-12-06, on the user's ask). */
  box: 0.05,
  boxIn: 0.35,
  cube: 0.4,
  cubeIn: 0.8,
  pathsAfter: 0.4,
  grow: 520,
  stagger: 0.1,
  hold: 0.5,
  /* A trip takes at least this long, more for a long one. */
  trip: 1.9,
  /* After arriving, the cube comes, then a beat before setting off again. */
  arrive: 0.15,
  rest: 0.6,
};
/** The paths: dotted, barely there. */
const LINE = { alpha: 0.2, dash: [2, 4] };
/** The boxes' dashes. */
const BOX_DASH = [3, 3];
const SEED = 7;
/** A grid point's four neighbours. */
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
/** How many empty points ahead the walk checks it can still reach before
    taking a path, so it never walks into a dead end. */
const LOOK_AHEAD = 600;

type Point = { x: number; y: number };
type Node = Point & { key: string; i: number; j: number };
/* A point the walk has stopped at, and when its cube appears. */
type Stop = { node: Node; cube: number };

/* A fixed number in [0, 1) for any pair of integers. */
function hash(i: number, j: number, salt = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt + SEED, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* The trips: a quick, clean start and a long, soft landing. */
const ease = bezier(0.4, 0, 0.15, 1);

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
  const ground = sceneGround(canvas);
  /* The smallest glyphs the hero uses, for a cube this size. */
  const g = GLYPH.min;
  const cw = g * GLYPH.cellW;
  const ch = g * GLYPH.cellH;
  const font = `${g}px ${glyphFont}`;
  let look: SolidLook | null = null;
  const base = rotation(0.66, 0.44);

  let width = 0;
  let height = 0;
  let dpr = 1;
  let spacing = 1000;
  let side = 60;
  let frame = 0;
  let running = false;
  let last = 0;
  let clock = 0;
  let random = mulberry(SEED);

  /* ---------- The net: a jittered square grid, endless ---------- */

  const nodes = new Map<string, Node>();
  const nodeAt = (i: number, j: number): Node => {
    const key = `${i},${j}`;
    let node = nodes.get(key);
    if (!node) {
      node = {
        key,
        i,
        j,
        x: (i + (hash(i, j, 1) - 0.5) * 2 * JITTER) * spacing,
        y: (j + (hash(i, j, 2) - 0.5) * 2 * JITTER) * spacing,
      };
      nodes.set(key, node);
    }
    return node;
  };
  /* A fixed number for the link between two grid places, the same
     whichever end it is asked from. */
  const linkHash = (ai: number, aj: number, bi: number, bj: number, salt: number) =>
    ai < bi || (ai === bi && aj < bj) ? hash(ai * 31 + bi, aj * 17 + bj, salt) : hash(bi * 31 + ai, bj * 17 + aj, salt);
  /* Whether a link may be left out, and how keen it is to go. */
  const loose = (ai: number, aj: number, bi: number, bj: number) => linkHash(ai, aj, bi, bj, 3) < GAPS;
  const keen = (ai: number, aj: number, bi: number, bj: number) => linkHash(ai, aj, bi, bj, 4);
  /* Whether the grid link between two neighbours is in the net. A loose
     link goes only if no other loose link at either end is keener, so no
     point loses two: every point keeps three or four paths. */
  const linked = (a: Node, b: Node) => {
    if (!loose(a.i, a.j, b.i, b.j)) return true;
    const mine = keen(a.i, a.j, b.i, b.j);
    for (const [end, other] of [
      [a, b],
      [b, a],
    ]) {
      for (const [di, dj] of STEPS) {
        const i = end.i + di;
        const j = end.j + dj;
        if (i === other.i && j === other.j) continue;
        if (loose(end.i, end.j, i, j) && keen(end.i, end.j, i, j) > mine) return true;
      }
    }
    return false;
  };
  /* Its paths: to its four grid neighbours, less the odd gap. */
  const paths = (node: Node) =>
    STEPS.map(([di, dj]) => nodeAt(node.i + di, node.j + dj))
      .filter((other) => linked(node, other));

  /* ---------- The walk ---------- */

  const camera: Point = { x: 0, y: 0 };
  let first: Node | null = null;
  /* Every box the walk has reached, for good, by its point's key, and
     when its cube appears. */
  let stops = new Map<string, Stop>();
  /* When the first box's paths start and finish growing. */
  let growFrom = 0;
  let growUntil = 0;
  /* A trip runs along `route`, a path at a time; nearly always a single
     path, from one box to the next. */
  let trip: { route: Node[]; lengths: number[]; total: number; start: number; duration: number } | null = null;

  /* How many empty points can be reached from `start` without crossing a
     box the walk has filled, counting up to `LOOK_AHEAD`. */
  const room = (start: Node, from: Node) => {
    const seen = new Set([from.key, start.key]);
    const queue = [start];
    for (let n = 0; n < queue.length && seen.size - 1 < LOOK_AHEAD; n++) {
      for (const next of paths(queue[n])) {
        if (seen.has(next.key) || stops.has(next.key)) continue;
        seen.add(next.key);
        queue.push(next);
      }
    }
    return seen.size - 1;
  };

  /* The shortest way along the net to the nearest empty point, through
     filled boxes, for the rare walk that has boxed itself in. */
  const wayOut = (node: Node) => {
    const back = new Map<string, Node | null>([[node.key, null]]);
    const queue = [node];
    for (let n = 0; n < queue.length && n < 5000; n++) {
      const here = queue[n];
      if (here !== node && !stops.has(here.key)) {
        const route = [here];
        for (let at = back.get(here.key); at; at = back.get(at.key)) route.unshift(at);
        return route;
      }
      for (const next of paths(here)) {
        if (back.has(next.key)) continue;
        back.set(next.key, here);
        queue.push(next);
      }
    }
    return null;
  };

  /* The next trip from a point: always to an empty one, where a new cube
     grows. Of its empty neighbours, one picked at random from those with
     the most room beyond them, so the walk never heads into a pocket it
     cannot get out of. */
  const plan = (node: Node, at: number) => {
    const empty = paths(node)
      .filter((next) => !stops.has(next.key))
      .map((next) => ({ next, room: room(next, node) }));
    let route: Node[] | null = null;
    if (empty.length) {
      const most = Math.max(...empty.map((option) => Math.min(option.room, LOOK_AHEAD)));
      const best = empty.filter((option) => Math.min(option.room, LOOK_AHEAD) === most);
      route = [node, best[Math.floor(random() * best.length)].next];
    } else {
      route = wayOut(node);
    }
    if (!route) return;
    const lengths = route.slice(1).map((to, n) => Math.hypot(to.x - route[n].x, to.y - route[n].y));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    trip = { route, lengths, total, start: at, duration: Math.max(TIME.trip, total / 820) };
  };

  const begin = () => {
    nodes.clear();
    random = mulberry(SEED);
    clock = 0;
    first = nodeAt(0, 0);
    camera.x = first.x;
    camera.y = first.y;
    stops = new Map([[first.key, { node: first, cube: TIME.cube }]]);
    /* The first box's paths grow until they are well past the frame. */
    growFrom = TIME.cube + TIME.cubeIn + TIME.pathsAfter - TIME.cubeIn * 0.5;
    const out = Math.hypot(width, height) / 2 + side;
    const count = paths(first).length;
    growUntil = growFrom + (count - 1) * TIME.stagger + out / TIME.grow;
    plan(first, growUntil + TIME.hold);
  };

  const step = () => {
    if (!trip) return;
    const t = (clock - trip.start) / trip.duration;
    if (t <= 0) return;
    /* How far along the route, then which path that falls on. */
    let along = ease(Math.min(1, t)) * trip.total;
    let n = 0;
    while (n < trip.lengths.length - 1 && along > trip.lengths[n]) along -= trip.lengths[n++];
    const a = trip.route[n];
    const b = trip.route[n + 1];
    const k = trip.lengths[n] ? Math.min(1, along / trip.lengths[n]) : 1;
    camera.x = a.x + (b.x - a.x) * k;
    camera.y = a.y + (b.y - a.y) * k;
    if (t >= 1) {
      const to = trip.route[trip.route.length - 1];
      trip = null;
      const cube = clock + TIME.arrive;
      stops.set(to.key, { node: to, cube });
      plan(to, cube + TIME.cubeIn + TIME.rest);
    }
  };

  /* ---------- Dead pixels ---------- */

  const edges = deadEdges(SEED + 1);

  /* ---------- Drawing ---------- */


  const draw = () => {
    if (!context || !first) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);
    const ox = width / 2 - camera.x;
    const oy = height / 2 - camera.y;
    const inView = (p: Point, margin: number) =>
      Math.abs(p.x - camera.x) < width / 2 + margin && Math.abs(p.y - camera.y) < height / 2 + margin;

    /* The points near the frame: two grid steps around the camera covers
       every path that could cross it. */
    const near: Node[] = [];
    const ci = Math.round(camera.x / spacing);
    const cj = Math.round(camera.y / spacing);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) near.push(nodeAt(i, j));

    /* The paths: dotted, barely there. The first box's grow out of it; the
       rest of the net is simply there. */
    const growing = clock < growUntil;
    context.lineWidth = 1;
    context.setLineDash(LINE.dash);
    context.strokeStyle = `rgba(255,255,255,${LINE.alpha})`;
    context.beginPath();
    const firstPaths = paths(first);
    for (const node of near) {
      for (const other of paths(node)) {
        if (other.key < node.key) continue;
        const fromFirst = node === first || other === first;
        if (fromFirst && growing) continue;
        if (!fromFirst && clock < growUntil) continue;
        context.moveTo(node.x + ox, node.y + oy);
        context.lineTo(other.x + ox, other.y + oy);
      }
    }
    if (growing) {
      firstPaths.forEach((other, index) => {
        const reach = (clock - growFrom - index * TIME.stagger) * TIME.grow;
        if (reach <= 0) return;
        const length = Math.hypot(other.x - first!.x, other.y - first!.y);
        const k = Math.min(1, (reach + side / 2) / length);
        context.moveTo(first!.x + ox, first!.y + oy);
        context.lineTo(first!.x + (other.x - first!.x) * k + ox, first!.y + (other.y - first!.y) * k + oy);
      });
    }
    context.stroke();
    context.setLineDash([]);

    /* The boxes: an empty dashed square at every point, the paths stopping
       at its edge. The first fades in from nothing; the rest are already
       there. */
    const boxed = (node: Node) => {
      if (node !== first) return clock < growUntil ? 0 : 1;
      return easeOut(clamp01((clock - TIME.box) / TIME.boxIn));
    };
    for (const node of near) {
      const shown = boxed(node);
      if (shown <= 0 || !inView(node, side)) continue;
      const s = side * (0.92 + 0.08 * shown);
      const x = node.x + ox - s / 2;
      const y = node.y + oy - s / 2;
      context.fillStyle = ground;
      context.fillRect(x, y, s, s);
      context.setLineDash(BOX_DASH);
      context.strokeStyle = `rgba(255,255,255,${(0.22 * shown).toFixed(3)})`;
      context.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(s), Math.round(s));
      context.setLineDash([]);
    }

    /* The cubes, in the boxes the walk has reached, turning for good. Each
       glyph covers what is under it, so the cube sits over its box and only
       the bits of border it leaves bare show as it turns. */
    if (look) {
      context.font = font;
      context.textBaseline = "top";
      for (const node of near) {
        const stop = stops.get(node.key);
        if (!stop) continue;
        const k = easeOut(clamp01((clock - stop.cube) / TIME.cubeIn));
        if (k <= 0.02 || !inView(stop.node, side * 2)) continue;
        const t = clock - stop.cube;
        const R = multiply(
          base,
          multiply(turnX(CUBE.spin[0] * t), multiply(turnY(CUBE.spin[1] * t), turnZ(CUBE.spin[2] * t))),
        );
        /* Painted with the site's liquid, each cube on its own clock. */
        const paint = paintAt(clock + (stop.node.i * 31 + stop.node.j * 17) * 0.37);
        const glyphs = solidGlyphs(sdBox, R, side * CUBE.size * k, stop.node.x + ox, stop.node.y + oy, look, paint);
        /* An ASCII glow round it, an empty glyph's width clear of it. */
        drawGlow(context, glyphs, stop.node.x + ox, stop.node.y + oy, look, {
          strength: k,
          seed: [stop.node.i, stop.node.j],
          time: clock,
        });
        for (const glyph of glyphs) {
          context.fillStyle = ground;
          context.fillRect(glyph.x, glyph.y, cw, ch);
          context.fillStyle = `rgb(${glyph.col[0] | 0},${glyph.col[1] | 0},${glyph.col[2] | 0})`;
          context.fillText(glyph.c, glyph.x, glyph.y);
        }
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
    spacing = (w + h) * SPACING;
    side = Math.round(Math.min(w, h) * BOX);
    look ??= { green, cw, ch, font, ...measureRamp(font, cw, ch), ...sceneColours(canvas) };
    /* Edge cells at the size the Design tab's drawing (558 × 464, fitted
       to its box) gives them, so every tab's match. */
    edges.layout(width, height, Math.min(width / 558, height / 464));
    /* The net is laid out from the frame's size: start over. */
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
    edges.flicker(clock);
    draw();
  };

  /* With reduced motion, one still frame: the first box, its cube, its
     paths. */
  const still = () => {
    clock = growUntil + 0.01;
    draw();
  };

  /* A new size starts the walk over; until it plays, the frame is empty,
     so the first box always appears out of nothing. */
  const resize = new ResizeObserver(() => {
    if (!size()) return;
    if (reduce.matches) still();
    /* The new size cleared the canvas: draw again at once, playing or not. */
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
