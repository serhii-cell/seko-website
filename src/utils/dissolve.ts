/**
 * Cards that dissolve into ASCII as they drop out of a deck. While a card's
 * `yPercent` runs from 0 to `drop` (as a scroll-driven timeline moves it), it
 * breaks away cell by cell from its bottom edge up, and every cell that goes
 * leaves a character behind that drifts down and to the left, turns green
 * and fades. Everything follows the card's position, so it stops when the
 * scroll stops and rebuilds when it scrolls back.
 *
 * The characters show only on the page around the deck, never over the
 * cards still in it.
 *
 * Kept cheap so the deck scrolls smoothly:
 * - The card breaks up through a CSS mask: one tall strip per card, made
 *   once in the background, every step of the dissolve stacked in it, a
 *   pixel per cell, scaled up crisply. It goes on once and stays; each frame
 *   only moves it to the step it is at. (An SVG filter did this before, and
 *   made the browser redraw the whole card through it every frame. Swapping
 *   one mask image for another each step made the card blink out for a
 *   frame whenever the browser had not taken the new one up yet.)
 * - Each frame looks only at the cells whose characters are in flight
 *   (they are sorted by when they go), and draws them in a few colour
 *   batches.
 */
import { gsap } from "@/utils/gsap.ts";

/** One character per cell, in CSS px. */
const CELL = { w: 6, h: 9 };
/** Share of a card's drop before it starts to break up: about halfway. */
const START = 0.5;
/** Share of the dissolve a released character stays visible. */
const LIFE = 0.3;
/** Extra room around a card, for anything drawn past its edges. */
const PAD = 16;
/** A cell fades over 1 / EDGE of the dissolve rather than blinking out. */
const EDGE = 10;
/** How many steps in a card's mask strip, from whole to gone: each cell's
    fade spans six. */
const STEPS = 60;
/** Steps in the characters' colour, from pale to green. */
const SHADES = 8;
const CHARS = "@%#*+=-:.xoMWqtc$&";

type Cell = {
  col: number;
  row: number;
  x: number;
  y: number;
  t: number;
  drift: number;
  fall: number;
  shade: number;
  char: number;
  inside: boolean;
};

type Piece = {
  card: HTMLElement;
  /** The cells inside the card, sorted by when they go, and those times. */
  flying: Cell[];
  times: Float64Array;
  columns: number;
  rows: number;
  /** The mask strip once made and decoded (a blob URL), and the image
      holding it decoded. */
  strip: string | null;
  image: HTMLImageElement | null;
  /** Bumped on each new size, so masks still being made for an old one are
      thrown away. */
  version: number;
  step: number;
  w: number;
  h: number;
  on: boolean;
  d: number;
};

/* Smooth value noise on a coarse grid, so cells break away in patches. */
export function patches(columns: number, rows: number) {
  const grid = Array.from({ length: (columns + 1) * (rows + 1) }, () => Math.random());
  const at = (i: number, j: number) =>
    grid[Math.min(j, rows) * (columns + 1) + Math.min(i, columns)];
  const smooth = (f: number) => f * f * (3 - 2 * f);
  return (u: number, v: number) => {
    const x = u * columns;
    const y = v * rows;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

/* The moment each cell breaks away: the bottom edge, which leads the drop,
   first, in ragged patches, all done with room for the last characters to
   fade before the card is gone. */
function makeCells(columns: number, rows: number, w: number, h: number) {
  const noise = patches(7, 5);
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const x = col * CELL.w - PAD;
      const y = row * CELL.h - PAD;
      const u = (col + 0.5) / columns;
      const v = (row + 0.5) / rows;
      cells.push({
        col,
        row,
        x,
        y,
        t: 0.35 * noise(u, v) + 0.2 * Math.random() + 0.45 * (1 - v),
        drift: Math.random(),
        fall: Math.random(),
        shade: Math.random(),
        char: Math.floor(Math.random() * CHARS.length),
        inside: x >= 0 && y >= 0 && x + CELL.w <= w && y + CELL.h <= h,
      });
    }
  }
  let low = Infinity;
  let high = -Infinity;
  cells.forEach(({ t }) => {
    low = Math.min(low, t);
    high = Math.max(high, t);
  });
  /* Shifted by the soft edge, so the first cells are whole at the start. */
  cells.forEach((cell) => {
    cell.t = 1 / EDGE + ((cell.t - low) / (high - low)) * (1 - LIFE - 1 / EDGE);
  });
  return cells;
}

/* The mask strip for a piece: every step of the dissolve, one under the
   other, a pixel per cell. A cell is kept while the dissolve is still ahead
   of it, fading over 1 / EDGE of it. Made a few steps at a time, off the
   busy moments, then put on the card once it has been decoded. */
