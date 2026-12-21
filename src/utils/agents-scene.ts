/**
 * AI agents building components: the Design tab's picture of AI taking
 * over the manual work of a design system.
 *
 * Two cursors, tagged "Agent 1" and "Agent 2" as people are in a shared
 * Figma file, take turns sweeping across a component set, one row at a
 * time. Each cursor carries a bar like the caret in a text field, two
 * glyphs wide, that uncovers the set where it passes: bold glyphs in the
 * background colour, glitching like the page loader's words, cut into the
 * parts at the bar, and the parts show whole behind it. Words glitch in as
 * the page loader's do.
 * The first sweep writes the set's name while its dashed frame draws in;
 * the next uncovers its column names, if it has them; then each row of
 * variants. Once the set is whole it holds, and the
 * camera moves on to the right, the set sliding off to the left, and the
 * next set is built in the fresh space, so the work seems to add up rather
 * than start over. Three sets, then round again:
 *
 * 1. Button: primary, secondary and ghost, each default, hover, pressed
 *    and disabled.
 * 2. Input: default, focus, filled, error, success and disabled.
 * 3. Selection controls: checkbox, radio, toggle and chip, each off, on
 *    and disabled.
 *
 * Built from HTML (styled by the workflow section's CSS, `agents-scene_*`),
 * drawn at 558 × 464 and scaled to fit its box. The sets sit on a track one
 * drawing's width apart (three layers, reused as the track runs on). Each
 * part is uncovered by its clip-path, and the bar is drawn on one canvas
 * inside the drawing. Round the edge, a few cells drop out and come
 * back, as in the other scenes.
 *
 * `agentsScene(root)` returns `play`, `pause` and `stop`. Each loop is a
 * fresh timeline built when the last ends, so nothing carries over between
 * loops. With reduced motion it shows the first set, whole.
 */
import { gsap } from "@/utils/gsap.ts";
import { GLYPH, measureRamp, toRgb } from "@/utils/ascii.ts";
import {
  deadEdges,
  colourBehind,
  multiply,
  paintAt,
  sceneColours,
  SOLIDS,
  solidGlyphs,
  turnX,
  turnY,
  type SolidLook,
} from "@/utils/ascii-solid.ts";

/** The drawing's own size; it is scaled to its box. */
const W = 558;
const H = 464;
/** How far apart the sets sit on the track: one drawing's width, a whole
    number of cells, so the dithering stays on the edge cells' grid. */
const SPAN = W;
/** Timing, in seconds, and speeds, in the drawing's px per second. */
const TIME = {
  /* A sweep runs at this speed, the cursor at its line. */
  speed: 360,
  /* An agent glides to where its next sweep starts. */
  travel: 0.45,
  /* A sweep starts at least this long after the last one. */
  gap: 0.35,
  /* Words glitch in as the line reaches them. */
  type: 0.45,
  /* A finished set holds, then the camera moves on. */
  hold: 1.4,
  pan: 1.1,
};
/** The dithering's cells, in the drawing's px, the same as the edge
    cells. */
export const CELL = { w: 6, h: 9 };
/** The bar a sweep's line makes, like the caret in a text field: this
    many cells wide, its front at the line, the parts open behind it. */
export const CARET = 2;
/** How far the line runs ahead of the cursor's tip, so the bar sits
    under the tip. */
const AHEAD = 6;
/** The bar's glyphs: dense ones, and the characters words flicker
    through, as in the page loader, mixed and changing all the time; a
    share of cells solid. */
export const DENSE = "@#%&$8WMB";
export const NOISE = "ABCDEFGHJKLMNOPRSTUXZ0123456789#%&*+=/<>";
export const SOLID = 0.22;
/** How often the glyphs change, in seconds: about 20 times a second, as
    the loader's words do. */
export const REROLL = 0.05;
/** Where the agents rest, in the drawing's px: in the clear above and
    below the sets. Agents are drawn over everything, edge cells included,
    and their tags may run past the box. */
const HOMES = [
  [420, 60],
  [112, 370],
];

