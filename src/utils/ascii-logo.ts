/**
 * The footer's wordmark in ASCII: the logo's shape filled with glyphs on the
 * site's glyph grid, densest deep inside each letter and lighter toward its
 * edges, so the letters read with a slight bevel.
 *
 * It builds up out of noise, inside the letters only: first stray glyphs
 * flicker here and there within them, then the letters' cells come on in
 * patches across the shape, each scrambling through a few glyphs before it settles,
 * until the whole word is there and the strays are gone. As the hero's
 * figures roll before they land, but all over the shape at once.
 *
 * `asciiLogo(holder, src)` draws on a canvas laid in `holder` and returns
 * `play()` (once; with reduced motion it just shows), `destroy()`. The
 * logo is drawn from `src`, an SVG's address; until it has been drawn the
 * holder's own picture of it stays.
 */
import { GLYPH, measureRamp, pickGlyph } from "@/utils/ascii.ts";
import { patches } from "@/utils/dissolve.ts";

/** Glyphs as big as the site's at the design's width, smaller below it,
    never under the smallest. */
const SIZE = { at: 932, max: GLYPH.max, min: GLYPH.min };
/** How the build-up goes, in seconds: when the letters start, how long they
    take to all be on (some sooner, in patches), how long a cell scrambles
    before it settles. */
const BUILD = { start: 0.25, spread: 1.6, scramble: 0.32 };
/** The noise before it: how many of the letters' cells flicker early, and
    when. */
const NOISE = { share: 0.16, from: 0, until: 1.4 };
/** The bevel: how many cells in from an edge a letter is at its densest,
    and how light its edge is. */
const BEVEL = { cells: 2.6, edge: 0.42 };
/** Every glyph is white from the moment it appears: strays, scrambling
    cells and the settled letters alike. */
const WHITE = "#ffffff";

const random = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type Cell = { x: number; y: number; glyph: string; at: number; seed: number };
type Stray = { x: number; y: number; from: number; until: number; seed: number };