function makeStrip(piece: Piece, cells: Cell[]) {
  const version = ++piece.version;
  if (piece.strip) URL.revokeObjectURL(piece.strip);
  piece.strip = null;
  piece.image = null;
  const canvas = document.createElement("canvas");
  canvas.width = piece.columns;
  canvas.height = piece.rows * (STEPS + 1);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const frame = ctx.createImageData(piece.columns, piece.rows);
  const later = (callback: () => void) =>
    "requestIdleCallback" in window ? requestIdleCallback(callback, { timeout: 200 }) : setTimeout(callback, 16);
  const make = (from: number) => {
    if (version !== piece.version) return;
    const to = Math.min(STEPS, from + 9);
    for (let step = from; step <= to; step++) {
      const d = step / STEPS;
      const data = frame.data;
      for (const cell of cells) {
        const i = (cell.row * piece.columns + cell.col) * 4;
        const kept = Math.max(0, Math.min(1, EDGE * (cell.t - d)));
        data[i] = data[i + 1] = data[i + 2] = 255;
        data[i + 3] = Math.round(kept * 255);
      }
      ctx.putImageData(frame, 0, step * piece.rows);
    }
    if (to < STEPS) return later(() => make(to + 1));
    canvas.toBlob((blob) => {
      if (version !== piece.version || !blob) return;
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.src = url;
      image
        .decode()
        .catch(() => {})
        .then(() => {
          if (version !== piece.version) return URL.revokeObjectURL(url);
          piece.strip = url;
          piece.image = image;
          mask(piece);
        });
    });
  };
  later(() => make(0));
}

function measure(piece: Piece) {
  const w = piece.card.offsetWidth;
  const h = piece.card.offsetHeight;
  if (w === 0 || (w === piece.w && h === piece.h)) return;
  piece.w = w;
  piece.h = h;
  piece.columns = Math.ceil((w + PAD * 2) / CELL.w);
  piece.rows = Math.ceil((h + PAD * 2) / CELL.h);
  const cells = makeCells(piece.columns, piece.rows, w, h);
  piece.flying = cells.filter((cell) => cell.inside).sort((a, b) => a.t - b.t);
  piece.times = Float64Array.from(piece.flying, (cell) => cell.t);
  piece.step = -1;
  unmask(piece);
  makeStrip(piece, cells);
}

/* The strip on the card, for good, at the whole card's step: sized so
   each pixel is one cell, crisp. From then on only its position changes. */
function mask(piece: Piece) {
  if (!piece.strip) return;
  const style = piece.card.style;
  const image = `url(${piece.strip})`;
  const size = `${piece.columns * CELL.w}px ${piece.rows * CELL.h * (STEPS + 1)}px`;
  style.maskImage = image;
  style.webkitMaskImage = image;
  style.maskSize = size;
  style.webkitMaskSize = size;
  style.maskRepeat = "no-repeat";
  style.webkitMaskRepeat = "no-repeat";
  style.imageRendering = "pixelated";
  piece.step = -1;
  at(piece, 0);
}

/* The strip moved to a step. */
function at(piece: Piece, step: number) {
  if (step === piece.step) return;
  piece.step = step;
  const position = `${-PAD}px ${-PAD - step * piece.rows * CELL.h}px`;
  piece.card.style.maskPosition = position;
  piece.card.style.webkitMaskPosition = position;
}

function unmask(piece: Piece) {
  const style = piece.card.style;
  for (const name of [
    "mask-image",
    "-webkit-mask-image",
    "mask-size",
    "-webkit-mask-size",
    "mask-position",
    "-webkit-mask-position",
    "mask-repeat",
    "-webkit-mask-repeat",
    "image-rendering",
  ])
    style.removeProperty(name);
  piece.step = -1;
}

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

/* A colour as [r, g, b], read back through a canvas. */
export function rgb(color: string, fallback: number[]) {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx || !color) return fallback;
  ctx.fillStyle = color;
  const hex = String(ctx.fillStyle);
  if (!hex.startsWith("#")) return fallback;
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/**
 * Dissolves `cards` as they drop, each by up to `drop` (its `yPercent` at the
 * bottom of the drop, eased in as `power1.in`). Returns a function that puts
 * everything back.
 *
 * The cards' children should set `image-rendering: auto`, so the crisp mask
 * scaling set on a dissolving card does not reach their own images.
 */
