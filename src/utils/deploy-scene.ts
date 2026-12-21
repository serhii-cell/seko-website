/**
 * AI agents building the product, a developer approving the build: the
 * Development tab's picture of AI writing the repetitive layers while a
 * person approves what goes out.
 *
 * A panel of background tasks, as an AI coding tool shows its agents at
 * work, comes in row by row behind the same caret bar as the Design tab's
 * sets (bold glitching glyphs in the background colour). Six build agents
 * run, each flipping from Queued to Running to Done, while a row of
 * progress squares fills up with the work done. As they finish, a second
 * container comes in right under the panel and the camera moves down to
 * it: a turning ASCII gem (an elongated octahedron) in a glow, "Build is ready". The Developer's cursor glides to "Approve & deploy"
 * and clicks, and everything fades out. Then it starts over: about four
 * and a half seconds for the agents, four for the release.
 *
 * Built from HTML (styled by the workflow section's CSS, `deploy-scene_*`,
 * sharing the agents scene's `agents-scene_*` stage, cursor and words),
 * drawn at 558 × 464 and scaled to fit its box. The panel and the card
 * sit on a track, the card just under the panel, partly out of the frame
 * until the camera comes down. Round the edge, a few cells drop out and
 * come back, as in the other scenes.
 *
 * `deployScene(root)` returns `play`, `pause` and `stop`. Each loop is a
 * fresh timeline built when the last ends. With reduced motion it shows
 * the panel with every agent done.
 */
import { gsap } from "@/utils/gsap.ts";
import {
  deadEdges,
  colourBehind,
  drawGlow,
  multiply,
  paintAt,
  sceneColours,
  solidGlyphs,
  turnX,
  turnY,
  type Solid,
  type SolidLook,
} from "@/utils/ascii-solid.ts";
import { GLYPH, measureRamp, toRgb } from "@/utils/ascii.ts";
import { CARET, CELL, CURSOR, DENSE, hash, NOISE, REROLL, scramble, SOLID } from "@/utils/agents-scene.ts";

/** The drawing's own size; it is scaled to its box. */
const W = 558;
const H = 464;
/** Timing, in seconds; sweeps in the drawing's px per second. */
const TIME = {
  /* Rows sweep in this fast, this long after the last. */
  speed: 1100,
  stagger: 0.04,
  type: 0.3,
  /* The agents start while the last rows are still coming in. */
  overlap: 0.35,
  /* A finished run holds this long before the camera moves down. */
  hold: 0.3,
  pan: 1.1,
  /* The release card: a beat once the camera is down, the cursor's glide,
     its hover and click, a beat on the pressed button, then everything
     fades out. */
  wait: 0.3,
  glide: 1.0,
  hover: 0.5,
  press: 0.16,
  after: 0.6,
  out: 1.0,
  gap: 0.3,
};

/** The build's agents: their names, when each starts and how long it runs
    (scene seconds, from the agents' start), all stretched by `STRETCH` so
    the run takes about 3 s. */
type Agent = { name: string; start: number; run: number };
const STRETCH = 1.9;
const AGENTS: Agent[] = [
  { name: "scaffold:billing-settings", start: 0, run: 0.8 },
  { name: "generate:api-client", start: 0.08, run: 1.0 },
  { name: "build:ui-components", start: 0.16, run: 0.75 },
  { name: "wire:auth-flow", start: 0.26, run: 0.9 },
  { name: "migrate:db-schema", start: 0.34, run: 0.8 },
  { name: "write:unit-tests", start: 0.44, run: 0.85 },
  { name: "add:form-validation", start: 0.52, run: 0.7 },
  { name: "setup:error-tracking", start: 0.6, run: 0.8 },
  { name: "optimize:images", start: 0.7, run: 0.75 },
  { name: "update:api-docs", start: 0.8, run: 0.85 },
  { name: "seed:demo-data", start: 0.88, run: 0.75 },
  { name: "configure:ci-pipeline", start: 0.95, run: 0.8 },
].map((agent) => ({ ...agent, start: agent.start * STRETCH, run: agent.run * STRETCH }));
const RUN_END = Math.max(...AGENTS.map((agent) => agent.start + agent.run));
/** The progress squares: one row across the panel's whole width (16 × 20
    + 15 × 6 = 410, the panel inside its padding). They fill as the agents'
    work adds up. */
