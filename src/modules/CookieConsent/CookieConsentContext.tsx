'use client';

import { Newsroom } from '@prezly/sdk';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { createContext, useCallback, useContext, useRef, useState } from 'react';

import type { Consent } from './types';

interface Context {
    consent: Consent | undefined;
    trackingPolicy: Newsroom['tracking_policy'];
    setConsent: Dispatch<SetStateAction<Consent | undefined>>;
    updatePreferences: () => void;
    preferencesHref: string | null;
    isNavigatorSupportsCookies: boolean;
    registerUpdatePreferencesCallback: (callback: () => void) => void;
    registerPreferencesHref: (href: string | null) => void;
}

export const context = createContext<Context>({
    consent: undefined,
    setConsent: () => undefined,
    trackingPolicy: Newsroom.TrackingPolicy.LENIENT,
    updatePreferences: () => undefined,
    preferencesHref: null,
    isNavigatorSupportsCookies: true,
    registerUpdatePreferencesCallback: () => undefined,
    registerPreferencesHref: () => undefined,
});

interface Props {
    children: ReactNode;
    trackingPolicy: Newsroom['tracking_policy'];
}

export function CookieConsentProvider({ children, trackingPolicy }: Props) {
    const [consent, setConsent] = useState<Consent | undefined>(undefined);
    const [preferencesHref, setPreferencesHref] = useState<string | null>(null);
    const updatePreferencesCallbackRef = useRef<null | (() => void)>(null);
    // biome-ignore lint/complexity/useOptionalChain: navigator can be undefined and will crash the code when using optional chaining
    const isNavigatorSupportsCookies = typeof navigator !== 'undefined' && navigator.cookieEnabled;

    const updatePreferences = useCallback(() => {
        updatePreferencesCallbackRef.current?.();
    }, []);

    const registerUpdatePreferencesCallback = useCallback((callback: () => void) => {
        updatePreferencesCallbackRef.current = callback;
    }, []);

    const registerPreferencesHref = useCallback((href: string | null) => {
        setPreferencesHref(href);
    }, []);

    return (
        <context.Provider
            value={{
                consent,
                isNavigatorSupportsCookies,
                trackingPolicy,
                setConsent,
                updatePreferences,
                preferencesHref,
                registerUpdatePreferencesCallback,
                registerPreferencesHref,
            }}
        >
            {children}
        </context.Provider>
    );
}

export function useCookieConsent() {
    return useContext(context);
}
