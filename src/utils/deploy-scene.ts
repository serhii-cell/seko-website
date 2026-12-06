/**
 * AI agents building and reviewing code, an engineer shipping it: the
 * Development tab's picture of AI writing the repetitive layers while a
 * person approves what goes out.
 *
 * A panel of background tasks, as an AI coding tool shows its agents at
 * work, comes in row by row behind the same caret bar as the Design tab's
 * sets (bold glitching glyphs in the background colour). Two build agents
 * run, then two review agents, each counting its time and tokens, then
 * flipping to Done as its progress square lights. Once they are all done
 * the camera moves down to a "Ready to deploy" card: its reviewers'
 * avatars come in, the Engineer's cursor glides to "Approve & deploy" and
 * clicks, the card's content fades and a big check draws in.
 * Then the card goes and it starts over.
 *
 * Built from HTML (styled by the workflow section's CSS, `deploy-scene_*`,
 * sharing the agents scene's `agents-scene_*` stage, cursor and words),
 * drawn at 558 × 464 and scaled to fit its box. The panel and the card
 * sit on a track one drawing's height apart. Round the edge, a few cells
 * drop out and come back, as in the other scenes.
 *
 * `deployScene(root)` returns `play`, `pause` and `stop`. Each loop is a
 * fresh timeline built when the last ends. With reduced motion it shows
 * the panel with every agent done.
 */
import { gsap } from "@/utils/gsap.ts";
import { deadEdges } from "@/utils/ascii-solid.ts";
import { CARET, CELL, CURSOR, DENSE, hash, NOISE, REROLL, scramble, SOLID } from "@/utils/agents-scene.ts";
import avatarOne from "@/assets/home/team/team-avatar-1.webp?url";
import avatarTwo from "@/assets/home/team/team-avatar-2.webp?url";

/** The drawing's own size; it is scaled to its box. */
const W = 558;
const H = 464;
/** Timing, in seconds; sweeps in the drawing's px per second. */
const TIME = {
  /* Rows sweep in this fast, this long after the last. */
  speed: 760,
  stagger: 0.09,
  type: 0.4,
  /* Agents start after the panel is in. */
  settle: 0.35,
  /* A finished run holds, the camera moves down. */
  hold: 1,
  pan: 1.1,
  /* The deploy card: avatars, the cursor's glide, its click, the check. */
  avatars: 0.35,
  glide: 0.9,
  hover: 0.45,
  press: 0.14,
  check: 0.6,
  done: 1.4,
  out: 0.5,
  gap: 0.4,
};
/** A minute of work shows for each second the scene runs. */
const PACE = 60;

/** The run's agents: their names, when each starts and how long it runs
    (scene seconds, from the agents' start), and the tokens it ends on. */
type Agent = { name: string; start: number; run: number; tokens: number };
const PHASES: { name: string; agents: Agent[] }[] = [
  {
    name: "Build",
    agents: [
      { name: "scaffold:billing-settings", start: 0, run: 2.1, tokens: 48 },
      { name: "generate:api-client", start: 0.3, run: 2.6, tokens: 61 },
    ],
  },
  {
    name: "Review",
    agents: [
      { name: "review:security", start: 3.1, run: 1.8, tokens: 63 },
      { name: "review:performance", start: 3.25, run: 2.1, tokens: 58 },
    ],
  },
];
const AGENTS = PHASES.flatMap((phase) => phase.agents);
const RUN_END = Math.max(...AGENTS.map((agent) => agent.start + agent.run));

/* ---------- Layout, in the drawing's px ---------- */

type Box = { x: number; y: number; w: number; h: number };
/** The panel's window (its phases and their agents), centred, and the
    column edges inside it. It stays clear of the band the edge cells drop
    out in: 8 cells (72 px) top and bottom, 48 px at the sides. */
const WIN = { x: 52, y: 126, w: 454, h: 211 };
const X0 = WIN.x + 22;
const X1 = WIN.x + WIN.w - 22;
/** The agent rows' columns: tokens and time right-aligned to these x
    (each `NUM` wide), the status from its x on. */
