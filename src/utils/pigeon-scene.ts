/**
 * A low-poly carrier pigeon in ASCII, for the Book a Call pop-up: it hangs in
 * the air in one spot, beating its wings, a letter in its beak, facing left
 * toward the calendar.
 *
 * The bird is a real low-poly mesh, a few hundred flat triangles authored
 * here, drawn by `meshGlyphs` (ascii-solid.ts): the hero cube's camera,
 * lights, glyph ramp and green liquid (`paintAt`, the `--ascii-paint`
 * colours), but each triangle a flat facet of its own shade (a little
 * jittered, so neighbouring facets read apart), and a one-cell dark gap
 * where one part passes in front of another. The letter keeps a colour of
 * its own, an even white, its fold a grey V; the eye is a plain black dot.
 *
 * - Body, neck, head and beak: one loft of rings along a curved spine, each
 *   ring turned half a step from the last, so the facets are triangles. The
 *   body hangs nose-up, as a hovering bird's does; the head is held level.
 * - Wings: a top and a bottom skin over a broad arm and inner hand, then
 *   one soft, rounded tip (no separate feathers, kept simple). The hand follows
 *   the arm a beat late and folds back on the upstroke; on the downstroke
 *   the leading edge pitches down and the wing twists, so its top stays
 *   toward us at the bottom of the stroke.
 * - Tail: three stacked, cambered plates, a short broad wedge with a blunt
 *   end.
 * - The body bobs with each beat; the head is held steadier, as a bird's is.
 *
 * `pigeonScene(canvas, view?, right?)` returns `play`, `pause` and `stop`.
 * While `right` (a media query) matches, the bird faces right instead: the
 * same drawing, its glyphs placed from the other edge. With
 * reduced motion it draws one still frame, wings raised. The bird is sized
 * and centred to fill the canvas over a whole beat.
 */
import { GLYPH, KEY, measureRamp, rotation, toRgb, type Rgb } from "@/utils/ascii.ts";
import {
  CAMERA,
  meshGlyphs,
  multiply,
  paintAt,
  sceneColours,
  type MeshShade,
  type OwnColour,
  type SolidLook,
} from "@/utils/ascii-solid.ts";

/** How the bird is turned to us: three-quarters, its breast and near wing
    toward us, from a little above, swaying slowly. It is built nose to +x
    and drawn mirrored (nose to −x), so it faces left, into the pop-up. */
const VIEW = { yaw: 0.5, tilt: 0.3, sway: 0.06, swayEvery: 7 };
/** Beats a second; the share of a beat spent on the downstroke; the arm's
    swing (radians, up from level) at the top and bottom; how far the hand
    bends behind the arm, and folds back on the upstroke; how far the
    leading edge pitches down at the bottom of the stroke, and how much
    more the hand does. */
const FLAP = { rate: 1.9, down: 0.42, top: 1.22, bottom: -0.18, bend: 0.4, lag: -0.6, fold: 0.6, pitch: 0.32, twist: 0.5 };
/** The bob with each beat, the body's nose-up hang, its nod with each beat,
    and how much of the bob the head cancels. */
const BOB = { lift: 0.035, hang: 0.3, nod: 0.03, steady: 0.7 };
/** How much of the canvas the bird fills over a beat, across and down. */
const FIT = { x: 0.94, y: 0.9 };
/** Frames a second. */
const FPS = 30;
/** The letter, its fold, the eye's pupil and ring. */
const PAPER: Rgb = [246, 246, 242];
const FOLD: OwnColour = [60, 60, 58, 0.06];
const PUPIL: OwnColour = [8, 8, 8, 1];
/** Parts, each shaded its own way (`SHADE`). */
const BODY = 0;
const NEAR = 1;
const FAR = 2;
const LETTER = 3;
const TAIL = 4;
/** The body and tail lifted toward the light, so the breast and belly read
    in mid-tones; the letter lifted most, and even, so it is a clean white. */
