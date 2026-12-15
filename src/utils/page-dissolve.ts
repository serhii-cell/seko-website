/**
 * A page breaking up into code as it leaves, the way the Services deck's
 * cards dissolve (src/utils/dissolve.ts), over the whole screen. Used by
 * Barba's page changes (src/components/Global/Barba.astro), one of two ways
 * (`PAGE_WAY`):
 * - "middle": out of the middle of the screen to every side, as the loader's
 *   screen goes, every cell burning green as it does, its character thrown
 *   outwards.
 * - "bottom": from the bottom of the screen up, in ragged patches, every cell
 *   leaving a character behind that drifts off down and to the left, turns
 *   green and fades.
 *
 * It starts on the click itself: a canvas over everything, drawn in a worker
 * (src/utils/page-dissolve-pieces.ts) and so never held up by the page, has
 * the holes, as paper over the page, and the characters. Where the page shows
 * an image (or a video, or a canvas such as the hero's cubes), each cell of it
 * comes away as a real piece of the image, carried off the same way as it
 * turns into its character.
 *
 * The page itself isn't touched meanwhile: it stays where it is, under the
 * canvas, until the canvas's paper covers all of it (`dissolved()`), and the
 * next one starts to come in over the canvas. Then the old one can be taken
 * away unseen, and once there is nothing but the paper's own colour behind,
 * the paper goes too (`clearPaper()`). (It ran on a view transition once, so
 * both pages could show at a time. In a recording from Zen, which runs on
 * Firefox's engine, the old page's picture never showed: the screen was white
 * from the click on, before anything had dissolved.)
 *
 * The loader goes out of the middle too (`from` "screen"), out of its cube,
 * quickening to its end. There the canvas is the loader's
 * dark screen itself, with the page already behind it (`coverScreen()`), so
 * its holes show the page, whatever its colour.
 *
 * In a browser that can't draw in a worker, the page changes without it.
 */
import { gsap } from "@/utils/gsap.ts";
import { patches, rgb } from "@/utils/dissolve.ts";
import { nextFrame } from "@/utils/lifecycle.ts";
import type { Answered, Told } from "@/utils/page-dissolve-pieces.ts";

/** One piece per cell, in CSS px: the size of the deck's. */
const CELL = { w: 6, h: 9 };
/** The most of the screen, in square CSS px, at that size: on a larger one
    the pieces grow with it, so there are never too many. */
const AREA = 3.7e6;
/** The most real pixels the canvas has: past it, on a large sharp screen, it
    is drawn a little less sharp, so it stays smooth. */
const PIXELS = 9e6;
/** The square each character is drawn in, against its cell's height. */
const TILE = 12 / 9;
/** Share of the cells that leave a character. (Every cell of an image
    leaves a piece.) */
const SHARE = 0.35;
const CHARS = "@%#*+=-:.xoMWqtc$&";
/** The cells start to go one after another, evenly, over `SPREAD` ms, and
    each fades on its own ease over `FADE` ms, as Osmo staggers things: one
    ease over the lot turns most of the screen white at once, in its quick
    middle, which shows as a flash. */
const SPREAD = { bottom: 520, middle: 420, screen: 420 };
const FADE = { bottom: 340, middle: 240, screen: 240 };
/** How long a piece is in the air, in ms (some a little less or more). */
const FLIGHT = { bottom: 1150, middle: 850, screen: 850 };
/** Where it starts to go: a page from the bottom of the screen up, or out of
    its middle; the loader's screen out of its middle. */
export type From = "bottom" | "middle" | "screen";
/** The way pages go: "middle", or "bottom" for the one before it. */
export const PAGE_WAY: From = "middle";

const ease = gsap.parseEase("osmo-soft");
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Plan = {
  id: number;
  width: number;
  height: number;
  cell: { w: number; h: number };
  columns: number;
  rows: number;
  from: From;
  /** How long it takes the page to be all gone, in ms. */
  gone: number;
  /** Out of the middle: by when each ring round it, `RING` px wide, is all
      paper, in ms. */
  open: Float32Array | null;
};
/** The width of those rings, in px. */
const RING = 12;

/* The canvas the dissolve is drawn on, and the worker that draws on it: one
   for the whole visit, made the first time it is needed. */