type Box = { x: number; y: number; w: number; h: number };
/** One variant: where it goes, its row, its classes and its markup. Row -1
    is a grid set's column names; the set's name is swept before it, as
    row -2. */
type Part = Box & { row: number; className: string; html: string };
/** A property name round a set: a column's above it, a row's beside it. */
type Label = Box & { row: number; text: string; column?: boolean };
type Composition = { name: string; tag: Box; frame: Box; labels: Label[]; parts: Part[] };

/* A text slot that the scramble fills. */
const word = (text: string, className = "") =>
  `<span class="agents-scene_word ${className}" data-word="${text}"></span>`;

/** A set's inner padding, and the room its name and column names take
    above it. */
const PAD = 18;
/** The room the set name takes above the frame, its gem clear of it. */
const TAG = 32;
/** Inside a grid set's frame, the column names' row, down to the first
    row of variants. */
const HEAD = 20;
/** The sets sit this far above the middle, leaving room below them for
    the agents to rest. */
const LIFT = 12;
/** A set name's box: tall enough for its gem, and raised by `RAISE` so
    the name sits where it did. */
const TAG_BOX = { w: 220, h: 28 };
/** The set's name in its tag: where its letters start (the 28px gem, less
    its -4px margin, then the 4px gap) and each mono letter's width at
    11px. */
const TAG_NAME = { lead: 28, char: 11 * 0.6 };
/** The frame draws itself in over at least this long. */
const FRAME_DRAW = 0.8;
const RAISE = 7;
/** The component mark by each set's name: a small 3D ASCII diamond, the
    belt's octahedron, turning and painted with the site's liquid like the
    other models. Its size and glyph size, in the drawing's px; how fast it
    turns (radians a second) and how far it leans back. */
const GEM = { size: 28, glyph: 4, spin: 1.1, lean: -0.38 };
const OCTAHEDRON = SOLIDS[4];

/* A set laid out as a grid: columns of one property, rows of another,
   their names inside the frame (the columns' along the top, the rows' down
   the left), the set's name above it, the whole centred in the drawing, as
   the input set is laid out. */
function gridSet(set: {
  name: string;
  columns: string[];
  rows: string[];
  cell: [number, number];
  gap: [number, number];
  /** The room on the left for the row names. */
  side: number;
  part: (row: number, column: number) => Pick<Part, "className" | "html">;
}): Composition {
  const [cw, ch] = set.cell;
  const [gx, gy] = set.gap;
  const fw = set.side + set.columns.length * cw + (set.columns.length - 1) * gx + PAD * 2;
  const fh = HEAD + set.rows.length * ch + (set.rows.length - 1) * gy + PAD * 2;
  const frame = { x: Math.round((W - fw) / 2), y: Math.round((H - TAG - fh) / 2) + TAG - LIFT, w: fw, h: fh };
  const cellX = (c: number) => frame.x + PAD + set.side + c * (cw + gx);
  const cellY = (r: number) => frame.y + PAD + HEAD + r * (ch + gy);
  return {
    name: set.name,
    tag: { x: frame.x, y: frame.y - TAG - RAISE, ...TAG_BOX },
    frame,
    labels: [
      ...set.columns.map((text, c) => ({ x: cellX(c), y: frame.y + PAD, w: cw, h: 12, row: -1, text, column: true })),
      ...set.rows.map((text, r) => ({ x: frame.x + PAD, y: cellY(r) + ch / 2 - 6, w: set.side - 8, h: 12, row: r, text })),
    ],
    parts: set.rows.flatMap((_, r) =>
      set.columns.map((_, c) => ({ x: cellX(c), y: cellY(r), w: cw, h: ch, row: r, ...set.part(r, c) })),
    ),
  };
}

/* 1. A button in three kinds and four states. */
const BUTTON = gridSet({
  name: "Button",
  columns: ["Default", "Hover", "Pressed", "Disabled"],
  rows: ["Primary", "Secondary", "Ghost"],
  cell: [80, 40],
  gap: [12, 22],
  side: 62,
  part: (r, c) => ({
    className: `is-button is-${["primary", "secondary", "ghost"][r]} is-${["default", "hover", "pressed", "disabled"][c]}`,
    html: word("Button"),
  }),
});