export const SHADE: MeshShade = {
  lift: [0.34, 0.25, 0.2, 0.7, 0.26],
  even: [0, 0, 0, 1, 0],
  gain: [1, 1, 1, 1.3, 1],
  jitter: 0.13,
  gap: 0.025,
};

type Vec = [number, number, number];

/* ---------- Building a mesh ---------- */

type Builder = { points: number[]; triangles: number[]; parts: number[] };
const point = (m: Builder, x: number, y: number, z: number) => {
  m.points.push(x, y, z);
  return m.points.length / 3 - 1;
};
const face = (m: Builder, a: number, b: number, c: number, part: number) => {
  m.triangles.push(a, b, c);
  m.parts.push(part);
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ---------- Body, neck and head ---------- */

/** A ring of the body: centre (x, y) and how far it reaches up, down and
    to either side. */
type Ring = { x: number; y: number; up: number; down: number; side: number };

/* Tail end first, nose to the right (+x), up +y, one side toward +z.
   Proportions from a rock pigeon: a big round breast, a thick neck, a
   round head, a short beak. */
const SPINE: Ring[] = [
  { x: -0.37, y: 0.11, up: 0.05, down: 0.045, side: 0.08 },
  { x: -0.28, y: 0.095, up: 0.11, down: 0.1, side: 0.145 },
  { x: -0.15, y: 0.08, up: 0.165, down: 0.15, side: 0.2 },
  { x: -0.01, y: 0.075, up: 0.195, down: 0.215, side: 0.228 },
  { x: 0.12, y: 0.085, up: 0.195, down: 0.27, side: 0.238 },
  { x: 0.235, y: 0.115, up: 0.175, down: 0.285, side: 0.225 },
  { x: 0.325, y: 0.165, up: 0.145, down: 0.24, side: 0.19 },
  { x: 0.385, y: 0.23, up: 0.125, down: 0.17, side: 0.15 },
  { x: 0.425, y: 0.295, up: 0.118, down: 0.112, side: 0.124 },
  { x: 0.48, y: 0.355, up: 0.135, down: 0.105, side: 0.124 },
  { x: 0.555, y: 0.38, up: 0.13, down: 0.098, side: 0.116 },
  { x: 0.625, y: 0.368, up: 0.092, down: 0.072, side: 0.082 },
  { x: 0.665, y: 0.347, up: 0.036, down: 0.031, side: 0.032 },
];
/** The beak's tip, the back of the body (under the tail) and the eye. */
const BEAK: Vec = [0.77, 0.322, 0];
const VENT: Vec = [-0.4, 0.1, 0];
const EYE_AT = { x: 0.57, y: 0.41, pupil: 0.026 };
/** Sides of every ring. */
const AROUND = 10;
/** The neck's pivot, and how far the head is turned down on it, so that
    it is held near level while the body hangs nose-up. */
const NECK = { x: 0.38, y: 0.24 };
const HEAD_TURN = -0.18;

/** Where a point of the head goes when it is turned level and lifted by
    `head` (to cancel the bob); the body behind the neck stays put. */
function headPose(x: number, y: number, head: number): [number, number] {
  const w = smooth(0.36, 0.5, x);
  const a = HEAD_TURN * w;
  const dx = x - NECK.x;
  const dy = y - NECK.y;
  return [NECK.x + dx * Math.cos(a) - dy * Math.sin(a), NECK.y + dx * Math.sin(a) + dy * Math.cos(a) + head * w];
}

/** The body, its head lifted by `head`. */
function body(m: Builder, head: number) {
  const centres = SPINE.map((r) => headPose(r.x, r.y, head));
  const rings: number[][] = [];
  for (let i = 0; i < SPINE.length; i++) {
    const r = SPINE[i];
    const prev = centres[Math.max(0, i - 1)];
    const next = centres[Math.min(SPINE.length - 1, i + 1)];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    const tl = Math.hypot(tx, ty);
    tx /= tl;
    ty /= tl;
    const [x, y] = centres[i];
    const ring: number[] = [];
    for (let k = 0; k < AROUND; k++) {
      const a = (2 * Math.PI * (k + (i % 2) * 0.5)) / AROUND;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const reach = sa > 0 ? r.up : r.down;
      ring.push(point(m, x - ty * reach * sa, y + tx * reach * sa, r.side * ca));
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    for (let k = 0; k < AROUND; k++) {
      const k1 = (k + 1) % AROUND;
      if (i % 2 === 0) {
        face(m, A[k], A[k1], B[k], BODY);
        face(m, B[k], A[k1], B[k1], BODY);
      } else {
        face(m, B[k], B[k1], A[k1], BODY);
        face(m, A[k], B[k], A[k1], BODY);
      }
    }
  }
  const [bx, by] = headPose(BEAK[0], BEAK[1], head);
  const tip = point(m, bx, by, 0);
  const vent = point(m, ...VENT);
  const first = rings[0];
  const last = rings[rings.length - 1];
  for (let k = 0; k < AROUND; k++) {
    face(m, last[k], last[(k + 1) % AROUND], tip, BODY);
    face(m, first[k], first[(k + 1) % AROUND], vent, BODY);
  }
}

/* ---------- Wings ---------- */

/** Stations along the arm and inner hand (model units from the shoulder),
    the wrist, and the shoulder itself. */
const SPAN = [0, 0.11, 0.22, 0.32, 0.41, 0.5, 0.59, 0.67, 0.75, 0.82, 0.88, 0.92];
const WRIST = 0.37;
const SHOULDER: Vec = [0.13, 0.21, 0.11];

/** The wing's outline at `s` along the span: its leading and trailing edge
    (along the body, + forward). One smooth, simple shape, as a real wing
    reads from afar: a broad arm, then the hand narrowing and sweeping a
    little back into one soft, rounded tip, no separate feathers. */
function outline(s: number) {
  if (s <= WRIST) {
    return { lead: 0.1 + 0.035 * Math.sin((Math.PI * s) / WRIST / 2), trail: -0.25 - 0.03 * (s / WRIST) };
  }
  const u = Math.min(0.985, (s - WRIST) / (SPAN[SPAN.length - 1] - WRIST));
  /* The chord shrinks to the tip along a soft curve, its middle drifting
     back, so both edges round off into it. */
  const chord = 0.415 * Math.sqrt(1 - u ** 2.4);
  const middle = -0.0725 - 0.07 * u * u;
  return { lead: middle + chord / 2, trail: middle - chord / 2 };
}

/** One wing (`side` +1 near, −1 far): the arm raised `arm` (radians from
    level), the hand `bend` more and swept back `fold`, its leading edge
    pitched down `pitch` (the hand `twist` more). The tip
    is swept back with the fold. */
function wing(m: Builder, side: number, arm: number, bend: number, fold: number, pitch: number, twist: number) {
  const part = side > 0 ? NEAR : FAR;
  let px = SHOULDER[0];
  let py = SHOULDER[1];
  let pz = SHOULDER[2];
  let prevUp = arm;
  let prevBack = 0.05 * fold;
  const rows: number[][] = [];
  const put = (v: Vec) => point(m, v[0], v[1], v[2] * side);
  for (let i = 0; i < SPAN.length; i++) {
    const s = SPAN[i];
    const hand = smooth(WRIST - 0.1, WRIST + 0.14, s);
    const up = arm + bend * hand;
    const back = 0.05 * fold + fold * hand;
    if (i > 0) {
      const ds = s - SPAN[i - 1];
      const mu = (up + prevUp) / 2;
      const mb = (back + prevBack) / 2;
      px += ds * -Math.sin(mb);
      py += ds * Math.cos(mb) * Math.sin(mu);
      pz += ds * Math.cos(mb) * Math.cos(mu);
    }
    prevUp = up;
    prevBack = back;
    /* The chord (forward) and the top's normal, then pitched about the
       span, leading edge down. */
    const c0: Vec = [Math.cos(back), Math.sin(back) * Math.sin(up), Math.sin(back) * Math.cos(up)];
    const n0: Vec = [0, Math.cos(up), -Math.sin(up)];
    const p = pitch + twist * hand;
    const cp = Math.cos(p);
    const sp = Math.sin(p);
    const chord: Vec = [c0[0] * cp - n0[0] * sp, c0[1] * cp - n0[1] * sp, c0[2] * cp - n0[2] * sp];
    const normal: Vec = [n0[0] * cp + c0[0] * sp, n0[1] * cp + c0[1] * sp, n0[2] * cp + c0[2] * sp];
    const { lead, trail } = outline(s);
    const thick = Math.max(0.006, 0.05 * (1 - s / 0.75) + 0.008);
    /* Arched along the chord, as a wing is, most at the root. */
    const camber = 0.045 * (1 - s / 1.1);
    const at = (f: number, h: number) => {
      const c = lead + (trail - lead) * f;
      h += camber * 4 * f * (1 - f);
      return put([px + c * chord[0] + h * normal[0], py + c * chord[1] + h * normal[1], pz + c * chord[2] + h * normal[2]]);
    };
    /* Lead, two on top, trail, two underneath. */
    rows.push([at(0, 0), at(0.28, thick), at(0.62, 0.5 * thick), at(1, 0), at(0.28, -0.35 * thick), at(0.62, -0.18 * thick)]);
  }
  const skins = [
    [0, 1, 2, 3],
    [0, 4, 5, 3],
  ];
  for (let i = 0; i < rows.length - 1; i++) {
    const A = rows[i];
    const B = rows[i + 1];
    for (const skin of skins)
      for (let k = 0; k < 3; k++) {
        const a0 = A[skin[k]];
        const a1 = A[skin[k + 1]];
        const b0 = B[skin[k]];
        const b1 = B[skin[k + 1]];
        /* Alternate the diagonal, for a woven facet pattern. */
        if ((i + k) % 2 === 0) {
          face(m, a0, a1, b1, part);
          face(m, a0, b1, b0, part);
        } else {
          face(m, a0, a1, b0, part);
          face(m, a1, b1, b0, part);
        }
      }
  }
}

/* ---------- Tail ---------- */

/** The tail's plates, top first: how high each springs from under the rump,
    its length, its half-width at the root and at the end, how much it is
    arched across, and how far it leans down from the one above. */
const PLATES = [
  { y: 0.14, length: 0.37, root: 0.075, end: 0.125, arch: 0.026, lean: 0 },
  { y: 0.115, length: 0.41, root: 0.07, end: 0.132, arch: 0.022, lean: 0.035 },
  { y: 0.09, length: 0.35, root: 0.06, end: 0.114, arch: 0.018, lean: 0.075 },
];
const TAIL_ROOT = -0.27;
const TAIL_THICK = 0.014;

/** Three stacked plates from under the rump, pitched by `tilt`: a short,
    broad wedge, a little flared, with a blunt, near-square end. */
function tail(m: Builder, tilt: number) {
  const LONG = [0, 0.55, 1];
  const ACROSS = [-1, -0.34, 0.34, 1];
  for (const plate of PLATES) {
    const top: number[][] = [];
    const under: number[][] = [];
    const a = tilt + plate.lean;
    for (const f of LONG) {
      const rowTop: number[] = [];
      const rowUnder: number[] = [];
      for (const u of ACROSS) {
        const half = plate.root + (plate.end - plate.root) * f ** 0.9;
        /* The end square but for its corners, a touch rounded. */
        const reach = plate.length * f - (f === 1 ? 0.014 * u * u : 0);
        const x = TAIL_ROOT - reach * Math.cos(a);
        const y = plate.y - reach * Math.sin(a) + plate.arch * (1 - u * u) * (0.4 + 0.6 * f);
        rowTop.push(point(m, x, y, u * half));
        rowUnder.push(point(m, x, y - TAIL_THICK, u * half * 0.97));
      }
      top.push(rowTop);
      under.push(rowUnder);
    }
    for (const g of [top, under])
      for (let j = 0; j < LONG.length - 1; j++)
        for (let k = 0; k < ACROSS.length - 1; k++) {
          const p = g[j][k];
          const q = g[j][k + 1];
          const r = g[j + 1][k];
          const s = g[j + 1][k + 1];
          if ((j + k) % 2 === 0) {
            face(m, p, q, s, TAIL);
            face(m, p, s, r, TAIL);
          } else {
            face(m, p, q, r, TAIL);
            face(m, q, s, r, TAIL);
          }
        }
    /* Close the end and the two sides. */
    const e = LONG.length - 1;
    for (let k = 0; k < ACROSS.length - 1; k++) {
      face(m, top[e][k], top[e][k + 1], under[e][k], TAIL);
      face(m, top[e][k + 1], under[e][k + 1], under[e][k], TAIL);
    }
    for (const k of [0, ACROSS.length - 1])
      for (let j = 0; j < e; j++) {
        face(m, top[j][k], top[j + 1][k], under[j][k], TAIL);
        face(m, top[j + 1][k], under[j + 1][k], under[j][k], TAIL);
      }
  }
}

/* ---------- The letter ---------- */

/** The envelope, held in the beak by its top edge: its half-sizes, its
    thickness, how it leans (bottom back) and turns toward us. */
const ENVELOPE = { w: 0.24, h: 0.155, t: 0.009, lean: 0.12, turn: -0.36 };

/** The envelope's frame, hung from `hold` with a swing of `swing`
    (radians): its centre and axes (across, up, through). */
function envelopeFrame(hold: Vec, swing: number) {
  const lean = ENVELOPE.lean + swing;
  const across: Vec = [Math.cos(lean) * Math.cos(ENVELOPE.turn), Math.sin(lean), Math.cos(lean) * Math.sin(ENVELOPE.turn)];
  /* Up: perpendicular to across, in the plane turned by `turn`. */
  const up: Vec = [-Math.sin(lean) * Math.cos(ENVELOPE.turn), Math.cos(lean), -Math.sin(lean) * Math.sin(ENVELOPE.turn)];
  const through: Vec = [
    across[1] * up[2] - across[2] * up[1],
    across[2] * up[0] - across[0] * up[2],
    across[0] * up[1] - across[1] * up[0],
  ];
  /* Held by its top edge near the back corner, so it hangs ahead of the
     beak and clear of the throat. */
  const ahead = ENVELOPE.w * 0.12;
  const down = ENVELOPE.h + 0.008;
  const centre: Vec = [
    hold[0] + across[0] * ahead - up[0] * down,
    hold[1] + across[1] * ahead - up[1] * down,
    hold[2] + across[2] * ahead - up[2] * down,
  ];
  return { centre, across, up, through };
}

function envelope(m: Builder, frame: ReturnType<typeof envelopeFrame>) {
  const { centre, across, up, through } = frame;
  const corners: number[] = [];
  for (const c of [-1, 1])
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const x = centre[0] + a * ENVELOPE.w * across[0] + b * ENVELOPE.h * up[0] + c * ENVELOPE.t * through[0];
        const y = centre[1] + a * ENVELOPE.w * across[1] + b * ENVELOPE.h * up[1] + c * ENVELOPE.t * through[1];
        const z = centre[2] + a * ENVELOPE.w * across[2] + b * ENVELOPE.h * up[2] + c * ENVELOPE.t * through[2];
        corners.push(point(m, x, y, z));
      }
  /* Corner index: c * 4 + a * 2 + b, each 0 or 1. */
  const quad = (p: number, q: number, r: number, s: number) => {
    face(m, corners[p], corners[q], corners[r], LETTER);
    face(m, corners[p], corners[r], corners[s], LETTER);
  };
  quad(0, 1, 3, 2);
  quad(4, 5, 7, 6);
  quad(0, 1, 5, 4);
  quad(2, 3, 7, 6);
  quad(0, 2, 6, 4);
  quad(1, 3, 7, 5);
}

/** How far a point (in the envelope's units, X across, Y up) is from the
    fold: a V from the top corners to just below the middle. */
function foldDistance(X: number, Y: number) {
  const ax = 0;
  const ay = -0.14 * ENVELOPE.h;
  const bx = ENVELOPE.w;
  const by = ENVELOPE.h;
  const px = Math.abs(X) - ax;
  const py = Y - ay;
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * t, py - dy * t);
}
/** The fold's half-width, in model units: about a glyph across. */
const FOLD_HALF = 0.02;

