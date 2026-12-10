import { expect, test } from '@playwright/test';

import { isPrezlyUrl } from '../src/components/ContentRenderer/lib';

for (const url of [
    'https://cdn.uc.assets.prezly.com/2f1b0c1e-video.mp4',
    'http://cdn.uc.assets.prezly.com/2f1b0c1e-video.mp4',
    '//cdn.uc.assets.prezly.com/2f1b0c1e-video.mp4',
    'cdn.uc.assets.prezly.com/2f1b0c1e-video.mp4',
]) {
    test(`treats ${JSON.stringify(url)} as a Prezly URL`, () => {
        expect(isPrezlyUrl(url)).toBe(true);
    });
}

for (const url of [
    'https://www.youtube.com/watch?v=jgYfif17jIY',
    'https://prezly.com.example.com/video.mp4',
    'https://example.com/cdn.uc.assets.prezly.com/video.mp4',
]) {
    test(`treats ${JSON.stringify(url)} as a third-party URL`, () => {
        expect(isPrezlyUrl(url)).toBe(false);
    });
}

// Video URLs stored without a scheme used to throw "Invalid URL" and return a 500
// for the whole story page (Sentry issue THEMES-NEXTJS-AM9).
for (const url of ['youtu.be/qp-ctux-l8E', 'www.youtube.com/watch?v=jgYfif17jIY']) {
    test(`treats ${JSON.stringify(url)} as a third-party URL without throwing`, () => {
        expect(isPrezlyUrl(url)).toBe(false);
    });
}

for (const url of ['', '/', 'not a url', undefined, null]) {
    test(`does not throw on ${JSON.stringify(url)}`, () => {
        expect(isPrezlyUrl(url as string)).toBe(false);
    });
}
