import { Newsroom } from '@prezly/sdk';
import { expect, test } from '@playwright/test';

import { ConsentCategory } from '../src/modules/CookieConsent/types';
import type { NewsroomWithSiteScripts, SiteScript } from '../src/modules/SiteScripts/types';
import {
    getActiveCookieConsentScript,
    getClientManagedScripts,
    getHeadAlwaysScripts,
    getNewsroomSiteScripts,
    isAnalyticsConsentGranted,
    toReactScriptAttributes,
} from '../src/modules/SiteScripts/utils';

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
});
