import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

// Whose page it is, what it is and what can be done from it: the same for an agent and a project.
export function PageHeader({
  picture,
  name,
  about,
  actions,
  children,
}: {
  picture: ReactNode;
  name: string;
  about: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.top}>
        {picture}
        <div className="grow">
          <h1 className="truncate selectable">{name}</h1>
          {about}
        </div>
        {actions}
      </div>
      {children}
    </header>
  );
}
