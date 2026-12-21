'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

import { isGalleryPreviewPath, isPreviewActive } from '@/utils';

import { useCookieConsent } from '../CookieConsent';

import type { SiteScript } from './types';
import { getClientManagedScripts, isAnalyticsConsentGranted } from './utils';

interface Props {
    scripts: SiteScript[];
}

type SrcLoadOutcome = 'loaded' | 'failed' | 'skipped';

const SRC_LOAD_TIMEOUT_MS = 10_000;
const EXECUTABLE_SCRIPT_TYPES = new Set([
    '',
    'module',
    'text/javascript',
    'application/javascript',
    'text/ecmascript',
    'application/ecmascript',
]);

const injectedScriptKeys = new Set<string>();
const srcLoadPromises = new Map<string, Promise<SrcLoadOutcome>>();

function willBrowserExecuteScript(
    attributes: Record<string, string | boolean> | undefined,
): boolean {
    if (!attributes) {
        return true;
    }

    for (const [name, value] of Object.entries(attributes)) {
        const lower = name.toLowerCase();
        if (lower === 'nomodule' && value !== false) {
            return false;
        }
        if (lower === 'type' && typeof value === 'string') {
            const normalized = value.split(';')[0]?.trim().toLowerCase() ?? '';
            if (!EXECUTABLE_SCRIPT_TYPES.has(normalized)) {
                return false;
            }
        }
    }

    return true;
}

function injectElementOnce(key: string, target: HTMLElement, build: () => HTMLElement): boolean {
    if (injectedScriptKeys.has(key)) {
        return false;
    }

    if (document.querySelector(`[data-prezly-site-script="${CSS.escape(key)}"]`)) {
        injectedScriptKeys.add(key);
        return false;
    }

    const element = build();
    element.setAttribute('data-prezly-site-script', key);
    target.appendChild(element);
    injectedScriptKeys.add(key);
    return true;
}

async function injectSiteScript(script: SiteScript, isCancelled: () => boolean): Promise<void> {
    if (isCancelled()) {
        return;
    }

    const target = script.placement === 'head' ? document.head : document.body;
    const baseKey = `${script.id}:${script.slug}`;

    if (script.stylesheet_href) {
        const href = script.stylesheet_href;
        injectElementOnce(`${baseKey}:css`, document.head, () => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = href;
            return link;
        });
    }

    if (script.inline_before) {
        const code = script.inline_before;
        injectElementOnce(`${baseKey}:inline-before`, target, () => {
            const el = document.createElement('script');
            el.text = code;
            return el;
        });
    }

    let srcOutcome: SrcLoadOutcome = 'loaded';

    if (script.src) {
        const src = script.src;
        const srcKey = `${baseKey}:src`;
        let loadPromise = srcLoadPromises.get(srcKey);

        if (!loadPromise) {
            const willExecute = willBrowserExecuteScript(script.attributes);
            let settle: (outcome: SrcLoadOutcome) => void = () => undefined;
            loadPromise = new Promise<SrcLoadOutcome>((resolve) => {
                settle = resolve;
            });

            let settled = false;
            let timerId: number | undefined;
            const finish = (outcome: SrcLoadOutcome) => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timerId !== undefined) {
                    window.clearTimeout(timerId);
                }
                settle(outcome);
            };

            const inserted = injectElementOnce(srcKey, target, () => {
                const el = document.createElement('script');
                // Preserve `load_order` execution across external scripts unless `async` is explicit.
                el.async = script.attributes?.async === true;
                el.src = src;
                for (const [name, value] of Object.entries(script.attributes ?? {})) {
                    const lower = name.toLowerCase();
                    if (lower.startsWith('on') || lower === 'src' || lower === 'srcdoc') {
                        continue;
                    }
                    if (value === true) {
                        el.setAttribute(name, '');
                    } else if (typeof value === 'string') {
                        el.setAttribute(name, value);
                    }
                }
                if (willExecute) {
                    el.addEventListener('load', () => finish('loaded'), { once: true });
                    el.addEventListener('error', () => finish('failed'), { once: true });
                    timerId = window.setTimeout(() => finish('failed'), SRC_LOAD_TIMEOUT_MS);
                }
                return el;
            });

            if (!inserted) {
                finish('loaded');
            } else if (!willExecute) {
                finish('skipped');
            }

            srcLoadPromises.set(srcKey, loadPromise);
        }

        srcOutcome = await loadPromise;
    }

    if (isCancelled() || srcOutcome !== 'loaded') {
        return;
    }

    if (script.inline) {
        const code = script.inline;
        injectElementOnce(`${baseKey}:inline`, target, () => {
            const el = document.createElement('script');
            el.text = code;
            return el;
        });
    }
}

/**
 * Client-side script loader for `body` scripts and consent-gated (`consent_mode === 'analytics'`)
 * scripts. Deduplicates injected DOM elements across App Router navigations and skips all scripts
 * in preview mode.
 */
export function SiteScripts({ scripts }: Props) {
    const pathname = usePathname();
    const { consent, trackingPolicy } = useCookieConsent();
    const managedScripts = getClientManagedScripts(scripts);
    const canLoadAnalytics = isAnalyticsConsentGranted(trackingPolicy, consent);

    useEffect(() => {
        if (managedScripts.length === 0) {
            return undefined;
        }
        if (isPreviewActive() || isGalleryPreviewPath(pathname)) {
            return undefined;
        }

        let cancelled = false;
        const isCancelled = () => cancelled || isPreviewActive() || isGalleryPreviewPath(pathname);

        const eligibleScripts = managedScripts.filter(
            (script) => script.consent_mode === 'always' || canLoadAnalytics,
        );

        let chain = Promise.resolve();
        for (const script of eligibleScripts) {
            chain = chain.then(() => injectSiteScript(script, isCancelled));
        }

        return () => {
            cancelled = true;
        };
    }, [managedScripts, canLoadAnalytics, pathname]);

    return null;
}
