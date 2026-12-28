import { expect, test } from '@playwright/test';
import { NextRequest } from 'next/server';

import { middleware } from '../middleware';

async function run(path: string, themeEnv?: Record<string, string>) {
    const headers: Record<string, string> = { 'X-Newsroom-Locales': 'en,nl_BE' };
    if (themeEnv) headers['X-Prezly-Env'] = JSON.stringify(themeEnv);
    const response = await middleware(new NextRequest(`https://example.test${path}`, { headers }));
    return {
        next: response.headers.get('x-middleware-next'),
        rewrite: response.headers.get('x-middleware-rewrite'),
    };
}

test.describe('files in public/', () => {
    test.beforeEach(() => {
        process.env.THEME_PUBLIC_FILES = JSON.stringify(['/images/logo.svg', '/icon.png']);
    });

    test.afterEach(() => {
        delete process.env.THEME_PUBLIC_FILES;
    });

    test('are served as they are', async () => {
        expect(await run('/images/logo.svg')).toEqual({ next: '1', rewrite: null });
        expect(await run('/icon.png')).toEqual({ next: '1', rewrite: null });
    });

    test('are served behind a reverse-proxy prefix', async () => {
        expect(await run('/presscentre/images/logo.svg', { THEME_BASE_PATH: '/presscentre' })).toEqual(
            { next: null, rewrite: 'https://example.test/images/logo.svg' },
        );
    });

    test('are still a 404 when they do not exist', async () => {
        const { next, rewrite } = await run('/images/missing.svg');
        expect(next).toBeNull();
        expect(rewrite).toContain('/_error404');
    });
});
