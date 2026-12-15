/**
 * Going to a part of the page from a link (the header, the side menu, the
 * logo). A part close by is glided to. One further off isn't scrolled to
 * past everything between, which would rush by, its black and white sections
 * flashing and its pinned scenes playing at once: the page goes under a cover
 * as it starts to move, jumps unseen, and the cover lifts off as it glides
 * the last of the way in. The header stays as it is, over the cover.
 *
 * The moving is real scrolling, never a transform on the page: that would
 * take the pinned sections out of place.
 */
import { gsap, ScrollTrigger } from "@/utils/gsap.ts";
import { getLenis, jumpTo } from "@/utils/scroll-limits.ts";

/** As far as the page still glides all the way, in screens. */
const NEAR = 1.25;
const GLIDE = { duration: 1, easing: gsap.parseEase("power2.inOut") };
/** Going: how long the cover takes, and how far the page moves meanwhile. */
const LEAVE = { duration: 0.22, distance: 90, easing: gsap.parseEase("power1.in") };
/** Arriving: the cover lifts (`lift`) while the page glides in from
    `distance` away. */
const ARRIVE = { lift: 0.45, duration: 0.85, distance: 140, easing: gsap.parseEase("power3.out") };

/** The least space left between the header and a section's first line. */
const ROOM = 28;

type Place = HTMLElement | number;

let cover: HTMLElement | null = null;
/* Counts the trips, so one that another has taken over stops. */
let trips = 0;
/* Where the trip under way goes, until its cover has lifted. */
let going: Place | null = null;

function headerHeight() {
  const root = getComputedStyle(document.documentElement);
  return (parseFloat(root.getPropertyValue("--nav-height")) || 0) * parseFloat(root.fontSize);
}

const held = (place: Place) =>
  typeof place === "number" ? null : place.closest<HTMLElement>(".pin-spacer");

const within = (y: number) => Math.max(0, Math.min(Math.round(y), ScrollTrigger.maxScroll(window)));

/* Where a place starts on the page. A pinned section is measured by the
   space GSAP holds for it, so it is right from anywhere on the page. */
const startOf = (place: HTMLElement) =>
  (held(place) ?? place).getBoundingClientRect().top + scrollY;

/* How far a section's first line is from its top. */
function leadOf(place: HTMLElement) {
  const first = [...place.querySelectorAll(".heading, .text")].find(
    (line) => line.getClientRects().length > 0,
  );
  return first ? first.getBoundingClientRect().top + scrollY - startOf(place) : Infinity;
}

/* The room left above and below a section marked `data-travel="center"`, set
   in the middle of the screen under the header. Below 0 where it is a little
   taller than that, and only its own empty space is cut; none where its
   first line would be, and it is gone to like any other. */
function roomAround(place: Place) {
  if (typeof place === "number" || place.dataset.travel !== "center") return null;
  const room = (innerHeight - headerHeight() - place.offsetHeight) / 2;
  return room >= ROOM - leadOf(place) ? room : null;
}

/* Where the page has to be scrolled to for a place. A pinned section is gone
   to where it holds, all of it on screen. Where another's first line would
   end up under the header, the page stops that much sooner. */
function scrollFor(place: Place) {
  let top = typeof place === "number" ? place : 0;
  if (typeof place !== "number") {
    const pin = held(place) && ScrollTrigger.getAll().find((trigger) => trigger.pin === place);
    /* On a tall screen it holds lower down, with the section before it still
       above: on until that has gone. */
    if (pin) return within(Math.max(pin.start, startOf(place)));
    const room = roomAround(place);
    if (room !== null) return within(startOf(place) - headerHeight() - room);
    top = startOf(place) - Math.max(0, headerHeight() + ROOM - leadOf(place));
  }
  return within(top);
}

/* The colour of the page at a place, for the cover, so there is one change
   from dark to light at most on the way. For a section set in the middle of
   the screen, that of the one above, which shows round it. */
function paperAt(place: Place, y: number) {
  const framed = (roomAround(place) ?? 0) > 0;
  const at = y + (framed ? 0 : innerHeight / 2);
  if (framed) place = y;
  let element: Element | null =
    typeof place === "number"
      ? ([...document.querySelectorAll("main > *, footer")].find((part) => {
          const { top, bottom } = part.getBoundingClientRect();
          return top + scrollY <= at && bottom + scrollY > at;
        }) ?? null)
      : place;
  if (element?.matches(".pin-spacer")) element = element.firstElementChild;
  for (; element; element = element.parentElement) {
    const color = getComputedStyle(element).backgroundColor;
    if (color !== "transparent" && !/^rgba\(.*, 0\)$/.test(color)) return color;
  }
  return "#fff";
}

function coverOver(color: string) {
  if (!cover) {
    cover = document.createElement("div");
    cover.setAttribute("aria-hidden", "true");
    /* Under the header (100) and the side menu (99). */
    cover.style.cssText = "position:fixed;inset:0;z-index:98;pointer-events:none;opacity:0;visibility:hidden";
    document.body.append(cover);
  }
  if (Number(gsap.getProperty(cover, "opacity")) === 0) cover.style.backgroundColor = color;
  else gsap.to(cover, { backgroundColor: color, duration: LEAVE.duration });
  return cover;
}

