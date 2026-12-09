import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test } from '@playwright/test';
import { NextRequest } from 'next/server';

import { middleware } from '../middleware';
import {
    NOT_FOUND_REQUEST_HEADER,
    NOT_FOUND_REQUEST_VALUE,
} from '../src/adapters/server/not-found-rewrite';
import {
    PUBLIC_NOT_FOUND_HEADER,
    PUBLIC_NOT_FOUND_POLICY,
} from '../src/adapters/server/public-not-found-cache';
import { extractLegacyLocaleStorySlug } from '../src/utils/legacyLocaleStoryRedirect';

const LOCALES = ['nl_BE', 'fr_BE', 'en'] as const;
const LOCALES_HEADER = LOCALES.join(',');
const NEWSROOM_UUID = '11111111-2222-3333-4444-555555555555';

test.describe('extractLegacyLocaleStorySlug', () => {
    test('extracts the slug for supported short and full locale prefixes', () => {
        expect(
            extractLegacyLocaleStorySlug(
                '/fr/plus-que-jamais-une-cooperative',
                [...LOCALES],
            ),
        ).toBe('plus-que-jamais-une-cooperative');
        expect(extractLegacyLocaleStorySlug('/fr-be/my-story', [...LOCALES])).toBe('my-story');
        expect(extractLegacyLocaleStorySlug('/fr_BE/my-story', [...LOCALES])).toBe('my-story');
        expect(extractLegacyLocaleStorySlug('/nl/my-story', [...LOCALES])).toBe('my-story');
        expect(extractLegacyLocaleStorySlug('/en/my-story', [...LOCALES])).toBe('my-story');
    });

    test('decodes percent-encoded slugs', () => {
        expect(extractLegacyLocaleStorySlug('/fr/d%C3%A9c%C3%A8s-story', [...LOCALES])).toBe(
            'décès-story',
        );
    });

    test('ignores unsupported locales, wrong segment counts, and impossible slugs', () => {
        expect(extractLegacyLocaleStorySlug('/de/my-story', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/unknown/my-story', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/my-story', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/fr', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/fr/a/b', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/fr/.env', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/fr/bundle.js', [...LOCALES])).toBeUndefined();
        expect(extractLegacyLocaleStorySlug('/fr/%zz', [...LOCALES])).toBeUndefined();
    });
});

interface MockApiOptions {
    stories: Record<string, { slug: string; cultureCode?: string }>;
}

async function withMockApi(
    { stories }: MockApiOptions,
    check: (apiBaseUrl: string, requests: string[]) => Promise<void>,
) {
    const requests: string[] = [];
    const api = createServer((req, res) => {
        const url = req.url ?? '';
        requests.push(url);

        const match = Object.entries(stories).find(([requestedSlug]) =>
            url.includes(encodeURIComponent(requestedSlug)),
        );
        if (match) {
            const [, story] = match;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    story: {
                        uuid: 'story-uuid-1',
                        slug: story.slug,
                        visibility: 'public',
                        status: 'published',
                        culture: { code: story.cultureCode ?? 'fr_BE' },
                    },
                }),
            );
            return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Not Found', status: 'error' }));
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    try {
        await check(`http://127.0.0.1:${(api.address() as AddressInfo).port}`, requests);
    } finally {
        await new Promise((resolve) => api.close(resolve));
    }
}

function makeRequest(
    path: string,
    apiBaseUrl: string,
    options: { method?: string; themeEnv?: Record<string, string> } = {},
) {
    return new NextRequest(`https://press.example.test${path}`, {
        method: options.method ?? 'GET',
        headers: {
            'X-Newsroom-Locales': LOCALES_HEADER,
            'X-Prezly-Env': JSON.stringify({
                PREZLY_ACCESS_TOKEN: 'test-token',
                PREZLY_NEWSROOM_UUID: NEWSROOM_UUID,
                PREZLY_API_BASEURL: apiBaseUrl,
                ...options.themeEnv,
            }),
        },
    });
}

