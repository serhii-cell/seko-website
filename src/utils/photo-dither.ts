/**
 * A photo as a dithered dot screen that dissolves into the photo itself.
 *
 * The picture is read on a fine grid and drawn back as small square dots in
 * three shades (dim, grey, bright), by error diffusion (Floyd–Steinberg), so
 * its tones come out as a mix of them, as in a print, and the features keep
 * their shape; sharpened first, so eyes and mouth hold at this size. Every
 * cell of the person gets a dot, so dark hair still shows against a dark
 * tile. Under the dots, the person's own outline is filled with the tile's
 * colour, so nothing behind the canvas (the embers) shows through them.
 *
 * As dots, and on screen, it glitches now and then, as the footer's logo
 * does: a slice or two of it jumps sideways for a moment, some of its dots
 * gone or another shade.
 *
 * `show(true)` dissolves the dots into the photo, cell by cell in patches,
 * as the site's other dissolves go; `show(false)` the other way. With
 * reduced motion it just switches.
 *
 * `ditherPhoto(image, canvas, tile)` draws once the image has loaded and
 * again when the canvas changes size. Returns `show(on)` and `stop()`.
 */
import { patches } from "@/utils/dissolve.ts";

/** The grid, in CSS px: a cell, and the share of it the dot fills. */
const DOT = { cell: 1.5, fill: 0.7 };
/** The dots' shades, darkest first, for tones 0, ½ and 1. */
const SHADES = ["#3a3a3a", "#8f8f8f", "#ededed"];
/** How the photo's grey maps to tone (stretched between `low` and `high`),
    and how much it is sharpened. */
const TONE = { low: 0.08, high: 0.8, sharpen: 0.9 };
/** The dissolve: how long it takes (seconds), and the share of a cell's
    turn that comes from the patches rather than at random. */
const DISSOLVE = { time: 0.6, patchy: 0.65 };

/** The glitches: how long between them (seconds, at random), how long a
    slice jumps, how far (cells) and how tall it is (rows), and the share of
    its dots gone and of those another shade. */
const GLITCH = { every: [0.35, 1.1], slice: [0.06, 0.16], shift: [1, 4], rows: [1, 4], gone: 0.2, shaded: 0.3 };
/** The glyphs of a glitch change this many times a second. */
const BEAT = 24;

type Dot = { x: number; y: number; row: number; shade: number; at: number };
type Slice = { r0: number; r1: number; shift: number; until: number };
const between = ([low, high]: number[]) => low + Math.random() * (high - low);

