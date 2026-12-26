import { useT } from '@verbaly/react';
import { ArrowDown } from 'lucide-react';
import { type ReactNode, type UIEvent, useLayoutEffect, useRef, useState } from 'react';
import { useStill } from '@lacrax/hooks/useStill';
import { classes } from '@lacrax/utils/classes';
import styles from './Thread.module.css';

// So close to the end, who reads is following it.
const NEAR = 60;

// Keeps the end in sight for who is there. Whoever went up to read stays where they are.
function useEnd(news: unknown[]) {
  const container = useRef<HTMLDivElement>(null);
  const [isAtEnd, setAtEnd] = useState(true);
  const followed = useRef(true);
  const goToEnd = () => container.current?.scrollTo({ top: container.current.scrollHeight });
  useLayoutEffect(() => {
    if (!followed.current) return;
    goToEnd();
    // What was out of sight has its real height once it is painted: the end is a bit further.
    let i = requestAnimationFrame(() => (i = requestAnimationFrame(goToEnd)));
    return () => cancelAnimationFrame(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, news);
  const onScroll = ({ currentTarget: c }: UIEvent<HTMLDivElement>) => {
    followed.current = c.scrollHeight - c.scrollTop - c.clientHeight < NEAR;
    setAtEnd(followed.current);
  };
  return { container, isAtEnd, goToEnd, onScroll };
}

// What was said, with the last of it in sight, and what it waits for where it happened.
export function Thread({
  news,
  asked,
  waits,
  decision,
  children,
}: {
  // Whatever makes it longer, for who is at the end to go on seeing it.
  news: unknown[];
  // Which decision it is. Another one takes no click that was for the one before.
  asked: string;
  // It cannot go on without the person: it is said also while they read something above.
  waits: boolean;
  decision?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const { container, isAtEnd, goToEnd, onScroll } = useEnd(news);
  const { thread, isStill } = useStill(asked);
  const name = t`Go to the end`;
  return (
    <div className={styles.frame}>
      <div className={styles.scroll} ref={container} tabIndex={-1} onScroll={onScroll}>
        <div ref={thread} className={styles.thread}>
          {children}
          {decision && (
            <div
              className={styles.decision}
              // With the keyboard there is no place to miss: that click has no count.
              onClickCapture={(e) => {
                if (e.detail > 0 && !isStill()) e.stopPropagation();
              }}
            >
              {decision}
            </div>
          )}
        </div>
      </div>
      {!isAtEnd && (
        <button
          type="button"
          className={classes(styles.end, waits && styles.asks)}
          aria-label={waits ? undefined : name}
          data-tip={waits ? undefined : name}
          onClick={() => {
            goToEnd();
            // It leaves on arriving, and would take the focus with it.
            container.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDown size={16} aria-hidden />
          {waits && t`An answer waits for you`}
        </button>
      )}
    </div>
  );
}
