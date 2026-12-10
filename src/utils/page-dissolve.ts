/**
 * A page breaking up into code as it leaves, and building back out of code
 * as the next one arrives, the way the Services deck's cards dissolve
 * (src/utils/dissolve.ts), over the whole screen. Leaving, the page goes
 * cell by cell from the bottom of the screen up, in ragged patches, every
 * cell leaving a character behind that drifts down and to the left, turns
 * green and fades. Arriving, the same plays backwards: the characters drift
 * back in, pale again, and settle into the page, top first. Used by Barba's
 * page changes (src/components/Global/Barba.astro).
 *
 * The page is broken up through a CSS mask, as the deck's cards are: one
 * tall strip, every step of the dissolve stacked in it, a pixel per cell,
 * scaled up crisply; each frame only moves it to the step it is at. The
 * characters are drawn on a canvas over everything. Where the page shows an
 * image (or a video, or a canvas such as the hero's cubes), each cell of it
 * comes away as a real piece of the image, carried off the same way as it
 * turns into its character.
 */
import { patches, rgb } from "@/utils/dissolve.ts";

/** One character per cell, in CSS px: a little larger than the deck's,
    as the whole screen goes. */
const CELL = { w: 11, h: 16 };
/** A cell fades over 1 / EDGE of the dissolve rather than blinking out. */
const EDGE = 10;
/** Share of the dissolve a released character stays visible. */
const LIFE = 0.3;
/** Steps in the mask strip, from whole to gone. */
const STEPS = 90;
/** Steps in the characters' colour, from pale to green. */
const SHADES = 8;
/** Share of the cells that leave a character, so the screen stays light
    enough to draw smoothly. (Every cell of an image leaves a piece.) */
const SHARE = 0.45;
/** Share of its way a piece of an image takes to fade into its character. */
const PIECE = 0.6;
const CHARS = "@%#*+=-:.xoMWqtc$&";
/** Where the dissolve is over: every cell gone and the last character
    faded. (It is measured 0 to 1, as the deck's is; past this nothing
    moves.) */
const GONE = 1 - 1 / EDGE;
/** Where every cell is gone and only characters are left in the air. */
const CLEAR = 1 - LIFE;
/** Where a page arriving starts: its characters already in the air, the
    faintest part of their way skipped, so the screen is never long empty
    between two pages. */
const ARRIVE = CLEAR + 0.1;
/** Past its own length, the longest a dissolve may take to finish (a tab
    in the background draws no frames) before it is taken as done. */
const SLACK = 1500;

type Cell = {
  /* Its place in the grid, row by row. */
  i: number;
  x: number;
  y: number;
  t: number;
  /* Whether it leaves a character. */
  glyph: boolean;
  /* Where its character goes from the cell, at the end of its way. */
  dx: number;
  dy: number;
  shade: number;
  char: number;
};

type Plan = {
  width: number;
  height: number;
  columns: number;
  rows: number;
  /** Every cell, sorted by when it goes, and those times. */
  flying: Cell[];
  times: Float64Array;
  /** The mask strip, as a data URL, decoded. */
  strip: string;
};

/* The next dissolve, made ahead for the screen's size, so a click starts
   it at once. */
let ahead: { size: string; plan: Promise<Plan> } | null = null;
const screenSize = () =>
  `${document.documentElement.clientWidth || innerWidth}x${innerHeight}`;

/** Makes the next dissolve ready ahead of time, for the screen as it is
    now, while the page is idle. Safe to call again: it only remakes it
    when the size has changed. */
export function prepareDissolve() {
  const size = screenSize();
  if (ahead?.size === size) return;
  const made = { size, plan: plan() };
  made.plan.catch(() => {
    if (ahead === made) ahead = null;
  });
  ahead = made;
}

/* The dissolve made ahead, if it fits the screen, or a new one; either way
   the next one is made afresh, so no two page changes are alike. The page
   arriving plays back the one the page leaving used. */
