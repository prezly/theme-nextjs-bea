import { Newsroom } from '@prezly/sdk';

import { type Consent, ConsentCategory } from '../CookieConsent/types';

import type { NewsroomWithSiteScripts, SiteScript } from './types';

const REACT_ATTRIBUTE_MAP: Record<string, string> = {
    charset: 'charSet',
    crossorigin: 'crossOrigin',
    nomodule: 'noModule',
    referrerpolicy: 'referrerPolicy',
    fetchpriority: 'fetchPriority',
};

const FORBIDDEN_ATTRIBUTES = new Set(['src', 'srcdoc', 'href', 'dangerouslysetinnerhtml']);

export function getNewsroomSiteScripts(newsroom: NewsroomWithSiteScripts): SiteScript[] {
    const raw = newsroom.site_scripts;
    if (!Array.isArray(raw) || raw.length === 0) {
        return [];
    }

    return [...raw].sort((a, b) => a.load_order - b.load_order || a.id - b.id);
}

export function getActiveCookieConsentScript(scripts: SiteScript[]): SiteScript | null {
    return (
        scripts.find(
            (script) =>
                script.category === 'cookie_consent' &&
                script.consent_mode === 'always' &&
                script.cookie_consent !== null &&
                script.cookie_consent.suppresses_default_banner === true &&
                script.cookie_consent.bridge !== 'none',
        ) ?? null
    );
}

/**
 * Determine whether Tarteaucitron state grants analytics consent.
 * Never treats unrelated accepted services (e.g. video embeds) as blanket analytics consent.
 */
export function isTarteaucitronAnalyticsGranted(
    state: Record<string, boolean | 'wait'> | undefined,
    services: Record<string, { type?: string } | undefined> | undefined,
    analyticsCategory: string | null | undefined,
): boolean {
    if (!state) {
        return false;
    }

    const configuredKeys = (analyticsCategory ?? '')
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean);

    if (configuredKeys.length > 0) {
        return configuredKeys.some(
            (key) =>
                state[key] === true ||
                Object.entries(state).some(
                    ([serviceKey, granted]) =>
                        granted === true && services?.[serviceKey]?.type === key,
                ),
        );
    }

    return Object.entries(state).some(
        ([serviceKey, granted]) => granted === true && services?.[serviceKey]?.type === 'analytic',
    );
}

export function getHeadAlwaysScripts(scripts: SiteScript[]): SiteScript[] {
    return scripts.filter(
        (script) => script.placement === 'head' && script.consent_mode === 'always',
    );
}

export function getClientManagedScripts(scripts: SiteScript[]): SiteScript[] {
    return scripts.filter(
        (script) => !(script.placement === 'head' && script.consent_mode === 'always'),
    );
}

export function isAnalyticsConsentGranted(
    trackingPolicy: Newsroom['tracking_policy'],
    consent: Consent | undefined,
): boolean {
    if (trackingPolicy === Newsroom.TrackingPolicy.DISABLED) {
        return false;
    }

    if (trackingPolicy === Newsroom.TrackingPolicy.LENIENT) {
        return true;
    }

    if (!consent) {
        return false;
    }

    return (
        consent.categories.includes(ConsentCategory.THIRD_PARTY_COOKIES) ||
        consent.categories.includes(ConsentCategory.FIRST_PARTY_ANALYTICS)
    );
}

/**
 * Convert validated HTML attributes into safe React <script> props.
 */
export function toReactScriptAttributes(
    attributes: Record<string, string | boolean> | undefined | null,
): Record<string, string | boolean> {
    if (!attributes) {
        return {};
    }

    const props: Record<string, string | boolean> = {};
    for (const [rawName, value] of Object.entries(attributes)) {
        const lower = rawName.toLowerCase();
        if (lower.startsWith('on') || FORBIDDEN_ATTRIBUTES.has(lower)) {
            continue;
        }
        const reactName = REACT_ATTRIBUTE_MAP[lower] ?? rawName;
        props[reactName] = value;
    }

    return props;
}
