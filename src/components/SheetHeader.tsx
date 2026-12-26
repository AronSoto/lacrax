import type { ReactNode } from 'react';
import styles from './SheetHeader.module.css';

// Whose sheet it is, in two lines, and what can be done with it.
export function SheetHeader({
  picture,
  name,
  about,
  children,
}: {
  picture: ReactNode;
  name: string;
  about: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      {picture}
      <div className="grow">
        <h1 className="truncate selectable">{name}</h1>
        <p className="muted truncate">{about}</p>
      </div>
      {children}
    </header>
  );
}