/* ---------- The bird ---------- */

/** Where the renderer's key light (fixed to the model, like the cube's) falls
    on the bird, as drawn (nose to −x): from above, ahead and its near side,
    so the breast and the top of the near wing read brightest. The bird is
    turned by `LIT` (taking this direction onto the key's) and the view by
    its inverse, so it is seen as before. */
const KEY_ON_BIRD: Vec = [-0.66, 0.42, 0.62];
const LIT = (() => {
  const l = Math.hypot(...KEY_ON_BIRD);
  const a = KEY_ON_BIRD.map((v) => v / l);
  const b = KEY;
  /* Rodrigues: the turn about a × b taking a onto b. */
  const k = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sin = Math.hypot(k[0], k[1], k[2]);
  const cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const [x, y, z] = k.map((v) => v / (sin || 1));
  const c = 1 - cos;
  return [
    cos + x * x * c, x * y * c - z * sin, x * z * c + y * sin,
    y * x * c + z * sin, cos + y * y * c, y * z * c - x * sin,
    z * x * c - y * sin, z * y * c + x * sin, cos + z * z * c,
  ];
})();
/** `LIT` undone. */
export const UNLIT = [LIT[0], LIT[3], LIT[6], LIT[1], LIT[4], LIT[7], LIT[2], LIT[5], LIT[8]];

