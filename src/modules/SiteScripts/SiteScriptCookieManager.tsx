'use client';

import { useEffect } from 'react';

import { isPreviewActive } from '@/utils';

import { useCookieConsent } from '../CookieConsent/CookieConsentContext';
import { ONETRUST_INTEGRATION_EVENT } from '../CookieConsent/components/OneTrustCookie/constants';
import { OneTrustManager } from '../CookieConsent/components/OneTrustCookie/OneTrustManager';
import { ConsentCategory } from '../CookieConsent/types';

import type { SiteScript } from './types';
import { isTarteaucitronAnalyticsGranted } from './utils';

declare global {
    interface Window {
        tarteaucitron?: {
            state?: Record<string, boolean | 'wait'>;
            services?: Record<string, { type?: string } | undefined>;
            userInterface?: {
                openPanel?: () => void;
            };
        };
    }
}

interface Props {
    script: SiteScript;
}

export interface SiteScriptCookieBridgeOptions {
    analyticsCategory: string | null;
    bridge: NonNullable<SiteScript['cookie_consent']>['bridge'];
    preferencesHref: string | null;
    registerPreferencesHref: (href: string | null) => void;
    registerUpdatePreferencesCallback: (callback: () => void) => void;
    setConsent: (consent: { categories: ConsentCategory[] }) => void;
}

/**
 * Only treat actual Prezly previews as preview mode for consent bridging.
 * `?hidecookie=true` only hides banners and must never grant analytics consent
 * or call `OneTrust.AllowAll()` on public pages.
 */
export function isSiteScriptCookieManagerPreview(): boolean {
    return isPreviewActive();
}

export function bindSiteScriptCookieBridge({
    analyticsCategory,
    bridge,
    preferencesHref,
    registerPreferencesHref,
    registerUpdatePreferencesCallback,
    setConsent,
}: SiteScriptCookieBridgeOptions): (() => void) | undefined {
    const isPreview = isSiteScriptCookieManagerPreview();

    if (preferencesHref) {
        registerPreferencesHref(preferencesHref);
    }

    if (bridge === 'tarteaucitron') {
        const syncTarteaucitronConsent = () => {
            const categories: ConsentCategory[] = [ConsentCategory.NECESSARY];

            if (
                isTarteaucitronAnalyticsGranted(
                    window.tarteaucitron?.state,
                    window.tarteaucitron?.services,
                    analyticsCategory,
                )
            ) {
                categories.push(
                    ConsentCategory.FIRST_PARTY_ANALYTICS,
                    ConsentCategory.THIRD_PARTY_COOKIES,
                );
            }

            setConsent({ categories });
        };

        registerUpdatePreferencesCallback(() => {
            if (typeof window.tarteaucitron?.userInterface?.openPanel === 'function') {
                window.tarteaucitron.userInterface.openPanel();
                return;
            }
            if (preferencesHref?.startsWith('#')) {
                window.location.hash = preferencesHref;
            }
        });

        if (isPreview) {
            setConsent({
                categories: [
                    ConsentCategory.NECESSARY,
                    ConsentCategory.FIRST_PARTY_ANALYTICS,
                    ConsentCategory.THIRD_PARTY_COOKIES,
                ],
            });
            return undefined;
        }

        syncTarteaucitronConsent();

        const events = ['tac.root_available', 'tac.close_alert', 'tac.close_panel'];
        for (const eventName of events) {
            document.addEventListener(eventName, syncTarteaucitronConsent);
            window.addEventListener(eventName, syncTarteaucitronConsent);
        }

        return () => {
            for (const eventName of events) {
                document.removeEventListener(eventName, syncTarteaucitronConsent);
                window.removeEventListener(eventName, syncTarteaucitronConsent);
            }
        };
    }

    if (bridge === 'onetrust') {
        const windowWithOptanon = window as Window & { OptanonWrapper?: () => void };
        const previousOptanonWrapper = windowWithOptanon.OptanonWrapper;
        const wrappedOptanon = () => {
            previousOptanonWrapper?.();
            document.body.dispatchEvent(new Event(ONETRUST_INTEGRATION_EVENT));
        };
        windowWithOptanon.OptanonWrapper = wrappedOptanon;
        if (window.OneTrust) {
            document.body.dispatchEvent(new Event(ONETRUST_INTEGRATION_EVENT));
        }
        return () => {
            if (windowWithOptanon.OptanonWrapper === wrappedOptanon) {
                windowWithOptanon.OptanonWrapper = previousOptanonWrapper;
            }
        };
    }

    return undefined;
}

/**
 * Bridges external Cookie Consent Manager templates (`tarteaucitron` or `onetrust`) with Prezly's
 * `CookieConsentContext` and footer `CookieConsentLink`.
 */
export function SiteScriptCookieManager({ script }: Props) {
    const { registerPreferencesHref, registerUpdatePreferencesCallback, setConsent } =
        useCookieConsent();
    const isPreview = isSiteScriptCookieManagerPreview();
    const config = script.cookie_consent;
    const bridge = config?.bridge ?? 'none';
    const preferencesHref = config?.preferences_href ?? null;
    const analyticsCategory = config?.analytics_category ?? null;

    useEffect(
        () =>
            bindSiteScriptCookieBridge({
                analyticsCategory,
                bridge,
                preferencesHref,
                registerPreferencesHref,
                registerUpdatePreferencesCallback,
                setConsent,
            }),
        [
            analyticsCategory,
            bridge,
            preferencesHref,
            registerPreferencesHref,
            registerUpdatePreferencesCallback,
            setConsent,
        ],
    );

    if (bridge === 'onetrust') {
        return (
            <OneTrustManager
                category={config?.analytics_category ?? undefined}
                isPreview={isPreview}
            />
        );
    }

    return null;
}
