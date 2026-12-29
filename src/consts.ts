/** Site name. Appended to every page title and used as `og:site_name`. */
export const SITE_NAME = "Seko";
/** Fallback meta description for pages that don't set their own. */
export const SITE_DESCRIPTION = "The official website of Seko.";
/** Canonical origin. Resolves canonical URLs, social images, and the sitemap. */
export const SITE_URL = "https://seko.design";
/** BCP 47 locale tag used to format dates and numbers. */
export const SITE_LOCALE = "en-US";
/**
 * Routes kept out of search results. Each is excluded from the sitemap and
 * served with a `robots: noindex, nofollow` tag, so the two can't disagree.
 *
 * Surrounding slashes are optional: `"/thanks"`, `"thanks"` and `"/thanks/"`
 * all match the same route.
 */
export const NOINDEX_ROUTES: string[] = [
  "/404",
  "/example-components",
  "/testimonials",
];
/**
 * The Cal.com event people book a call on, as `username/event-slug`. The
 * footer's calendar shows it; https://cal.com/ followed by it is its page.
 */
export const BOOKING_LINK = "serhii-shepel-okkp5g/30min";
