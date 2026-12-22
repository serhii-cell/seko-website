/**
 * Drawings coming together out of glyphs, the Services cards' dissolve in
 * reverse: the glyphs fly in from anywhere in a box, grey as they land,
 * flicker, and dissolve as the drawing itself fades in underneath. Used by
 * the homepage's problem drawings and the service modals' card pictures.
 *
 * `traced()` reads a drawing's glyphs off its own markup; `skyOver()` lays
 * a canvas over the drawing and draws the clouds of glyphs on it as a
 * timeline plays; `assemble()` and `dissolve()` time a cloud's fly-in and
 * its going.
 */
import { gsap } from "@/utils/gsap.ts";
import { ACCENT, RAMP } from "@/utils/dial-scene.ts";
import { whenNear } from "@/utils/near.ts";

export type Box = { left: number; top: number; right: number; bottom: number };

/* The intros' glyphs are drawn on a canvas laid over the drawing, not as
   SVG text: a thousand or more <text> elements, each with its own tweens,
   made the page stutter as it loaded and as they flew. A cloud is one
   part's glyphs, read off the markup the scenes write; it sits in the
   drawing where an empty group (its anchor) is put, so it moves with
   whatever it is part of. */
const SVG_NS = "http://www.w3.org/2000/svg";
/* Steps from the accent to the glyphs' grey as they land. */
const INKS = 12;

export type Cloud = {
  anchor: SVGGElement;
  ink: string;
  size: number;
  count: number;
  x: Float32Array;
  y: Float32Array;
  /* Where on the ramp each glyph is, and where it has flickered to. */
  shade: Uint8Array;
  now: Uint8Array;
  /* The fly-in: where each starts from (relative to its cell), when it
     sets off and how long it takes. */
  fromX: Float32Array;
  fromY: Float32Array;
  delay: Float32Array;
  at: number;
  flight: number;
  /* The flicker, until then; the fade out, each glyph at its own moment. */
  flickerUntil: number;
  fadeAt: number;
  fadeFor: number;
  fadeDelay: Float32Array;
};

const flyEase = gsap.parseEase("power2.inOut");
const showEase = gsap.parseEase("power1.out");
const greyEase = gsap.parseEase("power1.in");

