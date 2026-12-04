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
import { gsap, ScrollTrigger } from "@/utils/gsap.ts";

export function hatchIn(
  block: HTMLElement,
  { trigger = block, start = "top 85%" }: { trigger?: Element; start?: string } = {},
) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const clear = () => gsap.set(block, { clearProps: "--_hatch-x,--_hatch-alpha" });
  gsap.set(block, { "--_hatch-x": "-2rem", "--_hatch-alpha": 0 });
  const tween = gsap
    .timeline({ paused: true, onComplete: clear })
    .to(block, { "--_hatch-alpha": 1, duration: 1.68, ease: "power3.out" }, 0)
    .to(block, { "--_hatch-x": "0rem", duration: 2.18, ease: "power2.out" }, 0);
  const scroll = ScrollTrigger.create({
    trigger,
    start,
    once: true,
    onEnter: () => tween.play(),
  });
  return () => {
    scroll.kill();
    tween.kill();
    clear();
  };
}