const SQUARES = 16;
const SQUARE_GAP = 6;

/* ---------- Layout, in the drawing's px ---------- */

type Box = { x: number; y: number; w: number; h: number };
/** Both cards' padding: from each edge to the nearest text, the same on
    every side (the label's letters sit 8 px into its row, and the last
    row's 2.5 px above its row's foot). */
const PAD = 28;
const WIN_W = 454;
/** The squares fill the width inside the padding. */
const SQUARE = (WIN_W - PAD * 2 - (SQUARES - 1) * SQUARE_GAP) / SQUARES;
/** The rows inside the panel, from its top: the BUILD label, the squares,
    the column names, then one row per agent. */
const LABEL_Y = PAD - 8;
/* The label's 12 px line, then 16 px clear above the squares. */
const SQUARES_Y = LABEL_Y + 12 + 16;
const SQUARES_H = SQUARE;
const COLUMNS_Y = SQUARES_Y + SQUARES_H + 14;
const AGENTS_Y = COLUMNS_Y + 16;
const ROW = 17;
const PANEL_H = Math.round(AGENTS_Y + AGENTS.length * ROW + PAD - 2.5);
/** The panel, centred, about clear of the band the edge cells drop out
    in: 8 cells (72 px) top and bottom, 48 px at the sides. */
const WIN = { x: (W - WIN_W) / 2, y: Math.round((H - PANEL_H) / 2), w: WIN_W, h: PANEL_H };
const X0 = WIN.x + PAD;
const X1 = WIN.x + WIN.w - PAD;
/** Where each agent's name starts, after its status. */
const NAME_X = 78;
/** The release card: the same container as the panel and the same size,
    its content centred, under it. They are `SPACING` apart, a little more
    than the margin round a centred card, so once the camera is down the
    card is all that shows. */
const CARD_H = PANEL_H;
const CONTENT_H = 110 + 40 + 28 + 20 + 40;
const SPACING = Math.ceil((H - CARD_H) / 2) + 12;
const CARD = { x: WIN.x, y: WIN.y + WIN.h + SPACING, w: WIN.w, h: CARD_H };
/** The gem's place in the card (110 tall, 40 above the title), and the
    wider box its canvas takes so the glow has room round it. */
const GEM_Y = CARD.y + (CARD_H - CONTENT_H) / 2;
const GEM_CENTRE = { x: CARD.x + CARD.w / 2, y: GEM_Y + 55 };
const GEM_BOX = { x: GEM_CENTRE.x - 150, y: GEM_CENTRE.y - 130, w: 300, h: 260 };
const READY = { x: CARD.x + PAD, y: GEM_Y + 110 + 40, w: CARD.w - PAD * 2, h: 28 };
const BUTTON = { x: CARD.x + CARD.w / 2 - 120, y: READY.y + READY.h + 20, w: 240, h: 40 };
/** How far the camera comes down: the card centred in the frame. */
const PAN = CARD.y + CARD.h / 2 - H / 2;
/** Where the Developer's cursor comes in from and goes back to, in the
    drawing's px on screen (the camera below by then). */
const CURSOR_FROM = [492, 432];
const CURSOR_OFF = [520, 470];

const word = (text: string, className = "") =>
  `<span class="agents-scene_word ${className}" data-word="${text}"></span>`;

/* ---------- The diamond ---------- */

/** The gem: a square bipyramid (an elongated octahedron), two four-sided
    pyramids meeting base to base at a sharp middle edge, `HALF` from the
    middle to each point and `CORNER` from the middle to each side corner
    (about 1.5 times as tall as it is wide), its middle at the origin. */
const SIDES = 4;
const CORNER = 0.575;
const HALF = 0.85;
const APOTHEM = CORNER * Math.cos(Math.PI / SIDES);
const SLOPE = Math.hypot(APOTHEM, HALF);
const diamond: Solid = (x, y, z) => {
  /* Folded into one face's wedge: out toward that face (u), and up. */
  const sector = (Math.PI * 2) / SIDES;
  let a = Math.atan2(z, x) % sector;
  if (a < 0) a += sector;
  const u = Math.hypot(x, z) * Math.cos(Math.abs(a - sector / 2));
  return (u * HALF + Math.abs(y) * APOTHEM - APOTHEM * HALF) / SLOPE;
};
/** Its size (px to a unit), how fast it turns (radians a second), how much
    it leans toward the viewer so the table shows, and its glow's reach. */
