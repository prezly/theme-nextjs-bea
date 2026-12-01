import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test } from '@playwright/test';
import { NextRequest } from 'next/server';

import { middleware } from '../middleware';

// The middleware looks up story pages in the Prezly API. When the API is down, that lookup
// throws. A middleware that throws makes Next.js send its 500 page and, for a compressed
// response, then render the not-found page into the response it already sent. That render
// fails with "Cannot append headers after they are sent to the client" (DEV-25119).
// The middleware now answers by itself.

// The locales header keeps the languages lookup out, so the story lookup is the API call.
const LOCALES = 'en,nl_BE';
const STORY_URL = 'https://press.example.test/some-story';

/** Runs `check` against a stand-in for the Prezly API that answers every request with `status`. */
async function withApi(status: number, check: (baseUrl: string) => Promise<void>) {
    const api = createServer((_request, response) => {
        response.writeHead(status, { 'Content-Type': 'text/plain' });
        response.end('API stand-in');
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    try {
        await check(`http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    } finally {
        await new Promise((resolve) => api.close(resolve));
    }
}

/** An API address that refuses connections, as during a network or DNS failure. */
async function unreachableApi() {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));
    return `http://127.0.0.1:${port}`;
}

function storyRequest(apiBaseUrl: string) {
    return new NextRequest(STORY_URL, {
        headers: {
            'X-Newsroom-Locales': LOCALES,
            'X-Prezly-Env': JSON.stringify({
                PREZLY_ACCESS_TOKEN: 'test-token',
                PREZLY_NEWSROOM_UUID: '11111111-2222-3333-4444-555555555555',
                PREZLY_API_BASEURL: apiBaseUrl,
            }),
        },
    });
}

test('a story page answers 503 with Retry-After when the API answers 503', async () => {
    await withApi(503, async (apiBaseUrl) => {
        const response = await middleware(storyRequest(apiBaseUrl));

        expect(response.status).toBe(503);
        expect(response.headers.get('retry-after')).toBe('30');
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
        expect(response.headers.get('x-middleware-rewrite')).toBeNull();
        expect(await response.text()).toContain('Temporarily unavailable');
    });
});

test('a story page answers 503 when the API cannot be reached', async () => {
    const response = await middleware(storyRequest(await unreachableApi()));

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('30');
});

test('a story page answers 500 when the API rejects the access token', async () => {
    await withApi(401, async (apiBaseUrl) => {
        const response = await middleware(storyRequest(apiBaseUrl));

        expect(response.status).toBe(500);
        expect(response.headers.get('retry-after')).toBeNull();
        expect(response.headers.get('cache-control')).toBe('no-store');
    });
});
