import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Input.module.css';

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input className={classes(styles.input, className)} {...rest} />;
}
