export function subtitleFits(content: HTMLElement, subtitle: HTMLElement): boolean {
    const style = getComputedStyle(content);
    const available =
        content.clientHeight -
        Number.parseFloat(style.paddingTop) -
        Number.parseFloat(style.paddingBottom);
    const required = Array.from(content.children)
        .filter((child) => child !== subtitle && child.tagName !== 'A')
        .reduce((height, child) => {
            const childStyle = getComputedStyle(child);
            if (childStyle.display === 'none') return height;
            return (
                height +
                child.getBoundingClientRect().height +
                Number.parseFloat(childStyle.marginTop) +
                Number.parseFloat(childStyle.marginBottom)
            );
        }, 0);
    const subtitleStyle = getComputedStyle(subtitle);
    const subtitleHeight =
        subtitle.scrollHeight +
        Number.parseFloat(subtitleStyle.marginTop) +
        Number.parseFloat(subtitleStyle.marginBottom);
    return required + subtitleHeight <= available;
}
