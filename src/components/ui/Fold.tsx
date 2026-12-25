import type { ReactNode } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Fold.module.css';

// What unfolds takes the rest down with it, and folded nobody reaches it.
export function Fold({
  isOpen,
  className,
  children,
}: {
  isOpen: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.fold} hidden={!isOpen}>
      <div className={classes(className)}>{children}</div>
    </div>
  );
}