test.describe('middleware legacy locale-prefixed story redirects', () => {
    test('301-redirects /fr/<slug> to /<slug> when the story exists', async () => {
        await withMockApi(
            { stories: { 'plus-que-jamais': { slug: 'plus-que-jamais' } } },
            async (apiBaseUrl) => {
                const response = await middleware(
                    makeRequest('/fr/plus-que-jamais', apiBaseUrl),
                );
                expect(response.status).toBe(301);
                expect(response.headers.get('location')).toBe(
                    'https://press.example.test/plus-que-jamais',
                );
                expect(response.headers.get(PUBLIC_NOT_FOUND_HEADER)).toBeNull();
            },
        );
    });

    test('preserves query parameters and redirects to the canonical slug in one hop', async () => {
        await withMockApi(
            { stories: { 'old-slug': { slug: 'canonical-slug' } } },
            async (apiBaseUrl) => {
                const response = await middleware(
                    makeRequest('/fr/old-slug?utm_source=google&ref=1', apiBaseUrl),
                );
                expect(response.status).toBe(301);
                expect(response.headers.get('location')).toBe(
                    'https://press.example.test/canonical-slug?utm_source=google&ref=1',
                );
            },
        );
    });

    test('301-redirects HEAD requests too', async () => {
        await withMockApi(
            { stories: { 'head-story': { slug: 'head-story' } } },
            async (apiBaseUrl) => {
                const response = await middleware(
                    makeRequest('/fr/head-story', apiBaseUrl, { method: 'HEAD' }),
                );
                expect(response.status).toBe(301);
                expect(response.headers.get('location')).toBe(
                    'https://press.example.test/head-story',
                );
            },
        );
    });

    test('keeps 404 rewrite and negative-cache policy when the story does not exist', async () => {
        await withMockApi({ stories: {} }, async (apiBaseUrl, requests) => {
            const response = await middleware(makeRequest('/fr/nonexistent-story', apiBaseUrl));
            expect(requests).toHaveLength(1);
            expect(response.headers.get('location')).toBeNull();
            expect(response.headers.get('x-middleware-rewrite')).toBe(
                'https://press.example.test/fr_BE/_error404',
            );
            expect(response.headers.get(`x-middleware-request-${NOT_FOUND_REQUEST_HEADER}`)).toBe(
                NOT_FOUND_REQUEST_VALUE,
            );
            expect(response.headers.get(PUBLIC_NOT_FOUND_HEADER)).toBe(PUBLIC_NOT_FOUND_POLICY);
        });
    });

    test('does not touch fixed locale routes or call the story API for them', async () => {
        await withMockApi({ stories: {} }, async (apiBaseUrl, requests) => {
            for (const [path, expectedRewrite] of [
                ['/fr', 'https://press.example.test/fr_BE'],
                ['/fr/media', 'https://press.example.test/fr_BE/media'],
                ['/fr/search', 'https://press.example.test/fr_BE/search'],
                ['/fr/category/news', 'https://press.example.test/fr_BE/category/news'],
                ['/fr/privacy-policy', 'https://press.example.test/fr_BE/privacy-policy'],
            ]) {
                const response = await middleware(makeRequest(path, apiBaseUrl));
                expect(response.headers.get('location'), path).toBeNull();
                expect(response.headers.get('x-middleware-rewrite'), path).toBe(expectedRewrite);
            }
            expect(requests).toHaveLength(0);
        });
    });

    test('does not call the API for scanner probes, unknown prefixes, or POST requests', async () => {
        await withMockApi(
            { stories: { 'post-story': { slug: 'post-story' } } },
            async (apiBaseUrl, requests) => {
                for (const [path, method] of [
                    ['/fr/.env', 'GET'],
                    ['/fr/app.js', 'GET'],
                    ['/unknown/foo', 'GET'],
                    ['/de/post-story', 'GET'],
                    ['/fr/post-story', 'POST'],
                ]) {
                    const response = await middleware(makeRequest(path, apiBaseUrl, { method }));
                    expect(response.headers.get('location'), `${method} ${path}`).toBeNull();
                    expect(
                        response.headers.get('x-middleware-rewrite'),
                        `${method} ${path}`,
                    ).toContain('/_error404');
                }
                expect(requests).toHaveLength(0);
            },
        );
    });

    test('reapplies THEME_BASE_PATH on legacy locale-prefixed story redirects', async () => {
        await withMockApi(
            { stories: { 'bp-story': { slug: 'bp-story' } } },
            async (apiBaseUrl) => {
                const response = await middleware(
                    makeRequest('/presscentre/fr/bp-story', apiBaseUrl, {
                        themeEnv: { THEME_BASE_PATH: '/presscentre' },
                    }),
                );
                expect(response.status).toBe(301);
                expect(response.headers.get('location')).toBe(
                    'https://press.example.test/presscentre/bp-story',
                );
            },
        );
    });

    test('applies THEME_LOCALE_SUBDIR and THEME_LOCALE_SLUG_FORMAT on legacy story redirects', async () => {
        await withMockApi(
            {
                stories: {
                    'subdir-story': { slug: 'subdir-story', cultureCode: 'fr_BE' },
                    'nl-only-story': { slug: 'nl-only-story', cultureCode: 'nl_BE' },
                },
            },
            async (apiBaseUrl) => {
                // Global subdir without custom slug format -> `/news/<slug>`
                const withSubdir = await middleware(
                    makeRequest('/fr/subdir-story', apiBaseUrl, {
                        themeEnv: { THEME_LOCALE_SUBDIR: '*:news' },
                    }),
                );
                expect(withSubdir.status).toBe(301);
                expect(withSubdir.headers.get('location')).toBe(
                    'https://press.example.test/news/subdir-story',
                );

                // Per-locale subdir + base path -> `/presscentre/news/<slug>`
                const withPerLocaleSubdir = await middleware(
                    makeRequest('/presscentre/nl/nl-only-story', apiBaseUrl, {
                        themeEnv: {
                            THEME_BASE_PATH: '/presscentre',
                            THEME_LOCALE_SUBDIR: 'nl_BE:news',
                        },
                    }),
                );
                expect(withPerLocaleSubdir.status).toBe(301);
                expect(withPerLocaleSubdir.headers.get('location')).toBe(
                    'https://press.example.test/presscentre/news/nl-only-story',
                );

                // When an explicit slug format is configured, stripBasePath already treats
                // `/<locale>/<slug>` as a reverse-proxy story URL and rewrites it directly.
                const withSubdirAndFormat = await middleware(
                    makeRequest('/fr/subdir-story', apiBaseUrl, {
                        themeEnv: {
                            THEME_LOCALE_SUBDIR: '*:news',
                            THEME_LOCALE_SLUG_FORMAT: 'code',
                        },
                    }),
                );
                expect(withSubdirAndFormat.headers.get('location')).toBeNull();
                expect(withSubdirAndFormat.headers.get('x-middleware-rewrite')).toBe(
                    'https://press.example.test/fr_BE/subdir-story',
                );
            },
        );
    });

    test('keeps 404 rewrite if canonical slug collides with a locale or fixed route', async () => {
        await withMockApi(
            {
                stories: {
                    'collides-locale': { slug: 'en' },
                    'collides-route': { slug: 'media' },
                },
            },
            async (apiBaseUrl) => {
                for (const path of ['/fr/collides-locale', '/fr/collides-route']) {
                    const response = await middleware(makeRequest(path, apiBaseUrl));
                    expect(response.headers.get('location'), path).toBeNull();
                    expect(response.headers.get('x-middleware-rewrite'), path).toBe(
                        'https://press.example.test/fr_BE/_error404',
                    );
                }
            },
        );
    });
});
