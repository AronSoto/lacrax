import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './IconButton.module.css';

// Only an icon, so its name is not optional: it is what a screen reader says.
export function IconButton({
  name,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'name'> & { name: string }) {
  return (
    <button
      type="button"
      aria-label={name}
      className={classes(styles.button, className)}
      {...rest}
    />
  );
}
