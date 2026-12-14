/**
 * The pieces a page breaks into as it dissolves (src/utils/page-dissolve.ts),
 * drawn here, in a worker, on the graphics card: thousands of them at once,
 * and still moving smoothly while the main thread is busy with the page
 * change. It also draws the holes they leave, as paper over the page, in the
 * very same frame as the pieces.
 */

/** What the worker is told. */
export type Told =
  | { kind: "stage"; canvas: OffscreenCanvas; glyphs: ImageBitmap; count: number; tile: number }
  | {
      kind: "plan";
      id: number;
      columns: number;
      rows: number;
      /** How long the whole page takes to go, and one cell, in ms; and the
          ease a cell goes on, a table of it. */
      gone: number;
      fade: number;
      ease: Float32Array;
      /** The screen. */
      width: number;
      height: number;
      dpr: number;
      cell: { w: number; h: number };
      /** When each cell starts to go, in ms. */
      times: Float32Array;
      /** Each cell's x, y, drift x, drift y, shade, character, whether it
          leaves one, and when it goes, in ms from the start. */
      cells: Float32Array;
      /** Where a screen of one colour goes (the loader's), showing the page
          behind it, rather than a page into paper: that colour. The canvas
          is it from the moment it is set out. */
      screen: number[] | null;
    }
  /** The images on screen, and which cells they cover. */
  | { kind: "images"; shot: ImageBitmap | null; covered: Uint8Array }
  | {
      kind: "play";
      id: number;
      /** How long a piece is in the air, and the whole of it, in ms. */
      life: number;
      length: number;
      deep: number[];
      green: number[];
      /** The colour the page goes into. */
      paper: number[];
      /** The colour a cell burns in as it goes, if any. */
      ember: number[] | null;
    }
  /** What is behind is paper too from here on: the canvas's goes. */
  | { kind: "uncover"; id: number };
/** What it answers: the screen is all there; the page is all under paper, or
    the screen all gone; the holes have gone; the last piece has. */
export type Answered = { kind: "ready" | "covered" | "uncovered" | "over"; id: number };

/* Each piece is a point: it sets off from its cell as the cell goes, on
   Osmo's ease, joined a little way in, drifting left and a little down. */
const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPlace; // x, y, drift x, drift y
layout(location = 1) in vec4 aCell; // shade, character, leaves one, goes at
layout(location = 2) in float aPiece;
uniform vec2 uScreen;
uniform float uNow, uLife, uTile, uDpr, uCount;
out float vA, vE;
flat out vec2 vFrom;
flat out float vShade, vChar, vGlyph, vPiece;

float osmo(float x) {
  float low = 0.0, high = 1.0;
  for (int i = 0; i < 12; i++) {
    float s = (low + high) * 0.5, r = 1.0 - s;
    if (3.0 * r * r * s * 0.625 + s * s * s < x) low = s; else high = s;
  }
  float s = (low + high) * 0.5, r = 1.0 - s;
  return 3.0 * r * r * s * 0.05 + 3.0 * r * s * s + s * s * s;
}