let used: { size: string; plan: Promise<Plan> } | null = null;
function takePlan(arriving: boolean) {
  const size = screenSize();
  if (arriving && used?.size === size) return used.plan;
  const ready = ahead?.size === size ? ahead.plan : plan();
  ahead = null;
  used = arriving ? null : { size, plan: ready };
  return ready;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Longest a click waits for its dissolve to be ready, in ms; past it the
    page changes without one. */
const READY = 600;

/* The first index whose time is above `value`. */
function after(times: Float64Array, value: number) {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/* Each cell's moment: the bottom of the screen first, in ragged patches,
   all gone with room for the last characters to fade (as in the deck). Then
   the strip: every step one under the other, a cell kept while the
   dissolve is still ahead of it, fading over 1 / EDGE of it. */
async function plan(): Promise<Plan> {
  const width = document.documentElement.clientWidth || innerWidth;
  const height = innerHeight;
  const columns = Math.ceil(width / CELL.w);
  const rows = Math.ceil(height / CELL.h);
  const noise = patches(7, 5);
  const times = new Float64Array(columns * rows);
  let low = Infinity;
  let high = -Infinity;
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++, i++) {
      const u = (col + 0.5) / columns;
      const v = (row + 0.5) / rows;
      const t = 0.35 * noise(u, v) + 0.2 * Math.random() + 0.45 * (1 - v);
      times[i] = t;
      low = Math.min(low, t);
      high = Math.max(high, t);
    }
  }
  const flying: Cell[] = [];
  for (let i = 0; i < times.length; i++) {
    times[i] = 1 / EDGE + ((times[i] - low) / (high - low)) * (1 - LIFE - 1 / EDGE);
    const x = (i % columns) * CELL.w + CELL.w / 2;
    const y = Math.floor(i / columns) * CELL.h + CELL.h / 2;
    /* Down and to the left. */
    flying.push({
      i,
      x,
      y,
      t: times[i],
      glyph: Math.random() < SHARE,
      dx: -20 - 180 * Math.random(),
      dy: -10 + 70 * Math.random(),
      shade: Math.random(),
      char: Math.floor(Math.random() * CHARS.length),
    });
  }
  flying.sort((a, b) => a.t - b.t);

  const canvas = document.createElement("canvas");
  canvas.width = columns;
  canvas.height = rows * (STEPS + 1);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  const frame = ctx.createImageData(columns, rows);
  const data = frame.data;
  for (let step = 0; step <= STEPS; step++) {
    const d = step / STEPS;
    for (let i = 0; i < times.length; i++) {
      const kept = Math.max(0, Math.min(1, EDGE * (times[i] - d)));
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255;
      data[i * 4 + 3] = Math.round(kept * 255);
    }
    ctx.putImageData(frame, 0, step * rows);
  }
  /* Encoded straight away: `toBlob` waits for the page to be idle, which a
     busy page can put off for a second. */
  const strip = canvas.toDataURL("image/png");
  const image = new Image();
  image.src = strip;
  /* Decoded before it goes on, so the page doesn't blink out for a frame;
     a page in the background may never get round to it, so not for long. */
  await Promise.race([image.decode().catch(() => {}), wait(250)]);
  return {
    width,
    height,
    columns,
    rows,
    flying,
    times: Float64Array.from(flying, (cell) => cell.t),
    strip,
  };
}

/* The images on screen in `page`, as they are now: drawn into one picture
   of the screen, and which cells they cover. */
type Pieces = { shot: HTMLCanvasElement; scale: number; covered: Uint8Array };

/* Where an image's picture is drawn in its box, by its `object-fit` and
   `object-position`. */