/** The point the body hangs about. */
const PIVOT = { x: 0, y: 0.12 };

/** The bird at time `t` (seconds): its mesh and its own colours. */
export function pigeonMesh(t: number) {
  const phase = (((t * FLAP.rate) % 1) + 1) % 1;
  /* A quicker downstroke: half the cycle's turn in `down` of the time. */
  const w = phase < FLAP.down ? (0.5 * phase) / FLAP.down : 0.5 + (0.5 * (phase - FLAP.down)) / (1 - FLAP.down);
  const turn = 2 * Math.PI * w;
  const mid = (FLAP.top + FLAP.bottom) / 2;
  const swing = (FLAP.top - FLAP.bottom) / 2;
  const arm = mid + swing * Math.cos(turn);
  const bend = FLAP.bend * Math.sin(turn - FLAP.lag);
  /* The hand folds back through the upstroke only. */
  const fold = w > 0.5 ? FLAP.fold * Math.sin(2 * Math.PI * (w - 0.5)) ** 2 : 0;
  /* The leading edge pitches down toward the bottom of the stroke. */
  const down = 0.5 - 0.5 * Math.cos(turn);
  const pitch = FLAP.pitch * down;
  const twist = FLAP.twist * down;
  /* The body rises through the downstroke and sinks through the upstroke;
     the head holds steadier. */
  const lift = -BOB.lift * Math.cos(turn - 0.5);
  const head = -BOB.steady * lift;
  const hang = BOB.hang + BOB.nod * Math.sin(turn);

  const m: Builder = { points: [], triangles: [], parts: [] };
  body(m, head);
  tail(m, -0.4 + 0.05 * Math.sin(turn + 1.2));
  wing(m, 1, arm, bend, fold, pitch, twist);
  wing(m, -1, arm, bend, fold, pitch, twist);
  /* The whole bird hangs nose-up about the pivot. */
  const ch = Math.cos(hang);
  const sh = Math.sin(hang);
  const hangPoint = (x: number, y: number): [number, number] => [
    PIVOT.x + (x - PIVOT.x) * ch - (y - PIVOT.y) * sh,
    PIVOT.y + (x - PIVOT.x) * sh + (y - PIVOT.y) * ch,
  ];
  for (let k = 0; k < m.points.length; k += 3) {
    const [x, y] = hangPoint(m.points[k], m.points[k + 1]);
    m.points[k] = x;
    m.points[k + 1] = y;
  }
  /* The letter hangs from the beak's tip, level, whatever the body does. */
  const beak = hangPoint(...headPose(BEAK[0], BEAK[1], head));
  const frame = envelopeFrame([beak[0] - 0.03, beak[1], 0], 0.06 * Math.sin(turn - 1.4));
  envelope(m, frame);
  const eye = hangPoint(...headPose(EYE_AT.x, EYE_AT.y, head));
  /* Lift, mirror (nose to −x: it faces left) and light the whole mesh. */
  for (let k = 0; k < m.points.length; k += 3) {
    const x = -m.points[k];
    const y = m.points[k + 1] + lift;
    const z = m.points[k + 2];
    m.points[k] = LIT[0] * x + LIT[1] * y + LIT[2] * z;
    m.points[k + 1] = LIT[3] * x + LIT[4] * y + LIT[5] * z;
    m.points[k + 2] = LIT[6] * x + LIT[7] * y + LIT[8] * z;
  }

  const surface = (lx: number, ly: number, lz: number, part: number): OwnColour | null => {
    if (part !== LETTER && part !== BODY) return null;
    const x = -(UNLIT[0] * lx + UNLIT[1] * ly + UNLIT[2] * lz);
    const y = UNLIT[3] * lx + UNLIT[4] * ly + UNLIT[5] * lz - lift;
    const z = UNLIT[6] * lx + UNLIT[7] * ly + UNLIT[8] * lz;
    if (part === LETTER) {
      const { centre, across, up, through } = frame;
      const dx = x - centre[0];
      const dy = y - centre[1];
      const dz = z - centre[2];
      const X = dx * across[0] + dy * across[1] + dz * across[2];
      const Y = dx * up[0] + dy * up[1] + dz * up[2];
      const onFace = Math.abs(dx * through[0] + dy * through[1] + dz * through[2]) > ENVELOPE.t * 0.5;
      if (onFace && Math.abs(X) < ENVELOPE.w * 0.97 && foldDistance(X, Y) < FOLD_HALF) return FOLD;
      return PAPER;
    }
    if (Math.abs(z) < 0.05) return null;
    const r = Math.hypot(x - eye[0], y - eye[1]);
    if (r < EYE_AT.pupil) return PUPIL;
    return null;
  };
  return { mesh: m, surface };
}

