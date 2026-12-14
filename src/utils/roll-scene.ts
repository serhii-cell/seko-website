/**
 * A ball rolling into a hole, on a canvas: the strip along the top of a case
 * study's horizontally scrolling section, its progress bar.
 *
 * It rolls along a long path, a flat plane in tiles drawn in lines, seen a
 * little from above as the site's other illustrations are. Near its right end
 * there is a round hole.
 *
 * On the path, at the left, sits a 3D ASCII ball, drawn and painted the way
 * the loader's and the hero's cube are (`solidGlyphs`, the shared green
 * liquid). As the section scrolls the ball rolls right, turning exactly as
 * far as it travels, no sliding. The liquid flows through the ball as seen,
 * so to show it turning the ball is a beach ball: grooved seams and alternate
 * panels a shade darker, all turning with it.
 *
 * At the hole's edge the scroll lets go of it: it tips over and drops in by
 * itself, whatever the speed of the scroll. Then light comes up out of the
 * hole, as out of the open box on the home page, ASCII confetti bursts out
 * with it, floats down and settles on the path, and a flag shoots up out of
 * the hole. Scrolled back, the flag goes down again and the light out, and
 * the ball hops out and rolls back.
 *
 * The flag is the same kind of solid as the ball, its thin pennant, in the
 * same liquid, waving off the left of a grey pole.
 *
 * Everything is sized from the canvas's parent, the strip (designed at
 * 1444 × 220 CSS px). The canvas reaches past it, for the confetti.
 *
 * `createRollScene(canvas)` returns `setProgress(p)` (0 to 1, from the
 * section's scroll), `played()` (whether the ending has been seen, the flag
 * up), `resize()` and `destroy()`. It animates only while on
 * screen; with reduced motion it draws still frames, as the scroll moves.
 */
import { GLYPH, measureRamp, mix, toRgb, type Rgb } from "@/utils/ascii.ts";
import {
  clamp01,
  drawGlow,
  multiply,
  paintAt,
  readPaint,
  solidGlyphs,
  turnX,
  turnY,
  turnZ,
  type Glyph,
  type Solid,
  type SolidLook,
} from "@/utils/ascii-solid.ts";

/** The design's strip, CSS px at 1920 wide; every size below is in it and
    scales with the strip's height. */
const DESIGN = { width: 1444, height: 220 };
/** The path: where its near edge runs (y), how far back it goes, and how far
    a step back goes right and up on screen (the second, the sine of 27°, as
    the illustrations are seen from), and its tiles' width. */
const PATH = { front: 204, deep: 92, right: 0.45, up: 0.454, tile: 112 };
/** Its colours: itself, its outline, its tiles' lines. */
const COLOURS = { plane: "#191919", line: "#474747", tile: "#343434" };
/** Straight up, on screen, from the same height: the cosine of 27°. */
const RISE = 0.891;
/** The ball: its size, and how far in from the path's left end it starts. */
const BALL = { size: 72, inset: 18 };
/** The hole: how far its centre is from the path's right end, its radius, and
    its colours: inside, and its rim. */
const HOLE = { inset: 118, radius: 39, inside: "#040404", rim: "#5a5a5a" };
/** The pole, out of the hole's middle: its radius, how tall it is and how
    much of that stays down the hole, its knob. */
const POLE = { radius: 6, tall: 206, down: 22, knob: 10 };
/** The flag's way up: how long after the burst it sets off, how long it
    takes, how far it overshoots, and how long going down again takes
    (seconds); and when the ending has been seen. */
const RAISE = { after: 0.1, up: 0.8, over: 1.5, down: 0.22, seen: 1.15 };
/** The pennant: its length, its height at the pole and how far it tapers
    toward its tip, how far down from the top it hangs. */
const BANNER = { length: 108, height: 64, taper: 0.55, top: 14 };
/** The wave along the pennant: its size (units), waves along it, speed
    (radians a second). */
const WAVE = { size: 0.16, along: 8.5, speed: 5.2 };
/** When the ball goes in and out (progress), and how long each takes. */
const DROP = { on: 0.985, off: 0.97, in: 0.48, out: 0.3 };
/** How long the pennant flickers as it comes up (seconds). */
const FLICKER = 0.5;
/** The light out of the hole: how high it reaches, how strong it starts and
    what it settles to, and how long it takes to come on (seconds). */
const BEAM = { tall: 118, flash: 0.75, rest: 0.3, on: 0.22, settle: 0.9 };
/** The confetti: how many pieces in the burst and in the smaller one after
    it, and when that comes (seconds); how fast they set off up, sideways and
    back or forth (px a second); gravity, how much the air slows them, and
    the fastest they fall; how long they lie on the path and take to fade,
    and how far below it those that miss it go. */
