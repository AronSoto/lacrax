import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Button.module.css';

// Neutral on purpose, also the primary one. Orange is what settles the turn of the person.
export function Button({
  variant,
  tip,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'title'> & {
  variant?: 'primary' | 'decide' | 'quiet' | 'faint' | 'danger';
  // What it does, when its text is not enough.
  tip?: string;
}) {
  return (
    <button
      type="button"
      data-variant={variant}
      data-tip={tip}
      aria-description={tip === rest['aria-label'] ? undefined : tip}
      className={classes(styles.button, className)}
      {...rest}
    />
  );
}