/* ---------- The scene ---------- */

/** The bird's reach over a whole beat, as seen: its bounds in model units
    (x right, y up), for sizing and centring it. */
export function reachOver(view: { yaw: number; tilt: number }) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const STEPS = 16;
  for (let s = 0; s < STEPS; s++) {
    const { mesh } = pigeonMesh(s / STEPS / FLAP.rate);
    for (const sway of [-VIEW.sway, VIEW.sway]) {
      const R = multiply(rotation(view.yaw + sway, view.tilt), UNLIT);
      const p = mesh.points;
      for (let k = 0; k < p.length; k += 3) {
        const vx = R[0] * p[k] + R[1] * p[k + 1] + R[2] * p[k + 2];
        const vy = R[3] * p[k] + R[4] * p[k + 1] + R[5] * p[k + 2];
        const vz = R[6] * p[k] + R[7] * p[k + 1] + R[8] * p[k + 2];
        const f = CAMERA / (CAMERA - vz);
        x0 = Math.min(x0, vx * f);
        x1 = Math.max(x1, vx * f);
        y0 = Math.min(y0, vy * f);
        y1 = Math.max(y1, vy * f);
      }
    }
  }
  return { x0, x1, y0, y1 };
}

/** Where the bird goes on a canvas `w` × `h` (CSS px) with cells `cw` × `ch`:
    sized to fill it over a beat, and centred, on the cell grid so glyphs
    stay put from frame to frame. */