function fitted(box: DOMRect, width: number, height: number, style: CSSStyleDeclaration) {
  const fit = style.objectFit;
  if (!width || !height || !fit || fit === "fill")
    return { x: box.left, y: box.top, w: box.width, h: box.height };
  const cover = Math.max(box.width / width, box.height / height);
  const contain = Math.min(box.width / width, box.height / height);
  const scale =
    fit === "cover" ? cover : fit === "contain" ? contain : fit === "none" ? 1 : Math.min(1, contain);
  const w = width * scale;
  const h = height * scale;
  const [px, py] = style.objectPosition.split(" ");
  const place = (value: string | undefined, free: number) =>
    value?.endsWith("%") ? (free * parseFloat(value)) / 100 : value ? parseFloat(value) || 0 : free / 2;
  return { x: box.left + place(px, box.width - w), y: box.top + place(py, box.height - h), w, h };
}

const overlap = (a: Box, b: Box): Box | null => {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
};
type Box = { left: number; top: number; right: number; bottom: number };

function capture(page: HTMLElement, p: Plan): Pieces | null {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const scale = p.width * p.height * dpr * dpr <= 8e6 ? dpr : 1;
  const shot = document.createElement("canvas");
  shot.width = Math.round(p.width * scale);
  shot.height = Math.round(p.height * scale);
  const ctx = shot.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);
  const covered = new Uint8Array(p.columns * p.rows);
  const screen: Box = { left: 0, top: 0, right: p.width, bottom: p.height };
  let any = false;
  page.querySelectorAll<HTMLElement>("img, video, canvas").forEach((element) => {
    const source = element as HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
    const [width, height] =
      source instanceof HTMLImageElement
        ? source.complete
          ? [source.naturalWidth, source.naturalHeight]
          : [0, 0]
        : source instanceof HTMLVideoElement
          ? source.readyState >= 2
            ? [source.videoWidth, source.videoHeight]
            : [0, 0]
          : [source.width, source.height];
    if (!width || !height) return;
    const box = element.getBoundingClientRect();
    let shown = overlap(box, screen);
    /* Clipped by any box around it that hides its overflow, and only as
       opaque as it and those around it are. */
    let opacity = 1;
    for (let around: HTMLElement | null = element; shown && around && around !== page.parentElement; around = around.parentElement) {
      const style = getComputedStyle(around);
      opacity *= Number(style.opacity);
      if (around !== element && (style.overflowX !== "visible" || style.overflowY !== "visible"))
        shown = overlap(shown, around.getBoundingClientRect());
    }
    if (!shown || opacity < 0.05) return;
    const at = fitted(box, width, height, getComputedStyle(element));
    const drawn = overlap(shown, { left: at.x, top: at.y, right: at.x + at.w, bottom: at.y + at.h });
    if (!drawn) return;
    try {
      ctx.save();
      ctx.beginPath();
      ctx.rect(drawn.left, drawn.top, drawn.right - drawn.left, drawn.bottom - drawn.top);
      ctx.clip();
      ctx.globalAlpha = opacity;
      ctx.drawImage(source, at.x, at.y, at.w, at.h);
      ctx.restore();
    } catch {
      ctx.restore();
      return;
    }
    any = true;
    /* The cells whose middle it covers. */
    const col0 = Math.max(0, Math.ceil(drawn.left / CELL.w - 0.5));
    const col1 = Math.min(p.columns - 1, Math.floor(drawn.right / CELL.w - 0.5));
    const row0 = Math.max(0, Math.ceil(drawn.top / CELL.h - 0.5));
    const row1 = Math.min(p.rows - 1, Math.floor(drawn.bottom / CELL.h - 0.5));
    for (let row = row0; row <= row1; row++)
      covered.fill(1, row * p.columns + col0, row * p.columns + col1 + 1);
  });
  return any ? { shot, scale, covered } : null;
}

/* The images on screen in `page` that are still loading, given a moment
   to come in, so a page arriving breaks out of its real pictures. */
function imagesIn(page: HTMLElement, most: number) {
  const loading = [...page.querySelectorAll("img")].filter((image) => {
    if (image.complete) return false;
    const box = image.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight && box.width > 0;
  });
  if (loading.length === 0) return Promise.resolve();
  return Promise.race([Promise.all(loading.map((image) => image.decode().catch(() => {}))), wait(most)]);
}

