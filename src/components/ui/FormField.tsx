import type { ReactNode } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './FormField.module.css';

// A field with its name on top.
export function FormField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={classes(styles.label, className)}>
      {label}
      {children}
    </label>
  );
}