type Stage = { canvas: HTMLCanvasElement; worker: Worker };
let stage: Stage | null | undefined;
/* The dissolve under way, if any. */
let playing = 0;

const cellSize = () => {
  const k = Math.max(1, Math.sqrt((innerWidth * innerHeight) / AREA));
  return { w: Math.round(CELL.w * k), h: Math.round(CELL.h * k) };
};

function getStage(): Stage | null {
  if (stage !== undefined) return stage;
  stage = null;
  if (
    typeof Worker === "undefined" ||
    typeof OffscreenCanvas === "undefined" ||
    !("transferControlToOffscreen" in HTMLCanvasElement.prototype)
  )
    return null;
  const font =
    getComputedStyle(document.documentElement).getPropertyValue("--mono-family").trim() ||
    "monospace";
  /* The characters, side by side in one picture. */
  const tile = Math.round(cellSize().h * TILE);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const size = tile * dpr;
  const sheet = new OffscreenCanvas(size * CHARS.length, size);
  const ctx = sheet.getContext("2d");
  if (!ctx) return null;
  ctx.font = `${cellSize().h * dpr * 1.15}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  [...CHARS].forEach((char, index) => ctx.fillText(char, (index + 0.5) * size, size / 2));
  const glyphs = sheet.transferToImageBitmap();

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;z-index:200;pointer-events:none";
  const worker = new Worker(new URL("./page-dissolve-pieces.ts", import.meta.url), {
    type: "module",
  });
  const offscreen = canvas.transferControlToOffscreen();
  const told: Told = { kind: "stage", canvas: offscreen, glyphs, count: CHARS.length, tile };
  worker.postMessage(told, [offscreen, glyphs]);
  stage = { canvas, worker };
  return stage;
}

/* The worker's answer of one kind, to one plan. */
function answer<K extends Answered["kind"]>(worker: Worker, kind: K, id: number) {
  return new Promise<Extract<Answered, { kind: K }>>((resolve, reject) => {
    const heard = ({ data }: MessageEvent<Answered>) => {
      if (data.kind !== kind || data.id !== id) return;
      off();
      resolve(data as Extract<Answered, { kind: K }>);
    };
    const failed = () => {
      off();
      reject(new Error("No worker"));
    };
    const off = () => {
      worker.removeEventListener("message", heard);
      worker.removeEventListener("error", failed);
    };
    worker.addEventListener("message", heard);
    worker.addEventListener("error", failed);
  });
}

/* The next dissolve, made ahead for the screen's size, so a click starts
   it at once. */
let ahead: { kind: string; plan: Plan } | null = null;
const screenSize = () =>
  `${document.documentElement.clientWidth || innerWidth}x${innerHeight}@${devicePixelRatio}`;

function getPlan(from: From) {
  const kind = `${from} ${screenSize()}`;
  if (ahead?.kind === kind) return ahead.plan;
  const made = plan(from);
  ahead = made && { kind, plan: made };
  return made;
}

/** Makes the next dissolve ready ahead of time, for the screen as it is
    now. Safe to call again: it only remakes it when the size has changed. */
export function prepareDissolve(from: From = PAGE_WAY) {
  if (!playing) getPlan(from);
}

/**
 * Puts the loader's dark screen up as a canvas, right after `behind` (which
 * it looks just like, and which can go once it is there), for
 * `startDissolve(null, "screen")` to break up. Answers whether it is there.
 */
export async function coverScreen(behind: HTMLElement) {
  if (playing) return false;
  const p = getPlan("screen");
  if (!p || !stage) return false;
  const there = answer(stage.worker, "ready", p.id).then(
    () => true,
    () => false,
  );
  arm(null, p, behind);
  if (!(await Promise.race([there, wait(2500).then(() => false)]))) return false;
  await shown();
  return true;
}

/** Takes that screen away again, whole. */
export function uncoverScreen() {
  if (!playing) stage?.canvas.remove();
}

/* The images last taken: for which dissolve, and where the page was. */
let taken = { id: 0, y: 0 };

/** Puts the stage up and takes the images of `page`, as the button goes
    down on a link, so the click that follows has nothing left to wait for. */
export function armDissolve(page: HTMLElement) {
  if (playing) return;
  const p = getPlan(PAGE_WAY);
  if (p) arm(page, p);
}

function arm(page: HTMLElement | null, p: Plan, behind?: HTMLElement) {
  if (!stage) return;
  const { canvas, worker } = stage;
  canvas.style.width = `${p.width}px`;
  canvas.style.height = `${p.height}px`;
  canvas.style.zIndex = page ? "200" : "auto";
  if (behind) behind.after(canvas);
  else if (!canvas.isConnected || (page && canvas.parentElement !== document.body))
    document.body.append(canvas);
  if (taken.id === p.id && Math.abs(taken.y - scrollY) < 1) return;
  taken = { id: p.id, y: scrollY };
  if (!page) return;
  const { shot, covered } = capture(page, p);
  const told: Told = { kind: "images", shot, covered };
  worker.postMessage(told, shot ? [shot, covered.buffer] : [covered.buffer]);
}

/* Waits until what the page is now is on screen. A frame being drawn isn't
   enough: it may take the browser a few more to show it. But an animation
   the graphics card runs isn't ready before its first frame is up. */
export async function shown() {
  const sign = document.createElement("i");
  sign.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;will-change:opacity;pointer-events:none";
  document.body.append(sign);
  const animation = sign.animate({ opacity: [0, 0.01] }, 1000);
  await Promise.race([animation.ready.catch(() => {}), wait(400)]);
  await nextFrame();
  animation.cancel();
  sign.remove();
}

/* When each cell starts to go: the bottom of the screen first, or its middle,
   with a ragged edge; and where its piece goes. The worker keeps them. */
let plans = 0;
function plan(from: From): Plan | null {
  const set = getStage();
  if (!set) return null;
  const id = ++plans;
  const width = document.documentElement.clientWidth || innerWidth;
  const height = innerHeight;
  const cell = cellSize();
  const columns = Math.ceil(width / cell.w);
  const rows = Math.ceil(height / cell.h);
  const noise = patches(7, 5);
  const times = new Float32Array(columns * rows);
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++, i++) {
      const u = (col + 0.5) / columns;
      const v = (row + 0.5) / rows;
      const along =
        from === "bottom"
          ? 1 - v
          : Math.hypot(u - 0.5, ((v - 0.5) * height) / width) / Math.hypot(0.5, (0.5 * height) / width);
      /* Less ragged out of the middle, and round to begin with, or it reads
         as beside the cube. */
      const ragged = from === "bottom" ? 0.26 : 0.18;
      const patchy = from === "bottom" ? 1 : Math.min(1, along / 0.5);
      times[i] = ragged * patchy * noise(u, v) + 0.06 * Math.random() + (0.94 - ragged) * along;
    }
  }
  const order = Array.from(times, (_, index) => index).sort((a, b) => times[a] - times[b]);
  order.forEach((index, place) => {
    /* Evenly, cell by cell. Out of the middle that would slow down towards
       the edges, as there are ever more cells to go through on the way: its
       front speeds up instead. */
    const share = place / order.length;
    times[index] = (from === "bottom" ? share : share ** 0.4) * SPREAD[from];
  });
  const gone = SPREAD[from] + FADE[from];
  /* Out of the middle: when each ring round it is all paper, its last cells
     gone (a few stragglers aside), and no sooner than any ring inside it. */
  let open: Float32Array | null = null;
  if (from === "middle") {
    const rings: number[][] = [];
    for (let i = 0; i < times.length; i++) {
      const x = ((i % columns) + 0.5) * cell.w - width / 2;
      const y = (Math.floor(i / columns) + 0.5) * cell.h - height / 2;
      (rings[Math.floor(Math.hypot(x, y) / RING)] ??= []).push(times[i] + FADE[from]);
    }
    open = new Float32Array(rings.length);
    let latest = 0;
    rings.forEach((ring, index) => {
      ring.sort((a, b) => a - b);
      latest = Math.max(latest, ring[Math.floor((ring.length - 1) * 0.97)]);
      open![index] = latest;
    });
  }
  /* Off to the left, and mostly down; or away from the middle. Never much
     further in a frame than a piece is wide, or its way looks like sparks. */
  const drift = (x: number, y: number) => {
    if (from === "bottom") return [-30 - 130 * Math.random(), -15 + 60 * Math.random()];
    const way = Math.atan2(y - height / 2, x - width / 2) + (Math.random() - 0.5) * 0.9;
    const far = 40 + 150 * Math.random();
    return [Math.cos(way) * far, Math.sin(way) * far];
  };
  const cells = new Float32Array(times.length * 8);
  for (let i = 0; i < times.length; i++) {
    const x = ((i % columns) + 0.5) * cell.w;
    const y = (Math.floor(i / columns) + 0.5) * cell.h;
    cells.set(
      [
        x,
        y,
        ...drift(x, y),
        Math.random(),
        Math.floor(Math.random() * CHARS.length),
        Math.random() < SHARE ? 1 : 0,
        times[i],
      ],
      i * 8,
    );
  }
  const told: Told = {
    kind: "plan",
    id,
    columns,
    rows,
    gone,
    fade: FADE[from],
    ease: Float32Array.from({ length: 501 }, (_, index) => ease(index / 500)),
    width,
    height,
    dpr: Math.min(devicePixelRatio || 1, 2, Math.sqrt(PIXELS / (width * height))),
    cell,
    times,
    cells,
    screen: from === "screen" ? getColours(from).ink : null,
  };
  set.worker.postMessage(told, [times.buffer, cells.buffer]);

  return { id, width, height, cell, columns, rows, from, gone, open };
}

/* The images on screen in `page`, as they are now: drawn into one picture
   of the screen, and which cells they cover. */
type Pieces = { shot: ImageBitmap | null; covered: Uint8Array };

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

/* The shade over a work card's picture (Card), so a piece of the picture is
   as dark as it was on the page. */
function shade(ctx: OffscreenCanvasRenderingContext2D, element: HTMLElement) {
  const { left, top, width, height } = element.getBoundingClientRect();
  if (top > innerHeight || top + height < 0) return;
  const inside = /^linear-gradient\((.*)\)$/.exec(getComputedStyle(element).backgroundImage)?.[1];
  const stops = inside?.split(/,\s*(?![^(]*\))/).map((stop) => /^(.+) ([\d.]+)%$/.exec(stop));
  if (!stops?.every((stop) => stop)) return;
  const gradient = ctx.createLinearGradient(0, top, 0, top + height);
  try {
    stops.forEach((stop) => gradient.addColorStop(Number(stop![2]) / 100, stop![1]));
  } catch {
    return;
  }
  /* Over what is drawn there, never past it. */
  ctx.globalCompositeOperation = "source-atop";
  ctx.fillStyle = gradient;
  ctx.fillRect(left, top, width, height);
  ctx.globalCompositeOperation = "source-over";
}

function capture(page: HTMLElement, p: Plan): Pieces {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const scale = p.width * p.height * dpr * dpr <= 8e6 ? dpr : 1;
  const shot = new OffscreenCanvas(Math.round(p.width * scale), Math.round(p.height * scale));
  const ctx = shot.getContext("2d");
  const covered = new Uint8Array(p.columns * p.rows);
  if (!ctx) return { shot: null, covered };
  ctx.scale(scale, scale);
  const screen: Box = { left: 0, top: 0, right: p.width, bottom: p.height };
  let any = false;
  page.querySelectorAll<HTMLElement>("img, video, canvas, .card_shade").forEach((element) => {
    if (element.matches(".card_shade")) return shade(ctx, element);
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
    const col0 = Math.max(0, Math.ceil(drawn.left / p.cell.w - 0.5));
    const col1 = Math.min(p.columns - 1, Math.floor(drawn.right / p.cell.w - 0.5));
    const row0 = Math.max(0, Math.ceil(drawn.top / p.cell.h - 0.5));
    const row1 = Math.min(p.rows - 1, Math.floor(drawn.bottom / p.cell.h - 0.5));
    for (let row = row0; row <= row1; row++)
      covered.fill(1, row * p.columns + col0, row * p.columns + col1 + 1);
  });
  try {
    return { shot: any ? shot.transferToImageBitmap() : null, covered };
  } catch {
    return { shot: null, covered: covered.fill(0) };
  }
}

/* The dissolve's colours, in RGB, as the page behind it is now. */
type Colours = Pick<Extract<Told, { kind: "play" }>, "deep" | "green" | "paper" | "ember">;
function getColours(from: From, into: Into = "light"): Colours & { ink: number[] } {
  const style = getComputedStyle(document.documentElement);
  const named = (name: string, otherwise: number[]) =>
    rgb(style.getPropertyValue(name).trim(), otherwise);
  const ink = named("--dark-900", [13, 13, 13]);
  const green = named("--brand-500", [123, 213, 45]);
  const white = named("--light-100", [255, 255, 255]);
  const mix = (a: number[], b: number[], share: number) =>
    a.map((value, k) => Math.round(value + (b[k] - value) * share));
  /* Into a dark page there is no white to see it by: the characters set off
     bright. */
  const dark = from === "screen" ? named("--background", ink)[1] < 128 : into === "dark";
  /* And out of the middle the cells burn green as they go: into white the
     brand's own green, as a darker one would look dirty on it. (The loader's
     screen burns only over a dark page.) */
  const burns = from === "middle" || (from === "screen" && dark);
  return {
    ink,
    /* Characters start as a dark green, to show on the white the page goes
       into. */
    deep: dark ? mix(white, green, 0.35) : mix(ink, green, 0.4),
    green,
    paper: dark ? ink : white,
    ember: burns ? (dark ? mix(ink, green, 0.75) : green) : null,
  };
}

/** What the page goes into: the colour of the next one. */
export type Into = "light" | "dark";

/* The dissolve that has set out: when its paper covers the whole page. */
let begun: { id: number; covered: Promise<unknown> } | null = null;

/**
 * Starts to dissolve `page` into code, into the colour of the next one; or,
 * with no page, the loader's screen (`coverScreen()`), from "screen". Call it
 * first thing on the click, before anything on the page changes: then it has
 * nothing to wait for. Returns when it began, how long the page takes to go,
 * in ms, and when the last piece has landed; null where it can't.
 */
export function startDissolve(page: HTMLElement | null, from: From = PAGE_WAY, into: Into = "light") {
  begun = null;
  const p = getPlan(from);
  if (!p || !stage) return null;
  /* The next one is made afresh, so no two page changes are alike. */
  ahead = null;
  const { canvas, worker } = stage;
  arm(page, p);
  playing = p.id;
  const over = answer(worker, "over", p.id);
  const landed = () => {
    if (playing !== p.id) return;
    playing = 0;
    canvas.remove();
  };
  const told: Told = {
    kind: "play",
    id: p.id,
    life: FLIGHT[from],
    length: SPREAD[from] + FLIGHT[from] * 1.2,
    ...getColours(from, into),
  };
  /* At the latest a while after it should be; at once where it can't draw. */
  const covered = Promise.race([answer(worker, "covered", p.id), over, wait(p.gone + 1500)]);
  covered.catch(() => {});
  worker.postMessage(told);
  begun = { id: p.id, covered };
  const at = performance.now();
  /** How far out from the middle of the screen it is all paper, `ms` after
      it began, in px: what of the next page can show there already. */
  const openAt = (ms: number) => {
    if (!p.open) return ms >= p.gone ? Infinity : 0;
    let ring = 0;
    while (ring < p.open.length && p.open[ring] <= ms) ring++;
    return ring >= p.open.length ? Infinity : ring * RING;
  };
  return { at, gone: p.gone, landed: over.then(landed, landed), openAt };
}

/** Once all of the page is under paper, or the loader's screen gone: at once
    where nothing dissolves. */
export async function dissolved() {
  await begun?.covered.catch(() => {});
}

/** Takes the paper off again, once what is behind it is its own colour, and
    on screen. */
export async function clearPaper() {
  if (!begun || !stage) return;
  const { id } = begun;
  begun = null;
  if (playing !== id) return;
  const bare = answer(stage.worker, "uncovered", id).catch(() => {});
  stage.worker.postMessage({ kind: "uncover", id } satisfies Told);
  await Promise.race([bare, wait(400)]);
  await nextFrame();
}
