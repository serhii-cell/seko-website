type Cleanup = () => void;
type Start = () => Cleanup | void;

const starts: Start[] = [];
let cleanups: Cleanup[] = [];
let started = false;

function run(start: Start) {
  try {
    const cleanup = start();
    if (cleanup) cleanups.push(cleanup);
  } catch (error) {
    reportError(error);
  }
}

function stop(cleanup: Cleanup) {
  try {
    cleanup();
  } catch (error) {
    reportError(error);
  }
}

function startPage() {
  if (started) return;
  started = true;
  for (const start of starts) run(start);
}

function cleanUpPage() {
  started = false;
  const pending = cleanups;
  cleanups = [];
  pending.forEach(stop);
}

/** Waits until the page has drawn a frame. (A page in the background may
 *  draw none, so not for long.) */
export const nextFrame = () =>
  new Promise<void>((resolve) => {
    const late = setTimeout(resolve, 60);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(late);
        resolve();
      }),
    );
  });

/* Does `jobs` a few at a time, a frame drawn in between, so nothing on
   screen is held up for long. (The dissolve they run under is drawn in a
   worker, so it isn't at all.) */
async function inTurns(jobs: (() => void)[], turn = 40) {
  let since = performance.now();
  for (const job of jobs) {
    job();
    if (performance.now() - since < turn) continue;
    await nextFrame();
    since = performance.now();
  }
}

/** As `astro:page-load` and `astro:before-swap`, for a page change that is
 *  animating meanwhile (Barba): the parts of the page that comes start, or
 *  those of the one that went are cleaned up, a few at a time. */
export async function startPageGently() {
  if (started) return;
  started = true;
  await inTurns(starts.map((start) => () => run(start)));
}
/** Lets go of the page on screen, so the next one can start while it is still
 *  up; returns what cleans it up, once it has gone, in small turns, as the
 *  next one is moving by then. The last to start goes first: it is what
 *  splits all the page's text (ScrollReveal), and would do so again as the
 *  page goes. */
export function handOver() {
  started = false;
  const pending = cleanups.reverse();
  cleanups = [];
  return () => inTurns(pending.map((cleanup) => () => stop(cleanup)), 6);
}

/* What waits for the page that is going to have gone. */
let waiting: Set<() => void> | null = null;

/** Runs `start` once this page is the only one, in the flow and at its top:
 *  at once, but for a page coming in over the one that goes (a page change).
 *  For what measures the page's scroll as it starts. Returns what undoes it. */
export function onceAlone(start: Start): Cleanup {
  let cleanup: Cleanup | void;
  const go = () => {
    cleanup = start();
  };
  if (waiting) waiting.add(go);
  else go();
  return () => {
    waiting?.delete(go);
    cleanup?.();
  };
}

/** While two pages are in the document, one of them on its way out: lookups
 *  through `document` find nothing in that one, so the parts of the next page
 *  start on it alone. Returns the function that ends it, to call once the
 *  next page is in its place. */
export function lookPast(leaving: Element) {
  waiting = new Set();
  const all = (selector: string) =>
    [...Document.prototype.querySelectorAll.call(document, selector)].filter(
      (element) => !leaving.contains(element),
    );
  const scoped: Record<string, unknown> = {
    querySelectorAll: all,
    querySelector: (selector: string) => all(selector)[0] ?? null,
    getElementById: (id: string) => all(`#${CSS.escape(id)}`)[0] ?? null,
  };
  const own = document as unknown as Record<string, unknown>;
  Object.assign(own, scoped);
  return () => {
    Object.keys(scoped).forEach((name) => delete own[name]);
    const late = waiting;
    waiting = null;
    late?.forEach(run);
  };
}

/** From here on the parts of the next page's scripts wait for it, instead of
 *  starting on the page that is going. */
export function holdStarts() {
  started = false;
}

document.addEventListener("astro:page-load", startPage);
document.addEventListener("astro:before-swap", cleanUpPage);
startPage();

/**
 * Runs `start` on every page, the first included, and the cleanup it returns
 * just before that page is replaced.
 *
 * With Astro's router on, a script runs once per visit while pages swap in
 * place, so a component wires itself up here instead of at the top of its
 * script. Without the router every navigation is a full load and this simply
 * runs once. `start` runs on every page, so it has to do nothing when its
 * elements are missing. One that throws is reported without stopping the rest.
 */
export function onPage(start: Start): void {
  starts.push(start);
  if (started) run(start);
}
