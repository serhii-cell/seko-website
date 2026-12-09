/**
 * The first screen appears in numbered steps, in reading order: left to
 * right, top to bottom. Step 1 starts when the first-load loader hands the
 * page over (`page-intro:content`, sent by PageTransition a moment before its
 * glyphs land in the hero's ASCII panel, or by PageSwap just as its tiles
 * start to clear when the page was reached from another page of the site),
 * or straight away when the page loads without either, and each step
 * after follows `STEP_GAP` seconds later. A component marks its parts with
 * `data-step` and starts each part's animation here.
 *
 * On the home page: 1 the logo, 2 the menus, 3 the clock and button, 4 the
 * hero's text and its ASCII panel together, 5 the stat tiles.
 */
export const STEP_GAP = 0.1;

/** Seconds the first screen's content waits after its step while the frame's
 *  rules draw in. ScrollReveal holds text and blocks back by it; anything
 *  else on the first screen that animates in waits the same. */
export const LEAD = 0.7;

/** The step of `element`, from the nearest `data-step` around it. */
export const stepOf = (element: Element, fallback = 1) =>
  Number(element.closest<HTMLElement>("[data-step]")?.dataset.step) ||
  fallback;

/* Whether the page has been handed over yet, so a part that only starts
   waiting after that (once its fonts are in, say) doesn't wait for good.
   PageSwap runs before this module may have loaded, so it also leaves
   `data-intro-ready` on <html> when it hands over. */
let handedOver = false;
document.addEventListener("page-intro:content", () => (handedOver = true), {
  once: true,
});
const handed = () =>
  handedOver || document.documentElement.hasAttribute("data-intro-ready");

/** Longest a page arriving through the quick page swap (PageSwap) waits
 *  for it, in ms, should the swap never hand the page over. */
const SWAP_CAP = 3000;

export function onIntroStep(step: number, start: () => void): () => void {
  let timer = 0;
  let cap = 0;
  const run = () => {
    document.removeEventListener("page-intro:content", run);
    clearTimeout(cap);
    timer = window.setTimeout(start, Math.max(0, step - 1) * STEP_GAP * 1000);
  };
  const classes = document.documentElement.classList;
  /* The first-load loader, or the tiles of the quick swap from another
     page of the site, still cover the page: wait until they hand it over. */
  const loader = classes.contains("page-intro");
  const swap = classes.contains("page-swap");
  if ((loader || swap) && !handed()) {
    document.addEventListener("page-intro:content", run);
    if (swap && !loader) cap = window.setTimeout(run, SWAP_CAP);
  } else {
    run();
  }
  return () => {
    document.removeEventListener("page-intro:content", run);
    clearTimeout(cap);
    clearTimeout(timer);
  };
}
