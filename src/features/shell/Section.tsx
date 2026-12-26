import { useT } from '@verbaly/react';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { type SectionName, useApp } from '@lacrax/state/context';
import { Fold } from '@lacrax/components/ui/Fold';
import { classes } from '@lacrax/utils/classes';
import styles from './Section.module.css';

// A part of the sidebar that folds on its own. With only icons left there is no title to open it.
export function Section({
  id,
  name,
  count,
  waits,
  action,
  none,
  children,
}: {
  id: SectionName;
  name: string;
  // How many there are, for when they are not in sight.
  count?: number;
  // Something in it needs the person: folded, only its title can say so.
  waits: boolean;
  action?: ReactNode;
  // What it says while there is nothing in it.
  none?: string | false;
  children: ReactNode;
}) {
  const app = useApp();
  const t = useT();
  const isOpen = app.folded || !app.settings.folded.includes(id);
  return (
    <section className={styles.section} aria-labelledby={`sidebar-${id}`}>
      <div className={styles.header} hidden={app.folded}>
        <h2 id={`sidebar-${id}`} className={styles.title}>
          <button type="button" aria-expanded={isOpen} onClick={() => app.toggleSection(id)}>
            {name}
            <ChevronDown size={12} aria-hidden />
            {!isOpen && waits && (
              <>
                <i className="piece" aria-hidden />
                <span className="visually-hidden">{t`Needs you`}</span>
              </>
            )}
            {!isOpen && count !== undefined && <span className={styles.count}>{count}</span>}
          </button>
        </h2>
        {action}
      </div>
      <Fold isOpen={isOpen}>
        {children}
        {none && <p className={classes(styles.none, 'muted unfolded-only')}>{none}</p>}
      </Fold>
    </section>
  );
}
