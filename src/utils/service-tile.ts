/**
 * The services' 120 × 120 illustration tiles, drawn inline so their green
 * light can come on: the service cards on the homepage and the service
 * modals' headers draw the same tile with the same glow.
 *
 * `tile()` runs at build time (in a component's frontmatter); the glow's
 * animation is in `service-glow.ts`, for the browser.
 */

/**
 * What glows, by the id of an element in the tile: `light` for a light
 * shape already drawn in the tile (the box's), or `beam` for a green face
 * (the screen, the lens) that sends out light the same way: the face's
 * outline swept `toward` the viewer ([x, y] in the tile's units) and filled
 * with a green that fades out along it, starting at `strength` (0–1, 0.55
 * by default) by the face.
 */
export type TileGlow = {
  light?: string;
  beam?: string;
  toward?: [number, number];
  strength?: number;
};

/** Each service's glow, by the modal id its card opens. */
export const TILE_GLOWS: Record<string, TileGlow> = {
  "service-website": { beam: "Face_5", toward: [14.4, 7.1] },
  "service-product": { light: "Glow" },
  "service-audit": { beam: "Face_3", toward: [10.6, -9.1], strength: 0.85 },
};

/* Points taken along each curve, so the outline follows its bend. */
const CURVE_STEPS = 4;

/* A face's outline, from its path (absolute M, L, H, V, C, Q and Z, as
   Figma writes them). Curves are sampled along their length. Any other
   command stops the build rather than drawing a broken light. */
function outline(d: string) {
  const points: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const n = (args.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    if (command === "M" || command === "L")
      for (let i = 0; i + 1 < n.length; i += 2) points.push([(x = n[i]), (y = n[i + 1])]);
    else if (command === "H") n.forEach((v) => points.push([(x = v), y]));
    else if (command === "V") n.forEach((v) => points.push([x, (y = v)]));
    else if (command === "C")
      for (let i = 0; i + 5 < n.length; i += 6) {
        const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
        for (let s = 1; s <= CURVE_STEPS; s++) {
          const t = s / CURVE_STEPS;
          const u = 1 - t;
          const [a, b, c, e] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          points.push([a * x + b * x1 + c * x2 + e * x3, a * y + b * y1 + c * y2 + e * y3]);
        }
        [x, y] = [x3, y3];
      }
    else if (command === "Q")
      for (let i = 0; i + 3 < n.length; i += 4) {
        const [x1, y1, x2, y2] = n.slice(i, i + 4);
        for (let s = 1; s <= CURVE_STEPS; s++) {
          const t = s / CURVE_STEPS;
          const u = 1 - t;
          points.push([u * u * x + 2 * u * t * x1 + t * t * x2, u * u * y + 2 * u * t * y1 + t * t * y2]);
        }
        [x, y] = [x2, y2];
      }
    else if (command.toUpperCase() !== "Z")
      throw new Error(`service-tile: a glowing part's path uses "${command}", which its light can't follow yet`);
  }
  return points;
}

/* The convex hull of points (monotone chain). */
function hull(points: [number, number][]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * A tile made ready to draw inline: its ids prefixed with `key`, so tiles
 * on one page don't share gradient and clip names, its `<svg>` given
 * `className`, and its glow marked `services-main_glow`, so a script can
 * bring it on. A beam is drawn as the box's light is: the face swept toward
 * the viewer, a flat shape filled with green that fades out from the face,
 * with the face itself cut out of it, so the light shows past its edges and
 * the face stays as drawn.
 */
export function tile(svg: string, key: string, glow: TileGlow = {}, className = "services-main_tile") {
  const id = (name: string) => `${key}-${name.replace(/\s+/g, "_")}`;
  let out = svg
    .replace(/\sid="([^"]+)"/g, (_, name: string) => ` id="${id(name)}"`)
    .replace(/url\(#([^)]+)\)/g, (_, name: string) => `url(#${id(name)})`)
    .replace(/<svg\b/, `<svg class="${className}" aria-hidden="true" focusable="false"`);
  if (glow.light) {
    out = out.replace(`id="${id(glow.light)}"`, `id="${id(glow.light)}" class="services-main_glow is-light"`);
  }
  if (glow.beam && glow.toward) {
    const made = beam(out, id(glow.beam), glow.toward, glow.strength ?? 0.55, `${key}-beam`);
    if (made) {
      const at = out.lastIndexOf("<defs>");
      const close = out.lastIndexOf("</g>", at);
      out = out.slice(0, close) + made.path + out.slice(close, at) + "<defs>" + made.gradient + out.slice(at + 6);
    }
  }
  return out;
}

/* A beam of light from the face with id `faceId` in `svg`: the face's
   outline swept `toward` the viewer, filled with green fading out from the
   face, the face itself cut out of it so it stays as drawn. */
function beam(
  svg: string,
  faceId: string,
  toward: [number, number],
  strength: number,
  fade: string,
  className = "services-main_glow is-beam",
) {
  const from = svg.indexOf(`id="${faceId}"`);
  const d = from >= 0 ? /\sd="([^"]+)"/.exec(svg.slice(from))?.[1] : undefined;
  if (!d) return null;
  const face = outline(d);
  const [dx, dy] = toward;
  const shape = hull([...face, ...face.map(([x, y]) => [x + dx, y + dy] as [number, number])]);
  /* The fade runs along the sweep, from the face's nearest point to the far
     end of the beam, as the box's runs from its floor up. */
  const length = Math.hypot(dx, dy);
  const [ux, uy] = [dx / length, dy / length];
  const along = face.map(([x, y]) => x * ux + y * uy);
  const [cx, cy] = face.reduce(([sx, sy], [x, y]) => [sx + x / face.length, sy + y / face.length], [0, 0]);
  const mid = cx * ux + cy * uy;
  const near = Math.min(...along) - mid;
  const far = Math.max(...along) - mid + length;
  const path = `M${shape.map(([x, y]) => `${round(x)} ${round(y)}`).join("L")}Z ${d}`;
  /* `data-gradient`, not `data-fade`: the page's scroll reveal fades
     anything with `data-fade` itself, which fought the glow. */
  return {
    path: `<path class="${className}" data-gradient="${fade}" fill-rule="evenodd" d="${path}" fill="url(#${fade})"/>`,
    gradient: `<linearGradient id="${fade}" gradientUnits="userSpaceOnUse" x1="${round(cx + near * ux)}" y1="${round(cy + near * uy)}" x2="${round(cx + far * ux)}" y2="${round(cy + far * uy)}">
<stop stop-color="#7BD52D" stop-opacity="${strength}"/><stop offset="1" stop-color="#7BD52D" stop-opacity="0"/>
</linearGradient>`,
  };
}