const COLUMNS = { tokens: X1 - 128, time: X1 - 72, status: X1 - 62 };
const NUM = 48;
/** Where the deploy card's area starts on the track: one drawing lower. */
const BELOW = H;
/** The release frame: its label and the card inside it share one inset
    (`INSET`), the label above the card; inside the card everything keeps
    `PAD` from its edges, with even gaps down it. */
const INSET = 16;
const LABEL = 12;
const PAD = 20;
const FRAME = { x: 129, y: BELOW + 72, w: 300, h: 320 };
const CARD = {
  x: FRAME.x + INSET,
  y: FRAME.y + INSET + LABEL + 12,
  w: FRAME.w - INSET * 2,
  h: FRAME.h - INSET * 2 - LABEL - 12,
};
const BUTTON = { x: CARD.x + PAD, y: CARD.y + CARD.h - PAD - 40, w: CARD.w - PAD * 2, h: 40 };
/** Where the Engineer's cursor comes in from and rests, in the drawing's
    px on screen (the camera below by then). */
const CURSOR_FROM = [492, 432];
const CURSOR_OFF = [520, 470];

const word = (text: string, className = "") =>
  `<span class="agents-scene_word ${className}" data-word="${text}"></span>`;

const minutes = (seconds: number) => {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, "0")}s`;
};

/* The package mark and the big check, drawn in lines. */
const PACKAGE = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4 L27 9.5 V22.5 L16 28 L5 22.5 V9.5 Z M5 9.5 L16 15 L27 9.5 M16 15 V28 M10.5 6.75 L21.5 12.25"/><path class="deploy-scene_tick" d="M19.5 22.5 L22 25 L27.5 19.5"/></svg>`;
const CHECK = `<svg viewBox="0 0 72 72" aria-hidden="true"><path pathLength="1" d="M18 37 L31 50 L55 24"/></svg>`;

type Piece = { element: HTMLElement; box: Box; seed: number };
type Sweep = { pieces: Piece[]; x0: number; x1: number; line: number };

