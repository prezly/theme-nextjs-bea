import { expect, test } from '@playwright/test';
import { NextRequest } from 'next/server';

import { middleware } from '../middleware';

// Next.js 15 copies every query parameter onto the `searchParams` promise it gives to pages.
// A `constructor` parameter replaces the promise's `constructor`, so `await props.searchParams`
// throws "The .constructor property is not an object" and the page fails with a 500 (Sentry
// issue THEMES-NEXTJS-AMT). Bots send it to any page, so the middleware refuses it instead.

// The locales header keeps the middleware off the API.
const LOCALES = 'en,nl_BE,fr_BE';

function pageRequest(url: string) {
    return new NextRequest(url, { headers: { 'X-Newsroom-Locales': LOCALES } });
}

test('a page URL with a constructor query parameter gets an empty 400', async () => {
    for (const url of [
        'https://example.test/some-story?constructor=1',
        'https://example.test/?constructor',
        'https://example.test/category/news?utm_source=x&constructor=x',
    ]) {
        const response = await middleware(pageRequest(url));

        expect(response.status, url).toBe(400);
        expect(response.headers.get('x-middleware-rewrite'), url).toBeNull();
        expect(await response.text(), url).toBe('');
    }
});

test('a page URL with other query parameters still reaches the page', async () => {
    const response = await middleware(
        pageRequest('https://example.test/category/news?utm_source=x&constructorId=1'),
    );

    expect(response.status).not.toBe(400);
    expect(response.headers.get('x-middleware-rewrite')).toBe(
        'https://example.test/en/category/news?utm_source=x&constructorId=1',
    );
});
