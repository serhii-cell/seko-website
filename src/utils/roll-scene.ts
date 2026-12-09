/**
 * A ball rolling to a flag, on a canvas: the strip along the top of a case
 * study's horizontally scrolling section, its progress bar.
 *
 * Along the bottom runs an ASCII track, "+-----+-----+", in the dim line
 * grey. On it, at the left, sits a 3D ASCII ball, drawn and painted the way
 * the loader's and the hero's cube are (`solidGlyphs`, the shared green
 * liquid). As the section scrolls the ball rolls right, turning exactly as
 * far as it travels, no sliding, until it rests at the foot of a flag pole
 * at the right end. The liquid flows through the ball as seen, so to show
 * it turning the ball is a beach ball: grooved seams and alternate panels a
 * shade darker, all turning with it.
 *
 * The flag is the same kind of solid: a thin pennant waving off the left of
 * pole in the same dim greys. Until the ball arrives the pennant is unlit,
 * in the pole's grey; the moment the ball touches the pole it turns green
 * all at once, with a short bright flicker, then keeps waving, lit.
 * Scrolled back, it goes out again, tip first.
 *
 * Everything is sized from the canvas (designed at 1444 × 171 CSS px), its
 * glyphs at the size the workflow scenes use.
 *
 * `createRollScene(canvas)` returns `setProgress(p)` (0 to 1, from the
 * section's scroll), `resize()` and `destroy()`. It animates only while on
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
    scales with the canvas's height. */
const DESIGN = { width: 1444, height: 171 };
/** The ball: its size, and how far its bottom sits above the track's
    dashes (share of the track's font). */
const BALL = { size: 80, lift: 0.3 };
/** The track: its font size (and least), where its dashes run (y), its
    colour and its pattern, a "+" then this many dashes. */
const TRACK = { font: 14, min: 9, y: 155, colour: "#303030", dashes: 22 };
/** The pole: from the strip's top to just below the track, its right edge
    a little in from the strip's, a knob on top. */
const POLE = { inset: 2, radius: 3.5, bottom: 160, knob: 6 };
/** The pennant: its length, its height at the pole and how far it tapers
    toward its tip, how far down from the top it hangs. */
const BANNER = { length: 62, height: 38, taper: 0.55, top: 10 };
/** The wave along the pennant: its size (units), waves along it, speed
    (radians a second). */
const WAVE = { size: 0.16, along: 8.5, speed: 5.2 };
/** When it lights (progress), when it goes out again, how long going out
    takes and the flicker as it lights (seconds), and the soft edge of the
    going-out sweep (share of its length). */
