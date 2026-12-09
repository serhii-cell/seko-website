/**
 * The case-study CTA's background: the site's green liquid, the same
 * Quake-style shader that paints the 3D ASCII models (`paintAt` in
 * ascii-solid.ts, its colours from `--ascii-paint`), laid flat across the
 * band, with an ASCII grid on top.
 *
 * - The liquid is sampled once per glyph cell, as if the band were one big
 *   face of a model: one of the shader's units is `UNIT` CSS px, so its
 *   blotches keep their size on any band, and it runs at `SPEED` of the
 *   models' pace, calmer for a whole background.
 * - Its colours run from a deep tail below the paint's darkest green up to
 *   its palest, and a soft dark pool in the middle keeps the white text
 *   readable.
 * - Glyphs `.-+*=$#@` follow the brightness, a step lighter than the green
 *   beneath, dithered so their zones blend; a fine cursor scatters them
 *   along its stroke and lights them up.
 *
 * Built to run full width: the liquid is worked out once per glyph cell,
 * not per pixel, painted as a tiny image the browser scales up, and the
 * glyphs are stamped from a pre-drawn atlas of every glyph in every shade.
 *
 * `createPlasma(canvas)` fills the canvas's box (size it with CSS) and
 * draws a still frame once the mono font is in; `play()` and `pause()` start
 * and stop the loop, which also rests while the canvas is off screen. With
 * reduced motion it keeps to the still frame. The cursor is followed over
 * the canvas's parent, so copy laid on top still stirs the glyphs.
 * `destroy()` lets go of it all.
 */
import { paintAt, readPaint } from "@/utils/ascii-solid.ts";
import type { Rgb } from "@/utils/ascii.ts";

/** One glyph cell, in CSS px, and the glyphs' size in it. */
const CELL = { w: 10, h: 12 };
const FONT_SIZE = 11;
/** Dark to bright. */
const GLYPHS = [...".-+*=$#@"];
/** CSS px per unit of the liquid: about the size of the hero's cube, so
    its blotches look as they do on the models. */
const UNIT = 300;
/** The liquid's pace, as a share of the models'. */
const SPEED = 0.5;
/** Where the liquid's darkest sits on the colour ramp (the ramp's own
    bottom is a deeper tail of the paint, left for the dark pool). */
const FLOOR = 0.3;
/** The liquid's colours when the page has no `--ascii-paint`. */
const PAINT_FALLBACK = "#1b5a1b #2a7a25 #47a030 #6bc23a #8edc45";
/** How bright the liquid is laid behind the glyphs, and the glyphs
    themselves, as shares of the paint's own colours: the background is a
    deep version of the liquid, the glyphs on it nearer the models'. */
const WASH = 0.42;
const INK = 0.85;
/** A glyph's colour is the ramp at its cell's brightness plus this. */
const GLYPH_LIFT = 0.2;
const GLYPH_ALPHA = 0.9;
/** What a glyph the cursor has just stirred turns towards. */
const GLOW = "#e9ffd6";
/** How much the middle is darkened behind the text (0 = not at all). */
const SCRIM = 0.45;
const FPS = 30;
/** Shades per glyph in the atlas. */
const LEVELS = 32;
/** 4 × 4 ordered dither, centred on 0. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
/** The cursor scatter: reach (CSS px), push, spring back and glow fade. */
const SCATTER = { radius: 42, gain: 1.0, spread: 0.5, spring: 36, damping: 5.5, maxDisp: 180, wake: 0.6, glowFade: 1.6 };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/* Parses #rrggbb. */
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/* The ramp as 256 RGB steps: a deep tail under the paint's darkest, then
   the paint's colours spread evenly up to its palest. */
function rampOf(paint: Rgb[], gain: number) {
  const deep = paint[0];
  const stops: [number, number[]][] = [
    [0, deep.map((v) => v * 0.16)],
    [FLOOR * 0.55, deep.map((v) => v * 0.5)],
    ...paint.map((colour, k): [number, number[]] => [FLOOR + ((1 - FLOOR) * k) / Math.max(1, paint.length - 1), colour]),
  ];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
    const [p0, c0] = stops[k];
    const [p1, c1] = stops[k + 1];
    const u = clamp((v - p0) / (p1 - p0), 0, 1);
    for (let j = 0; j < 3; j++) lut[i * 3 + j] = (c0[j] + (c1[j] - c0[j]) * u) * gain;
  }
  /* The same steps as whole opaque pixels, to write one word per cell.
     Built through bytes, so it holds on either byte order. */
  const bytes = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) bytes.set([lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2], 255], i * 4);
  return { lut, pixels: new Uint32Array(bytes.buffer) };
}

