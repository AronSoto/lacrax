import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { AgentText } from '@lacrax/components/AgentText';
import type { Message, Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem } from '@lacrax/utils/problems';
import { verbFor } from '@lacrax/utils/tasks';
import styles from './Conversation.module.css';

export function Conversation({
  task,
  messages,
  error,
}: {
  task: Task;
  messages?: Message[];
  error?: Problem;
}) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // Follows live text only when the person was already at the bottom.
  useLayoutEffect(() => {
    if (atBottom.current) container.current?.scrollTo({ top: container.current.scrollHeight });
  }, [messages, task.status]);
  const last = messages?.at(-1);
  return (
    <div
      className={styles.scroll}
      ref={container}
      tabIndex={-1}
      onScroll={(e) => {
        const c = e.currentTarget;
        atBottom.current = c.scrollHeight - c.scrollTop - c.clientHeight < 60;
      }}
    >
      <div className={styles.thread}>
        {error && (
          <p className="red" role="alert">
            {explain(t, error)}
          </p>
        )}
        {!messages && !error && <p className="muted">{t`Loading the conversation…`}</p>}
        {messages?.map((x, i) => (
          <MessageItem key={i} message={x} lastRefresh={task.status === 'permission'} />
        ))}
        {task.status === 'running' && !last?.live && (
          <p className="row muted" role="status">
            <LoaderCircle size={16} className="spin" aria-hidden />
            {t`Thinking…`}
          </p>
        )}
      </div>
    </div>
  );
}

function MessageItem({ message: x, lastRefresh }: { message: Message; lastRefresh: boolean }) {
  const t = useT();
  if (x.kind === 'user')
    return (
      <div className={classes(styles.user, 'selectable')}>
        {x.text}
        {x.images > 0 && (
          <small>{t`{${x.images} | one: # image attached | other: # images attached}`}</small>
        )}
      </div>
    );
  if (x.kind === 'text') return <AgentText>{x.text}</AgentText>;
  const denial = {
    nobody: '',
    person: x.result ? t`You denied it and asked: ${x.result}` : t`You denied it.`,
    time: t`Nobody answered in time, so it was denied.`,
  }[x.denied ?? 'nobody'];
  return (
    <details className={styles.action}>
      <summary>
        <span>{verbFor(t, x)}</span>
        <span className={`grow code truncate ${x.error && !denial ? 'red' : ''}`} title={x.text}>
          {x.text.split('\n')[0]}
        </span>
        {x.live && lastRefresh && (
          <span className="brand-text">{t`Waits for your permission`}</span>
        )}
        {x.live && !lastRefresh && (
          <LoaderCircle size={14} className="spin muted" aria-label={t`Running`} />
        )}
        {x.unfinished && <span className="muted">{t`It did not finish`}</span>}
        {x.error &&
          (denial ? (
            <span className="muted">{t`Denied`}</span>
          ) : (
            <span className="red">{t`Failed`}</span>
          ))}
      </summary>
      <pre className="code selectable">
        {[
          x.text.includes('\n') ? x.text : '',
          denial ||
            x.result ||
            (x.live
              ? t`No result yet.`
              : x.unfinished
                ? t`It was stopped before it ended.`
                : t`No output.`),
        ]
          .filter(Boolean)
          .join('\n\n')}
      </pre>
    </details>
  );
}
