/**
 * GSAP and the plugins this site uses, registered once. Components import them
 * from here rather than from `gsap`, so registration, shared defaults and named
 * eases live in one place — see MOTION.md.
 *
 * Everything imported here ships to every page that animates, so a plugin is
 * added when a component first needs it, not ahead of time.
 */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { CustomEase } from "gsap/CustomEase";

gsap.registerPlugin(ScrollTrigger, SplitText, ScrambleTextPlugin, CustomEase);
gsap.defaults({ duration: 0.8, ease: "power3.out" });

/* Osmo's ease: a slow start, a quick middle and a long, soft landing. Lines
   that draw in and tags that rise use it by name. */
CustomEase.create("osmo", "0.625, 0.05, 0, 1");

/* The same, joined part of the way in, past its slow start: it answers at
   once, and keeps the quick middle and the long landing. Page changes run on
   these, where a click shouldn't seem to do nothing: each piece of the page
   that goes fades on the first, still a soft start; the next page's first
   screen, under way sooner, comes in on the second. */
const osmo = gsap.parseEase("osmo");
const joined = (from: number) => {
  const start = osmo(from);
  return (t: number) => (osmo(from + (1 - from) * t) - start) / (1 - start);
};
gsap.registerEase("osmo-soft", joined(0.1));
gsap.registerEase("osmo-rise", joined(0.32));

/* Text split into lines is split again each time a font comes in, all of it
   on the page at once. A page change that brings in styles makes some
   browsers read the same fonts in again, which changes nothing: SplitText
   doesn't hear of those, or the page stops for a moment as it comes in.
   (Set up here, ahead of every split, so it is heard first.) */
if (typeof document !== "undefined" && document.fonts) {
  const key = (face: FontFace) => `${face.family} ${face.weight} ${face.style}`;
  const had = new Set<string>();
  document.fonts.forEach((face) => face.status === "loaded" && had.add(key(face)));
  document.fonts.addEventListener("loadingdone", (event) => {
    const fresh = event.fontfaces.filter((face) => !had.has(key(face)));
    if (fresh.length === 0) event.stopImmediatePropagation();
    fresh.forEach((face) => had.add(key(face)));
  });
}

export { gsap, ScrollTrigger, SplitText };
