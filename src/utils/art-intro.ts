/**
 * A picture coming together out of glyphs, as the homepage's problem
 * drawings do (glyph-sky.ts), then its green parts' lights switching on as
 * the gear's does: the service modals' card pictures, drawn by
 * `glowingArt()` in service-tile.ts.
 */
import { gsap } from "@/utils/gsap.ts";
import { assemble, dissolve, skyOver, traced, type Sky } from "@/utils/glyph-sky.ts";
import { flickOn, hideGlows, resetGlows } from "@/utils/service-glow.ts";
import type { Intro } from "@/utils/sheet-reveal.ts";

/** The glyphs' fly-in, as the scooter's (before PACE). */
const ART = { spread: 0.35, flight: 0.8 };

/* Each picture's glyphs, read off it once and kept. */
const traces = new WeakMap<SVGSVGElement, Promise<string>>();

const parts = (svg: SVGSVGElement) => {
  const box = (svg.getAttribute("viewBox") ?? "0 0 100 100").trim().split(/[\s,]+/).map(Number);
  const [width, height] = [box[2], box[3]];
  const group = svg.querySelector(".art-glows");
  const drawn = [...svg.children].filter((child) => child !== group);
  return {
    width,
    height,
    lights: [...svg.querySelectorAll<SVGElement>(".art-glow")],
    solid: drawn.filter((child) => child.tagName.toLowerCase() !== "defs") as SVGElement[],
    markup: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">${drawn
      .map((child) => child.outerHTML)
      .join("")}</svg>`,
  };
};

/** Reads a picture's glyphs ahead of time, so its intro starts at once. */
export function prepareArt(svg: SVGSVGElement) {
  if (!traces.has(svg)) {
    const { markup, width, height } = parts(svg);
    traces.set(svg, traced(markup, width, height));
  }
  return traces.get(svg)!;
}

/** The picture `svg` in `holder`, hidden now and coming in when played. */
export function artIntro(svg: SVGSVGElement, holder: HTMLElement): Intro {
  const { width, height, lights, solid } = parts(svg);
  const glyphs = prepareArt(svg);
  gsap.set(solid, { opacity: 0 });
  hideGlows(lights);

  let sky: Sky | null = null;
  let timeline: gsap.core.Timeline | null = null;
  let done = false;
  const clear = () => {
    sky?.remove();
    sky = null;
  };
  /* Should the reading fail, the picture simply shows. */
  const show = () => {
    gsap.set(solid, { clearProps: "opacity" });
    resetGlows(lights);
  };

  return {
    element: holder,
    play(delay) {
      glyphs
        .then((markup) => {
          if (done) return;
          sky = skyOver(holder, "service-modal_glyphs");
          const cloud = sky.add(markup, svg);
          const tl = gsap.timeline({ delay });
          const landed = assemble(cloud, {
            box: { left: 0, top: 0, right: width, bottom: height },
            ...ART,
          });
          sky.play(tl, dissolve([cloud], { until: landed + 0.15, at: landed + 0.05, spread: 0.3, duration: 0.08 }));
          tl.to(solid, { opacity: 1, duration: 0.3, ease: "power1.out" }, landed + 0.05)
            /* Once it is in, its lights come on, as the gear's does. */
            .call(() => lights.forEach((light) => flickOn(light)), [], landed + 0.4)
            .call(clear, [], landed + 0.5);
          timeline = tl;
        })
        .catch(() => {
          if (!done) show();
        });
    },
    undo() {
      done = true;
      timeline?.kill();
      clear();
      gsap.killTweensOf(solid);
      show();
    },
  };
}
