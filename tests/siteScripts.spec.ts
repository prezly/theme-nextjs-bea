import { Newsroom } from '@prezly/sdk';
import { expect, test } from '@playwright/test';

import { ConsentCategory } from '../src/modules/CookieConsent/types';
import {
    bindSiteScriptCookieBridge,
    isSiteScriptCookieManagerPreview,
} from '../src/modules/SiteScripts/SiteScriptCookieManager';
import type { NewsroomWithSiteScripts, SiteScript } from '../src/modules/SiteScripts/types';
import {
    getActiveCookieConsentScript,
    getClientManagedScripts,
    getHeadAlwaysScripts,
    getNewsroomSiteScripts,
    isAnalyticsConsentGranted,
    isTarteaucitronAnalyticsGranted,
    toReactScriptAttributes,
} from '../src/modules/SiteScripts/utils';
import { isHideCookieActive } from '../src/utils/previewUtils';

function makeScript(overrides: Partial<SiteScript>): SiteScript {
    return {
        id: 1,
        slug: 'piwik-pro',
        category: 'tag_manager',
        placement: 'body',
        consent_mode: 'always',
        load_order: 100,
        src: null,
        attributes: {},
        inline_before: null,
        inline: 'console.log("piwik")',
        stylesheet_href: null,
        cookie_consent: null,
        ...overrides,
    };
}

