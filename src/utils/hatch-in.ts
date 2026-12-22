/**
 * The way a large hatched background comes in, the same as the hero's stats
 * band and the product complexity chart: its lines fade up while sliding 2rem
 * to the right, then keep sliding half a second after they have faded in, on
 * a gentler ease, so the movement reads.
 *
 * The block needs `.hatched` and `.hatch-in` (see patterns.css): its lines
 * reach 2rem past both sides and are clipped to the block, so no gap shows
 * while they slide. Plays once, when `start` is reached on `trigger`; with
 * reduced motion the lines simply show. Returns a function that undoes it.
 */
import { ScrollTrigger } from "@/utils/gsap.ts";

/* GSAP's power3.out and power2.out, as curves. */
const FADE = { duration: 1680, easing: "cubic-bezier(0.165, 0.84, 0.44, 1)" };
const SLIDE = { duration: 2180, easing: "cubic-bezier(0.215, 0.61, 0.355, 1)" };

export function hatchIn(
  block: HTMLElement,
  { trigger = block, start = "top 85%" }: { trigger?: Element; start?: string } = {},
) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  /* The lines alone are animated, not values on the block: everything in the
     block would inherit those, and be styled again in every frame. */
  block.dataset.hatch = "waiting";
  block.style.removeProperty("--_hatch-alpha");
  let moves: Animation[] = [];
  const play = () => {
    delete block.dataset.hatch;
    const lines = { pseudoElement: "::before" };
    moves = [
      block.animate({ opacity: [0, 1] }, { ...FADE, ...lines }),
      block.animate(
        {
          translate: ["-2rem 0", "0rem 0"],
          clipPath: ["inset(0 0rem 0 4rem)", "inset(0 2rem 0 2rem)"],
        },
        { ...SLIDE, ...lines },
      ),
    ];
  };
  const scroll = ScrollTrigger.create({
    trigger,
    start,
    once: true,
    onEnter: play,
  });
  return () => {
    scroll.kill();
    moves.forEach((move) => move.cancel());
    delete block.dataset.hatch;
  };
}