export function dissolveCards(cards: HTMLElement[], drop = 110): () => void {
  if (cards.length === 0) return () => {};
  const style = getComputedStyle(document.documentElement);
  const paper = rgb(style.getPropertyValue("--light-100").trim(), [244, 244, 244]);
  const green = rgb(style.getPropertyValue("--brand-500").trim(), [123, 213, 45]);
  /* Characters start pale, between the card's colour and the green. */
  const mint = paper.map((value, k) => Math.round(value + (green[k] - value) * 0.45));
  const shades = Array.from({ length: SHADES }, (_, level) => {
    const mix = level / (SHADES - 1);
    return `rgb(${mint.map((value, k) => Math.round(value + (green[k] - value) * mix)).join(",")})`;
  });
  const font = style.getPropertyValue("--mono-family").trim() || "monospace";

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;z-index:50;pointer-events:none";
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");

  const size = () => {
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = `${CELL.h * 1.15}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
  };
  size();

  const pieces: Piece[] = cards.map((card) => {
    const piece: Piece = {
      card,
      flying: [],
      times: new Float64Array(0),
      columns: 0,
      rows: 0,
      strip: null,
      image: null,
      version: 0,
      step: -1,
      w: 0,
      h: 0,
      on: false,
      d: 0,
    };
    measure(piece);
    return piece;
  });
  const resize = () => {
    size();
    pieces.forEach(measure);
  };
  addEventListener("resize", resize);

  /* The characters in flight this frame, by shade: runs of [x, y, alpha,
     char]. Kept between frames so they are not rebuilt each time. */
  const batches: number[][] = Array.from({ length: SHADES }, () => []);

  let drawn = false;
  const tick = () => {
    let any = false;
    pieces.forEach((piece) => {
      const dropped = Math.min(
        1,
        Math.max(0, (Number(gsap.getProperty(piece.card, "yPercent")) || 0) / drop),
      );
      const d = Math.min(1, Math.max(0, (Math.sqrt(dropped) - START) / (1 - START)));
      piece.d = d;
      piece.on = d > 0;
      if (piece.on) any = true;
      /* Only the strip's place changes; the mask itself stays on. */
      if (piece.strip) at(piece, Math.round(d * STEPS));
    });

    if (!ctx || (!any && !drawn)) return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    drawn = false;
    if (!any) return;

    const kept = pieces
      .filter((piece) => piece.d === 0)
      .map((piece) => piece.card.getBoundingClientRect());
    ctx.save();
    if (kept.length > 0) {
      const left = Math.min(...kept.map((r) => r.left));
      const top = Math.min(...kept.map((r) => r.top));
      const right = Math.max(...kept.map((r) => r.right));
      const bottom = Math.max(...kept.map((r) => r.bottom));
      ctx.beginPath();
      ctx.rect(0, 0, innerWidth, innerHeight);
      ctx.rect(left, top, right - left, bottom - top);
      ctx.clip("evenodd");
    }

    batches.forEach((batch) => (batch.length = 0));
    pieces.forEach((piece) => {
      if (!piece.on) return;
      const box = piece.card.getBoundingClientRect();
      /* On screen the card may be drawn smaller than its own size (a deck
         scaled down to fit); the cells are in its own px. */
      const k = box.width / piece.w || 1;
      const now = START + piece.d * (1 - START);
      /* Where the card's top was before it started to drop. */
      const rest = box.top - (drop / 100) * piece.h * k * now * now;
      const scale = box.width / 860;
      /* Only the cells gone within the last LIFE of the dissolve have a
         character still in the air. */
      const from = after(piece.times, piece.d + 1 / EDGE - LIFE);
      const to = after(piece.times, piece.d + 1 / EDGE);
      for (let n = from; n < to; n++) {
        const cell = piece.flying[n];
        const a = Math.max(0, (piece.d - cell.t + 1 / EDGE) / LIFE);
        if (a >= 1) continue;
        const at = START + cell.t * (1 - START);
        const release = rest + (drop / 100) * piece.h * k * at * at;
        const e = 1 - (1 - a) * (1 - a);
        const y = release + (cell.y + CELL.h / 2) * k + (-10 + 70 * cell.fall) * e * scale;
        if (y < -20 || y > innerHeight + 20) continue;
        const x =
          box.left + (cell.x + CELL.w / 2) * k +
          (-20 - 180 * cell.drift) * e * scale +
          Math.sin(a * 5 + cell.shade * 6.283) * 4;
        const alpha = Math.pow(1 - a, 1.4) * (0.45 + 0.55 * cell.shade);
        const shade = Math.min(SHADES - 1, Math.floor(Math.min(1, a / 0.5) * SHADES));
        batches[shade].push(x, y, alpha, (cell.char + Math.floor(a * 7)) % CHARS.length);
      }
    });
    batches.forEach((batch, level) => {
      if (batch.length === 0) return;
      ctx.fillStyle = shades[level];
      for (let i = 0; i < batch.length; i += 4) {
        ctx.globalAlpha = batch[i + 2];
        ctx.fillText(CHARS[batch[i + 3]], batch[i], batch[i + 1]);
      }
    });
    ctx.globalAlpha = 1;
    ctx.restore();
    drawn = true;
  };
  gsap.ticker.add(tick);

  return () => {
    gsap.ticker.remove(tick);
    removeEventListener("resize", resize);
    pieces.forEach((piece) => {
      piece.version++;
      unmask(piece);
      if (piece.strip) URL.revokeObjectURL(piece.strip);
    });
    canvas.remove();
  };
}