test.describe('SiteScripts utils', () => {
    test('sorts scripts by load_order ascending then id ascending (CMP before tag managers)', () => {
        const adobe = makeScript({
            id: 2,
            slug: 'adobe-launch',
            placement: 'head',
            consent_mode: 'analytics',
            load_order: 100,
            src: 'https://assets.adobedtm.com/a/b/launch-123.min.js',
            attributes: { async: true },
        });
        const tarteaucitron = makeScript({
            id: 5,
            slug: 'tarteaucitron',
            category: 'cookie_consent',
            placement: 'head',
            consent_mode: 'always',
            load_order: 10,
            src: 'https://tarteaucitron.io/load.js?domain=press.assuralia.be&uuid=abc',
            cookie_consent: {
                suppresses_default_banner: true,
                bridge: 'tarteaucitron',
                preferences_href: '#tarteaucitron',
                analytics_category: null,
            },
        });
        const piwik = makeScript({ id: 1, slug: 'piwik-pro', placement: 'body', load_order: 100 });

        const newsroom = {
            site_scripts: [adobe, tarteaucitron, piwik],
        } as unknown as NewsroomWithSiteScripts;

        const sorted = getNewsroomSiteScripts(newsroom);
        expect(sorted.map((s) => s.slug)).toEqual(['tarteaucitron', 'piwik-pro', 'adobe-launch']);

        expect(getHeadAlwaysScripts(sorted).map((s) => s.slug)).toEqual(['tarteaucitron']);
        expect(getClientManagedScripts(sorted).map((s) => s.slug)).toEqual([
            'piwik-pro',
            'adobe-launch',
        ]);
        expect(getActiveCookieConsentScript(sorted)?.slug).toBe('tarteaucitron');
    });

    test('evaluates analytics consent against tracking policy and consent categories', () => {
        expect(isAnalyticsConsentGranted(Newsroom.TrackingPolicy.DISABLED, undefined)).toBe(false);
        expect(isAnalyticsConsentGranted(Newsroom.TrackingPolicy.LENIENT, undefined)).toBe(true);
        expect(isAnalyticsConsentGranted(Newsroom.TrackingPolicy.STRICT, undefined)).toBe(false);
        expect(
            isAnalyticsConsentGranted(Newsroom.TrackingPolicy.STRICT, {
                categories: [ConsentCategory.NECESSARY],
            }),
        ).toBe(false);
        expect(
            isAnalyticsConsentGranted(Newsroom.TrackingPolicy.STRICT, {
                categories: [ConsentCategory.NECESSARY, ConsentCategory.FIRST_PARTY_ANALYTICS],
            }),
        ).toBe(true);
    });

    test('normalizes safe script attributes and strips event handlers or src overrides', () => {
        expect(
            toReactScriptAttributes({
                charset: 'UTF-8',
                async: true,
                'data-domain-script': '2b3010b2-525b-4fbd-aef5-ca40197a83e2',
                onload: 'alert(1)',
                src: 'https://evil.example/x.js',
            }),
        ).toEqual({
            charSet: 'UTF-8',
            async: true,
            'data-domain-script': '2b3010b2-525b-4fbd-aef5-ca40197a83e2',
        });
    });

    test('only suppresses the default banner for explicitly configured always-on bridged CMPs', () => {
        const nullConfig = makeScript({
            id: 10,
            slug: 'cmp-null',
            category: 'cookie_consent',
            consent_mode: 'always',
            cookie_consent: null,
        });
        const nonSuppressing = makeScript({
            id: 11,
            slug: 'cmp-no-suppress',
            category: 'cookie_consent',
            consent_mode: 'always',
            cookie_consent: {
                suppresses_default_banner: false,
                bridge: 'tarteaucitron',
                preferences_href: '#tac',
                analytics_category: null,
            },
        });
        const analyticsGated = makeScript({
            id: 12,
            slug: 'cmp-gated',
            category: 'cookie_consent',
            consent_mode: 'analytics',
            cookie_consent: {
                suppresses_default_banner: true,
                bridge: 'tarteaucitron',
                preferences_href: '#tac',
                analytics_category: null,
            },
        });
        const preferencesOnly = makeScript({
            id: 13,
            slug: 'cmp-no-bridge',
            category: 'cookie_consent',
            consent_mode: 'always',
            cookie_consent: {
                suppresses_default_banner: true,
                bridge: 'none',
                preferences_href: '#cookies',
                analytics_category: null,
            },
        });

        expect(
            getActiveCookieConsentScript([
                nullConfig,
                nonSuppressing,
                analyticsGated,
                preferencesOnly,
            ]),
        ).toBeNull();
    });

    test('maps Tarteaucitron consent strictly to analytics services or configured keys', () => {
        const services = {
            youtube: { type: 'video' },
            gtag: { type: 'analytic' },
            piwikpro: { type: 'analytic' },
        };

        // Accepting only an unrelated service must not grant analytics consent
        expect(
            isTarteaucitronAnalyticsGranted({ youtube: true, gtag: false }, services, null),
        ).toBe(false);

        // Accepting an analytics-typed service grants analytics consent
        expect(isTarteaucitronAnalyticsGranted({ youtube: false, gtag: true }, services, null)).toBe(
            true,
        );

        // Explicit analytics_category overrides default matching
        expect(
            isTarteaucitronAnalyticsGranted({ youtube: true, gtag: true }, services, 'piwikpro'),
        ).toBe(false);
        expect(
            isTarteaucitronAnalyticsGranted({ piwikpro: true, gtag: false }, services, 'piwikpro'),
        ).toBe(true);
    });

    test('keeps denied Tarteaucitron consent denied and listeners active when ?hidecookie=true is set', () => {
        const originalWindow = globalThis.window;
        const originalDocument = globalThis.document;

        const windowTarget = new EventTarget();
        const documentTarget = new EventTarget();
        const bodyTarget = new EventTarget();
        const mockWindow = Object.assign(windowTarget, {
            location: {
                href: 'https://press.example.com/story?hidecookie=true',
                hash: '',
            },
            tarteaucitron: {
                state: { gtag: false } as Record<string, boolean | 'wait'>,
                services: { gtag: { type: 'analytic' } },
            },
        });
        const mockDocument = Object.assign(documentTarget, {
            cookie: '',
            body: bodyTarget,
        });

        Object.defineProperty(globalThis, 'window', {
            configurable: true,
            writable: true,
            value: mockWindow,
        });
        Object.defineProperty(globalThis, 'document', {
            configurable: true,
            writable: true,
            value: mockDocument,
        });

        try {
            expect(isHideCookieActive()).toBe(true);
            expect(isSiteScriptCookieManagerPreview()).toBe(false);

            let latestConsent: { categories: ConsentCategory[] } | undefined;
            const cleanup = bindSiteScriptCookieBridge({
                analyticsCategory: null,
                bridge: 'tarteaucitron',
                preferencesHref: '#tarteaucitron',
                registerPreferencesHref: () => {},
                registerUpdatePreferencesCallback: () => {},
                setConsent: (consent) => {
                    latestConsent = consent;
                },
            });

            // Denied analytics stays denied even with ?hidecookie=true
            expect(latestConsent).toEqual({ categories: [ConsentCategory.NECESSARY] });
            expect(isAnalyticsConsentGranted(Newsroom.TrackingPolicy.STRICT, latestConsent)).toBe(
                false,
            );

            // Listeners remain attached so a later CMP update propagates
            mockWindow.tarteaucitron.state.gtag = true;
            mockDocument.dispatchEvent(new Event('tac.close_panel'));
            expect(latestConsent).toEqual({
                categories: [
                    ConsentCategory.NECESSARY,
                    ConsentCategory.FIRST_PARTY_ANALYTICS,
                    ConsentCategory.THIRD_PARTY_COOKIES,
                ],
            });
            expect(isAnalyticsConsentGranted(Newsroom.TrackingPolicy.STRICT, latestConsent)).toBe(
                true,
            );

            cleanup?.();
        } finally {
            Object.defineProperty(globalThis, 'window', {
                configurable: true,
                writable: true,
                value: originalWindow,
            });
            Object.defineProperty(globalThis, 'document', {
                configurable: true,
                writable: true,
                value: originalDocument,
            });
        }
    });
});