export function asciiLogo(holder: HTMLElement, src: string) {
  const canvas = document.createElement("canvas");
  canvas.className = "ascii-logo_canvas";
  canvas.setAttribute("aria-hidden", "true");
  holder.append(canvas);
  const context = canvas.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const root = getComputedStyle(document.documentElement);
  const family = root.getPropertyValue("--font-jetbrains-mono").trim() || root.getPropertyValue("--mono-family").trim() || "monospace";

  let image: HTMLImageElement | null = null;
  let cells: Cell[] = [];
  let strays: Stray[] = [];
  let ramp: string[] = [];
  let font = "";
  let cw = 0;
  let ch = 0;
  let width = 0;
  let height = 0;
  let dpr = 1;
  /* Seconds into the build-up; -1 before it, Infinity once it is done. */
  let time = -1;
  let frame = 0;
  let last = 0;
  let destroyed = false;

  /* The logo's cells, for the holder's size. */
  const lay = () => {
    if (!image || !context) return false;
    const w = holder.clientWidth;
    const h = holder.clientHeight;
    if (!w || !h) return false;
    const nextDpr = Math.min(2, devicePixelRatio || 1);
    if (w === width && h === height && nextDpr === dpr && cells.length) return true;
    width = w;
    height = h;
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const size = Math.round(Math.min(SIZE.max, Math.max(SIZE.min, (SIZE.max * w) / SIZE.at)) * 4) / 4;
    cw = size * GLYPH.cellW;
    ch = size * GLYPH.cellH;
    font = `${size}px ${family}`;
    const measured = measureRamp(font, Math.ceil(cw), Math.ceil(ch));
    ramp = measured.ramp;

    /* How much of each cell the logo covers, from a drawing of it four times
       finer than the grid. */
    const columns = Math.floor(w / cw);
    const rows = Math.floor(h / ch);
    const fine = 4;
    const probe = document.createElement("canvas");
    probe.width = columns * fine;
    probe.height = rows * fine;
    const pen = probe.getContext("2d", { willReadFrequently: true });
    if (!pen) return false;
    pen.drawImage(image, 0, 0, probe.width, probe.height);
    const pixels = pen.getImageData(0, 0, probe.width, probe.height).data;
    const cover = new Float32Array(columns * rows);
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < columns; col++) {
        let sum = 0;
        for (let y = 0; y < fine; y++)
          for (let x = 0; x < fine; x++) sum += pixels[((row * fine + y) * probe.width + col * fine + x) * 4 + 3];
        cover[row * columns + col] = sum / (255 * fine * fine);
      }

    /* How far each cell is from the nearest empty one, in cells (a chamfer
       pass each way), for the bevel. */
    const far = new Float32Array(columns * rows).map((_, i) => (cover[i] > 0.5 ? 1e6 : 0));
    const at = (c: number, r: number) => (c < 0 || r < 0 || c >= columns || r >= rows ? 0 : far[r * columns + c]);
    const aspect = ch / cw;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const i = r * columns + c;
        if (!far[i]) continue;
        far[i] = Math.min(far[i], at(c - 1, r) + 1, at(c, r - 1) + aspect, at(c - 1, r - 1) + Math.hypot(1, aspect), at(c + 1, r - 1) + Math.hypot(1, aspect));
      }
    for (let r = rows - 1; r >= 0; r--)
      for (let c = columns - 1; c >= 0; c--) {
        const i = r * columns + c;
        if (!far[i]) continue;
        far[i] = Math.min(far[i], at(c + 1, r) + 1, at(c, r + 1) + aspect, at(c + 1, r + 1) + Math.hypot(1, aspect), at(c - 1, r + 1) + Math.hypot(1, aspect));
      }

    const noise = patches(9, 4);
    const rand = random(7);
    cells = [];
    strays = [];
    const left = (w - columns * cw) / 2;
    const top = (h - rows * ch) / 2;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const i = r * columns + c;
        const x = left + c * cw;
        const y = top + r * ch;
        if (cover[i] < 0.08) continue;
        if (rand() < NOISE.share) {
          const from = NOISE.from + rand() * (NOISE.until - NOISE.from) * 0.6;
          strays.push({ x, y, from, until: from + 0.25 + rand() * 0.6, seed: Math.floor(rand() * 1e9) });
        }
        const depth = Math.min(1, far[i] / BEVEL.cells);
        const b = Math.min(1, cover[i] * (BEVEL.edge + (1 - BEVEL.edge) * depth));
        const glyph = pickGlyph(measured.ramp, measured.coverage, b, c, r);
        if (glyph === " ") continue;
        cells.push({
          x,
          y,
          glyph,
          at: BUILD.start + BUILD.spread * (0.62 * noise(c / columns, r / rows) + 0.38 * rand()),
          seed: Math.floor(rand() * 1e9),
        });
      }
    cells.sort((a, b) => a.at - b.at);
    return true;
  };

  const draw = () => {
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.font = font;
    context.textBaseline = "top";
    const beat = Math.floor(Math.max(0, time) * 24);
    const pick = (seed: number) => ramp[1 + ((seed ^ (beat * 2654435761)) >>> 0) % (ramp.length - 1)];

    /* The noise: strays flicker on and off within the letters before and
       while the word comes, where their cell hasn't come on yet. */
    context.fillStyle = WHITE;
    for (const stray of strays) {
      if (time < stray.from || time > stray.until) continue;
      context.fillText(pick(stray.seed), stray.x, stray.y);
    }
    for (const cell of cells) {
      const since = time - cell.at;
      if (since < 0) break;
      if (since < BUILD.scramble) {
        /* Scrambling: random glyphs, already at full white. */
        context.fillText(pick(cell.seed), cell.x, cell.y);
        continue;
      }
      context.fillText(cell.glyph, cell.x, cell.y);
    }
  };

  const end = () => BUILD.start + BUILD.spread + BUILD.scramble + 0.05;

  const tick = (now: number) => {
    if (destroyed) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    time += dt;
    if (time >= end()) {
      time = Infinity;
      draw();
      return;
    }
    draw();
    frame = requestAnimationFrame(tick);
  };

  /* Shows it, at once if the build-up has played or isn't wanted. */
  const show = () => {
    if (destroyed || !lay()) return;
    holder.classList.add("is-ascii");
    draw();
  };

  const loaded = new Promise<void>((resolve) => {
    const picture = new Image();
    picture.onload = () => {
      image = picture;
      resolve();
    };
    picture.onerror = () => resolve();
    picture.src = src;
  });
  const fonts = document.fonts?.load(`12px ${family}`).catch(() => {}) ?? Promise.resolve();
  const ready = Promise.all([loaded, fonts]);
  ready.then(() => {
    /* Hidden until it plays; the holder's picture stays meanwhile only
       without motion. */
    if (reduce.matches) {
      time = Infinity;
      show();
    } else show();
  });

  const resized = new ResizeObserver(() => {
    if (!image || !lay()) return;
    draw();
  });
  resized.observe(holder);

  return {
    /** Builds the word up, once. */
    play() {
      ready.then(() => {
        if (destroyed || time !== -1 || !cells.length) return;
        if (reduce.matches) {
          time = Infinity;
          draw();
          return;
        }
        time = 0;
        last = 0;
        frame = requestAnimationFrame(tick);
      });
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      resized.disconnect();
      canvas.remove();
      holder.classList.remove("is-ascii");
    },
  };
}