void main() {
  float shade = aCell.x;
  float a = (uNow - aCell.w) / (uLife * (0.8 + 0.4 * shade));
  gl_PointSize = uTile * uDpr;
  if (a < 0.0 || a >= 1.0 || (aPiece < 0.5 && aCell.z < 0.5)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float first = osmo(0.12);
  float e = (osmo(0.12 + 0.88 * a) - first) / (1.0 - first);
  vec2 at = aPlace.xy + aPlace.zw * e;
  at.x += sin(a * 5.0 + shade * 6.283) * 4.0 * e;
  gl_Position = vec4(at.x / uScreen.x * 2.0 - 1.0, 1.0 - at.y / uScreen.y * 2.0, 0.0, 1.0);
  vA = a;
  vE = e;
  vFrom = aPlace.xy;
  vShade = shade;
  vChar = mod(aCell.y + floor(a * 4.0), uCount);
  vGlyph = aCell.z;
  vPiece = aPiece;
}`;

/* A cell of an image is a piece of it, fading into its character; any other
   is a character alone, going from dark to green. */
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uShot, uGlyphs;
uniform vec2 uScreen, uCell;
uniform vec3 uDeep, uGreen;
uniform float uTile, uCount;
in float vA, vE;
flat in vec2 vFrom;
flat in float vShade, vChar, vGlyph, vPiece;
out vec4 colour;
const float PIECE = 0.6;

void main() {
  vec4 c = vec4(0.0);
  if (vPiece > 0.5 && vA < PIECE) {
    vec2 off = (gl_PointCoord - 0.5) * uTile / (1.0 - 0.3 * vE);
    vec2 reach = abs(off) / (uCell * 0.5);
    if (max(reach.x, reach.y) < 1.0) {
      float fade = 1.0 - vA / PIECE;
      c = texture(uShot, (vFrom + off) / uScreen) * fade * fade * (3.0 - 2.0 * fade);
      /* In as its cell goes, not all at once. */
      c *= smoothstep(0.0, 0.12, vA);
    }
  }
  if (vGlyph > 0.5) {
    float ink = texture(uGlyphs, vec2((vChar + gl_PointCoord.x) / uCount, gl_PointCoord.y)).a;
    ink *= (1.0 - vA) * (0.55 + 0.45 * vShade);
    ink *= smoothstep(0.0, vPiece > 0.5 ? PIECE * 0.6 : 0.15, vA);
    c = vec4(mix(uDeep, uGreen, min(1.0, vA / 0.8)) * ink, ink) + c * (1.0 - ink);
  }
  if (c.a < 0.004) discard;
  colour = c;
}`;

/* The holes: paper in the cells that have gone; or a screen, in the ones that
   haven't. */
const COVER_VERTEX = `#version 300 es
void main() {
  vec2 at = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(at, 0.0, 1.0);
}`;
const COVER_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uGone;
uniform vec2 uCellSize;
uniform float uHeight;
uniform vec3 uPaper, uEmber;
uniform float uScreens, uBurns;
out vec4 colour;
void main() {
  vec2 at = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y) / uCellSize;
  float gone = texelFetch(uGone, ivec2(at), 0).r;
  float burning = uBurns * 4.0 * gone * (1.0 - gone);
  if (uScreens < 0.5) {
    /* Up to halfway the fire comes over the page, then goes into paper. */
    float over = max(gone, burning);
    colour = vec4(mix(uPaper, uEmber, gone < 0.5 ? uBurns : burning), 1.0) * over;
    return;
  }
  colour = vec4(mix(uPaper, uEmber, burning), 1.0) * (1.0 - gone);
}`;

const scope = self as unknown as {
  postMessage(message: Answered): void;
  onmessage: ((event: MessageEvent<Told>) => void) | null;
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(frame: number): void;
};

let canvas: OffscreenCanvas | null = null;
let gl: WebGL2RenderingContext | null = null;
/* The two programs, and where their settings are. */
type Program = { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
let flying: Program | null = null;
let holes: Program | null = null;
let places: WebGLBuffer | null = null;
let pieces: WebGLBuffer | null = null;
let shot: WebGLTexture | null = null;
/* How far each cell has gone, 0 to 255, as last drawn. */
let gone = new Uint8Array();
let goneMap: WebGLTexture | null = null;
let going: Extract<Told, { kind: "plan" }> | null = null;
/* The paper has gone. */
let bared = false;
let amount = 0;
let tile = 0;
let playing = 0;
let began = 0;
let frame = 0;

function texture(unit: number, picture: TexImageSource | null) {
  if (!gl) return null;
  const made = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, made);
  if (picture) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  else
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return made;
}

function link(context: WebGL2RenderingContext, vertex: string, fragment: string): Program | null {
  const program = context.createProgram();
  for (const [type, source] of [
    [context.VERTEX_SHADER, vertex],
    [context.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = context.createShader(type);
    if (!shader) return null;
    context.shaderSource(shader, source);
    context.compileShader(shader);
    context.attachShader(program, shader);
  }
  context.linkProgram(program);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) return null;
  const found = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!found.has(name)) found.set(name, context.getUniformLocation(program, name));
    return found.get(name) ?? null;
  };
  return { program, at };
}

function stage(told: Extract<Told, { kind: "stage" }>) {
  canvas = told.canvas;
  tile = told.tile;
  const context = canvas.getContext("webgl2", { antialias: false, depth: false });
  if (!context) return;
  const pieced = link(context, VERTEX, FRAGMENT);
  const holed = link(context, COVER_VERTEX, COVER_FRAGMENT);
  if (!pieced || !holed) return;
  gl = context;
  flying = pieced;
  holes = holed;
  context.enable(context.BLEND);
  context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
  places = context.createBuffer();
  context.bindBuffer(context.ARRAY_BUFFER, places);
  for (const [index, offset] of [
    [0, 0],
    [1, 16],
  ]) {
    context.enableVertexAttribArray(index);
    context.vertexAttribPointer(index, 4, context.FLOAT, false, 32, offset);
  }
  pieces = context.createBuffer();
  context.bindBuffer(context.ARRAY_BUFFER, pieces);
  context.enableVertexAttribArray(2);
  context.vertexAttribPointer(2, 1, context.UNSIGNED_BYTE, false, 1, 0);
  texture(1, told.glyphs);
  context.useProgram(pieced.program);
  context.uniform1i(pieced.at("uGlyphs"), 1);
  context.uniform1i(pieced.at("uShot"), 0);
  context.uniform1f(pieced.at("uCount"), told.count);
  context.uniform1f(pieced.at("uTile"), tile);
  context.useProgram(holed.program);
  context.uniform1i(holed.at("uGone"), 2);
}

const unit = (colour: number[]) => colour.map((value) => value / 255) as [number, number, number];

/* Works out how far each cell has gone, `now` ms in. */
function goneAt(now: number) {
  if (!going) return;
  const { times, fade, ease } = going;
  const last = ease.length - 1;
  for (let i = 0; i < times.length; i++) {
    const share = (now - times[i]) / fade;
    gone[i] = share <= 0 ? 0 : share >= 1 ? 255 : ease[Math.round(share * last)] * 255;
  }
}

/* The next dissolve, set out ahead. */
function plan(told: Extract<Told, { kind: "plan" }>) {
  stop();
  const { columns, rows, times } = told;
  going = told;
  gone = new Uint8Array(times.length);
  if (gl && canvas && flying && holes) {
    amount = times.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, places);
    gl.bufferData(gl.ARRAY_BUFFER, told.cells, gl.STATIC_DRAW);
    canvas.width = Math.round(told.width * told.dpr);
    canvas.height = Math.round(told.height * told.dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    goneMap ??= gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, goneMap);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, columns, rows, 0, gl.RED, gl.UNSIGNED_BYTE, gone);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.useProgram(holes.program);
    gl.uniform2f(holes.at("uCellSize"), told.cell.w * told.dpr, told.cell.h * told.dpr);
    gl.uniform1f(holes.at("uHeight"), canvas.height);
    gl.useProgram(flying.program);
    gl.uniform2f(flying.at("uScreen"), told.width, told.height);
    gl.uniform2f(flying.at("uCell"), told.cell.w, told.cell.h);
    gl.uniform1f(flying.at("uDpr"), told.dpr);
    images({ kind: "images", shot: null, covered: new Uint8Array(amount) });
    bared = false;
    gl.useProgram(holes.program);
    gl.uniform1f(holes.at("uScreens"), told.screen ? 1 : 0);
    gl.uniform1f(holes.at("uBurns"), 0);
    if (told.screen) gl.uniform3f(holes.at("uPaper"), ...unit(told.screen));
    /* Once, with nothing to see (or nothing but the screen): the first frame
       that counts then isn't held up by the graphics card getting ready. */
    paint(-1, 1);
    if (told.screen) scope.postMessage({ kind: "ready", id: told.id });
    else gl.clear(gl.COLOR_BUFFER_BIT);
  }
}

function images(told: Extract<Told, { kind: "images" }>) {
  if (!gl) return;
  if (shot) gl.deleteTexture(shot);
  shot = texture(0, told.shot);
  told.shot?.close();
  gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
  gl.bufferData(gl.ARRAY_BUFFER, told.covered, gl.STATIC_DRAW);
}

/* One frame, `now` ms in. */
function paint(now: number, life: number) {
  if (!gl || !flying || !holes || !going) return;
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (!bared) {
    goneAt(now);
    gl.activeTexture(gl.TEXTURE2);
    const { columns, rows } = going;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, columns, rows, gl.RED, gl.UNSIGNED_BYTE, gone);
    gl.useProgram(holes.program);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.useProgram(flying.program);
  gl.uniform1f(flying.at("uNow"), now);
  gl.uniform1f(flying.at("uLife"), life);
  gl.drawArrays(gl.POINTS, 0, amount);
}

function stop() {
  scope.cancelAnimationFrame(frame);
  if (!playing) return;
  const id = playing;
  playing = 0;
  gl?.clear(gl.COLOR_BUFFER_BIT);
  scope.postMessage({ kind: "over", id });
}

function play(told: Extract<Told, { kind: "play" }>) {
  stop();
  if (!gl || !flying || !holes) {
    scope.postMessage({ kind: "over", id: told.id });
    return;
  }
  playing = told.id;
  bared = false;
  gl.useProgram(flying.program);
  gl.uniform3f(flying.at("uDeep"), ...unit(told.deep));
  gl.uniform3f(flying.at("uGreen"), ...unit(told.green));
  gl.useProgram(holes.program);
  if (!going?.screen) gl.uniform3f(holes.at("uPaper"), ...unit(told.paper));
  gl.uniform1f(holes.at("uBurns"), told.ember ? 1 : 0);
  if (told.ember) gl.uniform3f(holes.at("uEmber"), ...unit(told.ember));
  /* Its clock starts with its first frame, so it never sets out part of the
     way in. */
  began = 0;
  let covered = false;
  let bare = false;
  const draw = () => {
    const now = performance.now();
    began ||= now;
    const time = now - began;
    /* Never before its paper has been asked off: the page may be late. */
    if (time > told.length && (bared || time > told.length + 10000)) return stop();
    paint(time, told.life);
    if (!covered && going && time >= going.gone) {
      covered = true;
      /* A screen that has gone leaves nothing to take off. */
      if (going.screen) bared = true;
      scope.postMessage({ kind: "covered", id: told.id });
    }
    if (bared && !bare) {
      bare = true;
      scope.postMessage({ kind: "uncovered", id: told.id });
    }
    frame = scope.requestAnimationFrame(draw);
  };
  frame = scope.requestAnimationFrame(draw);
}

scope.onmessage = ({ data }) => {
  if (data.kind === "stage") stage(data);
  else if (data.kind === "plan") plan(data);
  else if (data.kind === "images") images(data);
  else if (data.kind === "play") play(data);
  else if (data.id === playing) bared = true;
};