const MASK = [
  "mask-image",
  "-webkit-mask-image",
  "mask-size",
  "-webkit-mask-size",
  "mask-position",
  "-webkit-mask-position",
  "mask-repeat",
  "-webkit-mask-repeat",
  "image-rendering",
];

/* Plays a dissolve on `page` over `duration` ms: away, from whole (0) to
   gone (GONE), or arriving, back from gone to whole. Leaving, it resolves
   as soon as the page is all gone, its last characters fading on their own
   over the next page's arrival; arriving, once the page is whole. */
async function play(
  page: HTMLElement,
  duration: number,
  arriving: boolean,
  shown: () => void,
): Promise<void> {
  const [p] = await Promise.all([
    Promise.race([takePlan(arriving).catch(() => null), wait(READY).then(() => null)]),
    arriving ? imagesIn(page, 300) : null,
  ]);
  if (!p) {
    shown();
    return;
  }
  const pieces = capture(page, p);
  const from = arriving ? ARRIVE : 0;
  const to = arriving ? 0 : GONE;
  const style = getComputedStyle(document.documentElement);
  const paper = rgb(style.getPropertyValue("--light-100").trim(), [244, 244, 244]);
  const green = rgb(style.getPropertyValue("--brand-500").trim(), [123, 213, 45]);
  /* Characters start pale, between white and the green. */
  const mint = paper.map((value, k) => Math.round(value + (green[k] - value) * 0.45));
  const shades = Array.from({ length: SHADES }, (_, level) => {
    const mix = level / (SHADES - 1);
    return `rgb(${mint.map((value, k) => Math.round(value + (green[k] - value) * mix)).join(",")})`;
  });
  const font = style.getPropertyValue("--mono-family").trim() || "monospace";

  /* The strip on the page, its first step over the screen: where the
     screen is, in the page's own box. */
  const box = page.getBoundingClientRect();
  const left = -box.left;
  const top = -box.top;
  const css = page.style;
  const image = `url(${p.strip})`;
  const size = `${p.columns * CELL.w}px ${p.rows * CELL.h * (STEPS + 1)}px`;
  css.maskImage = image;
  css.webkitMaskImage = image;
  css.maskSize = size;
  css.webkitMaskSize = size;
  css.maskRepeat = "no-repeat";
  css.webkitMaskRepeat = "no-repeat";
  css.imageRendering = "pixelated";
  let current = -1;
  const at = (step: number) => {
    if (step === current) return;
    current = step;
    const position = `${left}px ${top - step * p.rows * CELL.h}px`;
    css.maskPosition = position;
    css.webkitMaskPosition = position;
  };
  at(Math.round(from * STEPS));
  shown();

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;z-index:200;pointer-events:none";
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(p.width * dpr);
  canvas.height = Math.round(p.height * dpr);
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `${CELL.h}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
  }

  /* The characters in flight, by shade: runs of [x, y, alpha, char]; and
     the pieces of images: runs of [cell, x, y, alpha, size]. */
  const batches: number[][] = Array.from({ length: SHADES }, () => []);
  const flight: number[] = [];
  const draw = (d: number) => {
    at(Math.round(d * STEPS));
    if (!ctx) return;
    ctx.clearRect(0, 0, p.width, p.height);
    batches.forEach((batch) => (batch.length = 0));
    flight.length = 0;
    /* Only the cells gone within the last LIFE of the dissolve are still in
       the air: each leaves as its cell starts to go, drifts left and a
       little down, wavering, and fades out green. A cell of an image goes
       as a piece of it, which turns into its character on the way. */
    const from = after(p.times, d + 1 / EDGE - LIFE);
    const to = after(p.times, d + 1 / EDGE);
    for (let n = from; n < to; n++) {
      const cell = p.flying[n];
      const piece = pieces?.covered[cell.i] === 1;
      if (!piece && !cell.glyph) continue;
      const a = (d - cell.t + 1 / EDGE) / LIFE;
      if (a < 0 || a >= 1) continue;
      const e = 1 - (1 - a) * (1 - a);
      const x = cell.x + cell.dx * e + Math.sin(a * 5 + cell.shade * 6.283) * 4;
      const y = cell.y + cell.dy * e;
      if (piece && a < PIECE) {
        const fade = 1 - a / PIECE;
        flight.push(n, x, y, fade * fade * (3 - 2 * fade), 1 - 0.3 * e);
      }
      if (!cell.glyph) continue;
      /* Out of a piece, the character comes in as the piece fades. */
      const alpha =
        Math.pow(1 - a, 1.4) * (0.45 + 0.55 * cell.shade) * (piece ? Math.min(1, a / (PIECE * 0.6)) : 1);
      const shade = Math.min(SHADES - 1, Math.floor(Math.min(1, a / 0.5) * SHADES));
      batches[shade].push(x, y, alpha, (cell.char + Math.floor(a * 7)) % CHARS.length);
    }
    if (pieces) {
      const { shot, scale } = pieces;
      for (let k = 0; k < flight.length; k += 5) {
        const cell = p.flying[flight[k]];
        const w = CELL.w * flight[k + 4];
        const h = CELL.h * flight[k + 4];
        ctx.globalAlpha = flight[k + 3];
        ctx.drawImage(
          shot,
          (cell.x - CELL.w / 2) * scale,
          (cell.y - CELL.h / 2) * scale,
          CELL.w * scale,
          CELL.h * scale,
          flight[k + 1] - w / 2,
          flight[k + 2] - h / 2,
          w,
          h,
        );
      }
    }
    batches.forEach((batch, level) => {
      if (batch.length === 0) return;
      ctx.fillStyle = shades[level];
      for (let i = 0; i < batch.length; i += 4) {
        ctx.globalAlpha = batch[i + 2];
        ctx.fillText(CHARS[batch[i + 3]], batch[i], batch[i + 1]);
      }
    });
    ctx.globalAlpha = 1;
  };

  /* Eased in and out (sine). Arriving, it is already moving as it starts,
     carrying on from the page that left, and settles slowly. */
  const sine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);
  const moving = sine(0.15);
  const ease = arriving
    ? (t: number) => (sine(0.15 + 0.85 * t) - moving) / (1 - moving)
    : sine;
  let clear = () => {};
  const cleared = new Promise<void>((resolve) => (clear = resolve));
  const ended = new Promise<void>((resolve) => {
    let frame = 0;
    let done = false;
    const begun = performance.now();
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(frame);
      clearTimeout(guard);
      draw(to);
      clear();
      resolve();
    };
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begun) / duration));
      const d = from + (to - from) * ease(t);
      draw(d);
      if (d >= CLEAR) clear();
      if (t < 1) frame = requestAnimationFrame(step);
      else finish();
    };
    const guard = window.setTimeout(finish, duration + SLACK);
    draw(from);
    frame = requestAnimationFrame(step);
  });
  ended.then(() => {
    canvas.remove();
    if (arriving) MASK.forEach((name) => page.style.removeProperty(name));
  });
  return arriving ? ended : cleared;
}

/**
 * Dissolves `page` into code over `duration` ms, from the bottom of the
 * screen up; resolves once it has gone, while its last characters still
 * fade. The part of `page` on screen is
 * what dissolves; it should not move meanwhile. Its children should keep
 * `image-rendering: auto`, so the crisp scaling of the mask does not reach
 * their own images.
 */
export function dissolveOut(page: HTMLElement, duration = 1200): Promise<void> {
  return play(page, duration, false, () => {});
}

/**
 * Builds `page` up out of code over `duration` ms, top first: the dissolve
 * the last page left with, played backwards. `page` should be hidden until
 * `shown` is called, the moment its mask is on; the mask comes off at the
 * end. Same conditions as `dissolveOut`.
 */
export function dissolveIn(page: HTMLElement, shown: () => void, duration = 1300): Promise<void> {
  return play(page, duration, true, shown);
}
