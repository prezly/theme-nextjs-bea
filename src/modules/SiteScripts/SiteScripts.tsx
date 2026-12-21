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

const injectedScriptKeys = new Set<string>();
const srcLoadPromises = new Map<string, Promise<void>>();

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

async function injectSiteScript(script: SiteScript): Promise<void> {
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

    if (script.src) {
        const src = script.src;
        const srcKey = `${baseKey}:src`;
        let loadPromise = srcLoadPromises.get(srcKey);

        if (!loadPromise) {
            let resolveLoad: () => void = () => undefined;
            loadPromise = new Promise<void>((resolve) => {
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
                el.addEventListener('load', () => resolveLoad(), { once: true });
                el.addEventListener('error', () => resolveLoad(), { once: true });
                return el;
            });

            if (!inserted) {
                resolveLoad();
            }

            srcLoadPromises.set(srcKey, loadPromise);
        }

        await loadPromise;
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
            return;
        }
        if (isPreviewActive() || isGalleryPreviewPath(pathname)) {
            return;
        }

        const eligibleScripts = managedScripts.filter(
            (script) => script.consent_mode === 'always' || canLoadAnalytics,
        );

        let chain = Promise.resolve();
        for (const script of eligibleScripts) {
            chain = chain.then(() => injectSiteScript(script));
        }
    }, [managedScripts, canLoadAnalytics, pathname]);

    return null;
}
