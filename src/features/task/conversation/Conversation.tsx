import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import { Thread } from '@lacrax/components/talk/Thread';
import { Bone, Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import type { FileChange, Message, Task } from '@lacrax/lib/api';
import { explain, type Problem } from '@lacrax/utils/problems';
import { isBlocked } from '@lacrax/utils/tasks';
import { turnsOf } from '@lacrax/utils/turns';
import { ConversationTurn } from './ConversationTurn';
import { Ending } from './Ending';
import { WaitingMessage } from './WaitingMessage';
import styles from './Conversation.module.css';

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
  // Of those that nobody has read, each one with its way back. The rest is what was said.
  const waiting = messages?.filter((m) => m.waiting) ?? [];
  const said = messages?.filter((m) => !m.waiting);
  return (
    <Thread
      news={[messages, task.status, task.decision, changes]}
      asked={`${task.since} ${task.decision?.id}`}
      waits={isBlocked(task)}
      decision={decision}
    >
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
    </Thread>
  );
}
