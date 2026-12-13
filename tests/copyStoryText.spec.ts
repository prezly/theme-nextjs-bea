import { expect, test } from '@playwright/test';

import { copyStoryText } from '../src/modules/Story/Share/utils/copyStoryText';

// Browsers refuse clipboard access without the permission or when the page is not focused.
// `copyStoryText` used to leave that rejection unhandled (Sentry issues THEMES-NEXTJS-7MT,
// THEMES-NEXTJS-8ZX, THEMES-NEXTJS-4J9) and the Share block said "Copied to clipboard" anyway.
// It now falls back to plain text and resolves to whether anything was copied.

const STORY_TEXT = 'Africa defeats polio';

type ClipboardCall = { method: 'write'; items: unknown[] } | { method: 'writeText'; text: string };

const GLOBALS = ['document', 'navigator', 'ClipboardItem'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();

test.beforeEach(() => {
    for (const name of GLOBALS) {
        originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    }
});

test.afterEach(() => {
    for (const name of GLOBALS) {
        const descriptor = originals.get(name);
        if (descriptor) {
            Object.defineProperty(globalThis, name, descriptor);
        } else {
            delete (globalThis as Record<string, unknown>)[name];
        }
    }
});

function denied(method: string) {
    return Promise.reject(
        new DOMException(
            `Failed to execute '${method}' on 'Clipboard': Write permission denied.`,
            'NotAllowedError',
        ),
    );
}

/** Stands in for the story `<article>`: just enough DOM for `copyStoryText`. */
function fakeArticle(): HTMLElement {
    const element = {
        innerHTML: `<p>${STORY_TEXT}</p>`,
        innerText: STORY_TEXT,
        cloneNode: () => element,
        querySelectorAll: () => [],
    };
    return element as unknown as HTMLElement;
}

function stubBrowser({
    article = fakeArticle(),
    write,
    writeText,
}: {
    article?: HTMLElement | null;
    write: () => Promise<void>;
    writeText: () => Promise<void>;
}) {
    const calls: ClipboardCall[] = [];
    const define = (name: string, value: unknown) =>
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

    define('document', { querySelector: () => article });
    define('ClipboardItem', class {});
    define('navigator', {
        clipboard: {
            write(items: unknown[]) {
                calls.push({ method: 'write', items });
                return write();
            },
            writeText(text: string) {
                calls.push({ method: 'writeText', text });
                return writeText();
            },
        },
    });

    return calls;
}

test('copies rich text and resolves to true when the browser allows it', async () => {
    const calls = stubBrowser({
        write: () => Promise.resolve(),
        writeText: () => Promise.resolve(),
    });

    expect(await copyStoryText()).toBe(true);
    expect(calls.map((call) => call.method)).toEqual(['write']);
});

test('starts the clipboard write before anything is awaited, as Safari requires', async () => {
    const calls = stubBrowser({
        write: () => Promise.resolve(),
        writeText: () => Promise.resolve(),
    });

    const copied = copyStoryText();

    expect(calls.map((call) => call.method)).toEqual(['write']);
    expect(await copied).toBe(true);
});

test('falls back to plain text and resolves to true when the rich text write is refused', async () => {
    const calls = stubBrowser({
        write: () => denied('write'),
        writeText: () => Promise.resolve(),
    });

    expect(await copyStoryText()).toBe(true);
    expect(calls).toEqual([
        { method: 'write', items: [expect.anything()] },
        { method: 'writeText', text: STORY_TEXT },
    ]);
});

test('resolves to false without throwing when the browser refuses both writes', async () => {
    const calls = stubBrowser({
        write: () => denied('write'),
        writeText: () => denied('writeText'),
    });

    expect(await copyStoryText()).toBe(false);
    expect(calls.map((call) => call.method)).toEqual(['write', 'writeText']);
});

test('resolves to false when the page has no story article', async () => {
    const calls = stubBrowser({
        article: null,
        write: () => Promise.resolve(),
        writeText: () => Promise.resolve(),
    });

    expect(await copyStoryText()).toBe(false);
    expect(calls).toEqual([]);
});