const CONFETTI = {
  pieces: [130, 50],
  second: 0.2,
  up: [300, 860],
  side: 330,
  back: 70,
  gravity: 900,
  drag: 1.1,
  fall: [95, 190],
  lie: 1.1,
  below: 66,
  fade: 0.7,
  size: [9, 15],
};
/** What a piece looks like as it turns over, and those that don't turn. */
const TURNING = "|/-\\";
const SOLID_CHARS = "*+x%#@&=o$";
/** The beach ball: its panels' axis (in the ball), how deep and wide its
    seams are, and how much darker (share of its own colour left over the
    liquid's deepest) and thinner (share of its glyph's weight) every
    other panel is. */
const SEAMS = { axis: [0.32, 0.58, 0.75], depth: 0.1, width: 0.2, dim: 0.35, thin: 0.55 };
/** The views: the ball seen a little from above and to the left so its
    seams read in 3D; the pennant only turned about its upright, its tip
    toward you (any tilt and its few rows of glyphs come out lopsided). */
const BALL_VIEW = multiply(turnX(0.32), turnY(-0.38));
const BALL_UNVIEW = transpose(BALL_VIEW);
const BANNER_VIEW = turnY(0.55);
const POLE_VIEW = turnX(0.12);
/** Greys for the pole, light to dark. */
const POLE_GREYS = ["#a0a0a0", "#5c5c5c"];
/** The flicker's colour. */
const FLASH: Rgb = [236, 255, 214];
/** The liquid's colours if the page has none. */
const PAINT_FALLBACK = "#1b5a1b #2a7a25 #47a030 #6bc23a #8edc45";
/** Solids are drawn about this many units across their reach, so each one's
    grid only just covers it. */
const SPAN = 1.9;

/* ---------- The solids, in their own units ---------- */

/* A turn undone: its matrix flipped about the diagonal. */
function transpose(m: number[]) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

const normalize = (v: number[]) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => c / l);
};
/* The panels' axis, and two directions across it. */
const AXIS = normalize(SEAMS.axis);
const ACROSS_U = normalize([AXIS[1], -AXIS[0], 0]);
const ACROSS_V = [
  AXIS[1] * ACROSS_U[2] - AXIS[2] * ACROSS_U[1],
  AXIS[2] * ACROSS_U[0] - AXIS[0] * ACROSS_U[2],
  AXIS[0] * ACROSS_U[1] - AXIS[1] * ACROSS_U[0],
];
/* Three seams, great circles through the axis, 60° apart: six panels. */
const SEAM_NORMALS = [0, 1, 2].map((i) => {
  const a = (i * Math.PI) / 3;
  return ACROSS_U.map((u, k) => Math.cos(a) * u + Math.sin(a) * ACROSS_V[k]);
});
const BALL_RADIUS = SPAN / 2;

/* A ball with three grooved seams. */
const ball: Solid = (x, y, z) => {
  let groove = 0;
  for (const n of SEAM_NORMALS) {
    const off = Math.abs(x * n[0] + y * n[1] + z * n[2]) / SEAMS.width;
    if (off < 1) groove = Math.max(groove, 1 - off * off * (3 - 2 * off));
  }
  return (Math.sqrt(x * x + y * y + z * z) - BALL_RADIUS + SEAMS.depth * groove) * 0.7;
};

/* Which panel a point on the ball is in, odd or even. */
const oddPanel = (x: number, y: number, z: number) => {
  const u = x * ACROSS_U[0] + y * ACROSS_U[1] + z * ACROSS_U[2];
  const v = x * ACROSS_V[0] + y * ACROSS_V[1] + z * ACROSS_V[2];
  const sector = Math.floor((Math.atan2(v, u) - Math.PI / 2) / (Math.PI / 3));
  return ((sector % 2) + 2) % 2 === 1;
};

/* The pole, standing 1.9 tall, its knob on top, in units of `scale` px. */
const poleSolid = (radius: number, knob: number): Solid => (x, y, z) => {
  const half = BALL_RADIUS;
  const side = Math.hypot(x, z) - radius;
  const along = Math.abs(y) - half;
  const rod = Math.min(Math.max(side, along), 0) + Math.hypot(Math.max(side, 0), Math.max(along, 0));
  return Math.min(rod, Math.hypot(x, y - half + knob * 0.6, z) - knob);
};

/* The pennant at time `time`: a thin sheet 1.9 long, its pole side at
   x = +0.95, tapering toward its tip, a wave running out along it that
   grows from nothing at the pole. */