/* What follows the scroll a little behind is put where it belongs at once,
   rather than seen catching up with the jump. */
function settle() {
  ScrollTrigger.update();
  ScrollTrigger.getAll().forEach((trigger) => {
    /* Only a scrub that follows behind has a tween; others give none. */
    const follow = trigger.getTween() as gsap.core.Tween | undefined;
    if (typeof follow?.progress === "function") follow.progress(1);
  });
}

/* Waits until the page draws smoothly: a place seen for the first time can
   take the browser a moment to draw (the services' cards do), often in two
   goes, which would swallow the fade. At once where it draws smoothly from
   the start; never for longer than a second. */
const drawn = () =>
  new Promise<void>((resolve) => {
    const late = setTimeout(resolve, 1000);
    let frames = 0;
    let last = performance.now();
    /* Since when every frame has been quick, and whether one wasn't. */
    let calm = last;
    let slow = false;
    const look = () => {
      const now = performance.now();
      if (now - last > 40) {
        slow = true;
        calm = now;
      }
      last = now;
      if (++frames < 3 || (slow && now - calm < 90)) return void requestAnimationFrame(look);
      clearTimeout(late);
      resolve();
    };
    requestAnimationFrame(look);
  });

/* Keyboards and screen readers carry on from the place. */
function focusOn(place: Place) {
  if (typeof place === "number") return;
  if (!place.hasAttribute("tabindex")) {
    place.tabIndex = -1;
    place.style.outline = "none";
  }
  place.focus({ preventScroll: true });
}

/* Takes the cover off, the trip over once it has gone. */
function uncover() {
  if (!cover) return;
  gsap.to(cover, {
    autoAlpha: 0,
    duration: ARRIVE.lift,
    ease: "power1.out",
    overwrite: true,
    onComplete: () => (going = null),
  });
}

/** Takes the page to a section, or to a scroll position. */
export async function travel(place: Place) {
  /* Already on the way there: a second click changes nothing. */
  if (going === place) return;
  const trip = ++trips;
  const lenis = getLenis();
  const way = Math.sign(scrollFor(place) - scrollY);
  const covered = cover !== null && Number(gsap.getProperty(cover, "opacity")) > 0;

  if (!lenis || matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector("dialog[open]")) {
    jumpTo(scrollFor(place));
    settle();
    focusOn(place);
    uncover();
    return;
  }

  if (!covered && Math.abs(scrollFor(place) - scrollY) <= innerHeight * NEAR) {
    focusOn(place);
    lenis.scrollTo(scrollFor(place), { ...GLIDE });
    return;
  }

  going = place;
  const sheet = coverOver(paperAt(place, scrollFor(place)));
  lenis.scrollTo(scrollY + way * LEAVE.distance, {
    duration: LEAVE.duration,
    easing: LEAVE.easing,
    lock: true,
    force: true,
  });
  await gsap.to(sheet, { autoAlpha: 1, duration: LEAVE.duration, ease: "power1.inOut", overwrite: "auto" });
  if (trip !== trips) return;

  try {
    /* Unless another page is coming in meanwhile (Barba): the scroll is its
       own then. */
    if (!document.documentElement.classList.contains("is-changing")) {
      const to = scrollFor(place);
      /* Coming up to a pinned section, the way in would be through its pin,
         where the page stands still and its scene plays instead. */
      let distance = way < 0 && held(place) ? 0 : ARRIVE.distance;
      /* On the way down, from no further than the header hides what is above
         the place, or a bar of it would show as the cover lifts. */
      if (way > 0 && typeof place !== "number" && !((roomAround(place) ?? 0) > 0))
        distance = Math.max(0, Math.min(distance, headerHeight() + to - startOf(place)));
      jumpTo(within(to - way * distance));
      settle();
      focusOn(place);
      /* What starts at the new place does so unseen. */
      await drawn();
      if (trip === trips) {
        /* Held still (a sheet has opened over the page): no glide. */
        if (lenis.isStopped) jumpTo(scrollFor(place));
        else lenis.scrollTo(scrollFor(place), { duration: ARRIVE.duration, easing: ARRIVE.easing });
      }
    }
  } finally {
    /* Whatever happens, the page is never left covered. */
    if (trip === trips) uncover();
  }
}

/** Where the page has to be scrolled to for a part of it, so a page that
    has just come in can open there at once. */
export function placeOf(part: HTMLElement) {
  return scrollFor(part);
}

/** The part of this page an address's hash points at, if there is one. */
export function partOf(hash: string) {
  let part: HTMLElement | null = null;
  try {
    part = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
  } catch {
    /* Not a name that can be read: it points at nothing. */
  }
  return part instanceof HTMLDialogElement ? null : part;
}

/**
 * Follows a link to a part of this page (or, without a hash, to its top):
 * goes there and puts it in the address, so it can be copied, and the
 * browser's back button returns to where the reader was. Barba keeps its own
 * notes in the history's state, so they are kept.
 */
export function visit(hash = "") {
  const place = partOf(hash) ?? 0;
  if (location.hash !== hash) {
    const { y: _, ...state } = history.state ?? {};
    history.replaceState({ ...state, y: Math.round(scrollY) }, "");
    history.pushState(state, "", location.pathname + location.search + hash);
  }
  return travel(place);
}
