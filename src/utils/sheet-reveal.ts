/**
 * The homepage's reveals, for a sheet that scrolls on its own (a service
 * modal): run each time it opens, undone when it closes so the next opening
 * plays them again.
 *
 * As on the homepage (ScrollReveal.astro):
 * - text rises line by line from under its own mask (lines.ts);
 * - headlines marked `data-wave` light up letter by letter, passing through
 *   the brand green (wave.ts), as the homepage's section headlines do;
 * - blocks with no text of their own (`fade`) fade in, rising a little;
 * - the glows of service tiles come on.
 * What is on screen when the sheet opens comes in in reading order once the
 * sheet has risen into place; the rest as it scrolls into view in the sheet:
 * text and blocks once in, headlines tied to the scroll.
 */
import { gsap, ScrollTrigger } from "@/utils/gsap.ts";
import { createLines, isLineText, type Lines } from "@/utils/lines.ts";
import { createWave, type Wave } from "@/utils/wave.ts";
import { hideGlows, lightUp, resetGlows } from "@/utils/service-glow.ts";

const TEXT = ".heading, .text, .text-style-label, [data-lines]";
/* Left alone: forms and the FAQ manage their own content (the FAQ fades in
   as a block, its folded answers untouched). */
const SKIP = "form, .step-form_form, .accordion";
/* Time between one row and the next on the first screen, and the most
   the last row waits, however many there are. */
const STAGGER = 0.05;
const SPREAD = 0.45;
/* The sheet's own entrance (--open-duration) before anything comes in. */
const SETTLE = 0.2;

const byReadingOrder = (a: Element, b: Element) => {
  const ra = a.getBoundingClientRect();
  const rb = b.getBoundingClientRect();
  return Math.abs(ra.top - rb.top) > 4 ? ra.top - rb.top : ra.left - rb.left;
};

const shown = (element: Element) =>
  element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";

/** An element that comes in its own way (a picture building itself out of
    glyphs), on the same terms as the rest: in reading order if on screen
    as the sheet opens, else as it scrolls into view. */
export type Intro = { element: Element; play: (delay: number) => void; undo: () => void };

/** Plays the reveals in `sheet`, scrolled by `scroller`; `fade` selects the
    blocks that fade in, `intros` come in their own way. Returns what undoes
    them. */
export function revealSheet(
  sheet: HTMLElement,
  scroller: HTMLElement,
  fade: string,
  intros: Intro[] = [],
): () => void {
  const waves = new Map<Element, Wave>(
    gsap.utils
      .toArray<HTMLElement>("[data-wave]", sheet)
      .filter(shown)
      .map((element) => [element, createWave(element)]),
  );
  const texts = gsap.utils
    .toArray<HTMLElement>(TEXT, sheet)
    .filter((element) => isLineText(element) && !waves.has(element) && !element.closest(SKIP) && shown(element));
  const lines = new Map<Element, Lines>(texts.map((element) => [element, createLines(element)]));
  const faders = gsap.utils.toArray<HTMLElement>(fade, sheet).filter(shown);
  const glows = gsap.utils.toArray<SVGElement>(".services-main_glow", sheet);
  gsap.set(faders, { autoAlpha: 0 });
  hideGlows(glows);

  const riseIn = (block: Element, delay: number) =>
    gsap
      .timeline({ delay, onComplete: () => gsap.set(block, { clearProps: "opacity,visibility,transform" }) })
      .fromTo(block, { y: "1.125rem" }, { y: 0, duration: 0.8, ease: "power3.out", force3D: true }, 0)
      .fromTo(block, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.7, ease: "power1.out" }, 0);

  /* On screen as it opens: in reading order, the tiles' glows with them. */
  const view = scroller.getBoundingClientRect();
  const inView = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.top < view.bottom && box.bottom > view.top;
  };
  const own = new Map<Element, Intro>(intros.map((intro) => [intro.element, intro]));
  const all = [...lines.keys(), ...waves.keys(), ...faders, ...own.keys()];
  const first = all.filter(inView).sort(byReadingOrder);
  /* Row by row: what shares a row (a stage's items across the columns, an
     icon and its words) comes in at once. */
  let row = -1;
  let rowTop = -Infinity;
  const rows = first.map((element) => {
    const box = element.getBoundingClientRect();
    if (box.top + box.height / 2 > rowTop + Math.max(12, box.height)) {
      row++;
      rowTop = box.top;
    }
    return row;
  });
  first.forEach((element, index) => {
    const delay = SETTLE + Math.min(rows[index] * STAGGER, SPREAD);
    const reveal = lines.get(element) ?? waves.get(element) ?? own.get(element);
    if (reveal) reveal.play(delay);
    else riseIn(element, delay);
  });
  glows.forEach((glow) => lightUp(glow, SETTLE + 0.1));

  /* The rest as it scrolls into view in the sheet, set up once the sheet
     has settled so its entrance doesn't skew their places. */
  const triggers: ScrollTrigger[] = [];
  const later = gsap.delayedCall(SETTLE + 0.05, () => {
    lines.forEach((reveal, element) => {
      if (first.includes(element)) return;
      triggers.push(
        ScrollTrigger.create({
          trigger: element,
          scroller,
          start: "clamp(top 80%)",
          once: true,
          onEnter: () => reveal.play(),
        }),
      );
    });
    waves.forEach((wave, element) => {
      if (!first.includes(element)) wave.scrub(scroller);
    });
    faders
      .filter((block) => !first.includes(block))
      .forEach((block) =>
        triggers.push(
          ScrollTrigger.create({
            trigger: block,
            scroller,
            start: "top 90%",
            once: true,
            onEnter: () => riseIn(block, 0),
          }),
        ),
      );
    own.forEach((intro, element) => {
      if (first.includes(element)) return;
      triggers.push(
        ScrollTrigger.create({
          trigger: element,
          scroller,
          start: "top 85%",
          once: true,
          onEnter: () => intro.play(0),
        }),
      );
    });
  });

  return () => {
    later.kill();
    triggers.forEach((trigger) => trigger.kill());
    lines.forEach((reveal) => reveal.revert());
    waves.forEach((wave) => wave.revert());
    gsap.killTweensOf(faders);
    gsap.set(faders, { clearProps: "opacity,visibility,transform" });
    resetGlows(glows);
    own.forEach((intro) => intro.undo());
  };
}
