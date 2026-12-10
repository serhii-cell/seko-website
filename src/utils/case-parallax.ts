/**
 * The case studies' scroll motion for their screenshots.
 *
 * - `shotParallax()`: in every hatched box (CaseShot), the screenshots drift
 *   up as the page scrolls, all at one speed (0.2 px for every px scrolled,
 *   0.1 on phones) whatever their size, so no box runs ahead of another.
 *   By default the drift is centred: a box shows its screenshots exactly as
 *   designed when it sits in the middle of the screen, a little lower
 *   before, a little higher after. A layer marked "start" shows them as
 *   designed as the box comes in at the bottom and only rises from there
 *   (for tall screenshots placed high). A screenshot too short to cover its
 *   box for the whole drift is scaled up just enough (from its top), never
 *   slowed down, unless it is marked as a whole picture that may show its
 *   own foot (`data-case-cover="false"`), which keeps its designed size.
 *   A layer with start and end states drawn in the design ("keys") moves
 *   from one to the other instead, as the box comes up the screen.
 * - `pan()`: a row wider than its window slides from its first item to its
 *   last as its section passes through the screen, from the moment it comes
 *   in (or from the top of the page, if it starts on screen) until it has
 *   gone above the top, so on any screen every part of the row is seen.
 */
import { gsap, ScrollTrigger } from "@/utils/gsap.ts";

/** Px the screenshots move for every px scrolled; gentler on phones,
    where the boxes are small against the screen. One rate for every box
    on a screen. */
const rate = () => (matchMedia("(width < 48rem)").matches ? 0.1 : 0.2);

const MOTION = "(prefers-reduced-motion: no-preference)";

export function shotParallax(root: ParentNode = document): () => void {
  const layers = Array.from(root.querySelectorAll<HTMLElement>("[data-case-parallax]"));
  const mm = gsap.matchMedia();
  if (!layers.length) return () => {};

  mm.add(MOTION, () => {
    const fits: (() => void)[] = [];
    layers.forEach((layer) => {
      const box = layer.closest<HTMLElement>(".case-shot") ?? layer.parentElement;
      if (!box) return;
      /* A layer with its own start and end states: from the start as the
         box comes in to the end as the box's top reaches the top of the
         screen, so the end is seen with the whole box on screen. The shift
         is a share of the box's width, the unit the layers are placed in. */
      if (layer.dataset.caseParallax === "keys") {
        gsap.fromTo(
          layer,
          { y: 0 },
          {
            y: () => Number(layer.dataset.caseShift ?? 0) * box.clientWidth,
            ease: "none",
            scrollTrigger: {
              trigger: box,
              start: "top bottom",
              end: "top top",
              scrub: true,
              invalidateOnRefresh: true,
            },
          },
        );
        return;
      }
      /* Half the drift: from a box's centre on the screen's centre to its
         foot leaving the top. */
      const half = () => (rate() * (innerHeight + box.offsetHeight)) / 2;
      /* Where the drift starts and ends, either side of the design's
         place. */
      const start = layer.dataset.caseParallax === "start";
      const from = () => (start ? 0 : half());
      const to = () => (start ? -2 * half() : -half());
      /* Tall enough that at its highest it still reaches the box's foot,
         under every screenshot: a row of screenshots of different heights
         is measured by its shortest. */
      const fit = () => {
        if (layer.dataset.caseCover === "false") return;
        const need = box.clientHeight - to() - layer.offsetTop;
        const reaches = Array.from(layer.children, (child) => {
          const el = child as HTMLElement;
          return el.offsetHeight > 0 ? el.offsetTop + el.offsetHeight : 0;
        }).filter((reach) => reach > 0);
        /* Rounding can leave a screenshot a pixel short of its row; only a
           really shorter one counts. */
        const shortest = Math.min(...reaches);
        const reach = shortest < layer.offsetHeight - 1 ? shortest : layer.offsetHeight;
        gsap.set(layer, { scale: Math.max(1, need / reach) });
      };
      fit();
      fits.push(fit);
      gsap.fromTo(
        layer,
        { y: from },
        {
          y: to,
          ease: "none",
          scrollTrigger: {
            trigger: box,
            start: "top bottom",
            end: "bottom top",
            scrub: true,
            invalidateOnRefresh: true,
          },
        },
      );
    });
    const refit = () => fits.forEach((fit) => fit());
    ScrollTrigger.addEventListener("refreshInit", refit);
    return () => {
      ScrollTrigger.removeEventListener("refreshInit", refit);
      gsap.set(layers, { clearProps: "transform" });
    };
  });

  return () => mm.revert();
}

/** Slides `row` inside `view` from its start to its end while `section`
    comes up the screen, done by the time its top reaches the top of the
    screen (but over no less than half a screen of scroll), so the last
    page is seen in full while the whole section is still on screen.
    Returns what undoes it. */
export function pan(section: HTMLElement, view: HTMLElement, row: HTMLElement): () => void {
  const mm = gsap.matchMedia();
  mm.add(MOTION, () => {
    const shift = () => Math.max(0, row.scrollWidth - view.clientWidth);
    gsap.fromTo(
      row,
      { x: 0 },
      {
        x: () => -shift(),
        ease: "none",
        scrollTrigger: {
          trigger: section,
          /* Already on screen when the page opens: from the top. */
          start: "clamp(top bottom)",
          end: () =>
            Math.max(section.getBoundingClientRect().top + window.scrollY, innerHeight * 0.5),
          scrub: true,
          invalidateOnRefresh: true,
        },
      },
    );
    return () => gsap.set(row, { clearProps: "transform" });
  });
  return () => mm.revert();
}