export function ditherPhoto(image: HTMLImageElement, canvas: HTMLCanvasElement, tile: string) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let stopped = false;
  let dots: Dot[] = [];
  let cellPx = 0;
  let dotPx = 0;
  let inset = 0;
  /* The photo and its outline in the tile's colour, at the canvas's size. */
  let photo: HTMLCanvasElement | null = null;
  let outline: HTMLCanvasElement | null = null;
  /* How far the dissolve has gone (0 dots, 1 photo), and where it heads. */
  let shown = 0;
  let target = 0;
  let frame = 0;
  let last = 0;
  let rowsDown = 0;
  /* Glitching: the slices under way, the timer to the next, and whether the
     tile is on screen. */
  let slices: Slice[] = [];
  let glitchTimer = 0;
  let glitchFrame = 0;
  let visible = false;

  const prepare = () => {
    if (stopped || !image.naturalWidth) return false;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return false;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    /* Whole device pixels a cell, at least two, so the dots stay crisp. */
    cellPx = Math.max(2, Math.round(DOT.cell * dpr));
    dotPx = Math.max(1, Math.round(cellPx * DOT.fill));
    inset = Math.floor((cellPx - dotPx) / 2);
    const columns = Math.floor(canvas.width / cellPx);
    const rows = Math.floor(canvas.height / cellPx);
    rowsDown = rows;

    /* The photo, as the tile shows it (cover), at full size and at one
       pixel a cell. */
    const cover = (target: HTMLCanvasElement, w: number, h: number) => {
      target.width = w;
      target.height = h;
      const pen = target.getContext("2d", { willReadFrequently: true });
      if (!pen) return null;
      const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
      const iw = image.naturalWidth * scale;
      const ih = image.naturalHeight * scale;
      pen.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
      return pen;
    };
    photo = document.createElement("canvas");
    if (!cover(photo, canvas.width, canvas.height)) return false;
    outline = document.createElement("canvas");
    const shape = cover(outline, canvas.width, canvas.height);
    if (!shape) return false;
    shape.globalCompositeOperation = "source-in";
    shape.fillStyle = tile;
    shape.fillRect(0, 0, outline.width, outline.height);
    const probe = document.createElement("canvas");
    const pen = cover(probe, columns, rows);
    if (!pen) return false;
    const pixels = pen.getImageData(0, 0, columns, rows).data;

    const grey = new Float32Array(columns * rows);
    for (let i = 0; i < grey.length; i++) {
      const at = i * 4;
      grey[i] = pixels[at + 3] < 128 ? -1 : (0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2]) / 255;
    }
    /* Sharpened against its 3 × 3 neighbourhood (the person's cells only),
       then stretched. */
    const tone = new Float32Array(columns * rows);
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const i = row * columns + column;
        if (grey[i] < 0) {
          tone[i] = -1;
          continue;
        }
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const c = column + dx;
            const r = row + dy;
            if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
            const g = grey[r * columns + c];
            if (g < 0) continue;
            sum += g;
            count++;
          }
        const sharp = grey[i] + TONE.sharpen * (grey[i] - sum / count);
        tone[i] = Math.min(1, Math.max(0, (sharp - TONE.low) / (TONE.high - TONE.low)));
      }
    /* Each cell's shade, its error passed on to the cells still to come;
       and when, in the dissolve, it turns to photo. */
    const spread = (column: number, row: number, error: number) => {
      if (column < 0 || column >= columns || row >= rows) return;
      const i = row * columns + column;
      if (tone[i] >= 0) tone[i] += error;
    };
    const noise = patches(6, 6);
    const left = Math.floor((canvas.width - columns * cellPx) / 2);
    const top = Math.floor((canvas.height - rows * cellPx) / 2);
    dots = [];
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        const value = tone[row * columns + column];
        if (value < 0) continue;
        const level = Math.min(2, Math.max(0, Math.round(value * 2)));
        const error = value - level / 2;
        spread(column + 1, row, (error * 7) / 16);
        spread(column - 1, row + 1, (error * 3) / 16);
        spread(column, row + 1, (error * 5) / 16);
        spread(column + 1, row + 1, error / 16);
        dots.push({
          x: left + column * cellPx,
          y: top + row * cellPx,
          row,
          shade: level,
          at: DISSOLVE.patchy * noise(column / columns, row / rows) + (1 - DISSOLVE.patchy) * Math.random(),
        });
      }
    return true;
  };

  /* The tile as it is now: the person's outline, then the cells that have
     turned showing the photo, the rest their dots. */
  const draw = () => {
    const context = canvas.getContext("2d");
    if (!context || !photo || !outline) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (shown >= 1) {
      context.drawImage(photo, 0, 0);
      return;
    }
    context.drawImage(outline, 0, 0);
    if (shown > 0) {
      const turned = new Path2D();
      for (const dot of dots) if (dot.at < shown) turned.rect(dot.x, dot.y, cellPx, cellPx);
      context.save();
      context.clip(turned);
      context.drawImage(photo, 0, 0);
      context.restore();
    }
    const now = performance.now() / 1000;
    const live = slices.filter((slice) => slice.until > now);
    const beat = Math.floor(now * BEAT);
    const roll = (dot: Dot, salt: number) => ((((dot.x * 73856093) ^ (dot.y * 19349663) ^ (beat * 83492791) ^ salt) >>> 0) % 1000) / 1000;
    for (let shade = 0; shade < SHADES.length; shade++) {
      context.fillStyle = SHADES[shade];
      for (const dot of dots) {
        if (dot.at < shown) continue;
        let x = dot.x;
        let drawn = dot.shade;
        for (const slice of live) {
          if (dot.row < slice.r0 || dot.row > slice.r1) continue;
          if (roll(dot, 1) < GLITCH.gone) drawn = -1;
          else if (roll(dot, 2) < GLITCH.shaded) drawn = (dot.shade + 1 + Math.floor(roll(dot, 3) * 2)) % SHADES.length;
          x += slice.shift * cellPx;
        }
        if (drawn === shade) context.fillRect(x + inset, dot.y + inset, dotPx, dotPx);
      }
    }
  };

  /* A glitch: a slice, sometimes two, jumping for a moment, drawn at the
     beat until it is over; then the next one is set. Only as dots, on
     screen, with motion. */
  const glitch = () => {
    glitchTimer = 0;
    if (stopped || !visible || reduce.matches) return;
    if (shown === 0 && target === 0 && dots.length) {
      const now = performance.now() / 1000;
      const count = Math.random() < 0.35 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const r0 = Math.floor(Math.random() * rowsDown);
        slices.push({
          r0,
          r1: r0 + Math.round(between(GLITCH.rows)),
          shift: Math.round(between(GLITCH.shift)) * (Math.random() < 0.5 ? -1 : 1),
          until: now + between(GLITCH.slice) + k * 0.05,
        });
      }
      const play = () => {
        glitchFrame = 0;
        if (stopped) return;
        draw();
        const left = slices.some((slice) => slice.until > performance.now() / 1000);
        if (left) glitchFrame = window.setTimeout(play, 1000 / BEAT);
        else {
          slices = [];
          draw();
        }
      };
      play();
    }
    glitchTimer = window.setTimeout(glitch, between(GLITCH.every) * 1000);
  };
  const watching = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible && !glitchTimer) glitchTimer = window.setTimeout(glitch, between(GLITCH.every) * 1000);
  });
  watching.observe(canvas);

  const tick = (now: number) => {
    frame = 0;
    if (stopped) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    const step = dt / DISSOLVE.time;
    shown = target > shown ? Math.min(target, shown + step) : Math.max(target, shown - step);
    draw();
    if (shown !== target) frame = requestAnimationFrame(tick);
  };

  const redraw = () => {
    if (!prepare()) return;
    draw();
    canvas.dispatchEvent(new Event("dithered"));
  };
  if (image.complete) redraw();
  else image.addEventListener("load", redraw, { once: true });
  const resized = new ResizeObserver(redraw);
  resized.observe(canvas);

  return {
    /** Dissolves into the photo (true) or back into dots (false). */
    show(on: boolean) {
      target = on ? 1 : 0;
      slices = [];
      if (reduce.matches) {
        shown = target;
        draw();
        return;
      }
      if (!frame && shown !== target) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      clearTimeout(glitchTimer);
      clearTimeout(glitchFrame);
      watching.disconnect();
      resized.disconnect();
      image.removeEventListener("load", redraw);
    },
  };
}
