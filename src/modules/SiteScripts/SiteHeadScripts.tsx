import { Fragment } from 'react';

import type { SiteScript } from './types';
import { getHeadAlwaysScripts, toReactScriptAttributes } from './utils';

interface Props {
    scripts: SiteScript[];
}

/**
 * Server-renders `<head>` scripts with `consent_mode === 'always'` in deterministic `load_order`
 * order so Cookie Consent Managers (e.g. Tarteaucitron, OneTrust) and always-on tag managers load
 * before optional tracking scripts without FOUC or route-transition duplication.
 */
export function SiteHeadScripts({ scripts }: Props) {
    const headScripts = getHeadAlwaysScripts(scripts);

    if (headScripts.length === 0) {
        return null;
    }

    return (
        <>
            {headScripts.map((script) => {
                const scriptProps = toReactScriptAttributes(script.attributes);

                return (
                    <Fragment key={`site-head-script-${script.id}-${script.slug}`}>
                        {script.stylesheet_href && (
                            <link
                                rel="stylesheet"
                                href={script.stylesheet_href}
                                data-prezly-site-script={`${script.slug}:css`}
                            />
                        )}
                        {script.inline_before && (
                            <script
                                data-prezly-site-script={`${script.slug}:inline-before`}
                                // biome-ignore lint/security/noDangerouslySetInnerHtml: Server-validated admin template with escaped customer placeholders.
                                dangerouslySetInnerHTML={{ __html: script.inline_before }}
                            />
                        )}
                        {script.src && (
                            <script
                                src={script.src}
                                data-prezly-site-script={`${script.slug}:src`}
                                {...scriptProps}
                            />
                        )}
                        {script.inline && (
                            <script
                                data-prezly-site-script={`${script.slug}:inline`}
                                // biome-ignore lint/security/noDangerouslySetInnerHtml: Server-validated admin template with escaped customer placeholders.
                                dangerouslySetInnerHTML={{ __html: script.inline }}
                            />
                        )}
                    </Fragment>
                );
            })}
        </>
    );
}
