import { useT } from '@verbaly/react';
import { ArrowDown } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Bone, Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import type { FileChange, Message, Task } from '@lacrax/lib/api';
import { explain, type Problem } from '@lacrax/utils/problems';
import { classes } from '@lacrax/utils/classes';
import { isBlocked } from '@lacrax/utils/tasks';
import { turnsOf } from '@lacrax/utils/turns';
import { ConversationTurn } from './ConversationTurn';
import { Ending } from './Ending';
import { useStill } from './useStill';
import { WaitingMessage } from './WaitingMessage';
import styles from './Conversation.module.css';

// So close to the end, who reads is following it.
const NEAR = 60;

export function Conversation({
  task,
  messages,
  error,
  changes,
  openChanges,
  takeBack,
  decision,
}: {
  task: Task;
  messages?: Message[];
  error?: Problem;
  changes: FileChange[];
  openChanges: (path?: string) => void;
  takeBack: (said: string) => void;
  // What it waits for, where it happened. It is there also while the rest is read, or if it fails.
  decision: ReactNode;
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
  }, [messages, task.status, task.decision, changes]);
  const { thread, isStill } = useStill(`${task.since} ${task.decision?.id}`);
  const name = t`Go to the end`;
  // Of those that nobody has read, each one with its way back. The rest is what was said.
  const waiting = messages?.filter((m) => m.waiting) ?? [];
  const said = messages?.filter((m) => !m.waiting);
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
        <div ref={thread} className={styles.thread}>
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
          {said &&
            turnsOf(said, task.status).map((turn, i) => (
              <ConversationTurn
                key={i}
                turn={turn}
                task={task}
                status={task.status}
                changes={changes}
                openChanges={openChanges}
              />
            ))}
          {waiting.map((m) => (
            <WaitingMessage
              key={m.waiting}
              message={m}
              status={task.status}
              onTakeBack={() => takeBack(m.waiting!)}
            />
          ))}
          {messages && <Ending task={task} />}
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
          className={classes(styles.end, isBlocked(task) && styles.asks)}
          aria-label={isBlocked(task) ? undefined : name}
          data-tip={isBlocked(task) ? undefined : name}
          onClick={() => {
            goToEnd();
            // It leaves on arriving, and would take the focus with it.
            container.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDown size={16} aria-hidden />
          {isBlocked(task) && t`An answer waits for you`}
        </button>
      )}
    </div>
  );
}
