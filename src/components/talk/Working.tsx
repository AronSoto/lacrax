import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import { useNow } from '@lacrax/hooks/useNow';
import { classes } from '@lacrax/utils/classes';
import styles from './Working.module.css';

// What it is doing, and for how long: whoever waits knows that it goes on.
export function Working({ since, children }: { since: number; children: ReactNode }) {
  const t = useT();
  const seconds = Math.max(0, Math.floor((useNow(1000) - since) / 1000));
  const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60];
  // The time is out of what is read aloud: it would be said every second.
  return (
    <p className={classes(styles.working, 'muted appears')}>
      <span role="status">{children}</span>
      <time aria-hidden>{minutes ? t`${minutes} min ${rest} s` : t`${rest} s`}</time>
    </p>
  );
}
