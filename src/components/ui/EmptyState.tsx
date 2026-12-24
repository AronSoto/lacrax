import type { ReactNode } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './EmptyState.module.css';

// What is said where there is nothing to show. Without a title, that it is on its way.
export function EmptyState({
  title,
  role,
  children,
}: {
  title?: string;
  role?: 'alert' | 'status';
  children: ReactNode;
}) {
  if (!title)
    return (
      <p className={classes(styles.empty, 'muted')} role={role}>
        {children}
      </p>
    );
  return (
    <div className={styles.empty} role={role}>
      <h2>{title}</h2>
      {children}
    </div>
  );
}
