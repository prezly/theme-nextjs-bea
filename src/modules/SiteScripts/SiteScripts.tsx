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

type SrcLoadOutcome = 'loaded' | 'failed';

const SRC_LOAD_WAIT_TIMEOUT_MS = 10_000;

const injectedScriptKeys = new Set<string>();
const srcLoadPromises = new Map<string, Promise<SrcLoadOutcome>>();

function shouldSkipQueueWait(attributes: Record<string, string | boolean> | undefined): boolean {
    if (!attributes) {
        return false;
    }

    let hasNoModule = false;
    let isModule = false;

    for (const [name, value] of Object.entries(attributes)) {
        const lower = name.toLowerCase();
        if (lower === 'nomodule' && value !== false) {
            hasNoModule = true;
        }
        if (lower === 'type' && typeof value === 'string') {
            if (value.split(';')[0]?.trim().toLowerCase() === 'module') {
                isModule = true;
            }
        }
    }

    // Modern browsers skip classic `nomodule` scripts without firing `load` or `error`,
    // whereas `type="module"` scripts still execute even if `nomodule` is present.
    return hasNoModule && !isModule;
}

function waitForQueueBudget(
    loadPromise: Promise<SrcLoadOutcome>,
): Promise<SrcLoadOutcome | 'timed_out'> {
    return new Promise((resolve) => {
        let settled = false;
        const timerId = window.setTimeout(() => {
            if (!settled) {
                settled = true;
                resolve('timed_out');
            }
        }, SRC_LOAD_WAIT_TIMEOUT_MS);

        void loadPromise.then((outcome) => {
            if (!settled) {
                settled = true;
                window.clearTimeout(timerId);
                resolve(outcome);
            }
        });
    });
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

    const injectInline = () => {
        if (!script.inline || isCancelled()) {
            return;
        }
        const code = script.inline;
        injectElementOnce(`${baseKey}:inline`, target, () => {
            const el = document.createElement('script');
            el.text = code;
            return el;
        });
    };

    if (script.src) {
        const src = script.src;
        const srcKey = `${baseKey}:src`;
        let loadPromise = srcLoadPromises.get(srcKey);

        if (!loadPromise) {
            let resolveLoad: (outcome: SrcLoadOutcome) => void = () => undefined;
            loadPromise = new Promise<SrcLoadOutcome>((resolve) => {
                resolveLoad = resolve;
            });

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
                el.addEventListener('load', () => resolveLoad('loaded'), { once: true });
                el.addEventListener('error', () => resolveLoad('failed'), { once: true });
                return el;
            });

            if (!inserted) {
                resolveLoad('loaded');
            }

            srcLoadPromises.set(srcKey, loadPromise);
        }

        if (shouldSkipQueueWait(script.attributes)) {
            // Advance the queue immediately for classic `nomodule` scripts while still running
            // the trailing inline initializer if the browser does execute and fire `load`.
            void loadPromise.then((outcome) => {
                if (outcome === 'loaded') {
                    injectInline();
                }
            });
            return;
        }

        const waitResult = await waitForQueueBudget(loadPromise);
        if (waitResult === 'loaded') {
            injectInline();
        } else if (waitResult === 'timed_out') {
            // Do not stall later templates past the queue budget, but still initialize if the
            // slow script finishes loading later while still eligible.
            void loadPromise.then((outcome) => {
                if (outcome === 'loaded') {
                    injectInline();
                }
            });
        }
        return;
    }

    injectInline();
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
