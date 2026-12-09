import { type Locale, Routing } from '@prezly/theme-kit-nextjs';

import { isPossibleStorySlug } from './isPossibleStorySlug';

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
