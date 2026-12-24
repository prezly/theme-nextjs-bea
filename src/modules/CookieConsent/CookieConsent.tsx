import { Newsroom } from '@prezly/sdk';
import type { Locale } from '@prezly/theme-kit-nextjs';

import { app } from '@/adapters/server';
import {
    getActiveCookieConsentScript,
    getNewsroomSiteScripts,
    SiteScriptCookieManager,
} from '@/modules/SiteScripts';

import { OneTrustCookie, VanillaCookieConsent } from './components';

interface Props {
    localeCode: Locale.Code;
}

export async function CookieConsent({ localeCode }: Props) {
    const newsroom = await app().newsroom();
    const { tracking_policy: trackingPolicy, onetrust_cookie_consent: onetrust } = newsroom;

    if (trackingPolicy === Newsroom.TrackingPolicy.LENIENT) {
        return null;
    }

    const externalCookieManager = getActiveCookieConsentScript(getNewsroomSiteScripts(newsroom));
    if (externalCookieManager) {
        return <SiteScriptCookieManager script={externalCookieManager} />;
    }

    if (onetrust.is_enabled) {
        return <OneTrustCookie script={onetrust.script} category={onetrust.category} />;
    }

    const language = await app().languageOrDefault(localeCode);
    const cookieStatement =
        language.company_information.cookie_statement || language.default_cookie_statement;

    return <VanillaCookieConsent cookieStatement={cookieStatement} />;
}
