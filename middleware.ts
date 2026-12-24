import { Environment, Locale } from '@prezly/theme-kit-nextjs';
import { IntlMiddleware, withErrorResponse } from '@prezly/theme-kit-nextjs/middleware';
import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';

import { configureAppRouter, initPrezlyClient } from '@/adapters/server';
import { isNotFoundRewrite, markNotFoundRewrite } from './src/adapters/server/not-found-rewrite';
import {
    isPublicNotFoundCandidate,
    observePublicStoryLookup,
    PUBLIC_NOT_FOUND_HEADER,
    PUBLIC_NOT_FOUND_POLICY,
} from './src/adapters/server/public-not-found-cache';
// Imported directly: the utils barrel would pull Node-only helpers into the
// Edge middleware bundle.
import {
    applyBasePath,
    type BasePathConfig,
    createToLocaleSlug,
    isReverseProxyConfigured,
    parseBasePathConfig,
    removeBasePath,
    resolveLocaleCode,
    stripBasePath,
} from './src/utils/basePath';

import {
    HOMEPAGE_REDIRECTS_ENV,
    homepageRedirectResponse,
    parseHomepageRedirects,
    resolveHomepageRedirect,
} from './src/utils/homepageRedirect';
import {
    GALLERY_PREVIEW_CACHE_CONTROL,
    GALLERY_PREVIEW_HEADER,
    isGalleryPreviewPath,
} from './src/utils/galleryPreview';
import {
    canRedirectToCanonicalStorySlug,
    extractLegacyLocaleStorySlug,
} from './src/utils/legacyLocaleStoryRedirect';
import { isPublicFile } from './src/utils/publicFiles';

function parseNewsroomLocalesFromHeaders(headers: Headers): Locale.Code[] | undefined {
    const header = headers.get('X-Newsroom-Locales');

    if (!header) {
        return undefined;
    }

    const locales = header
        .split(',')
        .filter(Boolean)
        .map((code) => code.trim())
        .map((code) => Locale.from(code).code);

    if (locales.length === 0) {
        return undefined;
    }

    return locales;
}

async function retrieveNewsroomLocalesFromApi(headers: Headers) {
    const { contentDelivery } = initPrezlyClient(headers);

    const languages = await contentDelivery.languages();
    const prioritizedLanguages = [...languages].sort(
        (a, b) =>
            -cmp(a.is_default, b.is_default) || // prefer default
            -cmp(a.public_stories_count, b.public_stories_count) || // prefer more used languages
            cmp(a.code, b.code), // order by code afterward
    );

    return prioritizedLanguages.map((lang) => lang.code);
}

/** Per-newsroom settings from `X-Prezly-Env`, over process env (for local development). */
function readThemeEnv(headers: Headers): Record<string, unknown> {
    return Environment.combine(process.env, headers.get('X-Prezly-Env')) as Record<string, unknown>;
}

/**
 * Reverse-proxy path settings, delivered per newsroom in `X-Prezly-Env` (with
 * process env as the fallback, for local development). All empty for a normal
 * newsroom, which leaves every path unchanged.
 */
function readBasePathConfig(headers: Headers): BasePathConfig {
    const env = readThemeEnv(headers);
    const read = (name: string) => (typeof env[name] === 'string' ? env[name] : undefined);

    return parseBasePathConfig({
        THEME_BASE_PATH: read('THEME_BASE_PATH'),
        THEME_LOCALE_SUBDIR: read('THEME_LOCALE_SUBDIR'),
        THEME_LOCALE_SLUG_FORMAT: read('THEME_LOCALE_SLUG_FORMAT'),
    });
}

/**
 * Legacy reverse proxies strip the `/<culture>/news/` prefix and pass the
 * request culture in `X-Prezly-Reverse-Proxy-Culture` instead.
 */
