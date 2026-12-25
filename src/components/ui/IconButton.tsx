import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './IconButton.module.css';

// Only an icon, so its name is not optional: a screen reader says it, and whoever waits reads it.
export function IconButton({
  name,
  tip = name,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'name' | 'title'> & { name: string; tip?: string }) {
  return (
    <button
      type="button"
      aria-label={name}
      data-tip={tip}
      aria-description={tip === name ? undefined : tip}
      className={classes(styles.button, className)}
      {...rest}
    />
  );
}
