'use client';

import { translations, useIntl } from '@prezly/theme-kit-nextjs';
import classNames from 'classnames';

import { Divider } from '@/components/Divider';
import { usePreviewSettings, useIsPreviewActive } from '@/hooks';
import type { ListStory } from '@/types';
import type { PublicNewsroom } from '@/utils';
import { parseBoolean } from '@/utils';

import { LatestStoryPlaceholder } from './LatestStoryPlaceholder';
import styles from './RelatedStories.module.scss';
import { RelatedStoryCard } from './RelatedStoryCard';

interface Props {
    hasRelatedStories?: boolean;
    newsroom: PublicNewsroom;
    stories: ListStory[];
}

export function RelatedStories({
    hasRelatedStories: hasRelatedStoriesProp = false,
    newsroom,
    stories,
}: Props) {
    const { formatMessage } = useIntl();
    const isPreview = useIsPreviewActive();
    const previewSettings = usePreviewSettings();

    const hasRelatedStories = previewSettings
        ? parseBoolean(previewSettings.show_read_more ?? String(hasRelatedStoriesProp))
        : hasRelatedStoriesProp;

    if (!hasRelatedStories) {
        return null;
    }

    if (!isPreview && stories.length === 0) {
        return null;
    }

    return (
        // Scroll target for scrollToSelector postMessage from preview host
        <div data-preview-section="read-more">
            <Divider />
            <h2 className={classNames({ [styles.placeholder]: isPreview && stories.length === 0 })}>
                {formatMessage(translations.homepage.latestStories)}
            </h2>

            <div className={styles.cards}>
                {isPreview && stories.length === 0 && (
                    <LatestStoryPlaceholder newsroom={newsroom} />
                )}
                {stories.map((story) => (
                    <RelatedStoryCard key={story.uuid} newsroom={newsroom} story={story} />
                ))}
            </div>
        </div>
    );
}