function resolveReverseProxyCulture(
    headers: Headers,
    locales: Locale.Code[],
): Locale.Code | undefined {
    const header = headers.get('X-Prezly-Reverse-Proxy-Culture');
    if (!header) return undefined;
    try {
        const code = Locale.from(header.trim()).code;
        return locales.includes(code) ? code : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Next.js treats a multipart POST without a `Next-Action` header as a
 * no-JavaScript Server Action form. Bea has no such forms (its Server Actions
 * are called from JavaScript, with the header), so Next.js always fails these
 * requests with a 500 and reports them to Sentry. Bots send them to any page.
 */
function isMultipartPostWithoutServerAction(request: NextRequest) {
    return (
        request.method === 'POST' &&
        !request.headers.has('next-action') &&
        (request.headers.get('content-type') ?? '').startsWith('multipart/form-data')
    );
}

/**
 * Next.js 15 copies every query parameter onto the `searchParams` promise it gives to pages,
 * skipping only names such as `then`, `catch` and `finally`. A `constructor` parameter replaces
 * the promise's `constructor` with a string, so `await props.searchParams` throws "The
 * .constructor property is not an object" and the page fails with a 500 (Sentry issue
 * THEMES-NEXTJS-AMT). Bots send it to any page. API route handlers skip the middleware and read
 * a plain `URLSearchParams`, so they are not affected.
 */
function hasConstructorSearchParam(request: NextRequest) {
    return request.nextUrl.searchParams.has('constructor');
}

/**
 * The middleware must never throw. When it throws (for example when the Prezly API is
 * down), Next.js sends its 500 page and, for a compressed response, then also renders the
 * not-found page into the response it already sent. That render fails with "Cannot append
 * headers after they are sent to the client" (DEV-25119).
 *
 * Instead, answer with a 503 and `Retry-After` when the Prezly API is unavailable, and with a
 * 500 for other errors. The error does not reach Next.js, so report it here.
 */
export const middleware = withErrorResponse(handleRequest, {
    onError(error, { status }) {
        console.error(error);
        Sentry.captureException(error, { tags: { middleware_response_status: String(status) } });
    },
});

async function handleRequest(request: NextRequest) {
    if (isMultipartPostWithoutServerAction(request)) {
        return new NextResponse(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    if (hasConstructorSearchParam(request)) {
        return new NextResponse(null, { status: 400 });
    }

    const basePathConfig = readBasePathConfig(request.headers);
    const originalPathname = request.nextUrl.pathname;
    const strippedPathname = stripBasePath(originalPathname, basePathConfig);
    const isPrefixed = strippedPathname !== originalPathname;

    // IntlMiddleware would treat a file in `public/` as an unknown route and
    // rewrite it to a 404.
    if (isPublicFile(strippedPathname)) {
        if (!isPrefixed) return NextResponse.next();
        const nextUrl = request.nextUrl.clone();
        nextUrl.pathname = strippedPathname;
        return NextResponse.rewrite(nextUrl);
    }

    // API calls and the sitemap are tunnelled through the reverse-proxy prefix
    // (e.g. /<locale>/news/api/stories, a path the customer's proxy forwards).
    // Rewrite them straight to their handlers: IntlMiddleware would treat the
    // unknown route as a 404.
    if (
        isPrefixed &&
        (strippedPathname.startsWith('/api/') || strippedPathname === '/sitemap.xml')
    ) {
        const nextUrl = request.nextUrl.clone();
        nextUrl.pathname = strippedPathname;
        return NextResponse.rewrite(nextUrl);
    }

    // Derive the marker ourselves; never trust a caller-supplied value.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete(GALLERY_PREVIEW_HEADER);
    const isGalleryPreview = isGalleryPreviewPath(strippedPathname);
    if (isGalleryPreview) requestHeaders.set(GALLERY_PREVIEW_HEADER, '1');
    let effectiveRequest = new NextRequest(request, { headers: requestHeaders });
    if (isPrefixed) {
        const nextUrl = request.nextUrl.clone();
        nextUrl.pathname = strippedPathname;
        // Request fields such as method, body and signal are inherited getters.
        // Pass the sanitized request directly so they survive the URL rewrite.
        effectiveRequest = new NextRequest(nextUrl, effectiveRequest);
    }

    const locales =
        parseNewsroomLocalesFromHeaders(request.headers) ??
        (await retrieveNewsroomLocalesFromApi(request.headers));

    // The newsroom default is expected to be the first in the list. A locale in
    // the path and story routes' `resolveLocale` still take precedence over the
    // legacy reverse-proxy culture header, which only reverse-proxy newsrooms
    // honour: any client can send it.
    const defaultLocale =
        (isReverseProxyConfigured(basePathConfig)
            ? resolveReverseProxyCulture(request.headers, locales)
            : undefined) ?? locales[0];

    // Crisis mode: the homepage and its language versions go to the live site.
    // Checked before the locale handling, so `/en` redirects in one step.
    const homepageRedirects = parseHomepageRedirects(
        readThemeEnv(request.headers)[HOMEPAGE_REDIRECTS_ENV],
    );
    if (homepageRedirects && (request.method === 'GET' || request.method === 'HEAD')) {
        const target = resolveHomepageRedirect(strippedPathname, {
            redirects: homepageRedirects,
            locales,
            defaultLocale,
        });
        if (target) {
            return homepageRedirectResponse(target, request.nextUrl);
        }
    }

    const { localeSlugFormat } = basePathConfig;
    const toLocaleSlug = createToLocaleSlug(localeSlugFormat) as
        | ((code: Locale.Code) => Locale.UrlSlug)
        | undefined;

    let confirmedNotFound = false;
    let storyRouteMatched = false;
    const eligible = isPublicNotFoundCandidate(effectiveRequest, process.env.PREZLY_MODE);

    async function lookupPublicStory(slug: string) {
        const result = await observePublicStoryLookup((fetch) => {
            const { contentDelivery } = initPrezlyClient(request.headers, {
                fetch,
                // Use one stable scope for ALL public-slug middleware lookups,
                // so eligible and bypassed requests share successful cache entries.
                // Unobserved/coalesced null results cannot grant the policy.
                requestScope: PUBLIC_NOT_FOUND_POLICY,
            });
            return contentDelivery.story({ slug });
        });
        confirmedNotFound = eligible && result.confirmedNotFound;
        return result.story;
    }

    const router = configureAppRouter({
        async resolveStoryLocale(slug) {
            storyRouteMatched = true;
            const story = await lookupPublicStory(slug);
            return story?.culture.code;
        },
    });

    const intlResponse = await IntlMiddleware.handle(effectiveRequest, {
        router,
        locales,
        defaultLocale,
        toLocaleSlug,
    });
    // An unmatched path (a rejected slug or a path no route accepts) is
    // rewritten to the `_error404` sentinel. Before marking it as a 404,
    // check whether it is a legacy locale-prefixed story URL (`/:locale/:slug`)
    // from the Pages Router era; if the story exists, 301-redirect to `/:slug`.
    // Otherwise mark the rewrite so the story page can answer 404 without a
    // lookup (a story slug that is literally `_error404` matched the story
    // route and is left unmarked).
    let response: NextResponse;
    let legacyRedirected = false;
    if (!storyRouteMatched && isNotFoundRewrite(intlResponse)) {
        const legacySlug =
            request.method === 'GET' || request.method === 'HEAD'
                ? extractLegacyLocaleStorySlug(strippedPathname, locales)
                : undefined;
        const legacyStory = legacySlug ? await lookupPublicStory(legacySlug) : undefined;
        if (legacyStory && canRedirectToCanonicalStorySlug(legacyStory.slug, locales)) {
            const redirectUrl = effectiveRequest.nextUrl.clone();
            redirectUrl.pathname = applyBasePath(
                `/${encodeURIComponent(legacyStory.slug)}`,
                basePathConfig,
                legacyStory.culture.code,
            );
            response = NextResponse.redirect(redirectUrl, 301);
            legacyRedirected = true;
        } else {
            response = markNotFoundRewrite(effectiveRequest, intlResponse);
        }
    } else {
        response = intlResponse;
    }
    response.headers.delete(PUBLIC_NOT_FOUND_HEADER);
    if (confirmedNotFound) {
        response.headers.set(PUBLIC_NOT_FOUND_HEADER, PUBLIC_NOT_FOUND_POLICY);
    }
    if (isPrefixed && !legacyRedirected) {
        const [requestSegment] = removeBasePath(originalPathname, basePathConfig.basePath)
            .split('/')
            .filter(Boolean);
        const requestLocale = requestSegment
            ? resolveLocaleCode(requestSegment, locales)
            : undefined;
        reapplyBasePathToRedirect(
            response,
            basePathConfig,
            effectiveRequest,
            locales,
            requestLocale,
        );
    }
    if (!isGalleryPreview && !request.headers.has(GALLERY_PREVIEW_HEADER)) return response;

    // Forward the preview marker through the locale rewrite to the root layout.
    // Next's request override headers preserve IntlMiddleware's own overrides.
    if (!response.headers.has('x-middleware-override-headers')) {
        const forwarding = NextResponse.next({ request: { headers: requestHeaders } });
        forwarding.headers.forEach((value, name) => {
            if (
                name.startsWith('x-middleware-request-') ||
                name === 'x-middleware-override-headers'
            ) {
                response.headers.set(name, value);
            }
        });
    }
    const overridden = new Set(
        (response.headers.get('x-middleware-override-headers') ?? '').split(',').filter(Boolean),
    );
    overridden.add(GALLERY_PREVIEW_HEADER);
    response.headers.set('x-middleware-override-headers', [...overridden].join(','));
    if (isGalleryPreview) {
        response.headers.set(`x-middleware-request-${GALLERY_PREVIEW_HEADER}`, '1');
        response.headers.set('Cache-Control', GALLERY_PREVIEW_CACHE_CONTROL);
        response.headers.set('X-Robots-Tag', 'noindex, nofollow');
        response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        response.headers.delete(PUBLIC_NOT_FOUND_HEADER);
    } else {
        response.headers.delete(`x-middleware-request-${GALLERY_PREVIEW_HEADER}`);
    }
    return response;
}

/** Puts the stripped reverse-proxy prefix back on a same-origin redirect. */
function reapplyBasePathToRedirect(
    response: NextResponse,
    config: BasePathConfig,
    request: NextRequest,
    locales: Locale.Code[],
    requestLocale: Locale.Code | undefined,
) {
    const location = response.headers.get('location');
    if (!location) return;

    try {
        const url = new URL(location, request.nextUrl);
        if (url.origin !== request.nextUrl.origin) return;

        // Look the subdir up by the locale code, not by its spelling in the URL
        // (`nl-be` for `nl_BE`), or a per-locale subdir would be lost. A short
        // slug (`nl`) can't be resolved on its own, so fall back to the locale
        // the request was made in.
        const [firstSegment] = url.pathname.split('/').filter(Boolean);
        const localeCode = firstSegment
            ? (resolveLocaleCode(firstSegment, locales) ?? requestLocale ?? firstSegment)
            : requestLocale;
        url.pathname = applyBasePath(url.pathname, config, localeCode);
        response.headers.set('location', url.toString());
    } catch {
        // Malformed Location header: leave it unchanged.
    }
}

export const config = {
    matcher: [
        /*
         * Match all request paths except for the ones starting with:
         * - api (API routes)
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - robots.txt
         * - sitemap.xml
         * - favicon.ico
         *
         * Note: `api` is anchored with `(?:/|$)` so that only the `/api` segment
         * is excluded — without it, story slugs that merely start with "api"
         * (e.g. `/apidya-...`) would bypass the middleware and skip locale
         * rewriting, causing the slug to be treated as a locale code (500).
         */
        '/((?!api(?:/|$)|_next/static|_next/image|favicon\\.ico$|sitemap\\.xml$|robots\\.txt$).*)',
    ],
};

function cmp(a: boolean, b: boolean): number;
function cmp(a: number, b: number): number;
function cmp(a: string, b: string): number;
function cmp<T extends number | boolean>(a: T, b: T): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}
