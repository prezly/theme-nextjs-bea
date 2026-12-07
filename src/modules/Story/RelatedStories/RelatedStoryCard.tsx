import { Category } from '@prezly/sdk';

import { useLocale, useThemeSettings } from '@/adapters/client';
import { StoryCard } from '@/components/StoryCards';
import { usePreviewSettings } from '@/hooks';
import type { ListStory } from '@/types';
import {
    getNewsroomPlaceholderColors,
    parseBoolean,
    type PublicNewsroom,
    withoutParentCategories,
} from '@/utils';

import styles from './RelatedStoryCard.module.scss';

interface Props {
    newsroom: PublicNewsroom;
    story: ListStory;
}

export function RelatedStoryCard({ newsroom, story }: Props) {
    const locale = useLocale();
    const settings = useThemeSettings();
    const previewSettings = usePreviewSettings();
    const showDate = previewSettings
        ? parseBoolean(previewSettings.show_date ?? String(settings.show_date))
        : settings.show_date;
    const showSubtitle = previewSettings
        ? parseBoolean(previewSettings.show_subtitle ?? String(settings.show_subtitle))
        : settings.show_subtitle;
    const variant =
        (previewSettings?.story_card_variant as typeof settings.story_card_variant | undefined) ??
        settings.story_card_variant;

    return (
        <div className={styles.wrapper}>
            <StoryCard
                compactHorizontal
                external={false}
                fallback={{ image: newsroom.newsroom_logo, text: newsroom.name }}
                forceAspectRatio
                layout="horizontal"
                placeholder={getNewsroomPlaceholderColors(newsroom)}
                publishedAt={story.published_at}
                showDate={showDate}
                showSubtitle={showSubtitle}
                size="small"
                slug={story.slug}
                subtitle={story.subtitle}
                thumbnailImage={story.thumbnail_image}
                title={story.title}
                titleAsString={story.title}
                translatedCategories={Category.translations(
                    withoutParentCategories(story.categories),
                    locale,
                )}
                variant={variant}
            />
        </div>
    );
}
