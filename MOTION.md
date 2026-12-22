# Motion and interactions

How scripts, animation and page transitions work in this project, and how a
resource from [Osmo](https://www.osmo.supply) becomes part of it. Read this
before adding any of them. [LUMOS.md](LUMOS.md) still governs markup, classes
and CSS; this covers what changes once JavaScript is involved.

## The stack

- **Page changes:** Barba.js, set up from Osmo's page transition boilerplate
  (`src/components/Global/Barba.astro`). Not Astro's `<ClientRouter />` as
  well: two routers fight over the same clicks. See
  [Barba in Astro](#barba-in-astro).
- **Animation:** GSAP from npm, plugins included — ScrollTrigger, SplitText,
  Flip — all imported from that one package. No CDN copies.
- **GSAP skills:** GreenSock's official skills in `.claude/skills/gsap-*`,
  copied unchanged. They cover GSAP itself; where they differ from this file,
  this file wins — Lenis rather than ScrollSmoother, for one.
- **Smooth scroll:** Lenis, on every page through `SmoothScroll`. It pauses
  while Lumos locks the page for an open modal, lets inner scroll areas scroll
  natively, and turns itself off for reduced motion.
- **Links within the page:** `src/utils/travel.ts`, for the header, the side
  menu and the logo. A part within about a screen is glided to. One further
  off isn't scrolled to past everything between, which flashes by: the page
  goes under a cover, in the colour of where it is going, as it starts to
  move (0.22s), jumps unseen, and the cover lifts as it glides the last of
  the way in. The moving is real scrolling, never a transform on the page,
  which would take pinned sections out of place. Focus goes along, and each
  goes in the address, so the back button returns to where the reader was.
  A section marked `data-travel="center"` stops in the middle of the screen
  under the header where it fits, instead of at its top.
  Reduced motion jumps. Call `visit("#id")` rather than scrolling by hand.
- **Named ease:** `osmo` (Osmo's `0.625, 0.05, 0, 1`, through CustomEase in
  `src/utils/gsap.ts`): a slow start, a quick middle and a long, soft landing.
  Lines drawing in and tags rising use it by name.
- **Counters:** `Odometer` (from Osmo's Number Odometer) rolls each digit of a
  figure through 0–9 and fades it up from nothing. Figures inside one
  `data-odometer-group` roll together, one after another; on the first screen
  they wait for their intro step and `introLead()`, further down for the scroll.
- **Dissolve:** `src/utils/dissolve.ts` turns a card dropping out of a deck
  into ASCII: an SVG mask takes it away cell by cell from its bottom edge,
  and each cell leaves a character that drifts off, turns green and fades,
  shown only around the deck. It reads the card's `yPercent`, so it follows
  the scroll both ways. The Services deck uses it while it is held.
  `src/utils/page-dissolve.ts` does the same to a whole page as it leaves
  (see [Page transitions](#page-transitions)); there, every cell of an image,
  video or canvas comes away as a real piece of it, drifting off as it turns
  into its character. The pieces are drawn by a worker, on the graphics card
  (`src/utils/page-dissolve-pieces.ts`), so there can be thousands and they
  keep moving while the next page starts.
- **Step form:** `StepForm` (from Osmo's Multi Step Form (Receipt)) asks one
  question at a time inside the Form component: the question leaves and the
  next rises in by its lines on the `osmo` ease, each answer prints onto a
  receipt beside it, a receipt line jumps back to its step, letters pick
  choices and Enter moves on. Not in use for now: the service sheets book
  through the Cal.com calendar instead.
- CSS stays the first choice for hovers and simple state changes, on the
  `--hover-*` and `--open-*` tokens in `src/styles/base.css`. GSAP is for
  anything sequenced, scroll-driven or split into parts.

## The page lifecycle

Between the home page and the case studies, the browser loads the site once
and Barba swaps the page in place after that: its container, from the nav to
the footer. A script runs once per visit, not once per page, so nothing may
rely on running at page load.

Every script that touches the page follows one contract, Astro's version of the
function registry in Osmo's boilerplate:

- **Start** runs on every page the component appears on, the first included.
  It finds its elements, wires them up, and creates its animations inside a
  `gsap.context()`.
- **Clean up** runs before that page is replaced. It reverts the context, which
  kills its tweens, timelines and ScrollTriggers, and removes anything it added
  outside its own elements: listeners on `window` or `document`, observers,
  intervals.

Both go through `onPage()` from `src/utils/lifecycle.ts`, so components never
listen for router events themselves: a script hands it a start function, which
returns its clean up. It starts the first page itself, then follows
`astro:page-load` and `astro:before-swap`, which Barba sends the way Astro's
router would, so the same script works on a full load or after a swap.

## Script checklist

Every box has to be ticked before a script is accepted.

- [ ] Lives in the component that needs it, per LUMOS.md, and registers
      through `onPage()` rather than moving to a global file.
- [ ] Finds its elements from the component's root class. Behavior hooks and
      per-instance settings may be `data-` attributes, as Osmo's are; looks stay
      on Lumos classes and variants.
- [ ] Does nothing, and throws nothing, on a page without its elements.
- [ ] Is safe to start again on an element it already started: no doubled
      listeners, no text split twice.
- [ ] Creates every animation inside the component's `gsap.context()`, or
      `gsap.matchMedia()` where it changes by breakpoint or motion preference.
- [ ] Imports GSAP and its plugins from `src/utils/gsap.ts`, which registers
      them and sets shared defaults and named eases once. No component repeats
      a duration or ease that belongs there.
- [ ] Handles `prefers-reduced-motion` itself, as Tabs, Marquee and Slider
      already do. The rule in `base.css` stops CSS animation but can't reach
      GSAP: movement is removed or reduced to a fade, and nothing the user needs
      waits on an animation.
- [ ] Keeps content visible if JavaScript never runs. Anything hidden before
      its entrance is hidden under a class a script sets on `<html>`, never by
      default CSS.
- [ ] Leaves content alone in Lumos's visual designer, when `<html>` has
      `stacki-designer`: nothing is hidden or animated there.
- [ ] Refreshes ScrollTrigger after anything it changes that moves layout —
      split text, added content — never on a timer. ScrollTrigger refreshes
      itself on load and resize.

## Site-wide pieces

`BaseLayout` renders these once. They output a script and no markup, so they
take no `render` prop; the layout decides where they appear.

- **`SmoothScroll`** starts Lenis once per visit and drives it from GSAP's
  ticker, so ScrollTrigger reads the same scroll position. Its CSS is Lenis's
  own, class names included.
- **`ScrambleCursor`** (from Osmo's Scramble Text Cursor) follows the mouse
  and, over anything marked `data-cursor-hover`, shows a small label that
  scrambles through the facts in its `data-cursor-text` (separated by `|`),
  one every 1.8s. Work cards set these from their `cursor` prop. It lives in
  the layout, not a section, because a pinned section's transform would
  shift a fixed element inside it.
- **`ScrollReveal`** runs on pages whose layout has `reveal`. Section
  headlines (display or h2) light up letter by letter as they scroll through
  (`src/utils/wave.ts`, from Osmo's Gradient Wave Text on Scroll): each
  letter waits at 20% of its colour, switches on in reading order between
  `top 95%` and `bottom 75%` (done while the whole headline is still low on
  screen) with a 0.1 scrub, and passes through the brand
  green on its way to its own colour; scrolling back switches them off. A
  headline already on screen at load lights up once over time instead. The
  page's opening headline, the paragraphs under headings, smaller headings
  (h3), eyebrows, labels (`.text-style-label` on a `p`, `dt` or heading) and
  anything marked `data-lines` rise line by line from under their own masks
  (`src/utils/lines.ts`, from Osmo's Masked Text Reveal, slowed down: each
  line rises from `yPercent` 110 over 1.4s (`power3.out`) and fades in over 2s
  (`power1.out`), 0.12s apart), once their top reaches `clamp(top
  80%)`, then the text goes back to how it was. `data-lines="off"` opts out
  of both. Blocks with no text of their own, and anything marked
  `data-fade`, fade in from 0 opacity instead. Parts outside `<main>`
  that should join in, like the nav's, are marked `data-intro`. Whatever is on
  screen at load comes in in numbered steps, left to right and top to bottom:
  each part carries `data-step`, step 1 starts when the loader hands the page
  over (`page-intro:content`), as its screen dissolves, and each step follows
  0.1s later (`src/utils/intro.ts`). Out of the loader or a page change all
  of this is quicker, on `osmo-rise`, with no wait for the rules. First, every rule on that screen —
  `.dashed` lines, the frame rails and anything marked `data-draw` — draws
  itself in over 1.6s (`power3.inOut`), across from the left and down from
  the top, driven by a `--draw` variable from 0 to 1; the content in `<main>`
  starts 0.7s later, its blocks rising 1.125rem over 1s as they fade in over 1.6s. Items in the same step go in reading
  order, 0.06s apart; components with their own first-screen animation — the
  hero's cube, which comes together out of code (`AsciiStage`), the guides,
  the logo strip — start on their step too. The rest comes in as
  it scrolls into view: text once its top reaches `clamp(top 80%)`, section
  headlines tied to the scroll, blocks in batches (`top 90%`). A block marked `data-reveal="own"` runs its own reveal and is
  skipped, like the cards of `SectionHelpMain`, which slide up into their
  columns while the section is pinned. `SectionObservationsMain` plays its
  chart once, by itself, when the chart scrolls into view — it is not pinned
  or tied to the scroll, so scrolling back up never replays it.

## Page transitions

- Two components own them, with one animation each. `PageTransition` is the
  loader, the same on every page: it plays only when the site is opened or a
  page is reloaded. `Barba` drives every change between pages, the home page
  included. No other component animates the page in or out.
- Pages go one of two ways, set by `PAGE_WAY` in `src/utils/page-dissolve.ts`:
  `"middle"`, out of the middle of the screen in a ring that burns green, as
  the loader's screen goes; or `"bottom"`, from the bottom up, with no fire.
  Either goes into the next page's own colour (`paperOf()` in `Barba`).
- The loader ends with its + fading into the cube, the cube breaking apart
  to every side and its dark screen dissolving into code out of the cube. That
  screen is the dissolve's own canvas by then (`coverScreen()`, put up behind
  the cube as the loader starts), so its holes show the page itself, whatever
  its colour (`startDissolve(null, "screen")`). Over a dark page, where there
  is no white to see them by, its cells burn green as they go. The page's
  first screen comes in from `OVERLAP` of the way on. A new tab opened from
  the site shows the page at once.
- A case study ends on the next one (`CaseNext`), in place of a footer. Its
  picture rises to fill the screen and holds there (sticky) for one more
  screen of scrolling (`--_run`), which counts from 0 to 100%, back down too.
  At 100% it follows its link, so Barba makes the change as for any other.
- `BaseLayout` wraps the nav, `<main>` and the footer in Barba's wrapper and
  container, both `display: contents`, so the layout is as if they weren't
  there; they become boxes only during a change. The container's namespace is
  `home`, `case` or `page`.
- A link to the home page or a case study swaps through Barba: on the click
  the old page breaks up into code over the next one's colour, while Barba
  fetches it
  (`src/utils/page-dissolve.ts`). It starts on the click itself, before
  anything else (`startDissolve()`): a worker draws it on a canvas over the
  page, so nothing the page is busy with can hold it up.
- The old page stays just as it is, untouched, until that paper covers all of
  it (`dissolved()`); only then is it taken away, unseen, and the canvas's
  paper with it (`clearPaper()`). Nothing before that may hide the page or
  turn anything white: it shows as a flash.
- The next page doesn't wait for that. Both are in the document for a moment:
  the next one is laid over the dissolve (`is-arriving`: over the screen, no
  background of its own) and, from `OVERLAP` of the way on, its first screen comes in
  part by part (ScrollReveal), without the `LEAD` of a page opened directly,
  while the old one's pieces still fly. (Going out of
  the middle, the screen's edges go last, so it waits until it has taken its
  place and all is settled, `SETTLES_FIRST`: nothing heavy falls while it
  rises.) Meanwhile `document.querySelector()`
  and the like skip the old page (`lookPast()`), so a part that starts finds
  only the next one's elements; the old page's cleanups run once it has gone
  (`handOver()`). A part that measures the page's own scroll as it starts
  wraps that in `onceAlone()`: until the pages have swapped, the scroll is
  still the old one's.
- No view transitions for this: in a recording from Zen (Firefox's engine) the
  old page's picture never showed, so the screen was white from the click on.
- The dissolve starts softly, or it shows as a flicker. Its cells set off one
  after another, evenly, over `SPREAD`, each fading over `FADE` on `osmo-soft`
  (Osmo's ease, joined only a little way in): never one ease over the whole
  screen, which turns most of it white at once, in its quick middle. The next
  page's first screen runs on `osmo-rise`, joined further in. The hover
  tooltip (`ScrambleCursor`) fades on the click.
- A page reached this way opens at its top, the home page and the browser's
  back button included.
- Barba leaves alone links to other pages (they load in full), links within
  the page, links that open a modal, links inside a dialog and anything inside
  `[data-no-swap]`.
- A page change brings in what the next page has that the current one
  doesn't: its styles before it shows, its scripts once it is in, then the
  lifecycle's start, a few parts a frame so the dissolve stays smooth. Styles of pages left stay, scoped to their own parts.
- The dissolve is set out ahead, while the page is idle, so a click starts it
  at once; in a browser that can't draw in a worker, or with reduced motion,
  pages change straight away.
- Clicks are ignored while a change runs (`preventRunning`).
- Lenis, and anything else site-wide, is created once per visit, never per
  page. Lenis stops during a change and starts again after it.

## Bringing in an Osmo resource

Osmo resources come as HTML, CSS and JS written for Webflow or plain pages. One
becomes a Lumos component only once the site uses it: Osmo's license allows
resources in finished projects but not a stored library of them. So this
repository never holds reference copies or the course boilerplate, and stays
private while it holds Osmo code, since publishing it would redistribute that
code.

1. Paste the resource's HTML, CSS and JS in. The vault is behind a login, so a
   link alone can't be read.
2. Build the markup from Lumos components where they fit — `Heading`,
   `Button`, `Img` — and give the rest Lumos class names, per LUMOS.md.
3. Convert the CSS with LUMOS.md's checklist: `rem` rather than `px`, values
   from `src/styles/base.css`, the component's own `<style is:global>` under
   `@layer components`.
4. Rewrite the script to the checklist above.
5. Make settings that vary per use — speed, direction, delay — props, handed to
   the script as `data-` attributes.
6. Name the Osmo resource in the commit that adds it, so it can be found in the
   vault again.

## Barba in Astro

Barba swaps only the page content, while Astro gives each page the CSS and
scripts its own components need. `Barba` makes up for it, so components stay
as LUMOS.md has them, each carrying its own:

- **Styles:** the next page's `<link rel="stylesheet">` and `<style>` in the
  head that this page doesn't have are added, and waited for, before it shows.
- **Scripts:** its module scripts are imported (the browser runs each module
  once per visit, by address); their parts start through `onPage()` when
  `astro:page-load` is sent.
- **Head:** Barba sets the title; the description, the canonical address and
  the theme class on `<html>` follow the next page.

Osmo's boilerplate maps onto it like this:

| Osmo's boilerplate           | Here                                                 |
| ---------------------------- | ---------------------------------------------------- |
| `initOnceFunctions`          | notes the first page's scripts                       |
| `initBeforeEnterFunctions`   | the next page's styles, description and scripts      |
| `initAfterEnterFunctions`    | its scripts run, then `astro:page-load`              |
| `afterLeave` (kill triggers) | the lifecycle's cleanups, `astro:before-swap`        |
| `resetPage`                  | the next page into the flow, scrolled to the top     |
| `applyThemeFrom`             | the `theme-…` class from the next page's `<html>`    |

## Scripts that still run only once

Dropdown, Marquee, Slider, Tabs and Range (Lumos components) wire
themselves up once at load, outside `onPage()`. They are only on pages that
always load in full (the components page), so Barba never swaps them in. Move
one onto `onPage()` before it goes on the home page or a case study.
