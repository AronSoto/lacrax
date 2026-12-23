import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { AgentText } from '../../components/AgentText';
import { ChangeCount } from '../../components/ChangeCount';
import type { Message, Task } from '../../lib/api';
import { useMedia } from '../../lib/hooks';
import { explain, type Problem } from '../../lib/problems';
import { verbFor } from '../../lib/tasks';
import { DecisionCard } from './DecisionCard';
import { TaskFacts } from './TaskFacts';

export function Conversation({
  task,
  messages,
  error,
  onAdjust,
}: {
  task: Task;
  messages?: Message[];
  error?: Problem;
  onAdjust: () => void;
}) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const isWide = useMedia('(min-width: 1180px)');
  // Follows live text only when the person was already at the bottom.
  useLayoutEffect(() => {
    if (atBottom.current) container.current?.scrollTo({ top: container.current.scrollHeight });
  }, [messages, task.status]);
  useEffect(() => {
    atBottom.current = true;
  }, [task.id]);
  const last = messages?.at(-1);
  // Shown before the messages, the decision would jump down under the click when they arrive.
  const isLoaded = !!messages || !!error;
  return (
    <>
      <div
        className="scroll"
        ref={container}
        tabIndex={-1}
        onScroll={(e) => {
          const c = e.currentTarget;
          atBottom.current = c.scrollHeight - c.scrollTop - c.clientHeight < 60;
        }}
      >
        <div className="thread">
          {error && (
            <p className="red" role="alert">
              {explain(t, error)}
            </p>
          )}
          {!isLoaded && <p className="muted">{t`Loading the conversation…`}</p>}
          {messages?.map((x, i) => (
            <MessageItem key={i} message={x} lastRefresh={task.status === 'permission'} />
          ))}
          {task.status === 'running' && !last?.live && (
            <p className="row muted" role="status">
              <LoaderCircle size={16} className="spin" aria-hidden />
              {t`Thinking…`}
            </p>
          )}
          {isLoaded && (
            <div style={{ fontSize: 13 }}>
              <DecisionCard inThread task={task} onAdjust={onAdjust} />
            </div>
          )}
        </div>
      </div>
      {isWide && (
        <aside
          aria-label={t`Task facts`}
          style={{
            flex: '0 0 270px',
            padding: '22px 20px',
            borderLeft: '1px solid var(--border)',
            overflow: 'auto',
          }}
        >
          <TaskFacts task={task} />
          <dl className="facts" style={{ marginTop: 7 }}>
            <dt>{t`Changes`}</dt>
            <dd>
              <ChangeCount added={task.added} removed={task.removed} />
            </dd>
          </dl>
        </aside>
      )}
    </>
  );
}

function MessageItem({ message: x, lastRefresh }: { message: Message; lastRefresh: boolean }) {
  const t = useT();
  if (x.kind === 'user')
    return (
      <div className="user selectable">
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
    <details className="action">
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
          denial || x.result || (x.live ? t`No result yet.` : t`No output.`),
        ]
          .filter(Boolean)
          .join('\n\n')}
      </pre>
    </details>
  );
}
