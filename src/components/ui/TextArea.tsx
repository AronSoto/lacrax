import type { ComponentProps } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './TextArea.module.css';

export function TextArea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea className={classes(styles.area, className)} {...rest} />;
}