/** A light from a green part of a picture: the part's id, which way the
    light goes ([x, y] in the picture's units: out of a face toward the
    viewer, or up off a floor) and how strong it starts (0–1). */
export type PartGlow =
  /* `cover`: parts drawn again over the lights, for one that a light would
     otherwise spill onto (the cart handle's end cap). */
  | { id: string; toward: [number, number]; strength?: number; cover?: string[] }
  /** A part that is a light already (the rocket's flame): it comes on
      itself, growing out from `origin` (CSS transform-origin, of its box). */
  | { id: string; light: true; origin: string };

/* A drawn part (a single tag) of a picture, found by its id. */
const partTag = (svg: string, id: string) =>
  new RegExp(
    `<(path|ellipse|circle|rect|polygon)\\s[^>]*\\bid="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*/>`,
  ).exec(svg);

/** The named green parts of a picture with a white shine laid over each, as
    the service tiles' screen and lens have: brightest at the upper right,
    fading into the green. Each shine is a copy of the part's shape. */
export function shine(svg: string, parts: string[]) {
  if (parts.length === 0) return svg;
  let out = svg;
  for (const name of parts) {
    const part = partTag(out, name);
    if (!part) throw new Error(`shine: no part "${name}"`);
    const copy = part[0]
      .replace(/\sid="[^"]*"/, ` id="${name} shine"`)
      .replace(/\s(fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"/g, "")
      .replace(/\/>$/, ' fill="url(#Shine)"/>');
    out = out.replace(part[0], part[0] + copy);
  }
  return out.replace(
    /<svg\b[^>]*>/,
    (open) =>
      open +
      '<defs><radialGradient id="Shine" cx="0.68" cy="0.3" r="0.75"><stop stop-color="white" stop-opacity="0.85"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient></defs>',
  );
}

/**
 * A picture (SVG markup) made ready to draw inline, its ids prefixed with
 * `key` and its `<svg>` given `className`, with a light from each of its
 * green parts drawn in a group of their own after it (`.art-glows`, each
 * light `.art-glow`), so a script can draw the picture without them and
 * bring them on once it is in.
 */
export function glowingArt(svg: string, key: string, glows: PartGlow[], className: string) {
  const id = (name: string) => `${key}-${name.replace(/\s+/g, "_")}`;
  let out = svg
    .replace(/\sid="([^"]+)"/g, (_, name: string) => ` id="${id(name)}"`)
    .replace(/url\(#([^)]+)\)/g, (_, name: string) => `url(#${id(name)})`)
    .replace(/<svg\b/, `<svg class="${className}" aria-hidden="true" focusable="false"`);
  for (const glow of glows) {
    if ("light" in glow)
      out = out.replace(
        `id="${id(glow.id)}"`,
        `id="${id(glow.id)}" class="art-glow is-light" data-origin="${glow.origin}"`,
      );
  }
  const made = glows
    .map((glow, n) =>
      "light" in glow
        ? null
        : beam(out, id(glow.id), glow.toward, glow.strength ?? 0.6, `${key}-glow-${n}`, "art-glow"),
    )
    .filter((light) => light !== null);
  if (made.length === 0) return out;
  const group = `<g class="art-glows"><defs>${made.map((light) => light.gradient).join("")}</defs>${made.map((light) => light.path).join("")}</g>`;
  const covers = glows
    .flatMap((glow) => ("cover" in glow && glow.cover) || [])
    .map((name) => {
      const part = partTag(out, id(name));
      return part ? part[0].replace(/\sid="[^"]*"/, "") : "";
    })
    .join("");
  const end = out.lastIndexOf("</svg>");
  return out.slice(0, end) + group + covers + out.slice(end);
}
