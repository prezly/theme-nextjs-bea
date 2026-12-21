'use client';

import { useEffect } from 'react';

import { isHideCookieActive, isPreviewActive } from '@/utils';

import { useCookieConsent } from '../CookieConsent/CookieConsentContext';
import { ONETRUST_INTEGRATION_EVENT } from '../CookieConsent/components/OneTrustCookie/constants';
import { OneTrustManager } from '../CookieConsent/components/OneTrustCookie/OneTrustManager';
import { ConsentCategory } from '../CookieConsent/types';

import type { SiteScript } from './types';

declare global {
    interface Window {
        tarteaucitron?: {
            state?: Record<string, boolean | 'wait'>;
            userInterface?: {
                openPanel?: () => void;
            };
        };
    }
}

interface Props {
    script: SiteScript;
}

/**
 * Bridges external Cookie Consent Manager templates (`tarteaucitron`, `onetrust`, or generic hash
 * preferences link) with Prezly's `CookieConsentContext` and footer `CookieConsentLink`.
 */
export function SiteScriptCookieManager({ script }: Props) {
    const { registerPreferencesHref, registerUpdatePreferencesCallback, setConsent } =
        useCookieConsent();
    const isPreview = isPreviewActive() || isHideCookieActive();
    const config = script.cookie_consent;
    const bridge = config?.bridge ?? 'none';
    const preferencesHref = config?.preferences_href ?? null;

    useEffect(() => {
        if (preferencesHref) {
            registerPreferencesHref(preferencesHref);
        }

        if (bridge === 'tarteaucitron') {
            const syncTarteaucitronConsent = () => {
                const state = window.tarteaucitron?.state;
                const categories: ConsentCategory[] = [ConsentCategory.NECESSARY];

                if (state && Object.values(state).some((val) => val === true)) {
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
            const previousOptanonWrapper =
                (window as Window & { OptanonWrapper?: () => void }).OptanonWrapper ??
                (() => undefined);
            (window as Window & { OptanonWrapper?: () => void }).OptanonWrapper = () => {
                previousOptanonWrapper();
                document.body.dispatchEvent(new Event(ONETRUST_INTEGRATION_EVENT));
            };
            if (window.OneTrust) {
                document.body.dispatchEvent(new Event(ONETRUST_INTEGRATION_EVENT));
            }
            return undefined;
        }

        if (preferencesHref) {
            registerUpdatePreferencesCallback(() => {
                if (preferencesHref.startsWith('#')) {
                    window.location.hash = preferencesHref;
                } else {
                    window.open(preferencesHref, '_blank', 'noopener,noreferrer');
                }
            });
        }

        return undefined;
    }, [
        bridge,
        isPreview,
        preferencesHref,
        registerPreferencesHref,
        registerUpdatePreferencesCallback,
        setConsent,
    ]);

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