const bannerSolid = (height: number, time: number): Solid => (x, y, z) => {
  const out = clamp01((BALL_RADIUS - x) / SPAN);
  const wave = WAVE.size * out * Math.sin(WAVE.along * out - WAVE.speed * time);
  const qx = Math.abs(x) - BALL_RADIUS;
  const qy = Math.abs(y) - height * (1 - BANNER.taper * out);
  const qz = Math.abs(z - wave) - 0.022;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  return (outside + Math.min(Math.max(qx, qy, qz), 0)) * 0.6;
};

/* A fixed number in [0, 1) for three integers. */
function hash(i: number, j: number, k: number) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const rgb = (c: Rgb) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

type Layout = {
  /** Screen px to a design px, and a place on the path's top (x along its
      front edge, back from it, up from it) on screen. */
  k: number;
  at: (x: number, back: number, up?: number) => [number, number];
  /** The path's length along its front edge. */
  length: number;
  /** The ball's radius and where its centre starts and is let go of (x along
      the path), halfway back. */
  radius: number;
  from: number;
  to: number;
  /** The hole's centre (x along the path), and its radius. */
  hole: number;
  holeRadius: number;
  /** How tall the flag is, the pennant's centre and scale and its height in
      its own units. */
  poleTall: number;
  bannerX: number;
  bannerY: number;
  bannerScale: number;
  bannerHeight: number;
  /** The glow's reach round the pennant. */
  glow: number;
};

/** A piece of confetti: its place on the path (along, back, up) and its
    speed, how it turns and sways, its look, and when it set off and came to
    lie. */
type Piece = {
  x: number;
  v: number;
  h: number;
  dx: number;
  dv: number;
  dh: number;
  fall: number;
  spin: number;
  phase: number;
  char: string;
  size: number;
  colour: Rgb;
  born: number;
  down: number;
};