export function deployScene(root: HTMLElement) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const panel = getComputedStyle(root.closest(".workflow-main_panels") ?? root).backgroundColor || "#1c1c1c";
  const ground = getComputedStyle(root).backgroundColor || "#222";
  const mono = getComputedStyle(root).getPropertyValue("--mono-family").trim() || "monospace";
  const font = `700 ${CELL.h + 3}px ${mono}`;

  /* The drawing: a track holding the panel and, below it, the deploy card;
     then the bar's canvas; the cursor rides its own layer over the edge
     cells. */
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
  const rows: Piece[][] = [[win]];
  /* Each phase: its name, count and squares, then a row per agent. */
  let y = 20;
  const agentRows: { piece: Piece; agent: Agent; square: HTMLElement; phase: number }[] = [];
  const counters: HTMLElement[] = [];
  PHASES.forEach((phase, p) => {
    const header = row(
      y,
      34,
      "deploy-scene_phase",
      `<span class="deploy-scene_phase-top">${word(phase.name.toUpperCase(), "is-label")}<span class="deploy-scene_count">0/${phase.agents.length}</span></span><span class="deploy-scene_squares">${phase.agents.map(() => "<i></i>").join("")}</span>`,
    );
    rows.push([header]);
    counters.push(header.element.querySelector<HTMLElement>(".deploy-scene_count")!);
    const squares = [...header.element.querySelectorAll<HTMLElement>(".deploy-scene_squares i")];
    y += 40;
    if (p === 0) {
      rows.push([
        row(
          y,
          12,
          "deploy-scene_columns",
          `<span style="left:0">${word("AGENT", "is-faint")}</span><span class="is-num" style="left:${COLUMNS.tokens - NUM - X0}px;width:${NUM}px">${word("TOKENS", "is-faint")}</span><span class="is-num" style="left:${COLUMNS.time - NUM - X0}px;width:${NUM}px">${word("TIME", "is-faint")}</span><span style="left:${COLUMNS.status - X0}px">${word("STATUS", "is-faint")}</span>`,
        ),
      ]);
      y += 16;
    }
    phase.agents.forEach((agent, a) => {
      const item = row(
        y,
        16,
        "deploy-scene_agent is-queued",
        `${word(agent.name, "is-name")}<span class="deploy-scene_num is-num" style="left:${COLUMNS.tokens - NUM - X0}px;width:${NUM}px">–</span><span class="deploy-scene_num is-num" style="left:${COLUMNS.time - NUM - X0}px;width:${NUM}px">–</span><span class="deploy-scene_status" style="left:${COLUMNS.status - X0}px"><i></i><b>QUEUED</b></span>`,
      );
      rows.push([item]);
      agentRows.push({ piece: item, agent, square: squares[a], phase: p });
      y += 17;
    });
    y += 8;
  });

  /* The deploy card, below. */
  const frame = piece(
    "deploy-scene_frame dashed dashed-block dashed-inline",
    FRAME,
    `<span class="deploy-scene_frame-label" style="left:${INSET}px;top:${INSET}px">${word("HUMAN-LED RELEASE", "is-label")}</span>`,
  );
  const card = piece("deploy-scene_card", CARD);
  const reviewed = piece(
    "deploy-scene_reviewed",
    { x: CARD.x + PAD, y: CARD.y + PAD, w: CARD.w - PAD * 2, h: 24 },
    `${word("REVIEWED BY", "is-label")}<span class="deploy-scene_avatars"><img src="${avatarOne}" alt="" width="24" height="24"/><img src="${avatarTwo}" alt="" width="24" height="24"/></span>`,
  );
  const mark = piece("deploy-scene_mark", { x: CARD.x + CARD.w / 2 - 32, y: CARD.y + PAD + 24 + 20, w: 64, h: 64 }, PACKAGE);
  const ready = piece(
    "deploy-scene_ready",
    { x: CARD.x + PAD, y: CARD.y + PAD + 24 + 20 + 64 + 20, w: CARD.w - PAD * 2, h: 28 },
    word("Ready to deploy"),
  );
  const button = piece("deploy-scene_button", BUTTON, word("Approve & deploy"));
  const check = piece("deploy-scene_check", { x: CARD.x + CARD.w / 2 - 48, y: CARD.y + CARD.h / 2 - 48, w: 96, h: 96 }, CHECK);
  const avatars = [...reviewed.element.querySelectorAll("img")];
  const content = [reviewed, mark, ready, button].map((item) => item.element);
  const cardRows: Piece[][] = [[frame], [card], [reviewed], [mark], [ready], [button]];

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
  cursor.innerHTML = `${CURSOR}<span>Engineer</span>`;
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
    dead.cover(context, panel);
  };
  const resize = new ResizeObserver(fit);
  resize.observe(root);

  /* ---------- State ---------- */

  const words = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>("[data-word]")];
  const allPieces = [...rows, ...cardRows].flat().concat(check);

  /* An agent's row at `t` seconds into its run (negative: not yet). */
  const showAgent = (item: (typeof agentRows)[number], t: number) => {
    const { element } = item.piece;
    const [tokenCell, timeCell] = element.querySelectorAll<HTMLElement>(".deploy-scene_num");
    const label = element.querySelector<HTMLElement>(".deploy-scene_status b")!;
    /* (A hair of slack, so an agent ending with the run counts as done.) */
    const state = t < 0 ? "queued" : t >= item.agent.run - 1e-6 ? "done" : "running";
    element.classList.toggle("is-queued", state === "queued");
    element.classList.toggle("is-running", state === "running");
    element.classList.toggle("is-done", state === "done");
    item.square.className = state === "done" ? "is-on" : state === "running" ? "is-busy" : "";
    label.textContent = state.toUpperCase();
    const k = Math.max(0, Math.min(1, t / item.agent.run));
    tokenCell.textContent = t < 0 ? "–" : `${Math.round(item.agent.tokens * k)}K`;
    timeCell.textContent = t < 0 ? "–" : minutes(Math.min(t, item.agent.run) * PACE);
  };
  /* The whole run at `t` seconds since the agents started. */
  const showRun = (t: number) => {
    agentRows.forEach((item) => showAgent(item, t - item.agent.start));
    PHASES.forEach((phase, p) => {
      const done = agentRows.filter((item) => item.phase === p && t - item.agent.start >= item.agent.run - 1e-6).length;
      counters[p].textContent = `${done}/${phase.agents.length}`;
    });
  };

  /* Everything hidden, the camera back at the panel, ready to start. */
  const clear = () => {
    active.clear();
    allPieces.forEach((item) => {
      uncover(item, -Infinity);
      words(item.element).forEach((slot) => (slot.textContent = ""));
    });
    gsap.set(track, { y: 0 });
    gsap.set(content, { autoAlpha: 1 });
    gsap.set([frame.element, card.element], { autoAlpha: 1 });
    gsap.set(avatars, { autoAlpha: 0, scale: 0.6 });
    gsap.set(check.element, { autoAlpha: 0 });
    gsap.set(check.element.querySelector("path"), { strokeDashoffset: 1 });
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
     whole and its words in. */
  const sweepIn = (timeline: gsap.core.Timeline, sweeps: Sweep[], at: number) => {
    let end = at;
    sweeps.forEach((sweep, n) => {
      const start = at + n * TIME.stagger;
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
    /* The panel comes in, then the agents run. */
    const shown = sweepIn(timeline, panelSweeps, 0.3);
    const begin = shown + TIME.settle;
    const run = { t: -0.01 };
    timeline.to(run, { t: RUN_END, duration: RUN_END, ease: "none", onUpdate: () => showRun(run.t) }, begin);
    const ended = begin + RUN_END;
    /* The camera moves down to the deploy card, which sweeps in. */
    const down = ended + TIME.hold;
    timeline.to(track, { y: -BELOW, duration: TIME.pan, ease: "power3.inOut" }, down);
    const carded = sweepIn(timeline, cardSweeps, down + TIME.pan - 0.15);
    /* Its reviewers come in. */
    timeline.to(avatars, { autoAlpha: 1, scale: 1, duration: TIME.avatars, ease: "back.out(2)", stagger: 0.18 }, carded);
    /* The Engineer glides to the button, hovers, and clicks. */
    const target = [BUTTON.x + BUTTON.w * 0.62, BUTTON.y + BUTTON.h * 0.55 - BELOW];
    const glide = carded + 0.4;
    timeline
      .set(cursor, { x: CURSOR_FROM[0], y: CURSOR_FROM[1] }, glide)
      .to(cursor, { autoAlpha: 1, duration: 0.2, ease: "none" }, glide)
      .to(cursor, { x: target[0], y: target[1], duration: TIME.glide, ease: "power2.inOut" }, glide);
    const over = glide + TIME.glide;
    timeline.call(() => button.element.classList.add("is-hover"), [], over - 0.1);
    const click = over + TIME.hover;
    timeline
      .call(() => button.element.classList.add("is-pressed"), [], click)
      .fromTo(cursor, { scale: 1 }, { scale: 0.86, duration: TIME.press / 2, ease: "power2.out", yoyo: true, repeat: 1 }, click)
      .call(() => button.element.classList.remove("is-pressed"), [], click + TIME.press);
    /* The card's content goes and the check draws in. */
    const shipped = click + TIME.press + 0.1;
    timeline
      .to(content, { autoAlpha: 0, duration: 0.35, ease: "power1.out" }, shipped)
      .to(cursor, { x: CURSOR_OFF[0], y: CURSOR_OFF[1], autoAlpha: 0, duration: 0.8, ease: "power2.in" }, shipped + 0.2)
      .set(check.element, { autoAlpha: 1 }, shipped + 0.3)
      .call(() => uncover(check, Infinity), [], shipped + 0.3)
      .fromTo(
        check.element.querySelector("path"),
        { strokeDashoffset: 1 },
        { strokeDashoffset: 0, duration: TIME.check, ease: "power2.out" },
        shipped + 0.3,
      );
    /* Then the card goes, and it starts over. */
    const gone = shipped + 0.3 + TIME.check + TIME.done;
    timeline.to([frame.element, card.element, check.element], { autoAlpha: 0, duration: TIME.out, ease: "power1.in" }, gone);
    timeline.to({}, { duration: 0 }, gone + TIME.out + TIME.gap);
    return timeline;
  };

  /* The edge cells flicker and the bar's glyphs change on their own clock. */
  let clock = 0;
  const tick = (_: number, delta: number) => {
    clock += Math.min(delta, 100) / 1000;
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