const GEM = { scale: 60, spin: 0.9, lean: 0.14, glow: 36 };
/** The diamond's canvas is drawn at this many pixels to the drawing's px,
    enough for the drawing's scale on a sharp screen. */
const RES = 3;

type Piece = { element: HTMLElement; box: Box; seed: number };
type Sweep = { pieces: Piece[]; x0: number; x1: number; line: number };

export function deployScene(root: HTMLElement) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const ground = getComputedStyle(root).backgroundColor || "#222";
  const mono = getComputedStyle(root).getPropertyValue("--mono-family").trim() || "monospace";
  const font = `700 ${CELL.h + 3}px ${mono}`;

  /* The drawing: a track holding the panel and, under it, the release
     card; then the bar's canvas; the cursor rides its own layer over the
     edge cells. */
  const stage = document.createElement("div");
  stage.className = "agents-scene_stage";
  stage.style.width = `${W}px`;
  stage.style.height = `${H}px`;
  const track = document.createElement("div");
  track.className = "agents-scene_track";
  stage.append(track);
  let seed = 0;
  const piece = (className: string, box: Box, html = ""): Piece => {
    const element = document.createElement("div");
    element.className = className;
    element.innerHTML = html;
    Object.assign(element.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    track.append(element);
    return { element, box, seed: ++seed * 7919 };
  };
  const row = (y: number, h: number, className: string, html: string) =>
    piece(className, { x: X0, y: WIN.y + y, w: X1 - X0, h }, html);

  /* The panel, in the order it sweeps in. */
  const win = piece("deploy-scene_window", WIN);
  const label = row(LABEL_Y, 12, "deploy-scene_label", word("BUILD", "is-label"));
  const squaresRow = piece(
    "deploy-scene_squares",
    { x: X0, y: WIN.y + SQUARES_Y, w: SQUARES * SQUARE + (SQUARES - 1) * SQUARE_GAP, h: SQUARES_H },
    Array.from({ length: SQUARES }, () => "<i></i>").join(""),
  );
  const squares = [...squaresRow.element.querySelectorAll<HTMLElement>("i")];
  const columns = row(
    COLUMNS_Y,
    12,
    "deploy-scene_columns",
    `<span style="left:0">${word("STATUS", "is-faint")}</span><span style="left:${NAME_X}px">${word("AGENT", "is-faint")}</span>`,
  );
  const rows: Piece[][] = [[win], [label], [squaresRow], [columns]];
  const agentRows = AGENTS.map((agent, a) => {
    const item = row(
      AGENTS_Y + a * ROW,
      16,
      "deploy-scene_agent is-queued",
      `<span class="deploy-scene_status" style="left:0"><i></i><b>QUEUED</b></span><span style="left:${NAME_X}px">${word(agent.name, "is-name")}</span>`,
    );
    rows.push([item]);
    return { piece: item, agent };
  });

  /* The release card, under the panel. */
  const card = piece("deploy-scene_window", CARD);
  const mark = piece("deploy-scene_gem", GEM_BOX);
  const gemCanvas = document.createElement("canvas");
  gemCanvas.width = GEM_BOX.w * RES;
  gemCanvas.height = GEM_BOX.h * RES;
  gemCanvas.setAttribute("aria-hidden", "true");
  mark.element.append(gemCanvas);
  const gem = gemCanvas.getContext("2d");
  const ready = piece("deploy-scene_ready", READY, word("Build is ready"));
  const button = piece("deploy-scene_button", BUTTON, word("Approve & deploy"));
  const cardRows: Piece[][] = [[card], [mark], [ready], [button]];

  /* One sweep per row: its pieces, and its line's reach. */
  const sweepOf = (pieces: Piece[]): Sweep => ({
    pieces,
    x0: Math.min(...pieces.map((item) => item.box.x)),
    x1: Math.max(...pieces.map((item) => item.box.x + item.box.w)),
    line: -Infinity,
  });
  const panelSweeps = rows.map(sweepOf);
  const cardSweeps = cardRows.map(sweepOf);

  const canvas = document.createElement("canvas");
  canvas.className = "agents-scene_dither";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  stage.append(canvas);
  const dither = canvas.getContext("2d");
  const overlay = document.createElement("div");
  overlay.className = "agents-scene_overlay";
  const cursor = document.createElement("div");
  cursor.className = "agents-scene_agent";
  cursor.innerHTML = `${CURSOR}<span>Developer</span>`;
  overlay.append(cursor);
  gsap.set(cursor, { x: CURSOR_OFF[0], y: CURSOR_OFF[1], autoAlpha: 0 });
  const edges = document.createElement("canvas");
  edges.className = "agents-scene_edges";
  edges.setAttribute("aria-hidden", "true");
  root.append(stage, edges, overlay);
  const context = edges.getContext("2d");
  const dead = deadEdges(29);

  /* A piece uncovered up to a sweep's line, as the Design tab's are: open
     up to the bar's front cell, which the bar covers. */
  const uncover = (item: Piece, line: number) => {
    const hidden = item.box.x + item.box.w - (Math.floor(line / CELL.w) + 1) * CELL.w;
    item.element.style.clipPath =
      hidden <= 0 ? "none" : hidden >= item.box.w ? "inset(0 100% 0 0)" : `inset(0 ${hidden}px 0 0)`;
  };

  /* The bars under way, drawn each frame: two cells wide at each line,
     bold glitching glyphs and solid cells in the ground colour. */
  const active = new Set<Sweep>();
  let roll = 0;
  const drawDither = () => {
    if (!dither) return;
    dither.clearRect(0, 0, W, H);
    if (active.size === 0) return;
    const camera = Number(gsap.getProperty(track, "y")) || 0;
    dither.fillStyle = ground;
    dither.strokeStyle = ground;
    dither.lineWidth = 0.9;
    dither.font = font;
    dither.textAlign = "center";
    dither.textBaseline = "middle";
    for (const sweep of active) {
      const front = Math.floor(sweep.line / CELL.w);
      for (const item of sweep.pieces) {
        const { box } = item;
        const c0 = Math.max(front - CARET + 1, Math.floor(box.x / CELL.w));
        const c1 = Math.min(front, Math.ceil((box.x + box.w) / CELL.w) - 1);
        if (c1 < c0) continue;
        const r0 = Math.floor(box.y / CELL.h);
        const r1 = Math.ceil((box.y + box.h) / CELL.h) - 1;
        for (let c = c0; c <= c1; c++) {
          for (let r = r0; r <= r1; r++) {
            const x = c * CELL.w;
            const y = r * CELL.h + camera;
            if (y < -CELL.h || y > H) continue;
            const pick = hash(c * 31 + roll * 977, r * 13 + item.seed);
            if (pick < SOLID) dither.fillRect(x - 0.3, y - 0.3, CELL.w + 0.6, CELL.h + 0.6);
            else {
              const set = pick < 0.6 ? DENSE : NOISE;
              const glyph = set[Math.floor(hash(r * 7 + roll, c * 11 + item.seed) * set.length)];
              dither.fillText(glyph, x + CELL.w / 2, y + CELL.h / 2);
              dither.strokeText(glyph, x + CELL.w / 2, y + CELL.h / 2);
            }
          }
        }
      }
    }
  };

  /* Fit the drawing to the box, as the Design tab's does. */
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
    paintEdges();
    drawDither();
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

  /* ---------- State ---------- */

  const words = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>("[data-word]")];
  const allPieces = [...rows, ...cardRows].flat();

  /* An agent's row at `t` seconds into its run (negative: not yet). */
  const showAgent = (item: (typeof agentRows)[number], t: number) => {
    const { element } = item.piece;
    const label = element.querySelector<HTMLElement>(".deploy-scene_status b")!;
    /* (A hair of slack, so an agent ending with the run counts as done.) */
    const state = t < 0 ? "queued" : t >= item.agent.run - 1e-6 ? "done" : "running";
    element.classList.toggle("is-queued", state === "queued");
    element.classList.toggle("is-running", state === "running");
    element.classList.toggle("is-done", state === "done");
    label.textContent = state.toUpperCase();
  };
  /* The whole run at `t` seconds since the agents started: each agent's
     state, and the squares filled with the share of the work done, the
     next one blinking while work goes on. */
  const showRun = (t: number) => {
    agentRows.forEach((item) => showAgent(item, t - item.agent.start));
    const done =
      AGENTS.reduce((sum, agent) => sum + Math.max(0, Math.min(1, (t - agent.start) / agent.run)), 0) / AGENTS.length;
    const lit = Math.floor(done * SQUARES + 1e-6);
    squares.forEach((square, i) => {
      square.className = i < lit ? "is-on" : i === lit && done > 0 && done < 1 ? "is-busy" : "";
    });
  };

  /* Everything hidden, the camera back at the panel, ready to start. */
  const clear = () => {
    active.clear();
    allPieces.forEach((item) => {
      uncover(item, -Infinity);
      words(item.element).forEach((slot) => (slot.textContent = ""));
    });
    gsap.set(track, { y: 0, autoAlpha: 1 });
    button.element.classList.remove("is-hover", "is-pressed");
    gsap.set(cursor, { x: CURSOR_OFF[0], y: CURSOR_OFF[1], scale: 1, autoAlpha: 0 });
    showRun(-1);
    drawDither();
  };
  clear();

  /* Each word's slot held at its word's width, so centred words don't
     wobble while they glitch in. Measured once the fonts are in. */
  let measured = false;
  const measure = () => {
    if (measured) return;
    measured = true;
    for (const item of allPieces)
      for (const slot of words(item.element)) {
        const shown = slot.textContent;
        slot.style.width = "";
        slot.textContent = slot.dataset.word ?? "";
        slot.style.width = `${slot.offsetWidth}px`;
        slot.textContent = shown;
      }
  };
  document.fonts?.ready.then(() => {
    if (root.isConnected) measure();
  });

  /* ---------- The loop ---------- */

  /* Rows swept in one after another from `at`; returns when the last is
     whole and its words in. A row that starts further right (the card's
     centred mark, title and button) waits until the first row's bar has
     got there, so nothing shows before the container behind it. */
  const sweepIn = (timeline: gsap.core.Timeline, sweeps: Sweep[], at: number) => {
    let end = at;
    const left = sweeps[0]?.x0 ?? 0;
    sweeps.forEach((sweep, n) => {
      const start = at + n * TIME.stagger + Math.max(0, sweep.x0 - left) / TIME.speed;
      const from = sweep.x0;
      const to = sweep.x1 + CARET * CELL.w;
      const progress = { p: 0 };
      const duration = (to - from) / TIME.speed;
      timeline.to(
        progress,
        {
          p: 1,
          duration,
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
      /* Each word glitches in as the bar reaches it: its place in the
         drawing, measured (the scale taken out) when the loop is built. */
      sweep.pieces.forEach((item) => {
        const box = item.element.getBoundingClientRect();
        const scale = box.width / item.box.w || 1;
        words(item.element).forEach((slot) => {
          const x = item.box.x + (slot.getBoundingClientRect().left - box.left) / scale;
          const when = start + Math.max(0, x - from) / TIME.speed;
          timeline.add(scramble(slot, slot.dataset.word ?? "", TIME.type), when);
          end = Math.max(end, when + TIME.type);
        });
      });
      end = Math.max(end, start + duration);
    });
    return end;
  };

  let current: gsap.core.Timeline | null = null;
  let running = false;
  const loop = () => {
    const timeline = gsap.timeline({
      paused: true,
      onComplete: () => {
        current = loop();
        if (running) current.play();
      },
    });
    timeline.call(clear, [], 0);
    /* The panel comes in and the agents get going before it's quite in. */
    const shown = sweepIn(timeline, panelSweeps, 0.15);
    const begin = shown - TIME.overlap;
    const run = { t: -0.01 };
    timeline.to(run, { t: RUN_END, duration: RUN_END, ease: "none", onUpdate: () => showRun(run.t) }, begin);
    const ended = begin + RUN_END;
    /* The camera moves down, and the release card comes in under the panel
       once it has come into the frame. */
    const down = ended + TIME.hold;
    const carded = sweepIn(timeline, cardSweeps, down + TIME.pan * 0.35);
    timeline.to(track, { y: -PAN, duration: TIME.pan, ease: "power3.inOut" }, down);
    /* The Developer glides to the button, hovers, and clicks. */
    const target = [BUTTON.x + BUTTON.w * 0.62, BUTTON.y + BUTTON.h * 0.55 - PAN];
    const glide = Math.max(carded, down + TIME.pan) + TIME.wait;
    timeline
      .set(cursor, { x: CURSOR_FROM[0], y: CURSOR_FROM[1] }, glide)
      .to(cursor, { autoAlpha: 1, duration: 0.2, ease: "none" }, glide)
      .to(cursor, { x: target[0], y: target[1], duration: TIME.glide, ease: "power2.inOut" }, glide);
    const over = glide + TIME.glide;
    timeline.call(() => button.element.classList.add("is-hover"), [], over - 0.08);
    const click = over + TIME.hover;
    timeline
      .call(() => button.element.classList.add("is-pressed"), [], click)
      .fromTo(cursor, { scale: 1 }, { scale: 0.86, duration: TIME.press / 2, ease: "power2.out", yoyo: true, repeat: 1 }, click)
      .call(() => button.element.classList.remove("is-pressed"), [], click + TIME.press);
    /* A beat, then everything fades out, the cursor with it, and it starts
       over. */
    const gone = click + TIME.press + TIME.after;
    timeline.to([track, cursor], { autoAlpha: 0, duration: TIME.out, ease: "power1.inOut" }, gone);
    timeline.to({}, { duration: 0 }, gone + TIME.out + TIME.gap);
    return timeline;
  };

  /* The diamond, turning, painted with the site's liquid like every 3D
     ASCII shape, an ASCII glow round it: in the hero's smallest glyphs, as
     the Research cubes are. */
  const hero = document.querySelector<HTMLElement>(".ascii-stage_wrap");
  const heroStyle = hero ? getComputedStyle(hero) : null;
  const glyphFont = heroStyle?.getPropertyValue("--_glyph-font").trim() || mono;
  const accent = heroStyle?.getPropertyValue("--_accent").trim() || getComputedStyle(root).getPropertyValue("--brand-500").trim() || "#7bd52d";
  const g = GLYPH.min;
  const gemLook = { cw: g * GLYPH.cellW, ch: g * GLYPH.cellH, font: `${g}px ${glyphFont}` };
  let look: SolidLook | null = null;
  const drawGem = (time: number) => {
    if (!gem) return;
    look ??= { green: toRgb(accent), ...gemLook, ...measureRamp(gemLook.font, gemLook.cw, gemLook.ch), ...sceneColours(gemCanvas) };
    gem.setTransform(RES, 0, 0, RES, 0, 0);
    gem.clearRect(0, 0, GEM_BOX.w, GEM_BOX.h);
    const R = multiply(turnX(GEM.lean), turnY(time * GEM.spin));
    const cx = GEM_BOX.w / 2;
    const cy = GEM_BOX.h / 2;
    const glyphs = solidGlyphs(diamond, R, GEM.scale, cx, cy, look, paintAt(time));
    gem.font = look.font;
    gem.textBaseline = "top";
    drawGlow(gem, glyphs, cx, cy, look, { strength: 1, seed: [5, 11], time, reach: GEM.glow });
    for (const glyph of glyphs) {
      gem.fillStyle = `rgb(${glyph.col[0] | 0},${glyph.col[1] | 0},${glyph.col[2] | 0})`;
      gem.fillText(glyph.c, glyph.x, glyph.y);
    }
  };

  /* The edge cells flicker and the bar's glyphs change on their own clock. */
  let clock = 0;
  const tick = (_: number, delta: number) => {
    clock += Math.min(delta, 100) / 1000;
    drawGem(clock);
    dead.flicker(clock);
    paintEdges();
    roll = Math.floor(clock / REROLL);
    drawDither();
  };

  /* With reduced motion: the panel, every agent done. */
  const still = () => {
    current?.kill();
    current = null;
    clear();
    [...rows].flat().forEach((item) => {
      uncover(item, Infinity);
      words(item.element).forEach((slot) => (slot.textContent = slot.dataset.word ?? ""));
    });
    showRun(RUN_END + 1);
    gsap.set(cursor, { autoAlpha: 0 });
  };

  const start = () => {
    measure();
    running = true;
    current ??= loop();
    current.play();
    gsap.ticker.add(tick);
  };
  const halt = () => {
    running = false;
    current?.pause();
    gsap.ticker.remove(tick);
  };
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