export function createPlasma(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  const host = canvas.parentElement ?? canvas;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
  const family =
    getComputedStyle(document.documentElement).getPropertyValue("--mono-family").trim() || "monospace";
  const wash = document.createElement("canvas");
  const washCtx = wash.getContext("2d");
  const atlas = document.createElement("canvas");
  const glow = hex(GLOW);
  const paintColours = readPaint(canvas);
  const paint = paintColours.length > 1 ? paintColours : PAINT_FALLBACK.split(" ").map((c) => hex(c) as Rgb);
  /* The background's colours, and the glyphs'. */
  const { pixels: PIXELS } = rampOf(paint, WASH);
  const { lut: LUT } = rampOf(paint, INK);

  /* Size, in CSS px and device px per CSS px, and the grid on it. */
  let width = 0;
  let height = 0;
  let dpr = 0;
  let cols = 0;
  let rows = 0;
  /* One atlas cell, in whole device px, and where each column and row of
     glyphs lands on the canvas. */
  let cw = 0;
  let ch = 0;
  let colAt = new Int32Array(0);
  let rowAt = new Int32Array(0);
  let washData: ImageData | null = null;
  let washPixels = new Uint32Array(0);
  /* Brightness per cell this frame. */
  let values = new Float32Array(0);
  /* Each column's and row's place in the liquid (its units, from the
     band's middle, y up) and its share of the dark pool, worked out once
     per size. */
  let colAt3 = new Float64Array(0);
  let colPool = new Float64Array(0);
  let rowAt3 = new Float64Array(0);
  let rowPool = new Float64Array(0);
  /* Each glyph's scatter: offset and speed (CSS px), whether it is moving,
     and its glow. */
  let sdx = new Float32Array(0);
  let sdy = new Float32Array(0);
  let svx = new Float32Array(0);
  let svy = new Float32Array(0);
  let sact = new Uint8Array(0);
  let sglow = new Float32Array(0);
  /* Whether any glyph was still moving or glowing after the last step. */
  let stirred = false;
  /* The glyphs at rest, kept between frames, and which atlas cell each
     cell shows there (-1 for none). */
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  let shown = new Int32Array(0);
  /* This frame's stirred glyphs and their atlas cells. */
  let moving = new Int32Array(0);
  let movingSlot = new Int32Array(0);
  const pointer = { x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, t: 0, inside: false };

  let ready = false;
  let wanted = false;
  let visible = false;
  let destroyed = false;
  let raf = 0;
  /* Its own clock, in ms: it only runs while the loop does. */
  let clock = 0;
  let lastNow = 0;
  let lastFrame = -1e9;
  let lastDraw = 0;

  /* Every glyph in every shade, plain and lit, at the current pixel ratio. */
  function buildAtlas() {
    atlas.width = cw * GLYPHS.length;
    atlas.height = ch * LEVELS * 2;
    const g = atlas.getContext("2d");
    if (!g) return;
    g.font = `${FONT_SIZE * dpr}px ${family}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let lit = 0; lit < 2; lit++) {
      for (let level = 0; level < LEVELS; level++) {
        const i = Math.round(clamp(level / (LEVELS - 1) + GLYPH_LIFT, 0, 1) * 255) * 3;
        const m = lit ? 0.75 : 0;
        const rgb = [0, 1, 2].map((j) => Math.round(LUT[i + j] + (glow[j] - LUT[i + j]) * m));
        g.fillStyle = `rgb(${rgb.join(",")})`;
        const y = (lit * LEVELS + level) * ch + ch / 2;
        GLYPHS.forEach((glyph, n) => g.fillText(glyph, n * cw + cw / 2, y));
      }
    }
  }

  /* Fits the canvas to its box. Returns false while it has no size. */
  function measure() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === width && h === height && nextDpr === dpr) return true;
    canvas.width = layer.width = Math.max(1, Math.round(w * nextDpr));
    canvas.height = layer.height = Math.max(1, Math.round(h * nextDpr));

    const nextCols = Math.ceil(w / CELL.w) + 1;
    const nextRows = Math.ceil(h / CELL.h) + 1;
    if (nextCols !== cols || nextRows !== rows) {
      cols = nextCols;
      rows = nextRows;
      const n = cols * rows;
      values = new Float32Array(n);
      sdx = new Float32Array(n);
      sdy = new Float32Array(n);
      svx = new Float32Array(n);
      svy = new Float32Array(n);
      sact = new Uint8Array(n);
      sglow = new Float32Array(n);
      stirred = false;
      shown = new Int32Array(n);
      moving = new Int32Array(n);
      movingSlot = new Int32Array(n);
      wash.width = cols;
      wash.height = rows;
      washData = washCtx ? washCtx.createImageData(cols, rows) : null;
      washPixels = washData ? new Uint32Array(washData.data.buffer) : new Uint32Array(0);
    }
    /* The layer was cleared by its resize. */
    shown.fill(-1);

    width = w;
    height = h;
    /* Cell centres in the liquid's units, the band's middle on its middle,
       and the dark pool round the middle, where the title sits. */
    colAt3 = new Float64Array(cols);
    colPool = new Float64Array(cols);
    for (let x = 0; x < cols; x++) {
      colAt3[x] = (x * CELL.w - width / 2) / UNIT;
      const dx = ((x * CELL.w) / width - 0.5) / 0.3;
      colPool[x] = Math.exp(-(dx * dx));
    }
    rowAt3 = new Float64Array(rows);
    rowPool = new Float64Array(rows);
    for (let y = 0; y < rows; y++) {
      rowAt3[y] = (height / 2 - y * CELL.h) / UNIT;
      const dy = ((y * CELL.h) / height - 0.5) / 0.45;
      rowPool[y] = Math.exp(-(dy * dy));
    }

    const rebuild = nextDpr !== dpr;
    dpr = nextDpr;
    cw = Math.ceil(CELL.w * dpr);
    ch = Math.ceil(CELL.h * dpr);
    /* Each glyph centred on its cell, on whole pixels so it stays sharp. */
    colAt = Int32Array.from({ length: cols }, (_, x) => Math.round(x * CELL.w * dpr - cw / 2));
    rowAt = Int32Array.from({ length: rows }, (_, y) => Math.round(y * CELL.h * dpr - ch / 2));
    if (rebuild) buildAtlas();
    return true;
  }

  /* Moves the stirred glyphs: a kick along the cursor's latest stroke, then
     each springs back to its cell while its glow fades. */
  function scatterStep(dt: number) {
    const speed = Math.hypot(pointer.vx, pointer.vy);
    const kick = pointer.inside && speed > 40 && performance.now() - pointer.t < 120;
    const ax = pointer.px;
    const ay = pointer.py;
    const bx = pointer.x;
    const by = pointer.y;
    pointer.px = pointer.x;
    pointer.py = pointer.y;
    if (!kick && !stirred) return;

    const R = SCATTER.radius;
    const R2 = R * R;
    const ux = speed ? pointer.vx / speed : 0;
    const uy = speed ? pointer.vy / speed : 0;
    const impulse = Math.min(1600, speed) * SCATTER.gain;
    const decay = Math.exp(-SCATTER.glowFade * dt);
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const abx = bx - ax;
    const aby = by - ay;
    const ab2 = abx * abx + aby * aby;
    const minX = Math.min(ax, bx) - R;
    const maxX = Math.max(ax, bx) + R;
    const minY = Math.min(ay, by) - R;
    const maxY = Math.max(ay, by) + R;
    const rnd = () => Math.random() * 2 - 1;
    let busy = false;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (kick) {
          const px = x * CELL.w + sdx[i];
          const py = y * CELL.h + sdy[i];
          if (px > minX && px < maxX && py > minY && py < maxY) {
            const tt = ab2 > 0 ? clamp(((px - ax) * abx + (py - ay) * aby) / ab2, 0, 1) : 1;
            const ex = px - (ax + abx * tt);
            const ey = py - (ay + aby * tt);
            const d2 = ex * ex + ey * ey;
            if (d2 < R2) {
              const d = Math.sqrt(d2);
              let f = 1 - d / R;
              f = f * f * (3 - 2 * f);
              const nx = d > 0.001 ? ex / d : 0;
              const ny = d > 0.001 ? ey / d : 0;
              const j = 1 + rnd() * 0.15;
              svx[i] += (ux + nx * SCATTER.wake + rnd() * SCATTER.spread * 0.3) * impulse * f * j * dt * 30;
              svy[i] += (uy + ny * SCATTER.wake + rnd() * SCATTER.spread * 0.3) * impulse * f * j * dt * 30;
              sact[i] = 1;
              sglow[i] = Math.max(sglow[i], Math.sqrt(f));
            }
          }
        }
        if (sglow[i] > 0) {
          sglow[i] *= decay;
          if (sglow[i] < 0.02) sglow[i] = 0;
          else busy = true;
        }
        if (!sact[i]) continue;
        for (let q = 0; q < steps; q++) {
          svx[i] += (-sdx[i] * SCATTER.spring - svx[i] * SCATTER.damping) * h;
          svy[i] += (-sdy[i] * SCATTER.spring - svy[i] * SCATTER.damping) * h;
          sdx[i] += svx[i] * h;
          sdy[i] += svy[i] * h;
        }
        const m = Math.hypot(sdx[i], sdy[i]);
        if (m > SCATTER.maxDisp) {
          sdx[i] *= SCATTER.maxDisp / m;
          sdy[i] *= SCATTER.maxDisp / m;
        }
        if (m < 0.6 && Math.hypot(svx[i], svy[i]) < 4) {
          sdx[i] = sdy[i] = svx[i] = svy[i] = 0;
          sact[i] = 0;
        } else busy = true;
      }
    }
    stirred = busy;
  }

  /* One frame at `time` ms on the loop's clock. */
  function draw(time: number) {
    if (!ctx || !washCtx || !layerCtx || !ready || destroyed) return;
    /* A cheap second check on the pixel ratio while the loop runs. */
    if (Math.min(2, window.devicePixelRatio || 1) !== dpr) measure();
    if (!washData || !cols) return;
    const dt = Math.min(0.1, (time - lastDraw) / 1000) || 0.033;
    lastDraw = time;
    const liquid = paintAt((time / 1000) * SPEED);

    /* The liquid, one sample per cell. */
    for (let y = 0; y < rows; y++) {
      const uy = rowAt3[y];
      const pool = SCRIM * rowPool[y];
      for (let x = 0; x < cols; x++) {
        let b = FLOOR + (1 - FLOOR) * liquid(colAt3[x], uy, 0);
        /* Calm and darker in the middle, for the title. */
        b *= 1 - pool * colPool[x];
        const v = clamp(b, 0, 1);
        const i = y * cols + x;
        values[i] = v;
        washPixels[i] = PIXELS[Math.round(v * 255)];
      }
    }
    washCtx.putImageData(washData, 0, 0);
    const stepX = CELL.w * dpr;
    const stepY = CELL.h * dpr;
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    /* Each sample centred on its glyph. */
    ctx.drawImage(wash, -stepX / 2, -stepY / 2, cols * stepX, rows * stepY);

    scatterStep(dt);
    /* The glyphs, each stamped from the atlas. Neighbouring glyphs are mixed
       by an ordered dither, so their zones blend instead of switching on a
       line. Glyphs at rest live on the layer, where only the few that
       changed since the last frame are restamped; stirred ones leave their
       cell and are drawn where they flew to, every frame. */
    const G = GLYPHS.length;
    let flying = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const v = values[i];
        const gi = clamp(Math.floor(v * G + BAYER4[(y & 3) * 4 + (x & 3)]), 0, G - 1);
        const row = (sglow[i] > 0.25 ? LEVELS : 0) + Math.round(v * (LEVELS - 1));
        let slot = row * G + gi;
        if (sact[i]) {
          moving[flying] = i;
          movingSlot[flying++] = slot;
          slot = -1;
        }
        if (slot === shown[i]) continue;
        if (shown[i] >= 0) layerCtx.clearRect(colAt[x], rowAt[y], cw, ch);
        shown[i] = slot;
        if (slot >= 0) layerCtx.drawImage(atlas, gi * cw, row * ch, cw, ch, colAt[x], rowAt[y], cw, ch);
      }
    }
    ctx.globalAlpha = GLYPH_ALPHA;
    ctx.drawImage(layer, 0, 0);
    for (let k = 0; k < flying; k++) {
      const i = moving[k];
      const x = i % cols;
      const y = (i - x) / cols;
      const gx = Math.round(x + sdx[i] / CELL.w);
      const gy = Math.round(y + sdy[i] / CELL.h);
      if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
      const slot = movingSlot[k];
      ctx.drawImage(atlas, (slot % G) * cw, Math.floor(slot / G) * ch, cw, ch, colAt[gx], rowAt[gy], cw, ch);
    }
    ctx.globalAlpha = 1;
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    clock += Math.min(100, now - lastNow);
    lastNow = now;
    /* 30 frames a second; a little slack so a 60 Hz screen draws every
       other frame rather than every third. */
    if (clock - lastFrame < 1000 / FPS - 4) return;
    lastFrame = clock;
    draw(clock);
  }

  /* Runs the loop exactly while it is wanted, on screen and allowed. */
  function update() {
    const run = wanted && visible && ready && !destroyed && !reduce.matches;
    if (run && !raf) {
      lastNow = performance.now();
      raf = requestAnimationFrame(loop);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  const onMove = (e: PointerEvent) => {
    if (!fine.matches || reduce.matches) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const now = performance.now();
    if (pointer.inside && now > pointer.t) {
      const dt = Math.min(0.1, (now - pointer.t) / 1000);
      pointer.vx = pointer.vx * 0.5 + ((x - pointer.x) / dt) * 0.5;
      pointer.vy = pointer.vy * 0.5 + ((y - pointer.y) / dt) * 0.5;
    }
    if (!pointer.inside) {
      pointer.px = x;
      pointer.py = y;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.t = now;
    pointer.inside = true;
  };
  const onLeave = () => {
    pointer.inside = false;
    pointer.vx = pointer.vy = 0;
  };
  /* Reduced motion switched mid-visit: hold the frame it is on, or go on. */
  const onReduce = () => {
    update();
    if (!raf) draw(clock);
  };
  /* Refits the canvas and, if the loop is not running, redraws the still. */
  const refit = () => {
    if (destroyed || !ready || !measure()) return;
    if (!raf) draw(clock);
  };
  /* The pixel ratio can change without a resize, on another screen or when
     zooming; a query for the current ratio says when it no longer holds, and
     is then swapped for one on the new ratio. */
  let ratio: MediaQueryList | null = null;
  const onRatio = () => {
    watchRatio();
    refit();
  };
  function watchRatio() {
    ratio?.removeEventListener("change", onRatio);
    ratio = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    ratio.addEventListener("change", onRatio);
  }
  watchRatio();
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerleave", onLeave);
  reduce.addEventListener("change", onReduce);

  const resizer = new ResizeObserver(refit);
  resizer.observe(canvas);
  const watcher = new IntersectionObserver(
    (entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      update();
    },
    { rootMargin: "200px 0px" },
  );
  watcher.observe(canvas);

  /* The glyphs are drawn once into the atlas, so wait for the font. */
  (async () => {
    try {
      await document.fonts.ready;
      await document.fonts.load(`${FONT_SIZE}px ${family}`);
    } catch {
      /* Draw in the fallback font. */
    }
    if (destroyed) return;
    ready = true;
    if (measure()) draw(clock);
    update();
  })();

  return {
    play() {
      wanted = true;
      update();
    },
    pause() {
      wanted = false;
      update();
    },
    resize: refit,
    destroy() {
      destroyed = true;
      update();
      resizer.disconnect();
      watcher.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      reduce.removeEventListener("change", onReduce);
      ratio?.removeEventListener("change", onRatio);
      ratio = null;
      atlas.width = atlas.height = 0;
      wash.width = wash.height = 0;
      layer.width = layer.height = 0;
    },
  };
}