const LIGHT = { on: 0.997, off: 0.95, out: 0.4, flicker: 0.35, band: 0.22 };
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
/** Greys for the pole and the unlit pennant, light to dark. */
const DIM_GREYS = ["#5e5e5e", "#383838"];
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
  /** The track's text, font and dashes' y. */
  track: string;
  trackFont: string;
  trackY: number;
  /** The ball's radius, its centre's y, and its centre's x from p = 0 to 1. */
  radius: number;
  ballY: number;
  from: number;
  to: number;
  /** The pole's centre x, and the pennant's centre, scale and length. */
  poleX: number;
  bannerX: number;
  bannerY: number;
  bannerScale: number;
  bannerLength: number;
  bannerHeight: number;
  /** The glow's reach round the lit pennant. */
  glow: number;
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
  const trackFamily = root.getPropertyValue("--primary-family").trim() || "sans-serif";
  const ground = getComputedStyle(canvas).getPropertyValue("--scene-ground").trim() || "#121212";
  /* The workflow scenes' glyphs: the smallest the hero uses. */
  const g = GLYPH.min;
  const cw = g * GLYPH.cellW;
  const ch = g * GLYPH.cellH;
  const font = `${g}px ${glyphFont}`;

  let looks: { lit: SolidLook; dim: SolidLook; pole: SolidLook } | null = null;
  let layout: Layout | null = null;
  let poleGlyphs: Glyph[] = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let progress = 0;
  /* Running: drawing every frame, while on screen and with motion. */
  let visible = false;
  let running = false;
  let frame = 0;
  let pending = 0;
  let last = 0;
  let clock = 0;
  /* The pennant: lit (0 to 1, how far the liquid has swept along it),
     where it is heading, and when it last finished lighting up. */
  let lit = 0;
  let target = 0;
  let litAt = -1;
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
    const trackSize = Math.max(TRACK.min, TRACK.font * k);
    const trackY = TRACK.y * k;
    const radius = (BALL.size * k) / 2;
    /* Never thinner than a glyph cell, so a column of glyphs always lands
       on it however small the strip. */
    const poleRadius = Math.max(0.65 * cw, POLE.radius * k);
    const poleX = width - Math.max(1, POLE.inset * k) - poleRadius;
    const poleBottom = Math.min(height, POLE.bottom * k);
    const knob = Math.max(poleRadius * 1.4, POLE.knob * k);

    /* The track: enough of the pattern to reach the pole. */
    const trackFont = `${trackSize}px ${trackFamily}`;
    let track = "";
    if (context) {
      context.font = trackFont;
      const unit = "+" + "-".repeat(TRACK.dashes);
      const across = context.measureText(unit).width || 1;
      track = unit.repeat(Math.ceil(poleX / across) + 1);
    }

    /* The pole, drawn once per size: 1.9 units tall in `scale` px. */
    const poleScale = poleBottom / SPAN;
    poleGlyphs = looks
      ? solidGlyphs(
          poleSolid(poleRadius / poleScale, knob / poleScale),
          POLE_VIEW,
          poleScale,
          poleX,
          poleBottom / 2,
          looks.pole,
        )
      : [];

    /* The pennant, its pole side against the pole: its scale so it comes
       out `length` long on screen, turned as it is. */
    const bannerLength = BANNER.length * k;
    const bannerScale = bannerLength / (SPAN * BANNER_VIEW[0]);
    const bannerHeight = BANNER.height * k;
    layout = {
      track,
      trackFont,
      trackY,
      radius,
      ballY: trackY - trackSize * BALL.lift - radius,
      from: radius,
      to: poleX - poleRadius - radius - Math.max(1, k),
      poleX,
      bannerX: poleX - poleRadius - bannerLength / 2,
      bannerY: BANNER.top * k + bannerHeight / 2,
      bannerScale,
      bannerLength,
      bannerHeight: bannerHeight / 2 / bannerScale,
      glow: Math.max(8, 16 * k),
    };
  };

  /** Measures the canvas; lays the scene out again if its size or the
      screen's pixel density changed. */
  const measure = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === width && h === height && nextDpr === dpr && layout) return true;
    width = w;
    height = h;
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (!looks) {
      const paint = readPaint(canvas);
      looks = {
        lit: lookFor({ paint: paint.length ? paint : PAINT_FALLBACK.split(" ").map(toRgb) }),
        dim: lookFor({ palette: DIM_GREYS.map(toRgb), highlight: toRgb("#9a9a9a") }),
        /* The pole stays in the pennant's unlit grey. */
        pole: lookFor({ palette: DIM_GREYS.map(toRgb), highlight: toRgb("#9a9a9a") }),
      };
    }
    lay();
    return true;
  };

  /* ---------- Drawing ---------- */

  const drawGlyphs = (glyphs: Glyph[], fill: boolean) => {
    if (!context) return;
    for (const glyph of glyphs) {
      if (fill) {
        context.fillStyle = ground;
        context.fillRect(glyph.x, glyph.y, cw, ch);
      }
      context.fillStyle = rgb(glyph.col);
      context.fillText(glyph.c, glyph.x, glyph.y);
    }
  };

  const drawBall = (L: Layout, look: SolidLook, time: number) => {
    if (!context) return;
    const cx = L.from + (L.to - L.from) * clamp01(progress);
    /* Rolling right is turning clockwise about the screen's own depth
       axis, by as far as it has gone over its radius. The turn goes into
       the solid itself rather than the view, so the light stays where it
       is and only the seams roll; it is undone through the ball's tilt
       first, so that as seen (tilt after turn) it is still about the
       screen's axis and the ball rolls rather than slides. */
    const T = multiply(multiply(BALL_UNVIEW, turnZ(-(cx - L.from) / L.radius)), BALL_VIEW);
    const turned: Solid = (x, y, z) =>
      ball(T[0] * x + T[3] * y + T[6] * z, T[1] * x + T[4] * y + T[7] * z, T[2] * x + T[5] * y + T[8] * z);
    const scale = L.radius / BALL_RADIUS;
    const glyphs = solidGlyphs(turned, BALL_VIEW, scale, cx, L.ballY, look, paintAt(time));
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
    drawGlyphs(glyphs, false);
  };

  const drawFlag = (L: Layout, time: number) => {
    if (!context || !looks) return;
    const solid = bannerSolid(L.bannerHeight, time);
    const sweep = lit * (1 + LIGHT.band);
    /* How lit a glyph is, from how far along the pennant it is. */
    const litness = (glyph: Glyph) => {
      const out = (L.bannerX + L.bannerLength / 2 - glyph.x - cw / 2) / L.bannerLength;
      return clamp01((sweep - out) / LIGHT.band);
    };
    const flicker = litAt >= 0 ? clamp01(1 - (clock - litAt) / LIGHT.flicker) : 0;
    const beat = Math.floor(clock * 30);
    const litGlyphs =
      lit > 0 ? solidGlyphs(solid, BANNER_VIEW, L.bannerScale, L.bannerX, L.bannerY, looks.lit, paintAt(time + 3.1)) : [];
    const dimGlyphs = lit < 1 ? solidGlyphs(solid, BANNER_VIEW, L.bannerScale, L.bannerX, L.bannerY, looks.dim) : [];

    /* A glow round it once lit, behind the pole and the pennant. */
    if (lit > 0)
      drawGlow(context, litGlyphs, L.bannerX, L.bannerY, looks.lit, {
        strength: lit * 0.4,
        seed: [7, 3],
        time: clock,
        reach: L.glow,
      });
    drawGlyphs(poleGlyphs, true);

    const shown: Glyph[] = [];
    for (const glyph of dimGlyphs) {
      const s = litness(glyph);
      if (s < 0.5) shown.push({ ...glyph, col: mix(glyph.col, FLASH, s * 1.2) });
    }
    for (const glyph of litGlyphs) {
      const s = litness(glyph);
      if (s < 0.5) continue;
      /* The bright front of the sweep, then a short flicker all over. */
      const front = (1 - s) * 2;
      const spark = flicker * (hash(glyph.gx, glyph.gy, beat) > 0.55 ? 1 : 0.25);
      shown.push({ ...glyph, col: mix(glyph.col, FLASH, Math.min(1, front * 0.8 + spark * 0.75)) });
    }
    drawGlyphs(shown, true);
  };

  const draw = () => {
    if (!context || !layout || !looks) return;
    const L = layout;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    /* The track, up to the pole. */
    context.save();
    context.beginPath();
    context.rect(0, 0, L.poleX, height);
    context.clip();
    context.font = L.trackFont;
    context.textBaseline = "middle";
    context.fillStyle = TRACK.colour;
    context.fillText(L.track, 0, L.trackY);
    context.restore();

    /* With reduced motion the liquid holds still. */
    const time = motion() ? clock : 2.4;
    context.font = font;
    context.textBaseline = "top";
    drawFlag(L, time);
    drawBall(L, looks.lit, time);
  };

  /* ---------- Running ---------- */

  /* The pennant lights at once when the ball arrives, and goes out over a
     moment, tip first, when it leaves; with no motion it just is. */
  const stepLight = (dt: number) => {
    if (dt === 0) {
      lit = target;
      litAt = -1;
      return;
    }
    const was = lit;
    lit = target ? 1 : clamp01(lit - dt / LIGHT.out);
    if (was < 1 && lit === 1) litAt = clock;
    if (lit < 1) litAt = -1;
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
    stepLight(dt);
    draw();
  };

  /* Draws one frame, once, at the next paint, when not running. */
  const drawSoon = () => {
    if (destroyed || running || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (!measure()) return;
      if (!motion()) stepLight(0);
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
    if (!motion()) stepLight(0);
    draw();
  }

  return {
    /** Where the ball is along the track, 0 (far left) to 1 (at the
        pole), from the section's scroll. */
    setProgress(p: number) {
      if (destroyed) return;
      progress = clamp01(p);
      if (progress >= LIGHT.on) target = 1;
      else if (progress < LIGHT.off) target = 0;
      drawSoon();
    },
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
