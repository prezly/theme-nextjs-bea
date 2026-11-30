// Optional catch-all, so it also answers the bare `/api` path. The middleware
// skips `/api`, so without this route Next.js renders `/api` as the homepage for
// a locale called "api" (DEV-25074).
export function GET() {
    return new Response('404 Not Found', {
        status: 404,
        statusText: 'Not Found',
    });
}
