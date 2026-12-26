import type { ReactNode } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './StartPage.module.css';

// Where something new begins: whom to ask, the box to do it, and under it what goes with it.
export function StartPage({
  isPage,
  picture,
  title,
  about,
  children,
}: {
  // It is all there is in the page, and its title is the one of the page.
  isPage?: boolean;
  picture?: ReactNode;
  title: string;
  about?: string;
  children: ReactNode;
}) {
  const Title = isPage ? 'h1' : 'h2';
  return (
    <div className={styles.start}>
      <div className={classes(styles.middle, 'arrives')}>
        {picture}
        <Title className={styles.title}>{title}</Title>
        {about && <p className={classes(styles.about, 'muted')}>{about}</p>}
        {children}
      </div>
    </div>
  );
}
