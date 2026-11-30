import { expect, test } from '@playwright/test';

// The middleware skips every path under `/api`, so the locale header is never
// set there. The bare `/api` path used to reach the locale pages instead of the
// API catch-all: Next.js rendered it as the homepage for a locale called "api",
// and the 404 page failed on the missing locale header (DEV-25074).

for (const path of ['/api', '/api?query=1', '/api/unknown-route']) {
    test(`${path} answers like an unknown API route`, async ({ request }) => {
        const response = await request.get(path, { maxRedirects: 0 });

        expect(response.status()).toBe(404);
        expect(await response.text()).toBe('404 Not Found');
    });
}