/* 2. An input in its six states, two columns of three, each named above. */
const INPUT = (() => {
  const states = [
    { name: "Default", className: "", value: "Email address", placeholder: true },
    { name: "Focus", className: "is-focus", value: "Email address", placeholder: true },
    { name: "Filled", className: "is-filled", value: "hello@seko.studio" },
    { name: "Error", className: "is-error", value: "hello@seko", helper: "Enter a valid email" },
    { name: "Success", className: "is-success", value: "hello@seko.studio" },
    { name: "Disabled", className: "is-disabled", value: "Email address", placeholder: true },
  ];
  /* Each: its name, then its box, then room for a helper line. */
  const VW = 196;
  const NAME = 17;
  const BOX = 34;
  const HELPER = 19;
  const VH = NAME + BOX + HELPER;
  const GX = 24;
  const GY = 8;
  const fw = 2 * VW + GX + PAD * 2;
  const fh = 3 * VH + 2 * GY + PAD * 2;
  const frame = { x: Math.round((W - fw) / 2), y: Math.round((H - TAG - fh) / 2) + TAG - LIFT, w: fw, h: fh };
  const spot = (i: number) => ({
    x: frame.x + PAD + Math.floor(i / 3) * (VW + GX),
    y: frame.y + PAD + (i % 3) * (VH + GY),
  });
  const set: Composition = {
    name: "Input",
    tag: { x: frame.x, y: frame.y - TAG - RAISE, ...TAG_BOX },
    frame,
    labels: states.map((state, i) => ({ ...spot(i), w: VW, h: 12, row: i % 3, text: state.name })),
    parts: states.map((state, i) => ({
      x: spot(i).x,
      y: spot(i).y + NAME,
      w: VW,
      h: state.helper ? BOX + HELPER : BOX,
      row: i % 3,
      className: `is-input ${state.className}`,
      html:
        `<span class="agents-scene_input">` +
        (state.className === "is-focus" ? '<i class="agents-scene_caret"></i>' : "") +
        word(state.value, state.placeholder ? "is-placeholder" : "") +
        (state.className === "is-success" ? '<i class="agents-scene_tick"></i>' : "") +
        `</span>` +
        (state.helper ? `<span class="agents-scene_helper">${word(state.helper)}</span>` : ""),
    })),
  };
  return set;
})();

/* 3. Selection controls: four kinds, off, on and disabled. */
const CONTROLS = gridSet({
  name: "Selection controls",
  columns: ["Off", "On", "Disabled"],
  rows: ["Checkbox", "Radio", "Toggle", "Chip"],
  cell: [96, 28],
  gap: [16, 22],
  side: 70,
  part: (r, c) => {
    const on = c > 0 ? " is-on" : "";
    const control = [
      `<i class="agents-scene_check${on}"></i>${word("Option")}`,
      `<i class="agents-scene_radio${on}"></i>${word("Option")}`,
      `<i class="agents-scene_switch${on}"><i></i></i>${word("Option")}`,
      `<span class="agents-scene_chip${on}">${on ? '<i class="agents-scene_tick"></i>' : ""}${word("Design")}</span>`,
    ][r];
    return { className: `is-control${c === 2 ? " is-disabled" : ""}`, html: control };
  },
});

const COMPOSITIONS: Composition[] = [BUTTON, INPUT, CONTROLS];

/* A word typing in, left to right over random glyphs that change about 20
   times a second, so it resolves calmly: the page loader's scramble. */
