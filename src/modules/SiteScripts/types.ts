import type { Newsroom } from '@prezly/sdk';

export type SiteScriptCategory = 'tag_manager' | 'analytics' | 'cookie_consent' | 'other';
export type SiteScriptPlacement = 'head' | 'body';
export type SiteScriptConsentMode = 'always' | 'analytics';
export type CookieConsentBridge = 'none' | 'onetrust' | 'tarteaucitron';

export interface SiteScriptCookieConsent {
    suppresses_default_banner: boolean;
    bridge: CookieConsentBridge;
    preferences_href: string | null;
    analytics_category: string | null;
}

export interface SiteScript {
    id: number;
    slug: string;
    category: SiteScriptCategory;
    placement: SiteScriptPlacement;
    consent_mode: SiteScriptConsentMode;
    load_order: number;
    src: string | null;
    attributes: Record<string, string | boolean>;
    inline_before: string | null;
    inline: string | null;
    stylesheet_href: string | null;
    cookie_consent: SiteScriptCookieConsent | null;
}

export type NewsroomWithSiteScripts = Newsroom & {
    site_scripts?: SiteScript[];
};