function mix(from: string, to: string, share: number) {
  const channel = (hex: string, i: number) =>
    parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2]
    .map((i) =>
      Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * share),
    )
    .join(",")})`;
}

export function skyOver(visual: Element, className = "problems-main_glyphs") {
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  const svg = visual.querySelector("svg");
  if (svg) svg.after(canvas);
  else visual.appendChild(canvas);
  const context = canvas.getContext("2d");
  const clouds: Cloud[] = [];
  /* Every glyph in every ink step drawn once, at the size it shows at,
     then copied for each glyph in each frame. */
  const sheets = new Map<
    string,
    { sheet: HTMLCanvasElement; cell: number }
  >();
  const sheetFor = (ink: string, size: number, scale: number) => {
    const key = `${ink} ${size} ${scale.toFixed(2)}`;
    let found = sheets.get(key);
    if (found) return found;
    const px = size * scale;
    const cell = Math.ceil(px * 1.5);
    const sheet = document.createElement("canvas");
    sheet.width = cell * RAMP.length;
    sheet.height = cell * INKS;
    const pen = sheet.getContext("2d");
    if (pen) {
      pen.font = `${px}px ui-monospace, monospace`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      for (let row = 0; row < INKS; row++) {
        pen.fillStyle = mix(ACCENT, ink, row / (INKS - 1));
        for (let column = 1; column < RAMP.length; column++) {
          pen.fillText(
            RAMP[column],
            column * cell + cell / 2,
            row * cell + cell / 2,
          );
        }
      }
    }
    found = { sheet, cell };
    sheets.set(key, found);
    return found;
  };

  function add(markup: string, parent: Element): Cloud {
    const head = markup.match(/<g[^>]*>/)?.[0] ?? "";
    const found = [
      ...markup.matchAll(
        /<text x="([-\d.]+)" y="([-\d.]+)"[^>]*>([^<])<\/text>/g,
      ),
    ];
    const count = found.length;
    const anchor = document.createElementNS(SVG_NS, "g");
    parent.appendChild(anchor);
    const cloud: Cloud = {
      anchor,
      ink: head.match(/fill="(#[0-9a-fA-F]{6})"/)?.[1] ?? "#9E9E9E",
      size: Number(head.match(/font-size="([\d.]+)"/)?.[1] ?? 10),
      count,
      x: new Float32Array(count),
      y: new Float32Array(count),
      shade: new Uint8Array(count),
      now: new Uint8Array(count),
      fromX: new Float32Array(count),
      fromY: new Float32Array(count),
      delay: new Float32Array(count),
      at: 0,
      flight: 1,
      flickerUntil: -1,
      fadeAt: Infinity,
      fadeFor: 0.1,
      fadeDelay: new Float32Array(count),
    };
    found.forEach(([, x, y, glyph], i) => {
      cloud.x[i] = Number(x);
      cloud.y[i] = Number(y);
      cloud.shade[i] = cloud.now[i] = Math.max(1, RAMP.indexOf(glyph));
    });
    clouds.push(cloud);
    return cloud;
  }

  function clear() {
    context?.clearRect(0, 0, canvas.width, canvas.height);
  }

  function draw(t: number) {
    if (!context) return;
    const box = canvas.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(box.width * ratio);
    const height = Math.round(box.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    } else clear();
    for (const cloud of clouds) {
      const place = cloud.anchor.getScreenCTM();
      if (!place) continue;
      const scale = place.a * ratio;
      const left = (place.e - box.left) * ratio;
      const top = (place.f - box.top) * ratio;
      const { sheet, cell } = sheetFor(cloud.ink, cloud.size, scale);
      const half = cell / 2;
      /* Glyphs flicker to their neighbours on the ramp, so the shape
         they make holds while they do. */
      if (t <= cloud.flickerUntil) {
        for (let n = Math.ceil(cloud.count / 20); n > 0; n--) {
          const i = Math.floor(Math.random() * cloud.count);
          cloud.now[i] = Math.min(
            RAMP.length - 1,
            Math.max(1, cloud.shade[i] + Math.round(Math.random() * 2 - 1)),
          );
        }
      }
      for (let i = 0; i < cloud.count; i++) {
        const since = t - cloud.at - cloud.delay[i];
        if (since <= 0) continue;
        let alpha = showEase(Math.min(1, since / (cloud.flight * 0.4)));
        const gone = t - cloud.fadeAt - cloud.fadeDelay[i];
        if (gone > 0) alpha *= Math.max(0, 1 - gone / cloud.fadeFor);
        if (alpha <= 0.004) continue;
        const left_ = 1 - flyEase(Math.min(1, since / cloud.flight));
        const grey = greyEase(
          Math.min(
            1,
            Math.max(0, (since - cloud.flight * 0.3) / (cloud.flight * 0.7)),
          ),
        );
        context.globalAlpha = alpha;
        context.drawImage(
          sheet,
          cloud.now[i] * cell,
          Math.round(grey * (INKS - 1)) * cell,
          cell,
          cell,
          left + (cloud.x[i] + cloud.fromX[i] * left_) * scale - half,
          top + (cloud.y[i] + cloud.fromY[i] * left_) * scale - half,
          cell,
          cell,
        );
      }
    }
    context.globalAlpha = 1;
  }

  /* The glyph sheets made ahead, so the first frame doesn't wait for them. */
  function warm() {
    const box = canvas.getBoundingClientRect();
    if (box.width === 0) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    for (const cloud of clouds) {
      const place = cloud.anchor.getScreenCTM();
      if (place) sheetFor(cloud.ink, cloud.size, place.a * ratio);
    }
  }
  const stopNear = whenNear([visual], warm);

  /* A device that takes long over a frame draws every other one, so there is
     time left for the scroll. */
  const HEAVY = 6;
  let cost = 0;
  let skipped = false;
  const drawInTime = (t: number, last: boolean) => {
    if (cost > HEAVY && !skipped && !last) {
      skipped = true;
      return;
    }
    skipped = false;
    const since = performance.now();
    draw(t);
    cost = performance.now() - since;
  };

  return {
    add,
    /* Draws the clouds as `timeline` plays, from its start until `until`,
       and clears them after. */
    play(timeline: gsap.core.Timeline, until: number) {
      const clock = { t: 0 };
      timeline.to(
        clock,
        {
          t: until,
          duration: until,
          ease: "none",
          onUpdate: () => drawInTime(clock.t, clock.t >= until),
          onComplete: clear,
        },
        0,
      );
    },
    remove() {
      stopNear();
      clouds.forEach((cloud) => cloud.anchor.remove());
      clouds.length = 0;
      sheets.clear();
      canvas.remove();
    },
  };
}

export type Sky = ReturnType<typeof skyOver>;

/* Glyphs coming together out of the digital world, the Services cards'
   dissolve in reverse: each appears in the accent somewhere in `box` and
   flies to its cell, setting off at its own moment within `spread`
   seconds and taking `flight`, greying as it lands. `shift` and `shiftX`
   are where the cloud sits meanwhile, down and across the screen from its
   own place. Returns when the last has landed.
   Every drawing's glyphs gather `PACE` times faster than its `spread` and
   `flight` say (made 40% faster on 2026-12-09, so something recognisable
   shows sooner); what follows is timed from the landing and keeps its
   own speed. */
const PACE = 1.4;
export function assemble(
  cloud: Cloud,
  {
    box,
    spread,
    flight,
    shift = 0,
    shiftX = 0,
    at = 0,
  }: {
    box: Box;
    spread: number;
    flight: number;
    shift?: number;
    shiftX?: number;
    at?: number;
  },
) {
  spread /= PACE;
  flight /= PACE;
  for (let i = 0; i < cloud.count; i++) {
    cloud.fromX[i] =
      gsap.utils.random(box.left, box.right) - cloud.x[i] - shiftX;
    cloud.fromY[i] =
      gsap.utils.random(box.top, box.bottom) - cloud.y[i] - shift;
    cloud.delay[i] = Math.random() * spread;
  }
  cloud.at = at;
  cloud.flight = flight;
  return at + spread + flight;
}

/* The glyphs flicker until `until`, then go, each at its own moment
   within `spread` seconds from `at`, taking `duration`. Returns when the
   last has gone. */
export function dissolve(
  clouds: Cloud[],
  {
    until,
    at,
    spread,
    duration,
  }: { until: number; at: number; spread: number; duration: number },
) {
  for (const cloud of clouds) {
    cloud.flickerUntil = until;
    cloud.fadeAt = at;
    cloud.fadeFor = duration;
    for (let i = 0; i < cloud.count; i++)
      cloud.fadeDelay[i] = Math.random() * spread;
  }
  return at + spread + duration;
}


const CELL = { w: 7, h: 10 };

/* Parts in glyphs, read off the drawing itself: the parts are drawn alone
   to a canvas and sampled cell by cell, lighter where they are white,
   darker on their grey sides and edges. */
export async function traced(markup: string, width: number, height: number) {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no canvas");
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const at = (x: number, y: number) => {
    const i = (Math.round(y) * width + Math.round(x)) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const samples = [
    [0, 0],
    [-2, -3],
    [2, -3],
    [-2, 3],
    [2, 3],
  ];
  const glyphs: string[] = [];
  for (let y = CELL.h / 2; y < height; y += CELL.h) {
    for (let x = CELL.w / 2; x < width; x += CELL.w) {
      let alpha = 0;
      let light = 0;
      for (const [dx, dy] of samples) {
        const [r, g, b, a] = at(
          Math.min(width - 1, Math.max(0, x + dx)),
          Math.min(height - 1, Math.max(0, y + dy)),
        );
        alpha += a / 255 / samples.length;
        light += ((r + g + b) / 3 / samples.length) * (a / 255);
      }
      if (alpha < 0.4) continue;
      const shade = light / alpha;
      const value = shade >= 250 ? 0.3 : shade >= 236 ? 0.55 : 0.8;
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const index = Math.max(
        1,
        Math.min(
          RAMP.length - 1,
          Math.round(value * (RAMP.length - 1) + grain * 1.2),
        ),
      );
      glyphs.push(
        `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" opacity="0">${RAMP[index]}</text>`,
      );
    }
  }
  return `<g class="gear-glyphs" fill="#9E9E9E" font-family="ui-monospace, monospace" font-size="10" text-anchor="middle" dominant-baseline="central">${glyphs.join("")}</g>`;
}


/* Work that can wait for a quiet moment, so it doesn't hold up the
   page as it loads. */
export const whenIdle = (work: () => void) => {
  if (typeof window.requestIdleCallback === "function")
    window.requestIdleCallback(work, { timeout: 1500 });
  else setTimeout(work, 200);
};
