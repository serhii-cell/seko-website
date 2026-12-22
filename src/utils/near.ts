/**
 * Work on elements put off so the page doesn't do all of it as it loads:
 * `prepare` runs once for each, one at a time, in the browser's idle moments
 * once the page and its fonts are in (much of it while the loader still
 * covers the page), so scrolling isn't held up by it either. What is about to
 * scroll into view, a screen away, goes first. Whatever is reached sooner (a
 * jump down the page, say) has to prepare itself: `prepare` should do nothing
 * the second time.
 */
const AHEAD = "100% 0px";

const idle = (work: () => void) => {
  if (typeof window.requestIdleCallback === "function") {
    const id = requestIdleCallback(work, { timeout: 1000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(work, 50);
  return () => clearTimeout(id);
};

const loaded = () =>
  new Promise<unknown>((resolve) =>
    document.readyState === "complete"
      ? resolve(0)
      : addEventListener("load", resolve, { once: true }),
  ).then(() => document.fonts.ready);

/* One line of work for the whole page, so two parts of it never share a
   moment. */
let near: (() => void)[] = [];
let rest: (() => void)[] = [];
let waiting: (() => void) | null = null;
function next() {
  waiting = null;
  (near.shift() ?? rest.shift())?.();
  queue();
}
function queue() {
  if (!waiting && near.length + rest.length > 0) waiting = idle(next);
}

/** `ahead` false: only once it is a screen away, for what costs something to
 *  keep (a scene, say), or may never be shown. */
export function whenNear<T extends Element>(
  elements: Iterable<T>,
  prepare: (element: T) => void,
  ahead = true,
): () => void {
  let stopped = false;
  const jobs = new Map<Element, () => void>();
  for (const element of elements) {
    let done = false;
    jobs.set(element, () => {
      if (done || stopped) return;
      done = true;
      watch.unobserve(element);
      prepare(element);
    });
  }
  const watch = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        watch.unobserve(target);
        near.push(jobs.get(target)!);
      }
      queue();
    },
    { rootMargin: AHEAD },
  );
  loaded().then(() => {
    if (stopped) return;
    jobs.forEach((_, element) => watch.observe(element));
    if (!ahead) return;
    rest.push(...jobs.values());
    queue();
  });
  return () => {
    stopped = true;
    watch.disconnect();
    const own = new Set(jobs.values());
    near = near.filter((job) => !own.has(job));
    rest = rest.filter((job) => !own.has(job));
  };
}
