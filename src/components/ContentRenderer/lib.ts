// Story content can hold URLs without a scheme, for example "youtu.be/abc".
// `new URL()` throws on those, so add a scheme before parsing.
export function toAbsoluteUrl(url: string): string {
    if (url.includes('://')) {
        return url;
    }

    if (url.startsWith('//')) {
        return `http:${url}`;
    }

    return `http://${url}`;
}

// A URL that cannot be parsed is not a Prezly URL. Throwing here takes down the whole story page.
export function isPrezlyUrl(url: string): boolean {
    try {
        const { hostname } = new URL(toAbsoluteUrl(url));
        return hostname.endsWith('.prezly.com');
    } catch {
        return false;
    }
}
