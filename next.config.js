const withBundleAnalyzer = require('@next/bundle-analyzer')({
    enabled: process.env.ANALYZE === 'true',
});
const withThemeKitConfig = require('@prezly/theme-kit-nextjs/next-config').createNextConfig();
const { withSentryConfig } = require('@sentry/nextjs/config');
const fs = require('fs');
const path = require('path');

const globalSassImports = `\
    @use "src/styles/variables" as *;
    @use "src/styles/mixins" as *;
`;

// Reverse-proxy deployments sit behind a customer proxy that only forwards page
// paths, so `/_next/*` must load from a Prezly asset host instead. Next.js reads
// this at build time (JS chunks) and at runtime (CSS, fonts, bootstrap scripts),
// so set it in both. Leave unset for normal deployments.
const assetPrefix = process.env.NEXT_PUBLIC_ASSET_PREFIX || undefined;

// URL paths of the files in `public/`, for the middleware to let through.
function listPublicFiles() {
    const publicDir = path.join(__dirname, 'public');
    if (!fs.existsSync(publicDir)) return [];

    return fs
        .readdirSync(publicDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(publicDir, path.join(entry.parentPath, entry.name)))
        .map((file) => encodeURI(`/${file.split(path.sep).join('/')}`));
}

const moduleExports = withBundleAnalyzer(
    withThemeKitConfig({
        assetPrefix,
        env: {
            PREZLY_MODE: process.env.PREZLY_MODE,
            THEME_PUBLIC_FILES: JSON.stringify(listPublicFiles()),
        },
        images: {
            loader: 'custom',
        },
        sassOptions: {
            includePaths: [path.join(__dirname, 'src', 'styles')],
            prependData: globalSassImports,
        },
        webpack(config) {
            config.module.rules.push({
                test: /\.svg$/,
                use: ['@svgr/webpack'],
            });

            return config;
        },
    }),
);

const sentryWebpackPluginOptions = {
    // Additional config options for the Sentry Webpack plugin. Keep in mind that
    // the following options are set automatically, and overriding them is not
    // recommended:
    //   release, url, org, project, authToken, configFile, stripPrefix,
    //   urlPrefix, include, ignore
    // silent: true, // Suppresses all logs
    // For all available options, see:
    // https://github.com/getsentry/sentry-webpack-plugin#options.
};

const SENTRY_DSN = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

// TODO: Remove `process.env.VERCEL !== '1'` part when Sentry/Vercel errors are fixed
const IS_SENTRY_ENABLED =
    process.env.NODE_ENV === 'production' && process.env.VERCEL !== '1' && SENTRY_DSN;

// Make sure adding Sentry options is the last code to run before exporting, to
// ensure that your source maps include changes from all other Webpack plugins
module.exports = IS_SENTRY_ENABLED
    ? withSentryConfig(moduleExports, sentryWebpackPluginOptions)
    : moduleExports;