export function placeBird(bounds: ReturnType<typeof reachOver>, w: number, h: number, cw: number, ch: number) {
  const scale = Math.min((w * FIT.x) / (bounds.x1 - bounds.x0), (h * FIT.y) / (bounds.y1 - bounds.y0));
  const cx = Math.round((w / 2 - (scale * (bounds.x0 + bounds.x1)) / 2) / cw) * cw;
  const cy = Math.round((h / 2 + (scale * (bounds.y0 + bounds.y1)) / 2) / ch) * ch;
  return { scale, cx, cy };
}

/** The bird's glyphs at `clock` (seconds), placed by `placeBird`. */
export function birdGlyphs(
  clock: number,
  view: { yaw: number; tilt: number },
  place: { scale: number; cx: number; cy: number },
  look: SolidLook,
) {
  const { mesh, surface } = pigeonMesh(clock);
  const yaw = view.yaw + VIEW.sway * Math.sin((2 * Math.PI * clock) / VIEW.swayEvery);
  const R = multiply(rotation(yaw, view.tilt), UNLIT);
  return meshGlyphs(mesh, R, place.scale, place.cx, place.cy, look, paintAt(clock), surface, SHADE);
}

export function pigeonScene(
  canvas: HTMLCanvasElement,
  view: { yaw: number; tilt: number } = VIEW,
  right?: Pick<MediaQueryList, "matches">,
) {
  const context = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const style = getComputedStyle(document.documentElement);
  const glyphFont =
    style.getPropertyValue("--font-jetbrains-mono").trim() || style.getPropertyValue("--mono-family").trim() || "monospace";
  const green = toRgb(style.getPropertyValue("--brand-500").trim() || "#7bd52d");
  const g = GLYPH.min;
  const cw = g * GLYPH.cellW;
  const ch = g * GLYPH.cellH;
  const font = `${g}px ${glyphFont}`;
  const bounds = reachOver(view);
  let look: SolidLook | null = null;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let place = { scale: 1, cx: 0, cy: 0 };
  let frame = 0;
  let running = false;
  let last = 0;
  let since = 0;
  let clock = 0;

  const draw = () => {
    if (!context || !look || !width) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const glyphs = birdGlyphs(clock, view, place, look);
    context.font = font;
    context.textBaseline = "top";
    const turned = right?.matches ?? false;
    for (const glyph of glyphs) {
      context.fillStyle = `rgb(${glyph.col[0] | 0},${glyph.col[1] | 0},${glyph.col[2] | 0})`;
      context.fillText(glyph.c, turned ? width - glyph.x - cw : glyph.x, glyph.y);
    }
  };

  const size = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === width && h === height && nextDpr === dpr) return true;
    width = w;
    height = h;
    dpr = nextDpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    look ??= { green, cw, ch, font, ...measureRamp(font, cw, ch), ...sceneColours(canvas) };
    place = placeBird(bounds, w, h, cw, ch);
    return true;
  };

  const tick = (now: number) => {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / FPS;
    last = now;
    clock += dt;
    since += dt;
    if (since < 1 / FPS) return;
    since = 0;
    draw();
  };

  /* Without motion: wings up, at the top of the beat. */
  const still = () => {
    clock = 0;
    draw();
  };

  const resize = new ResizeObserver(() => {
    if (!size()) return;
    if (reduce.matches) still();
    else draw();
  });
  resize.observe(canvas);

  return {
    play() {
      if (running || !context) return;
      if (!width && !size()) return;
      if (reduce.matches) {
        still();
        return;
      }
      running = true;
      last = 0;
      frame = requestAnimationFrame(tick);
    },
    pause() {
      running = false;
      cancelAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
      resize.disconnect();
    },
  };
}
