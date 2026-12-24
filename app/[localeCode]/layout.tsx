import { Locale, Newsrooms } from '@prezly/theme-kit-nextjs';
import type { Viewport } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { ThemeSettingsProvider } from '@/adapters/client';
import {
    analytics,
    app,
    generateNewsroomUrl,
    generateRootMetadata,
    themeSettings,
} from '@/adapters/server';
import { CategoryImageFallbackProvider } from '@/components/CategoryImage';
import { PreviewPageMask } from '@/components/PreviewPageMask';
import { ScrollToTopButton } from '@/components/ScrollToTopButton';
import { WindowScrollListener } from '@/components/WindowScrollListener';
import { Analytics } from '@/modules/Analytics';
import { Boilerplate } from '@/modules/Boilerplate';
import {
    BroadcastGalleryProvider,
    BroadcastNotificationsProvider,
    BroadcastPageTypesProvider,
    BroadcastPreviewProvider,
    PreviewSettingsProvider,
    BroadcastStoryProvider,
    BroadcastTranslationsProvider,
} from '@/modules/Broadcast';
import { CookieConsentProvider } from '@/modules/CookieConsent';
import { CookieConsent } from '@/modules/CookieConsent/CookieConsent';
import { Footer } from '@/modules/Footer';
import { Branding, JsonLd, Preconnect } from '@/modules/Head';
import { Header } from '@/modules/Header';
import { IntlProvider } from '@/modules/Intl';
import { Notifications } from '@/modules/Notifications';
import { PreviewBar } from '@/modules/PreviewBar';
import { RoutingProvider } from '@/modules/Routing';
import { getNewsroomSiteScripts, SiteHeadScripts, SiteScripts } from '@/modules/SiteScripts';
import { SubscribeForm } from '@/modules/SubscribeForm';

import { GALLERY_PREVIEW_HEADER } from '@/utils';

import { buildOrganizationSchema, sanitizeNewsroom } from '@/utils';

import '@prezly/content-renderer-react-js/styles.css';
import '@prezly/uploadcare-image/build/styles.css';
import 'modern-normalize/modern-normalize.css';
import '@/styles/styles.globals.scss';

import styles from './layout.module.scss';

interface Props {
    params: Promise<{
        localeCode: string;
    }>;
    children: ReactNode;
}

export async function generateViewport(): Promise<Viewport> {
    const settings = await themeSettings();

    return {
        themeColor: settings.header_background_color,
    };
}

export async function generateMetadata(props: Props) {
    const params = await props.params;

    // Guard against an unrecognized locale segment reaching this route (e.g. a
    // path that bypassed the i18n middleware). `Locale.from` throws on invalid
    // input, which would surface as a 500 — a 404 is the correct response here.
    if (!Locale.isValid(params.localeCode)) notFound();

    const newsroom = await app().newsroom();

    const faviconUrl = Newsrooms.getFaviconUrl(newsroom, 180);

    if ((await headers()).get(GALLERY_PREVIEW_HEADER) === '1') {
        return {
            robots: { index: false, follow: false },
            referrer: 'strict-origin-when-cross-origin' as const,
            icons: { shortcut: faviconUrl, apple: faviconUrl },
        };
    }

    return generateRootMetadata(
        {
            locale: Locale.from(params.localeCode).code,
            indexable: !process.env.VERCEL,
        },
        {
            icons: {
                shortcut: faviconUrl,
                apple: faviconUrl,
            },
        },
    );
}

export default async function MainLayout(props: Props) {
    const params = await props.params;

    const { children } = props;

    // See note in `generateMetadata`: 404 rather than 500 on an invalid locale.
    if (!Locale.isValid(params.localeCode)) notFound();

    const { code: localeCode, isoCode, direction } = Locale.from(params.localeCode);
    const { isTrackingEnabled } = analytics();
    const isGalleryPreview = (await headers()).get(GALLERY_PREVIEW_HEADER) === '1';
    const canRenderSiteScripts = isTrackingEnabled && !isGalleryPreview;
    const [newsroom, companyInformation, newsroomUrl] = await Promise.all([
        app().newsroom(),
        app().companyInformation(localeCode),
        generateNewsroomUrl(localeCode),
    ]);
    const siteScripts = canRenderSiteScripts ? getNewsroomSiteScripts(newsroom) : [];

    return (
        <PreviewSettingsProvider>
            <html lang={isoCode} dir={direction}>
                <head>
                    <meta name="og:locale" content={isoCode} />
                    <Preconnect />
                    <Branding />
                    <JsonLd
                        schema={buildOrganizationSchema({
                            newsroom,
                            companyInformation,
                            newsroomUrl,
                        })}
                    />
                    {canRenderSiteScripts && <SiteHeadScripts scripts={siteScripts} />}
                </head>
                <body>
                    <AppContext localeCode={localeCode}>
                        {canRenderSiteScripts && <SiteScripts scripts={siteScripts} />}
                        {isTrackingEnabled && (
                            <Analytics
                                meta={{
                                    newsroom: newsroom.uuid,
                                    tracking_policy: newsroom.tracking_policy,
                                }}
                                trackingPolicy={newsroom.tracking_policy}
                                plausible={{
                                    isEnabled: newsroom.is_plausible_enabled,
                                    siteId: newsroom.plausible_site_id,
                                }}
                                segment={{ writeKey: newsroom.segment_analytics_id }}
                                google={{ analyticsId: newsroom.google_analytics_id }}
                            />
                        )}
                        <Notifications localeCode={localeCode} />
                        <PreviewBar newsroom={sanitizeNewsroom(newsroom)} />
                        <div className={styles.layout}>
                            <Header localeCode={localeCode} />
                            <main className={styles.content}>{children}</main>
                            <SubscribeForm />
                            <Boilerplate localeCode={localeCode} />
                            <Footer localeCode={localeCode} />
                        </div>
                        <ScrollToTopButton />
                        <CookieConsent localeCode={localeCode} />
                        <PreviewPageMask />
                        <WindowScrollListener />
                    </AppContext>
                </body>
            </html>
        </PreviewSettingsProvider>
    );
}

async function AppContext(props: { children: ReactNode; localeCode: Locale.Code }) {
    const { localeCode, children } = props;

    const newsroom = await app().newsroom();
    const languageSettings = await app().languageOrDefault(localeCode);
    const brandName = languageSettings.company_information.name || newsroom.name;
    const settings = await app().themeSettings();

    return (
        <RoutingProvider>
            <IntlProvider localeCode={localeCode}>
                <BroadcastStoryProvider>
                    <BroadcastGalleryProvider>
                        <CookieConsentProvider trackingPolicy={newsroom.tracking_policy}>
                            <CategoryImageFallbackProvider
                                image={newsroom.newsroom_logo}
                                text={brandName}
                            >
                                <ThemeSettingsProvider settings={settings}>
                                    <BroadcastPageTypesProvider>
                                        <BroadcastNotificationsProvider>
                                            <BroadcastTranslationsProvider>
                                                <BroadcastPreviewProvider>
                                                    {children}
                                                </BroadcastPreviewProvider>
                                            </BroadcastTranslationsProvider>
                                        </BroadcastNotificationsProvider>
                                    </BroadcastPageTypesProvider>
                                </ThemeSettingsProvider>
                            </CategoryImageFallbackProvider>
                        </CookieConsentProvider>
                    </BroadcastGalleryProvider>
                </BroadcastStoryProvider>
            </IntlProvider>
        </RoutingProvider>
    );
}
