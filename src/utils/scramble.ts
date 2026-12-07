import { gsap } from "@/utils/gsap.ts";

/** The glyphs a scrambling word flickers through. */
export const NOISE = "ABCDEFGHJKLMNOPRSTUXZ0123456789#%&*+=/<>";

/**
 * `word` typing into `element`, or out of it (`away`), left to right over
 * random glyphs that change about 20 times a second, so it resolves calmly.
 * Spaces stay spaces. The loader's words and the hero's figures use it.
 */
export function scramble(
  element: HTMLElement,
  word: string,
  duration: number,
  away = false,
) {
  const state = { p: away ? 1 : 0 };
  let noise: string[] = [];
  let last = -1;
  const render = () => {
    const now = performance.now();
    if (now - last > 50) {
      noise = [...word].map(
        () => NOISE[Math.floor(Math.random() * NOISE.length)],
      );
      last = now;
    }
    if (state.p >= 1) element.textContent = word;
    else if (state.p <= 0) element.textContent = "";
    else {
      const settled = Math.floor(state.p * (word.length + 4)) - 4;
      const shown = Math.ceil(state.p * (word.length + 4));
      let out = "";
      for (let i = 0; i < word.length; i++) {
        if (word[i] === " " || i < settled) out += word[i];
        else if (i >= shown) out += " ";
        else out += noise[i];
      }
      element.textContent = out;
    }
  };
  return gsap.to(state, {
    p: away ? 0 : 1,
    duration,
    ease: "sine.inOut",
    onStart: render,
    onUpdate: render,
  });
}
