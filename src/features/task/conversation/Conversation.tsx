import { useT } from '@verbaly/react';
import { ArrowDown } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Bone, Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import type { FileChange, Message, Task } from '@lacrax/lib/api';
import { explain, type Problem } from '@lacrax/utils/problems';
import { turnsOf } from '@lacrax/utils/turns';
import { ConversationTurn } from './ConversationTurn';
import styles from './Conversation.module.css';

// So close to the end, who reads is following it.
const NEAR = 60;

export function Conversation({
  task,
  messages,
  error,
  changes,
  openChanges,
}: {
  task: Task;
  messages?: Message[];
  error?: Problem;
  changes: FileChange[];
  openChanges: (path?: string) => void;
}) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const [isAtEnd, setAtEnd] = useState(true);
  const goToEnd = () => container.current?.scrollTo({ top: container.current.scrollHeight });
  const followed = useRef(true);
  // Follows live text only when the person was already at the bottom.
  useLayoutEffect(() => {
    if (!followed.current) return;
    goToEnd();
    // What was out of sight has its real height once it is painted: the end is a bit further.
    let i = requestAnimationFrame(() => (i = requestAnimationFrame(goToEnd)));
    return () => cancelAnimationFrame(i);
  }, [messages, task.status]);
  const name = t`Go to the end`;
  return (
    <div className={styles.conversation}>
      <div
        className={styles.scroll}
        ref={container}
        tabIndex={-1}
        onScroll={({ currentTarget: c }) => {
          followed.current = c.scrollHeight - c.scrollTop - c.clientHeight < NEAR;
          setAtEnd(followed.current);
        }}
      >
        <div className={styles.thread}>
          {error && (
            <p className="red" role="alert">
              {explain(t, error)}
            </p>
          )}
          {!messages && !error && (
            <Skeleton name={t`Loading the conversation…`} className={styles.coming}>
              <Bone width="42%" height={42} />
              <div>
                <Bone width={24} height={24} round />
                <Lines of={4} />
              </div>
            </Skeleton>
          )}
          {messages &&
            turnsOf(messages, task.status).map((turn, i) => (
              <ConversationTurn
                key={i}
                turn={turn}
                task={task}
                status={task.status}
                changes={changes}
                openChanges={openChanges}
              />
            ))}
        </div>
      </div>
      {!isAtEnd && (
        <button
          type="button"
          className={styles.end}
          aria-label={name}
          data-tip={name}
          onClick={() => {
            goToEnd();
            // It leaves on arriving, and would take the focus with it.
            container.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
}
