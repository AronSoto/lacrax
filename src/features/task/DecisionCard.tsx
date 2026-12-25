import { useT } from '@verbaly/react';
import { type ReactNode, useEffect, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { classes } from '@lacrax/utils/classes';
import styles from './DecisionCard.module.css';

// The one place where the person acts on a task. With a piece in its corner, it waits for them.
export function DecisionCard({
  title,
  about,
  waits = true,
  busy,
  settled,
  children,
}: {
  title?: ReactNode;
  // What it takes to decide.
  about?: ReactNode;
  waits?: boolean;
  busy: boolean;
  settled: boolean;
  children?: ReactNode;
}) {
  const { selected } = useApp();
  const t = useT();
  const card = useRef<HTMLElement>(null);
  // The button that settled the last one took the focus with it. On the card, no key approves.
  useEffect(() => {
    if (waits && document.activeElement === document.body)
      card.current?.focus({ preventScroll: true });
  }, [waits]);
  return (
    <section
      ref={card}
      tabIndex={-1}
      className={classes('panel', styles.card)}
      aria-label={waits ? t`Pending decision` : t`Write to the agent`}
      aria-busy={busy}
      data-settled={settled || undefined}
    >
      {waits && <i className={classes('piece', styles.corner)} aria-hidden />}
      {(title || about) && (
        <div className={styles.about}>
          {title && (
            <h3 className={styles.title}>
              <Face ai={selected?.ai ?? 'claude'} size={24} />
              <span className="selectable">{title}</span>
            </h3>
          )}
          {about}
        </div>
      )}
      {children}
    </section>
  );
}
