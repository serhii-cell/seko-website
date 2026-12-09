/**
 * A service tile's glow coming on and going off (the tiles are drawn by
 * `service-tile.ts`): the service cards light theirs as each comes to the
 * front of the deck, the service modals as the sheet opens.
 */
import { gsap } from "@/utils/gsap.ts";

const gradientOf = (glow: Element) => {
  const id = (glow as HTMLElement | SVGElement).dataset.gradient;
  return id ? document.getElementById(id) : null;
};

/** Brings a glow on: a beam reaches out from its face, the box's light
    rises from its floor. Starts at once, on a soft ease with no hard start
    or stop. */
export function lightUp(glow: SVGElement, delay = 0) {
  const fade = gradientOf(glow);
  const tween = { duration: 1, ease: "sine.out", overwrite: true, delay };
  if (fade) {
    /* A beam reaches out: its fade starts short, near the face, and runs
       out to its full length. */
    const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) =>
      Number(fade.dataset[name] ?? fade.getAttribute(name)),
    );
    Object.assign(fade.dataset, { x1, y1, x2, y2 });
    gsap.fromTo(
      fade,
      { attr: { x2: x1 + (x2 - x1) * 0.35, y2: y1 + (y2 - y1) * 0.35 } },
      { attr: { x2, y2 }, ...tween },
    );
    gsap.fromTo(glow, { opacity: 0 }, { opacity: 1, ...tween });
  } else {
    /* The box's light rises from its floor. GSAP sets an SVG element's
       origin itself, from its box. */
    gsap.fromTo(
      glow,
      { opacity: 0, scaleY: 0.3, transformOrigin: "50% 100%" },
      { opacity: 1, scaleY: 1, ...tween },
    );
  }
}

/** Switches a glow on as the gear's light comes on: up at once with one
    flicker, a beam reaching out to its full length meanwhile, a light that
    is a part of its own (`data-origin`) growing out from there. */
export function flickOn(glow: SVGElement, delay = 0) {
  const fade = gradientOf(glow);
  gsap.fromTo(
    glow,
    { opacity: 0 },
    { keyframes: { opacity: [0, 1, 0.3, 1] }, duration: 0.35, ease: "none", delay, overwrite: "auto" },
  );
  if (fade) {
    const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) =>
      Number(fade.dataset[name] ?? fade.getAttribute(name)),
    );
    Object.assign(fade.dataset, { x1, y1, x2, y2 });
    gsap.fromTo(
      fade,
      { attr: { x2: x1 + (x2 - x1) * 0.35, y2: y1 + (y2 - y1) * 0.35 } },
      { attr: { x2, y2 }, duration: 0.6, ease: "power2.out", delay },
    );
  } else if (glow.dataset.origin) {
    gsap.fromTo(
      glow,
      { scale: 0.4, transformOrigin: glow.dataset.origin },
      { scale: 1, duration: 0.6, ease: "power2.out", delay },
    );
  }
}

/** Fades a glow out, softly rather than cut. */
export function dimDown(glow: SVGElement) {
  gsap.to(glow, { opacity: 0, duration: 0.35, ease: "power1.out", overwrite: true });
}

/** Hides glows at once, ready to come on. */
export function hideGlows(glows: SVGElement[]) {
  gsap.killTweensOf(glows);
  gsap.set(glows, { opacity: 0 });
}

/** Puts glows back as drawn: shown, beams at their full length. */
export function resetGlows(glows: SVGElement[]) {
  gsap.killTweensOf(glows);
  gsap.set(glows, { clearProps: "opacity,transform" });
  glows.forEach((glow) => {
    const fade = gradientOf(glow);
    if (!fade?.dataset.x2) return;
    gsap.killTweensOf(fade);
    fade.setAttribute("x2", fade.dataset.x2);
    fade.setAttribute("y2", fade.dataset.y2 ?? "");
  });
}