export function scramble(element: HTMLElement, word: string, duration: number) {
  const state = { p: 0 };
  let noise: string[] = [];
  let last = -1;
  const render = () => {
    const now = performance.now();
    if (now - last > 50) {
      noise = [...word].map(() => NOISE[Math.floor(Math.random() * NOISE.length)]);
      last = now;
    }
    if (state.p >= 1) element.textContent = word;
    else if (state.p <= 0) element.textContent = "";
    else {
      const settled = Math.floor(state.p * (word.length + 4)) - 4;
      const shown = Math.ceil(state.p * (word.length + 4));
      let out = "";
      for (let i = 0; i < word.length; i++) {
        if (word[i] === " " || i < settled) out += word[i];
        else if (i >= shown) out += " ";
        else out += noise[i];
      }
      element.textContent = out;
    }
  };
  return gsap.to(state, { p: 1, duration, ease: "sine.inOut", onStart: render, onUpdate: render });
}

/* Cheap, steady per-cell randomness, 0 to 1. */
export const hash = (a: number, b: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

/* An agent's pointer: an arrowhead with no stem, its tip at the point. */
export const CURSOR = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 2.5 L17.5 9.3 L10.8 10.8 L9.3 17.5 Z"/></svg>`;

/** Something a sweep uncovers: a part, a name or a frame, in its set's
    own px. */
type Piece = { element: HTMLElement; box: Box; seed: number };
/** A sweep: the pieces in one row of a set, its line's x (set px) and
    where the cursor runs. */
type Sweep = { pieces: Piece[]; x0: number; x1: number; y: number; line: number; layer: number };

export function agentsScene(root: HTMLElement) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const ground = getComputedStyle(root).backgroundColor || "#222";
  const mono = getComputedStyle(root).getPropertyValue("--mono-family").trim() || "monospace";
  /* Bold and a little larger than a cell, traced too, so the bar reads
     thick. */
  const font = `700 ${CELL.h + 3}px ${mono}`;

  /* The drawing: a track of sets, then the dithering's canvas, then the
     agents. */
  const stage = document.createElement("div");
  stage.className = "agents-scene_stage";
  stage.style.width = `${W}px`;
  stage.style.height = `${H}px`;
  const track = document.createElement("div");
  track.className = "agents-scene_track";
  stage.append(track);
  const place = (element: HTMLElement, box: Box) =>
    Object.assign(element.style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.w}px`,
      height: `${box.h}px`,
    });
  let seed = 0;
  const layers = COMPOSITIONS.map((set, index) => {
    const layer = document.createElement("div");
    layer.className = "agents-scene_layer";
    const piece = (className: string, box: Box, html: string): Piece => {
      const element = document.createElement("div");
      element.className = className;
      element.innerHTML = html;
      place(element, box);
      layer.append(element);
      return { element, box, seed: ++seed * 7919 };
    };
    /* By row: the set's name (-2), its column names (-1, a grid set's
       only), then each row of variants. The name has a sweep of its own in
       every set, so a cursor always writes it rather than it opening by
       itself under the column names' sweep. */
    const rows = new Map<number, Piece[]>();
    const add = (row: number, item: Piece) => rows.set(row, [...(rows.get(row) ?? []), item]);
    /* The frame isn't swept: its dashed outline draws itself in (the site's
       `--draw`) while the first agent writes the set's name, so that
       cursor stops at the name rather than riding the frame's top edge to
       its far end. */
    const frame = piece("agents-scene_frame dashed dashed-block dashed-inline", set.frame, "").element;
    add(-2, piece("agents-scene_tag", set.tag, `<canvas class="agents-scene_gem" aria-hidden="true"></canvas>${word(set.name)}`));
    set.labels.forEach((label) =>
      add(label.row, piece(`agents-scene_label${label.column ? " is-column" : ""}`, label, word(label.text.toUpperCase()))),
    );
    set.parts.forEach((part) => add(part.row, piece(`agents-scene_part ${part.className}`, part, part.html)));
    track.append(layer);
    const columns = set.labels.filter((label) => label.column);
    /* Where the set's name ends: the gem, the gap, then its letters (the
       tag's box is wider than its name). */
    const nameEnd = set.tag.x + TAG_NAME.lead + set.name.length * TAG_NAME.char;
    const sweeps: Sweep[] = [...rows.keys()]
      .sort((a, b) => a - b)
      .map((row) => {
        const pieces = rows.get(row)!;
        const parts = set.parts.filter((part) => part.row === row);
        return {
          pieces,
          x0: Math.min(...pieces.map((item) => item.box.x)),
          /* The name's sweep stops where its letters end. */
          x1: row === -2 ? nameEnd : Math.max(...pieces.map((item) => item.box.x + item.box.w)),
          /* The cursor runs along the set's name, along the column names,
             or along a row of variants' middle. */
          y:
            row === -2
              ? set.tag.y + TAG_BOX.h / 2
              : row === -1
                ? columns[0].y + 6
                : Math.min(...parts.map((part) => part.y)) + Math.min(...parts.map((part) => part.h), 34) / 2,
          line: -Infinity,
          layer: index,
        };
      });
    return { set, layer, sweeps, frame, pieces: [...rows.values()].flat() };
  });
  /* Each set's gem: its canvas, drawn at the drawing's scale. */
  const gems = layers.map((layer, n) => {
    const gem = layer.layer.querySelector<HTMLCanvasElement>(".agents-scene_gem")!;
    return { canvas: gem, context: gem.getContext("2d"), phase: n * 2.1 };
  });
  const glyphFont = (() => {
    const hero = document.querySelector<HTMLElement>(".ascii-stage_wrap");
    return (
      (hero && getComputedStyle(hero).getPropertyValue("--_glyph-font").trim()) ||
      getComputedStyle(root).getPropertyValue("--mono-family").trim() ||
      "monospace"
    );
  })();
  const gemCell = { w: GEM.glyph * GLYPH.cellW, h: GEM.glyph * GLYPH.cellH };
  /* Bold, so glyphs this small still carry the liquid's colour. */
  const gemFont = `700 ${GEM.glyph}px ${glyphFont}`;
  let gemLook: SolidLook | null = null;
  let gemScale = 1;
  const drawGems = () => {
    gemLook ??= {
      green: toRgb(getComputedStyle(document.documentElement).getPropertyValue("--brand-500").trim() || "#7bd52d"),
      cw: gemCell.w,
      ch: gemCell.h,
      font: gemFont,
      ...measureRamp(gemFont, gemCell.w, gemCell.h),
      ...sceneColours(root),
    };
    for (const { canvas: gem, context: pen, phase } of gems) {
      if (!pen) continue;
      const dpr = Math.min(2, window.devicePixelRatio || 1) * gemScale;
      const size = Math.round(GEM.size * dpr);
      if (gem.width !== size) {
        gem.width = size;
        gem.height = size;
      }
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.clearRect(0, 0, GEM.size, GEM.size);
      const t = clock + phase;
      const R = multiply(turnX(GEM.lean), turnY(GEM.spin * t));
      /* The octahedron's tips reach 0.66 of a unit out. */
      const glyphs = solidGlyphs(OCTAHEDRON, R, GEM.size / 1.45, GEM.size / 2, GEM.size / 2, gemLook, paintAt(t * 0.8));
      pen.font = gemFont;
      pen.textBaseline = "top";
      for (const glyph of glyphs) {
        pen.fillStyle = `rgb(${glyph.col[0] | 0},${glyph.col[1] | 0},${glyph.col[2] | 0})`;
        pen.fillText(glyph.c, glyph.x, glyph.y);
      }
    }
  };

  const canvas = document.createElement("canvas");
  canvas.className = "agents-scene_dither";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  stage.append(canvas);
  const dither = canvas.getContext("2d");
  /* The agents ride a layer of their own over the edge cells, scaled with
     the drawing but not clipped to it. */
  const overlay = document.createElement("div");
  overlay.className = "agents-scene_overlay";
  const agents = HOMES.map(([x, y], n) => {
    const cursor = document.createElement("div");
    cursor.className = "agents-scene_agent";
    cursor.innerHTML = `${CURSOR}<span>Agent ${n + 1}</span>`;
    overlay.append(cursor);
    gsap.set(cursor, { x, y });
    return cursor;
  });
  const edges = document.createElement("canvas");
  edges.className = "agents-scene_edges";
  edges.setAttribute("aria-hidden", "true");
  root.append(stage, edges, overlay);
  const context = edges.getContext("2d");
  const dead = deadEdges(23);

  /* Where each layer sits on the track, and the track's slot: the set on
     show is the one at the slot. */
  const slotOf = layers.map(() => 0);
  let slot = 0;
  const position = (index: number, at: number) => {
    slotOf[index] = at;
    gsap.set(layers[index].layer, { x: at * SPAN });
  };

  /* A piece uncovered up to a sweep's line: clipped from the right, a
     little ahead of the line, whole once the line is past it. */
  const uncover = (item: Piece, line: number) => {
    /* Open up to the bar's front cell, which the bar covers. */
    const hidden = item.box.x + item.box.w - (Math.floor(line / CELL.w) + 1) * CELL.w;
    item.element.style.clipPath =
      hidden <= 0 ? "none" : hidden >= item.box.w ? "inset(0 100% 0 0)" : `inset(0 ${hidden}px 0 0)`;
  };

  /* The sweeps under way, their dithering drawn each frame: cells by the
     line in the ground colour, solid just ahead of and at the line, then
     glyphs thinning out behind it, each cell clearing at its own distance. */
  const active = new Set<Sweep>();
  let roll = 0;
  const drawDither = () => {
    if (!dither) return;
    dither.clearRect(0, 0, W, H);
    if (active.size === 0) return;
    const camera = Number(gsap.getProperty(track, "x")) || 0;
    dither.fillStyle = ground;
    dither.font = font;
    dither.textAlign = "center";
    dither.textBaseline = "middle";
    dither.strokeStyle = ground;
    dither.lineWidth = 0.9;
    dither.lineJoin = "round";
    for (const sweep of active) {
      const offset = slotOf[sweep.layer] * SPAN + camera;
      const front = Math.floor(sweep.line / CELL.w);
      for (const item of sweep.pieces) {
        const { box } = item;
        const first = Math.floor(box.x / CELL.w);
        const last = Math.ceil((box.x + box.w) / CELL.w) - 1;
        const c0 = Math.max(front - CARET + 1, first);
        const c1 = Math.min(front, last);
        if (c1 < c0) continue;
        const r0 = Math.floor(box.y / CELL.h);
        const r1 = Math.ceil((box.y + box.h) / CELL.h) - 1;
        for (let c = c0; c <= c1; c++) {
          for (let r = r0; r <= r1; r++) {
            const x = c * CELL.w + offset;
            const y = r * CELL.h;
            const roll1 = hash(c * 31 + roll * 977, r * 13 + item.seed);
            /* A hair oversized, so scaled cells leave no seams. */
            if (roll1 < SOLID) dither.fillRect(x - 0.3, y - 0.3, CELL.w + 0.6, CELL.h + 0.6);
            else {
              const set = roll1 < 0.6 ? DENSE : NOISE;
              const glyph = set[Math.floor(hash(r * 7 + roll, c * 11 + item.seed) * set.length)];
              dither.fillText(glyph, x + CELL.w / 2, y + CELL.h / 2);
              dither.strokeText(glyph, x + CELL.w / 2, y + CELL.h / 2);
            }
          }
        }
      }
    }
  };

  /* Fit the drawing to the box. The edge cells are laid out in the
     drawing's own units and scaled with it, so on a small screen they keep
     the same share of it and never reach the sets or the resting agents. */
  const fit = () => {
    const width = root.clientWidth;
    const height = root.clientHeight;
    if (!width || !height) return;
    const k = Math.min(width / W, height / H);
    const x = (width - W * k) / 2;
    const y = (height - H * k) / 2;
    gsap.set([stage, overlay], { scale: k, x, y, transformOrigin: "0 0" });
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    edges.width = Math.round(width * dpr);
    edges.height = Math.round(height * dpr);
    context?.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
    canvas.width = Math.round(W * k * dpr);
    canvas.height = Math.round(H * k * dpr);
    dither?.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    dead.layout(W, H);
    gemScale = k;
    paintEdges();
    drawDither();
    drawGems();
  };
  const paintEdges = () => {
    if (!context) return;
    context.clearRect(0, 0, W, H);
    /* In what actually shows behind the box: the folder's panel, or on a
       phone (no panel drawn) the section itself, as the other tabs' cleared
       cells show. */
    dead.cover(context, colourBehind(root));
  };
  const resize = new ResizeObserver(fit);
  resize.observe(root);

  /* A set hidden again, its words empty, ready to be uncovered. */
  const words = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>("[data-word]")];
  type Layer = (typeof layers)[number];
  const clear = (layer: Layer) => {
    layer.sweeps.forEach((sweep) => active.delete(sweep));
    /* Only reset: the loop's own draw tween for it may be queued after this
       call on the same timeline. */
    gsap.set(layer.frame, { "--draw": 0 });
    layer.pieces.forEach((item) => {
      uncover(item, -Infinity);
      words(item.element).forEach((slotElement) => (slotElement.textContent = ""));
    });
  };
  const whole = (layer: Layer) => {
    gsap.set(layer.frame, { "--draw": 1 });
    layer.pieces.forEach((item) => {
      uncover(item, Infinity);
      words(item.element).forEach((slotElement) => (slotElement.textContent = slotElement.dataset.word ?? ""));
    });
  };
  layers.forEach(clear);

  /* Each word's slot held at its word's width, so letters already settled
     stay put while the rest glitch in, and buttons and chips keep their
     size. Measured in the drawing's own px once the fonts are in. */
  let measured = false;
  const measure = () => {
    if (measured) return;
    measured = true;
    for (const layer of layers)
      for (const item of layer.pieces)
        for (const slotElement of words(item.element)) {
          const shown = slotElement.textContent;
          slotElement.style.width = "";
          slotElement.textContent = slotElement.dataset.word ?? "";
          slotElement.style.width = `${slotElement.offsetWidth}px`;
          slotElement.textContent = shown;
        }
  };
  document.fonts?.ready.then(() => {
    if (root.isConnected) measure();
  });

  /* One set, built at the track's next slot: the camera moves on to it
     (but for the very first), then the agents sweep its head and its rows
     in turn, each starting from where it last stopped. */
  const free = agents.map(() => 0);
  const assemble = (timeline: gsap.core.Timeline, index: number, at: number) => {
    const layer = layers[index];
    const here = slot++;
    timeline.call(() => {
      position(index, here);
      clear(layer);
    }, [], at);
    if (here > 0) {
      timeline.to(track, { x: -here * SPAN, duration: TIME.pan, ease: "power3.inOut" }, at);
      at += TIME.pan;
    }
    free.fill(at - TIME.travel);
    let last = at - TIME.gap;
    let built = at;
    layer.sweeps.forEach((sweep, n) => {
      const a = n % agents.length;
      const cursor = agents[a];
      const start = Math.max(last + TIME.gap, free[a] + TIME.travel);
      const run = (sweep.x1 - sweep.x0) / TIME.speed;
      const tail = (CARET * CELL.w - AHEAD) / TIME.speed;
      /* The line, from just ahead of the cursor to past the last piece. */
      const from = sweep.x0 + AHEAD;
      const to = sweep.x1 + CARET * CELL.w;
      const progress = { p: 0 };
      last = start;
      timeline
        .to(cursor, { x: sweep.x0, y: sweep.y, duration: TIME.travel, ease: "power2.inOut" }, start - TIME.travel)
        .to(cursor, { x: sweep.x1, duration: run, ease: "none" }, start)
        .to(
          progress,
          {
            p: 1,
            duration: run + tail,
            ease: "none",
            onStart: () => {
              active.add(sweep);
            },
            onUpdate: () => {
              sweep.line = from + (to - from) * progress.p;
              sweep.pieces.forEach((item) => uncover(item, sweep.line));
            },
            onComplete: () => {
              sweep.line = to;
              sweep.pieces.forEach((item) => uncover(item, Infinity));
              active.delete(sweep);
            },
          },
          start,
        );
      sweep.pieces.forEach((item) =>
        words(item.element).forEach((slotElement) =>
          timeline.add(
            scramble(slotElement, slotElement.dataset.word ?? "", TIME.type),
            start + Math.max(0, item.box.x - sweep.x0) / TIME.speed,
          ),
        ),
      );
      /* The name's sweep draws the frame in, from its top left, as long
         as the sweep runs (if not shorter than FRAME_DRAW). */
      if (n === 0) {
        const draw = Math.max(FRAME_DRAW, run + tail);
        timeline.fromTo(layer.frame, { "--draw": 0 }, { "--draw": 1, duration: draw, ease: "power1.inOut" }, start);
        built = Math.max(built, start + draw);
      }
      free[a] = start + run;
      built = Math.max(built, start + run + tail, start + run + TIME.type);
    });
    /* While it holds, the agents drift off to rest. */
    agents.forEach((cursor, a) => {
      const [x, y] = HOMES[a];
      timeline.to(cursor, { x, y, duration: 1, ease: "power2.inOut" }, Math.max(built, free[a]) + 0.1);
    });
    return built + TIME.hold;
  };

  /* One loop of all three, built fresh each time it ends, from `first`
     (the next set after the still one, once reduced motion is lifted). */
  let current: gsap.core.Timeline | null = null;
  let running = false;
  let first = 0;
  const loop = () => {
    const timeline = gsap.timeline({
      paused: true,
      onComplete: () => {
        current = loop();
        if (running) current.play();
      },
    });
    /* The very first set doesn't pan, so it starts late enough for the
       agents' first glide to start at or after 0; a set that pans starts
       right away, so every set holds as long. */
    let at = slot === 0 ? TIME.travel + 0.1 : 0;
    for (let n = 0; n < layers.length; n++) at = assemble(timeline, (first + n) % layers.length, at);
    timeline.to({}, { duration: 0 }, at);
    return timeline;
  };

  /* The edge cells flicker and the glyphs change on their own clock while
     it plays. */
  let clock = 0;
  const tick = (_: number, delta: number) => {
    clock += Math.min(delta, 100) / 1000;
    dead.flicker(clock);
    paintEdges();
    roll = Math.floor(clock / REROLL);
    drawDither();
    drawGems();
  };

  /* With reduced motion: the first set, whole, at the start of the track. */
  const still = () => {
    current?.kill();
    current = null;
    active.clear();
    layers.forEach(clear);
    drawDither();
    slot = 1;
    first = 1;
    gsap.set(track, { x: 0 });
    position(0, 0);
    whole(layers[0]);
    agents.forEach((cursor, a) => gsap.set(cursor, { x: HOMES[a][0], y: HOMES[a][1], autoAlpha: 0 }));
    drawGems();
  };

  /* Runs the loop, or carries it on from where it paused. */
  const start = () => {
    measure();
    running = true;
    agents.forEach((cursor) => gsap.set(cursor, { autoAlpha: 1 }));
    current ??= loop();
    current.play();
    gsap.ticker.add(tick);
  };
  const halt = () => {
    running = false;
    current?.pause();
    gsap.ticker.remove(tick);
  };

  /* Reduced motion switched while the scene is wanted on screen: the still
     set, or the loop again, moving on from it. */
  let wanted = false;
  const motion = () => {
    if (!wanted) return;
    if (reduce.matches) {
      halt();
      still();
    } else if (!running) start();
  };
  reduce.addEventListener("change", motion);

  fit();
  return {
    /** Starts, or carries on from where it paused. */
    play() {
      wanted = true;
      if (running) return;
      if (reduce.matches) {
        still();
        return;
      }
      start();
    },
    pause() {
      wanted = false;
      halt();
    },
    stop() {
      wanted = false;
      halt();
      current?.kill();
      current = null;
      reduce.removeEventListener("change", motion);
      resize.disconnect();
      stage.remove();
      edges.remove();
      overlay.remove();
    },
  };
}
