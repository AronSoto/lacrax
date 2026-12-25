import type { ReactNode } from 'react';
import styles from './Explorer.module.css';

// The files on the left, and next to them the one that is open.
export function Explorer({
  listName,
  list,
  name,
  path,
  note,
  children,
}: {
  listName: string;
  list: ReactNode;
  name: string;
  path?: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <>
      <nav className={styles.tree} aria-label={listName}>
        {list}
      </nav>
      <section className={styles.viewer} aria-label={name}>
        {path && (
          <div className={styles.path}>
            <span className="grow code selectable truncate" data-tip={path}>
              {path}
            </span>
            <span className="muted">{note}</span>
          </div>
        )}
        {children}
      </section>
    </>
  );
}
