import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { type SectionName, useApp } from '@lacrax/app/context';
import { classes } from '@lacrax/utils/classes';
import styles from './Section.module.css';

// A part of the sidebar that folds on its own. With only icons left there is no title to open it.
export function Section({
  id,
  name,
  count,
  action,
  children,
}: {
  id: SectionName;
  name: string;
  // How many there are, for when they are not in sight.
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  const app = useApp();
  const isOpen = app.folded || !app.settings.folded.includes(id);
  return (
    <section className={styles.section} aria-labelledby={`sidebar-${id}`}>
      <div className={classes(styles.header, 'unfolded-only')}>
        <h2 id={`sidebar-${id}`} className={styles.title}>
          <button type="button" aria-expanded={isOpen} onClick={() => app.toggleSection(id)}>
            {name}
            <ChevronDown size={12} aria-hidden />
            {!isOpen && count !== undefined && <span className={styles.count}>{count}</span>}
          </button>
        </h2>
        {action}
      </div>
      {isOpen && children}
    </section>
  );
}
