import { expect, test } from '@playwright/test';

import { subtitleFits } from '../src/components/StoryCards/subtitleFits';

test.beforeEach(async ({ page }) => {
    await page.setContent(`
        <style>
            #content { box-sizing: border-box; height: 180px; padding: 24px;
                position: relative; display: flex; flex-direction: column; }
            #content > * { flex-shrink: 0; margin: 0; }
            #content a { position: absolute; inset: 0; }
            #meta { display: none; margin-bottom: 12px; }
            #title { height: 22px; }
            #subtitle { height: 100px; margin-top: 4px; }
        </style>
        <div id="content"><a></a><div id="meta"></div>
            <h3 id="title">Title</h3><p id="subtitle">Subtitle</p></div>
    `);
    await page.addScriptTag({ content: `window.measureSubtitleFits = ${subtitleFits.toString()}` });
});

async function fits(page: import('@playwright/test').Page) {
    return page.evaluate(() => {
        const measure = (window as unknown as { measureSubtitleFits: typeof subtitleFits })
            .measureSubtitleFits;
        return measure(document.getElementById('content')!, document.getElementById('subtitle')!);
    });
}

test('ignores hidden category margins and the link overlay', async ({ page }) => {
    expect(await fits(page)).toBe(true);
    await page.locator('#meta').evaluate((el) => {
        el.style.display = 'block';
        el.style.height = '20px';
    });
    expect(await fits(page)).toBe(false);
});

test('accounts for newly mounted dates', async ({ page }) => {
    expect(await fits(page)).toBe(true);
    await page.locator('#content').evaluate((el) => {
        const date = document.createElement('div');
        date.style.cssText = 'height:20px;margin-top:4px';
        el.append(date);
    });
    expect(await fits(page)).toBe(false);
});

test('can stop fitting after entering flow, then fit again', async ({ page }) => {
    expect(await fits(page)).toBe(true);
    await page.locator('#subtitle').evaluate((el) => {
        el.style.height = '140px';
    });
    expect(await fits(page)).toBe(false);
    expect(await page.locator('#content').evaluate((el) => el.clientHeight)).toBe(180);
    await page.locator('#subtitle').evaluate((el) => {
        el.style.height = '100px';
    });
    expect(await fits(page)).toBe(true);
});
