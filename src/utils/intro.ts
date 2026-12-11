/**
 * The first screen appears in numbered steps, in reading order: left to
 * right, top to bottom. Step 1 starts when the loader hands the page over
 * (`page-intro:content`, sent by PageTransition as its screen dissolves), or
 * straight away when the page opens without the loader (reached through
 * Barba, say), and each step after follows `STEP_GAP` seconds later. A component marks its parts with
 * `data-step` and starts each part's animation here.
 *
 * On the home page: 1 the logo, 2 the menus, 3 the clock and button, 4 the
 * hero's text and its ASCII panel together, 5 the stat tiles.
 */
export const STEP_GAP = 0.1;

/** Seconds the first screen's content waits after its step while the frame's
 *  rules draw in. ScrollReveal holds text and blocks back by it; anything
 *  else on the first screen that animates in waits the same. */
const LEAD = 0.7;
/** The same on a page that comes in as something dissolves, the loader or the
 *  page before it (Barba), and so has had its wait already: the first screen
 *  starts at once, its steps closer. */
const CHANGE_LEAD = 0;
const CHANGE_GAP = 0.03;
export const introLead = () => (afterChange() ? CHANGE_LEAD : LEAD);

/** Whether this page comes in that way: its first screen is then on Osmo's
 *  ease, as what went before it. */
export const afterChange = () => document.documentElement.dataset.arrived === "change";

/* What a page reached through a page change waits for to come in. */
let gate: Promise<void> | null = null;
/** Holds the next page's first screen back, while the page before it goes
 *  (Barba), until the function it returns is called. */
export function holdIntro() {
  let open = () => {};
  const held = new Promise<void>((resolve) => (open = resolve));
  gate = held;
  return () => {
    if (gate === held) gate = null;
    open();
  };
}

/** The step of `element`, from the nearest `data-step` around it. */
export const stepOf = (element: Element, fallback = 1) =>
  Number(element.closest<HTMLElement>("[data-step]")?.dataset.step) ||
  fallback;

/* Whether the page has been handed over yet, so a part that only starts
   waiting after that (once its fonts are in, say) doesn't wait for good. */
let handedOver = false;
document.addEventListener("page-intro:content", () => (handedOver = true), {
  once: true,
});

export function onIntroStep(step: number, start: () => void): () => void {
  let timer = 0;
  let stopped = false;
  const run = () => {
    document.removeEventListener("page-intro:content", run);
    const gap = afterChange() ? CHANGE_GAP : STEP_GAP;
    const go = () => {
      if (!stopped) timer = window.setTimeout(start, Math.max(0, step - 1) * gap * 1000);
    };
    if (gate) gate.then(go);
    else go();
  };
  /* The first-load loader still covers the page: wait until it hands the
     page over. */
  if (document.documentElement.classList.contains("page-intro") && !handedOver) {
    document.addEventListener("page-intro:content", run);
  } else {
    run();
  }
  return () => {
    stopped = true;
    document.removeEventListener("page-intro:content", run);
    clearTimeout(timer);
  };
}
