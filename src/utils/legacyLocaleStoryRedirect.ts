import { type Locale, Routing } from '@prezly/theme-kit-nextjs';

import { isPossibleStorySlug } from './isPossibleStorySlug';

/**
 * Single-segment root paths claimed by non-story routes in `configureAppRouter`
 * or Next.js middleware matcher. A story whose canonical slug matches one of
 * these (or a supported locale slug) cannot be served at `/:slug`.
 */
const RESERVED_ROOT_SEGMENTS: ReadonlySet<string> = new Set([
    'api',
    'category',
    'feed',
    'media',
    'privacy-policy',
    's',
    'search',
    'tag',
]);

/**
 * Extracts the story slug from a legacy Pages Router locale-prefixed story URL
 * (`/:localeSlug/:slug`), or `undefined` when the path does not have that shape.
 *
 * Older Pages Router themes served stories at both `/:slug` and `/:localeSlug/:slug`,
 * so search engines still hold locale-prefixed story URLs. App Router themes only
 * route stories at `/:slug`. Call this only after the main router has rejected the
 * path (so fixed routes like `/fr/media` and `/fr/search` are already handled).
 */
export function extractLegacyLocaleStorySlug(
    pathname: string,
    locales: Locale.Code[],
): string | undefined {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length !== 2) return undefined;

    const [localeSegment, rawSlug] = segments as [string, string];
    if (!Routing.matchLocaleSlug(localeSegment as Locale.AnySlug, locales)) {
        return undefined;
    }

    if (!isPossibleStorySlug(rawSlug)) {
        return undefined;
    }

    return decodeURIComponent(rawSlug);
}

/**
 * Whether `/:slug` actually routes to the story page rather than a locale
 * homepage or a fixed non-story route. Prevents issuing a permanent 301 to the
 * wrong page if a story's canonical slug collides with a reserved segment.
 */
export function canRedirectToCanonicalStorySlug(slug: string, locales: Locale.Code[]): boolean {
    if (!isPossibleStorySlug(slug)) return false;
    if (RESERVED_ROOT_SEGMENTS.has(slug)) return false;
    if (Routing.matchLocaleSlug(slug as Locale.AnySlug, locales)) return false;
    return true;
}
