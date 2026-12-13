import { Transition } from '@headlessui/react';
import { Fragment, useState } from 'react';

import { Button, type ButtonProps } from '@/components/Button';
import { IconCheck } from '@/icons';

import styles from './ButtonWithSuccessTooltip.module.scss';

interface Props extends ButtonProps {
    /** Return or resolve to `false`, or throw, when the action failed: the tooltip stays hidden. */
    // biome-ignore lint/suspicious/noConfusingVoidType: an action that returns nothing (`async () => {}`) counts as a success.
    onClick: () => void | boolean | Promise<void | boolean>;
    successMessage: string;
}

const TOOLTIP_HIDE_DELAY = 3000;

export function ButtonWithSuccessTooltip({
    children,
    onClick,
    successMessage,
    ...restProps
}: Props) {
    const [isTooltipShown, setIsTooltipShown] = useState(false);

    async function handleClick() {
        try {
            if ((await onClick()) === false) {
                return;
            }
        } catch {
            return;
        }

        setIsTooltipShown(true);
        setTimeout(setIsTooltipShown, TOOLTIP_HIDE_DELAY, false);
    }

    return (
        <div className={styles.container}>
            <Button
                className={styles.button}
                disabled={isTooltipShown}
                onClick={handleClick}
                {...restProps}
            >
                {children}
            </Button>
            <Transition
                show={isTooltipShown}
                as={Fragment}
                enterFrom={styles.transitionStart}
                enterTo={styles.transitionFinish}
                leaveFrom={styles.transitionFinish}
                leaveTo={styles.transitionStart}
            >
                <div className={styles.tooltip}>
                    <IconCheck aria-hidden width={16} height={16} />
                    {successMessage}
                </div>
            </Transition>
        </div>
    );
}

// formatMessage(translations.actions.copyShareUrl)