export function createRollScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const root = getComputedStyle(document.documentElement);
  const hero = document.querySelector<HTMLElement>(".ascii-stage_wrap");
  const glyphFont =
    (hero && getComputedStyle(hero).getPropertyValue("--_glyph-font").trim()) ||
    root.getPropertyValue("--mono-family").trim() ||
    "monospace";
  const ground = getComputedStyle(canvas).getPropertyValue("--scene-ground").trim() || "#0d0d0d";
  const strip = canvas.parentElement ?? canvas;
  /* The workflow scenes' glyphs: the smallest the hero uses. */
  const g = GLYPH.min;
  const cw = g * GLYPH.cellW;
  const ch = g * GLYPH.cellH;
  const font = `${g}px ${glyphFont}`;

  let looks: { lit: SolidLook; pole: SolidLook } | null = null;
  let layout: Layout | null = null;
  let poleGlyphs: Glyph[] = [];
  /* The strip's size, and the canvas's and where the strip is in it. */
  let width = 0;
  let height = 0;
  let room = { width: 0, height: 0, left: 0, top: 0 };
  let dpr = 1;
  let progress = 0;
  /* Running: drawing every frame, while on screen and with motion. */
  let visible = false;
  let running = false;
  let frame = 0;
  let pending = 0;
  let last = 0;
  let clock = 0;
  /* The ball: how far it has dropped into the hole (0 to 1), whether it is
     to be in it, and where it is seen along the path, which after a hop out
     of the hole is a moment behind the scroll. */
  let sunk = 0;
  let target = 0;
  let seen = 0;
  let behind = false;
  /* The flag: how far on its way up it is (0 to 1). */
  let raised = 0;
  /* When the burst went off, -1 for not; and whether its second one has. */
  let burstAt = -1;
  let again = false;
  /* How strong the light out of the hole is. */
  let beam = 0;
  let pieces: Piece[] = [];
  let seenEnding = false;
  let destroyed = false;

  const motion = () => !reduce.matches;

  /* ---------- Size ---------- */

  const lookFor = (extra: Partial<SolidLook>): SolidLook => ({
    green: toRgb(root.getPropertyValue("--brand-500").trim() || "#7bd52d"),
    cw,
    ch,
    font,
    ...measureRamp(font, cw, ch),
    ...extra,
  });

  const lay = () => {
    const k = height / DESIGN.height;
    const deep = PATH.deep * k;
    const front = PATH.front * k;
    const at = (x: number, back: number, up = 0): [number, number] => [
      x + back * PATH.right,
      front - back * PATH.up - up * RISE,
    ];
    const length = width - deep * PATH.right - 1;
    const radius = (BALL.size * k) / 2;
    /* Never thinner than a glyph cell, so a column of glyphs always lands
       on it however small the strip. */
    const poleRadius = Math.max(0.65 * cw, POLE.radius * k);
    const hole = length - HOLE.inset * k;
    const holeRadius = HOLE.radius * k;
    const [poleX, foot] = at(hole, deep / 2);
    const poleTall = POLE.tall * k;
    const poleBottom = foot + POLE.down * k;
    const knob = Math.max(poleRadius * 1.4, POLE.knob * k);

    /* The pole, drawn once per size: 1.9 units tall in `scale` px. */
    const poleScale = poleTall / SPAN;
    poleGlyphs = looks
      ? solidGlyphs(
          poleSolid(poleRadius / poleScale, knob / poleScale),
          POLE_VIEW,
          poleScale,
          poleX,
          poleBottom - poleTall / 2,
          looks.pole,
        )
      : [];

    /* The pennant, its pole side against the pole: its scale so it comes
       out `length` long on screen, turned as it is. */
    const bannerLength = BANNER.length * k;
    const bannerScale = bannerLength / (SPAN * BANNER_VIEW[0]);
    const bannerHeight = BANNER.height * k;
    layout = {
      k,
      at,
      length,
      radius,
      from: radius + BALL.inset * k,
      /* Let go of as its middle comes over the edge. */
      to: hole - holeRadius * 0.82,
      hole,
      holeRadius,
      poleTall,
      bannerX: poleX - poleRadius - bannerLength / 2,
      bannerY: poleBottom - poleTall + BANNER.top * k + bannerHeight / 2,
      bannerScale,
      bannerHeight: bannerHeight / 2 / bannerScale,
      glow: Math.max(8, 16 * k),
    };
  };

  /** Measures the canvas; lays the scene out again if its size or the
      screen's pixel density changed. */
  const measure = () => {
    const w = strip.clientWidth;
    const h = strip.clientHeight;
    const next = {
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      left: -canvas.offsetLeft,
      top: -canvas.offsetTop,
    };
    if (!w || !h || !next.width || !next.height) return false;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    const same =
      next.width === room.width &&
      next.height === room.height &&
      next.left === room.left &&
      next.top === room.top;
    if (w === width && h === height && same && nextDpr === dpr && layout) return true;
    width = w;
    height = h;
    room = next;
    dpr = nextDpr;
    canvas.width = Math.round(room.width * dpr);
    canvas.height = Math.round(room.height * dpr);
    pieces = [];
    warmed = 0;
    if (!looks) {
      const paint = readPaint(canvas);
      looks = {
        lit: lookFor({ paint: paint.length ? paint : PAINT_FALLBACK.split(" ").map(toRgb) }),
        pole: lookFor({ palette: POLE_GREYS.map(toRgb), highlight: toRgb("#d8d8d8") }),
      };
    }
    lay();
    return true;
  };

  /* ---------- Drawing ---------- */

  const drawGlyphs = (glyphs: Glyph[]) => {
    if (!context) return;
    for (const glyph of glyphs) {
      context.fillStyle = rgb(glyph.col);
      context.fillText(glyph.c, glyph.x, glyph.y);
    }
  };

  const RIM = toRgb(HOLE.rim);
  const path = (points: [number, number][]) => {
    context?.beginPath();
    points.forEach(([x, y], i) => (i ? context?.lineTo(x, y) : context?.moveTo(x, y)));
    context?.closePath();
  };

  const drawPath = (L: Layout) => {
    if (!context) return;
    const { k, at, length } = L;
    const deep = PATH.deep * k;
    context.lineWidth = 1;
    context.lineJoin = "round";
    path([at(0.5, 0), at(length, 0), at(length, deep), at(0.5, deep)]);
    context.fillStyle = COLOURS.plane;
    context.fill();
    /* Its tiles, as the site's dashed rules. */
    context.strokeStyle = COLOURS.tile;
    context.setLineDash([3, 3]);
    context.beginPath();
    const tile = PATH.tile * k;
    for (let x = tile; x < length - tile * 0.3; x += tile) {
      context.moveTo(...at(x, 0));
      context.lineTo(...at(x, deep));
    }
    context.moveTo(...at(0, deep / 2));
    context.lineTo(...at(length, deep / 2));
    context.stroke();
    context.setLineDash([]);
    path([at(0.5, 0), at(length, 0), at(length, deep), at(0.5, deep)]);
    context.strokeStyle = COLOURS.line;
    context.stroke();
  };

  /* The hole's outline on the path, or `up` from it, from its leftmost point
     round its near side to its rightmost, then round the far side back. */
  const STEPS = 40;
  const rim = (L: Layout, up = 0) => {
    const points: [number, number][] = [];
    /* Leaning as the path does, its leftmost point isn't at its middle. */
    const lean = Math.atan2(PATH.right, 1);
    for (let i = 0; i < STEPS * 2; i++) {
      const turn = Math.PI + lean + (i / STEPS) * Math.PI;
      points.push(
        L.at(
          L.hole + Math.cos(turn) * L.holeRadius,
          (PATH.deep * L.k) / 2 + Math.sin(turn) * L.holeRadius,
          up / RISE,
        ),
      );
    }
    return points;
  };

  /* What is below the path shows only through the hole: nothing past its near
     edge, and beside it on the left down to `beside` px below that edge's end
     (above it, if negative). */
  const clipToHole = (L: Layout, beside = 0) => {
    const near = rim(L).slice(0, STEPS + 1);
    const reach = L.radius * 3;
    path([
      [near[0][0] - reach, near[0][1] + beside],
      [near[0][0] - reach, -room.top],
      [near[STEPS][0] + reach, -room.top],
      [near[STEPS][0] + reach, near[STEPS][1]],
      ...near.slice().reverse(),
      [near[0][0], near[0][1] + beside],
    ]);
    context?.clip();
  };

  const drawHole = (L: Layout) => {
    if (!context) return;
    path(rim(L));
    context.fillStyle = HOLE.inside;
    context.fill();
    /* Lit, the light is down there. */
    if (beam > 0 && looks) {
      context.fillStyle = rgb(looks.lit.green);
      context.globalAlpha = Math.min(1, beam * 1.5);
      context.fill();
      context.globalAlpha = 1;
    }
    context.lineWidth = 1;
    context.strokeStyle = looks ? rgb(mix(RIM, looks.lit.green, clamp01(beam * 1.4))) : HOLE.rim;
    context.stroke();
  };

  /* The light out of the hole: its outline swept straight up, a flat shape
     in green that fades out on the way, as the box's on the home page. */
  const drawBeam = (L: Layout) => {
    if (!context || !looks || beam <= 0) return;
    const tall = BEAM.tall * L.k * Math.min(1, 0.45 + beam);
    const low = rim(L);
    const high = rim(L, tall);
    const fade = context.createLinearGradient(0, low[STEPS / 2][1], 0, high[STEPS + STEPS / 2][1]);
    const green = looks.lit.green;
    fade.addColorStop(0, `rgba(${green.join(",")},${beam})`);
    fade.addColorStop(1, `rgba(${green.join(",")},0)`);
    path([...low.slice(0, STEPS + 1), ...high.slice(STEPS), high[0]]);
    context.fillStyle = fade;
    context.fill();
  };

  const drawBall = (L: Layout, look: SolidLook, time: number) => {
    if (!context || sunk >= 1) return;
    /* Over the edge it goes on to the hole's middle as it falls. */
    const along = seen + (L.hole - seen) * Math.min(1, sunk * 1.5);
    const fallen = sunk * sunk * (L.radius * 2 + L.holeRadius * 1.6);
    const [cx, foot] = L.at(along, (PATH.deep * L.k) / 2);
    const cy = foot - L.radius * RISE + fallen;
    context.save();
    /* Part of it still over the path beside the hole as it tips in. */
    if (sunk > 0) clipToHole(L, sunk < 0.35 ? L.radius : 0);
    /* The path's lines don't show through it. */
    context.beginPath();
    context.arc(cx, cy, L.radius * 0.97, 0, Math.PI * 2);
    context.fillStyle = ground;
    context.fill();
    /* Rolling right is turning clockwise about the screen's own depth
       axis, by as far as it has gone over its radius. The turn goes into
       the solid itself rather than the view, so the light stays where it
       is and only the seams roll; it is undone through the ball's tilt
       first, so that as seen (tilt after turn) it is still about the
       screen's axis and the ball rolls rather than slides. */
    const T = multiply(multiply(BALL_UNVIEW, turnZ(-(along - L.from) / L.radius - sunk * 1.2)), BALL_VIEW);
    const turned: Solid = (x, y, z) =>
      ball(T[0] * x + T[3] * y + T[6] * z, T[1] * x + T[4] * y + T[7] * z, T[2] * x + T[5] * y + T[8] * z);
    const scale = L.radius / BALL_RADIUS;
    const glyphs = solidGlyphs(turned, BALL_VIEW, scale, cx, cy, look, paintAt(time));
    /* Every other panel a shade darker: where each glyph lands on the ball,
       turned back into the ball's own space. */
    const R = multiply(BALL_VIEW, T);
    for (const glyph of glyphs) {
      const X = (glyph.gx * cw + cw / 2) / scale;
      const Y = -(glyph.gy * ch + ch / 2) / scale;
      const Z = Math.sqrt(Math.max(0, BALL_RADIUS * BALL_RADIUS - X * X - Y * Y));
      const x = R[0] * X + R[3] * Y + R[6] * Z;
      const y = R[1] * X + R[4] * Y + R[7] * Z;
      const z = R[2] * X + R[5] * Y + R[8] * Z;
      if (!oddPanel(x, y, z)) continue;
      /* Thinner glyphs as well as darker ones, so the panels show in the
         ASCII itself. */
      const at = look.ramp.indexOf(glyph.c);
      if (at > 0) glyph.c = look.ramp[Math.max(1, Math.round(at * SEAMS.thin))];
      glyph.col = mix(look.paint?.[0] ?? glyph.col, glyph.col, SEAMS.dim);
    }
    drawGlyphs(glyphs);
    context.restore();
  };

  /* ---------- Confetti ---------- */

  /* Draws the light once, then each character in each of its sizes, all but
     unseen, on the ball's way: the first time takes the browser a moment,
     which would show as a hitch in the burst. One thing a frame. */
  let warmed = 0;
  const warm = (L: Layout) => {
    if (!context || !looks || progress < 0.2) return;
    const sizes = new Set<number>();
    for (let size = CONFETTI.size[0]; size <= CONFETTI.size[1]; size += 0.25)
      sizes.add(Math.round(Math.max(7, size * L.k)));
    if (warmed > sizes.size) return;
    if (warmed++ === 0) {
      beam = 0.006;
      drawBeam(L);
      drawHole(L);
      beam = 0;
      return;
    }
    const size = [...sizes][warmed - 2];
    context.save();
    context.globalAlpha = 0.01;
    context.font = `${size}px ${glyphFont}`;
    [...(TURNING + SOLID_CHARS)].forEach((char, i) => {
      context.fillStyle = i % 2 ? "#fff" : rgb(looks!.lit.green);
      context.fillText(char, 20 + i * 18, 40);
    });
    context.restore();
  };

  const between = ([low, high]: number[]) => low + Math.random() * (high - low);

  const burst = (L: Layout, amount: number, force: number) => {
    if (!looks) return;
    const paint = looks.lit.paint ?? [looks.lit.green];
    /* Mostly the liquid's brighter greens, some pale, a few white. */
    const colours: Rgb[] = [...paint.slice(-3), looks.lit.green, FLASH, [255, 255, 255]];
    const deep = PATH.deep * L.k;
    const count = Math.round(amount * Math.max(0.5, Math.min(1, L.k * 1.1)));
    for (let i = 0; i < count; i++) {
      const round = Math.random() * Math.PI * 2;
      const out = Math.sqrt(Math.random());
      const turns = Math.random() < 0.45;
      pieces.push({
        x: L.hole + Math.cos(round) * out * L.holeRadius * 0.7,
        v: deep / 2 + Math.sin(round) * out * L.holeRadius * 0.7,
        h: 0,
        dx: Math.cos(round) * out * CONFETTI.side * L.k * force,
        dv: Math.sin(round) * out * CONFETTI.back * L.k,
        dh: between(CONFETTI.up) * (1.15 - out * 0.35) * L.k * force,
        fall: between(CONFETTI.fall) * L.k,
        spin: 5 + Math.random() * 9,
        phase: Math.random() * 6.28,
        char: turns ? "" : SOLID_CHARS[Math.floor(Math.random() * SOLID_CHARS.length)],
        /* In whole px: every size in between would be its own font. */
        size: Math.round(Math.max(7, between(CONFETTI.size) * L.k)),
        colour: colours[Math.floor(Math.random() * colours.length)],
        born: clock,
        down: -1,
      });
    }
  };

  const stepPieces = (L: Layout, dt: number) => {
    const slow = Math.exp(-CONFETTI.drag * dt);
    const deep = PATH.deep * L.k;
    pieces = pieces.filter((piece) => {
      if (piece.down >= 0) return clock - piece.down < CONFETTI.lie + CONFETTI.fade;
      piece.dx *= slow;
      piece.dv *= slow;
      piece.dh = Math.max(-piece.fall, piece.dh * slow - CONFETTI.gravity * L.k * dt);
      /* Falling, it sways from side to side as paper does. */
      const sway = piece.dh < 0 ? Math.sin(clock * piece.spin * 0.6 + piece.phase) * 42 * L.k : 0;
      piece.x += (piece.dx + sway) * dt;
      piece.v += piece.dv * dt;
      const was = piece.h;
      piece.h += piece.dh * dt;
      const over = piece.x > 0 && piece.x < L.length && piece.v > 0 && piece.v < deep;
      const hole = Math.hypot(piece.x - L.hole, piece.v - deep / 2) < L.holeRadius;
      if (was > 0 && piece.h <= 0 && over && !hole) {
        piece.h = 0;
        piece.down = clock;
      }
      /* Past the path, or back into the hole, it goes on down and out. */
      return piece.h > -CONFETTI.below * L.k;
    });
  };

  const drawPieces = (L: Layout) => {
    if (!context || pieces.length === 0) return;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const deep = PATH.deep * L.k;
    let size = 0;
    for (const piece of pieces) {
      if (piece.h < 0 && Math.hypot(piece.x - L.hole, piece.v - deep / 2) < L.holeRadius) continue;
      const [x, y] = L.at(piece.x, piece.v, piece.h);
      const lying = piece.down >= 0;
      const turn = lying ? piece.phase : clock * piece.spin + piece.phase;
      const faded = lying
        ? 1 - clamp01((clock - piece.down - CONFETTI.lie) / CONFETTI.fade)
        : 1 - clamp01(-piece.h / (CONFETTI.below * L.k));
      /* It catches the light as it turns over. */
      const shine = lying ? 0.6 : 0.62 + 0.38 * Math.abs(Math.sin(turn));
      context.globalAlpha = faded * clamp01((clock - piece.born) / 0.05);
      context.fillStyle = rgb(piece.colour.map((value) => value * shine) as Rgb);
      if (piece.size !== size) context.font = `${(size = piece.size)}px ${glyphFont}`;
      const char = piece.char || TURNING[((Math.floor(turn / 0.8) % 4) + 4) % 4];
      context.fillText(char, x, y);
    }
    context.globalAlpha = 1;
    context.font = font;
    context.textAlign = "left";
    context.textBaseline = "top";
  };

  /* Out of the hole, past where it stops and back. */
  const height01 = (t: number) => {
    const b = RAISE.over;
    return t <= 0 ? 0 : t >= 1 ? 1 : 1 + (b + 1) * (t - 1) ** 3 + b * (t - 1) ** 2;
  };

  const drawFlag = (L: Layout, time: number) => {
    if (!context || !looks || raised <= 0) return;
    /* On the glyphs' own grid, so they don't shimmer as it goes. */
    const below = Math.round(((1 - height01(raised)) * L.poleTall) / ch) * ch;
    const glyphs = solidGlyphs(
      bannerSolid(L.bannerHeight, time),
      BANNER_VIEW,
      L.bannerScale,
      L.bannerX,
      L.bannerY,
      looks.lit,
      paintAt(time + 3.1),
    );
    const flicker = burstAt >= 0 ? clamp01(1 - (clock - burstAt - RAISE.after) / FLICKER) : 0;
    const beat = Math.floor(clock * 30);
    context.save();
    /* The pennant is longer than the hole is wide: beside it, it shows only
       from the hole's far edge up. */
    clipToHole(L, -L.holeRadius * PATH.up * 1.3);
    context.translate(0, below);
    drawGlyphs(poleGlyphs);
    /* A glow round the pennant once it is up. */
    if (raised >= 1)
      drawGlow(context, glyphs, L.bannerX, L.bannerY, looks.lit, {
        strength: 0.4,
        seed: [7, 3],
        time: clock,
        reach: L.glow,
      });
    drawGlyphs(
      glyphs.map((glyph) => ({
        ...glyph,
        /* A little more of the brand's green than the ball: it is small. */
        col: mix(
          mix(glyph.col, looks!.lit.green, 0.4),
          FLASH,
          flicker * (hash(glyph.gx, glyph.gy, beat) > 0.55 ? 0.75 : 0.2),
        ),
      })),
    );
    context.restore();
  };

  const draw = () => {
    if (!context || !layout || !looks) return;
    const L = layout;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, room.width, room.height);
    context.translate(room.left, room.top);

    /* With reduced motion the liquid holds still. */
    const time = motion() ? clock : 2.4;
    context.font = font;
    context.textBaseline = "top";
    drawPath(L);
    drawHole(L);
    drawFlag(L, time);
    drawBall(L, looks.lit, time);
    drawBeam(L);
    drawPieces(L);
    if (motion()) warm(L);
  };

  /* ---------- Running ---------- */

  /* Where the scroll has the ball, along the path. */
  const goal = (L: Layout) => L.from + (L.to - L.from) * clamp01(progress / DROP.on);

  /* The ball's drop and what follows from it, `dt` seconds on; with no
     motion (0) it all just is. */
  const step = (dt: number) => {
    const L = layout;
    if (!L) return;
    if (dt === 0) {
      sunk = target;
      raised = target;
      beam = target * BEAM.rest;
      seen = goal(L);
      behind = false;
      burstAt = target ? clock - 60 : -1;
      pieces = [];
      return;
    }
    const was = sunk;
    /* Back out only once the flag is out of its way. */
    if (target || raised <= 0) sunk = clamp01(sunk + (target ? dt / DROP.in : -dt / DROP.out));
    if (was > 0 && sunk === 0) behind = true;
    if (sunk > 0) seen = L.to;
    else if (behind) {
      const left = goal(L) - seen;
      seen += left * (1 - Math.exp(-dt * 16));
      if (Math.abs(left) < 1) behind = false;
    } else seen = goal(L);

    if (was < 1 && sunk === 1) {
      burstAt = clock;
      again = false;
      burst(L, CONFETTI.pieces[0], 1);
      /* By size, so the font changes only a few times a frame. */
      pieces.sort((a, b) => a.size - b.size);
    }
    if (!target) burstAt = -1;
    if (burstAt >= 0 && !again && clock - burstAt > CONFETTI.second) {
      again = true;
      if (clock - burstAt < 1) burst(L, CONFETTI.pieces[1], 0.82);
    }
    /* The light: up at once, then down to a steady glow. */
    const since = burstAt < 0 ? -1 : clock - burstAt;
    const strength =
      since < 0
        ? 0
        : since < BEAM.on
          ? BEAM.flash * (since / BEAM.on)
          : BEAM.rest + (BEAM.flash - BEAM.rest) * (1 - clamp01((since - BEAM.on) / BEAM.settle)) ** 2;
    beam = since < 0 ? Math.max(0, beam - dt * 3) : strength;

    /* The flag: up after the burst, straight down when the ball is to come
       back out. */
    if (since >= RAISE.after) raised = clamp01(raised + dt / RAISE.up);
    else if (since < 0) raised = clamp01(raised - dt / RAISE.down);
    if (since >= RAISE.seen) seenEnding = true;
    stepPieces(L, dt);
  };

  const tick = (now: number) => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    clock += dt;
    /* The pixel density, checked each frame too (cheap, no layout), as not
       every way of changing it fires the media query below. */
    if (Math.min(2, window.devicePixelRatio || 1) !== dpr) measure();
    step(dt);
    draw();
  };

  /* Draws one frame, once, at the next paint, when not running. */
  const drawSoon = () => {
    if (destroyed || running || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (!measure()) return;
      if (!motion()) step(0);
      draw();
    });
  };

  const update = () => {
    const should = visible && motion() && !!context;
    if (should === running) return;
    running = should;
    if (running) {
      cancelAnimationFrame(pending);
      pending = 0;
      if (!measure()) {
        running = false;
        return;
      }
      last = 0;
      frame = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frame);
      drawSoon();
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      update();
    },
    { rootMargin: "100px 0px" },
  );
  observer.observe(canvas);
  const sized = new ResizeObserver(() => resize());
  sized.observe(canvas);
  sized.observe(strip);
  reduce.addEventListener("change", update);

  /* A new pixel density with the same CSS size (the window dragged to
     another screen, zoom): watch for the current one to stop matching. */
  let density: MediaQueryList | null = null;
  const watchDensity = () => {
    density?.removeEventListener("change", onDensity);
    density = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    density.addEventListener("change", onDensity);
  };
  function onDensity() {
    watchDensity();
    resize();
  }
  watchDensity();

  function resize() {
    if (destroyed || !measure()) return;
    /* A new size cleared the canvas: draw again at once. */
    if (!motion()) step(0);
    draw();
  }

  return {
    /** How far the ball has rolled, 0 (far left) to 1 (in the hole), from
        the section's scroll. */
    setProgress(p: number) {
      if (destroyed) return;
      progress = clamp01(p);
      if (progress >= DROP.on) target = 1;
      else if (progress < DROP.off) target = 0;
      drawSoon();
    },
    /** Whether the ball's drop, the burst and the flag have been seen. */
    played: () => seenEnding,
    resize,
    destroy() {
      destroyed = true;
      running = false;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
      pending = 0;
      observer.disconnect();
      sized.disconnect();
      reduce.removeEventListener("change", update);
      density?.removeEventListener("change", onDensity);
      density = null;
    },
  };
}
