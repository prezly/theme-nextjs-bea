/**
 * Whether the path is a file in `public/`. `next.config.js` lists those files at
 * build time. Bea has none, but themes built on top of it do.
 *
 * Only files that exist match: a path that skips the locale routing without one
 * (e.g. the `/apple-touch-icon.png` browsers ask for) would reach the
 * `[localeCode]` routes with its first segment as the locale.
 */
export function isPublicFile(pathname: string): boolean {
    const files: string[] = JSON.parse(process.env.THEME_PUBLIC_FILES || '[]');
    return files.includes(pathname);
}
