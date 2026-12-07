'use client';

import type { TranslatedCategory } from '@prezly/sdk';
import classNames from 'classnames';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { FormattedDate } from '@/adapters/client';
import { Link } from '@/components/Link';
import type { ExternalStoryUrl, ListStory } from '@/types';

import { CategoriesList } from '../CategoriesList';
import { StoryImage } from '../StoryImage';

import styles from './StoryCard.module.scss';

type Props = {
    anchor?: string;
    className?: string;
    compactHorizontal?: boolean;
    external: ExternalStoryUrl;
    fallback: StoryImage.Props['fallback'];
    forceAspectRatio?: boolean;
    layout: 'horizontal' | 'vertical';
    placeholder: StoryImage.Props['placeholder'];
    preserveImageRatio?: boolean;
    publishedAt: string | null;
    showDate: boolean;
    showSubtitle: boolean;
    size?: 'small' | 'medium' | 'big' | 'hero';
    slug: string;
    subtitle: ReactNode;
    thumbnailImage: ListStory['thumbnail_image'];
    title: ReactNode;
    titleAsString: string;
    translatedCategories: TranslatedCategory[];
    variant?: 'default' | 'boxed';
    withStaticImage?: boolean;
};

export function StoryCard({
    anchor,
    className,
    compactHorizontal = false,
    external,
    fallback,
    forceAspectRatio,
    layout,
    placeholder,
    preserveImageRatio = false,
    publishedAt,
    showDate,
    showSubtitle,
    size = 'small',
    slug,
    subtitle,
    thumbnailImage,
    title,
    titleAsString,
    translatedCategories,
    variant = 'default',
    withStaticImage = false,
}: Props) {
    const contentRef = useRef<HTMLDivElement>(null);
    const subtitleRef = useRef<HTMLParagraphElement>(null);
    const [subtitleFits, setSubtitleFits] = useState(false);

    useEffect(() => {
        if (!compactHorizontal || !showSubtitle || !subtitle) return;
        const content = contentRef.current;
        const subtitleElement = subtitleRef.current;
        if (!content || !subtitleElement) return;

        const measure = () => {
            const style = getComputedStyle(content);
            const available =
                content.clientHeight -
                Number.parseFloat(style.paddingTop) -
                Number.parseFloat(style.paddingBottom);
            const required = Array.from(content.children)
                .filter((child) => child !== subtitleElement && child.tagName !== 'A')
                .reduce((height, child) => {
                    const childStyle = getComputedStyle(child);
                    return (
                        height +
                        child.getBoundingClientRect().height +
                        Number.parseFloat(childStyle.marginTop) +
                        Number.parseFloat(childStyle.marginBottom)
                    );
                }, 0);
            const subtitleStyle = getComputedStyle(subtitleElement);
            const subtitleHeight =
                subtitleElement.scrollHeight +
                Number.parseFloat(subtitleStyle.marginTop) +
                Number.parseFloat(subtitleStyle.marginBottom);
            setSubtitleFits(required + subtitleHeight <= available);
        };
        const observer = new ResizeObserver(measure);
        observer.observe(content);
        for (const child of Array.from(content.children)) observer.observe(child);
        measure();
        return () => observer.disconnect();
    }, [compactHorizontal, showSubtitle, subtitle]);

    const hasCategories = translatedCategories.length > 0;
    const isStaticImage = withStaticImage || preserveImageRatio;
    const HeadingTag = size === 'small' ? 'h3' : 'h2';

    const href = external
        ? `${external.storyUrl}${anchor ?? ''}`
        : ({ routeName: 'story', params: { slug }, hash: anchor } satisfies Link.Props['href']);

    return (
        <div
            className={classNames(styles.container, className, {
                [styles.boxed]: variant === 'boxed',
                [styles.compactHorizontal]: compactHorizontal && layout === 'horizontal',
                [styles.hero]: size === 'hero',
                [styles.small]: size === 'small',
                [styles.horizontal]: layout === 'horizontal',
                [styles.preserveImageRatio]: preserveImageRatio,
                [styles.vertical]: layout === 'vertical',
                [styles.withStaticImage]: isStaticImage,
            })}
        >
            <Link href={href} className={styles.imageWrapper} title={titleAsString}>
                <StoryImage
                    className={styles.image}
                    fallback={fallback}
                    forceAspectRatio={forceAspectRatio ? 4 / 3 : undefined}
                    isStatic={isStaticImage}
                    placeholder={placeholder}
                    placeholderClassName={styles.placeholder}
                    size={size === 'hero' && preserveImageRatio ? 'wide-hero' : size}
                    thumbnailImage={thumbnailImage}
                    title={titleAsString}
                />
            </Link>
            <div className={styles.content} ref={contentRef}>
                <Link aria-label={titleAsString} className={styles.linkOverlay} href={href} />
                <div className={styles.meta}>
                    {hasCategories && (
                        <CategoriesList
                            categories={translatedCategories}
                            className={styles.categories}
                            external={external}
                            isStatic
                            showAllCategories
                            withBadges={variant === 'boxed'}
                        />
                    )}
                </div>
                <HeadingTag
                    className={classNames(styles.title, {
                        [styles.expanded]: !showSubtitle || !subtitle,
                    })}
                >
                    {title}
                </HeadingTag>
                {showSubtitle && subtitle && (
                    <p
                        ref={subtitleRef}
                        aria-hidden={compactHorizontal && !subtitleFits ? true : undefined}
                        className={classNames(styles.subtitle, {
                            [styles.measuringSubtitle]: compactHorizontal && !subtitleFits,
                        })}
                    >
                        {subtitle}
                    </p>
                )}
                {showDate && publishedAt && (
                    <div className={styles.date}>
                        <FormattedDate value={publishedAt} />
                    </div>
                )}
            </div>
        </div>
    );
}
