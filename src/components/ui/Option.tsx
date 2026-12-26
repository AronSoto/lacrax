import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Option.module.css';

// A row to choose from a list. Which one is chosen goes in its `aria-` attribute.
export function Option({
  dense,
  tall,
  tip,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'title'> & {
  dense?: boolean;
  // With two lines in it.
  tall?: boolean;
  tip?: string;
}) {
  return (
    <button
      type="button"
      data-tip={tip}
      className={classes(styles.option, dense && styles.dense, tall && styles.tall, className)}
      {...rest}
    />
  );
}
