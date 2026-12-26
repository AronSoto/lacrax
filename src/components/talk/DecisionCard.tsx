import { useT } from '@verbaly/react';
import { type ReactNode, useEffect, useRef } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './DecisionCard.module.css';

// The one place where the person acts. With a piece in its corner, it waits for them.
export function DecisionCard({
  face,
  title,
  about,
  waits = true,
  label,
  busy,
  settled,
  children,
}: {
  // Who asks, next to what is asked.
  face?: ReactNode;
  title?: ReactNode;
  // What it takes to decide.
  about?: ReactNode;
  waits?: boolean;
  // What it is, when it is neither a decision nor a box to write in.
  label?: string;
  busy: boolean;
  settled: boolean;
  children?: ReactNode;
}) {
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
      aria-label={label ?? (waits ? t`Pending decision` : t`Write to the agent`)}
      aria-busy={busy}
      data-settled={settled || undefined}
    >
      {waits && <i className={classes('piece', styles.corner)} aria-hidden />}
      {(title || about) && (
        <div className={classes(styles.about, 'appears')}>
          {title && (
            <h3 className={styles.title}>
              {face}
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
