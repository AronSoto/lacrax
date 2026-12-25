import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Button.module.css';

// Neutral on purpose, also the primary one: orange is only for what waits for the person.
export function Button({
  variant,
  className,
  ...rest
}: ComponentProps<'button'> & { variant?: 'primary' | 'quiet' | 'faint' | 'danger' }) {
  return (
    <button
      type="button"
      data-variant={variant}
      className={classes(styles.button, className)}
      {...rest}
    />
  );
}
