/**
 * The masked line reveal, from Osmo's Masked Text Reveal: the text splits
 * into lines, each line sits in its own clip and rises into it from below
 * (1.4s) while it fades in more slowly (2s), softer than Osmo's original.
 * It takes the page's opening headline, the paragraphs under headings,
 * smaller headings, eyebrows and labels, and anything marked `data-lines`;
 * `data-lines="off"` opts out, and `data-fade` fades instead. Once every line
 * is in, the text goes back to how it was.
 */
import { gsap, SplitText } from "@/utils/gsap.ts";

const TARGETS = [
  ".heading.text-style-h1",
  ".heading.text-style-h3",
  "p.text:not(.text-style-label, .text-style-display, .text-style-h1, .text-style-h2, .text-style-h3, .text-style-h4)",
  ".eyebrow_text",
  ":is(p, dt, h1, h2, h3, h4, h5, h6).text-style-label",
  "[data-lines]",
].join(", ");

export const isLineText = (element: Element) =>
  element.matches(TARGETS) &&
  !element.hasAttribute("data-fade") &&
  !element.closest('[data-lines="off"]');

export type Lines = {
  /** Splits the text and hides it, ready to come in; `play` does so itself
   *  if it hasn't been. */
  prepare: () => void;
  /** Brings the lines in, after `delay` seconds; on Osmo's ease if asked. */
  play: (delay?: number, osmo?: boolean) => void;
  /** Puts the text back as it was. */
  revert: () => void;
};

/** `later` leaves the text as it is until it is prepared or played. */
export function createLines(element: HTMLElement, later = false): Lines {
  let lines: HTMLElement[] = [];
  let state: "waiting" | "playing" | "done" = "waiting";
  let tween: gsap.core.Timeline | undefined;

  let eased = false;
  const rise = (delay: number) => {
    tween?.kill();
    tween = gsap
      .timeline({
        delay,
        onComplete: () => {
          state = "done";
          split?.revert();
        },
      })
      /* Quick off the mark and smooth to rest; on the GPU the whole way
         (force3D), so the text doesn't shift a hair as the tween ends. */
      .to(
        lines,
        {
          yPercent: 0,
          duration: eased ? 1 : 0.8,
          stagger: 0.07,
          ease: eased ? "osmo-rise" : "power3.out",
          force3D: true,
        },
        0,
      )
      .to(
        lines,
        eased
          ? { opacity: 1, duration: 1, stagger: 0.07, ease: "osmo-rise" }
          : { opacity: 1, duration: 0.7, stagger: 0.07, ease: "power1.out" },
        0,
      );
    return tween;
  };

  /* Re-split when fonts load or the width changes, so the lines are always
     the real ones. */
  let split: SplitText | undefined;
  const prepare = () => {
    if (split || state !== "waiting") return;
    split = SplitText.create(element, {
      type: "lines",
      mask: "lines",
      aria: "none",
      linesClass: "scroll-reveal_line",
      autoSplit: true,
      onSplit(self) {
        if (state === "done") return;
        lines = self.lines as HTMLElement[];
        gsap.set(lines, { yPercent: 110, opacity: 0 });
        if (state === "playing") {
          const time = tween?.totalTime() ?? 0;
          return rise(0).totalTime(time);
        }
      },
    });
  };
  if (!later) prepare();

  return {
    prepare,
    play(delay = 0, osmo = false) {
      if (state !== "waiting") return;
      prepare();
      state = "playing";
      eased = osmo;
      rise(delay);
    },
    revert() {
      tween?.kill();
      state = "done";
      split?.revert();
    },
  };
}
