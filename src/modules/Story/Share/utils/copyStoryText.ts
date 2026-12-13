const DEFAULT_ARTICLE_SELECTOR = 'article';

type TagName = string;
type Attribute = string;
const ELEMENTS_ATTRIBUTES_WHITELIST: Record<TagName, Attribute[]> = {
    A: ['href', 'target'],
};

/**
 * Copies the story as rich text with a plain-text alternative, or as plain text alone when the
 * browser refuses that. Resolves to whether anything was copied and never rejects: browsers
 * refuse clipboard access without the permission or when the page is not focused (Sentry issues
 * THEMES-NEXTJS-7MT, THEMES-NEXTJS-8ZX, THEMES-NEXTJS-4J9).
 */
export async function copyStoryText(
    articleElementSelector = DEFAULT_ARTICLE_SELECTOR,
): Promise<boolean> {
    const element = document.querySelector<HTMLElement>(articleElementSelector);

    if (!element) {
        return false;
    }

    try {
        const html = getArticleHtml(element);

        const clipboardItem = new ClipboardItem({
            'text/html': html && new Blob([html], { type: 'text/html' }),
            'text/plain': import('./getArticleText')
                .then(({ getArticleText }) => getArticleText(element))
                .catch(() => element.innerText)
                .then((text) => {
                    if (!text) {
                        return '';
                    }

                    return new Blob([text], { type: 'text/plain' });
                }),
        });

        // Safari only allows a clipboard write that starts in the click handler itself, so nothing
        // may be awaited before this call. That is why the plain text above is a promise.
        await navigator.clipboard.write([clipboardItem]);
        return true;
    } catch {
        return writePlainText(element.innerText);
    }
}

async function writePlainText(text: string): Promise<boolean> {
    if (!text) {
        return false;
    }

    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

function getArticleHtml(element: HTMLElement): string {
    const clonedElement = element.cloneNode(true) as HTMLElement;

    clonedElement.querySelectorAll(':empty').forEach((child) => {
        child.remove();
    });

    clonedElement.querySelectorAll('*').forEach((child) => {
        const whitelist: string[] = ELEMENTS_ATTRIBUTES_WHITELIST[child.nodeName] ?? [];

        Array.from(child.attributes).forEach((attribute) => {
            if (whitelist.includes(attribute.name)) {
                return;
            }

            child.removeAttribute(attribute.name);
        });
    });

    return clonedElement.innerHTML;
}
