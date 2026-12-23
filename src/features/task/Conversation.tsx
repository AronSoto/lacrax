import { LoaderCircle } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { AgentText } from '../../components/AgentText';
import { ChangeCount } from '../../components/ChangeCount';
import type { Message, Task } from '../../lib/api';
import { useMedia } from '../../lib/hooks';
import { verbFor, wasDenied } from '../../lib/tasks';
import { DecisionCard } from './DecisionCard';
import { TaskFacts } from './TaskFacts';

export function Conversation({
  task: t,
  messages,
  error,
  onAdjust,
}: {
  task: Task;
  messages?: Message[];
  error?: string;
  onAdjust: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const isWide = useMedia('(min-width: 1180px)');
  // Follows live text only when the person was already at the bottom.
  useLayoutEffect(() => {
    if (atBottom.current) container.current?.scrollTo({ top: container.current.scrollHeight });
  }, [messages, t.status]);
  useEffect(() => {
    atBottom.current = true;
  }, [t.id]);
  const last = messages?.at(-1);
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
              {error}
            </p>
          )}
          {!messages && !error && <p className="muted">Cargando la conversación…</p>}
          {messages?.map((x, i) => (
            <MessageItem key={i} message={x} lastRefresh={t.status === 'permission'} />
          ))}
          {t.status === 'running' && !last?.live && (
            <p className="row muted" role="status">
              <LoaderCircle size={16} className="spin" aria-hidden />
              Pensando…
            </p>
          )}
          <div style={{ fontSize: 13 }}>
            <DecisionCard inThread task={t} onAdjust={onAdjust} />
          </div>
        </div>
      </div>
      {isWide && (
        <aside
          aria-label="Datos de la tarea"
          style={{
            flex: '0 0 270px',
            padding: '22px 20px',
            borderLeft: '1px solid var(--border)',
            overflow: 'auto',
          }}
        >
          <TaskFacts task={t} />
          <dl className="facts" style={{ marginTop: 7 }}>
            <dt>Cambios</dt>
            <dd>
              <ChangeCount added={t.added} removed={t.removed} />
            </dd>
          </dl>
        </aside>
      )}
    </>
  );
}

function MessageItem({ message: x, lastRefresh }: { message: Message; lastRefresh: boolean }) {
  if (x.kind === 'user')
    return (
      <div className="user selectable">
        {x.text}
        {x.result && <small>{x.result}</small>}
      </div>
    );
  if (x.kind === 'text') return <AgentText>{x.text}</AgentText>;
  const denied = wasDenied(x);
  return (
    <details className="action">
      <summary>
        <span>{verbFor(x)}</span>
        <span className={`grow code truncate ${x.error && !denied ? 'red' : ''}`} title={x.text}>
          {x.text.split('\n')[0]}
        </span>
        {x.live && lastRefresh && <span className="brand-text">Espera tu permiso</span>}
        {x.live && !lastRefresh && (
          <LoaderCircle size={14} className="spin muted" aria-label="En marcha" />
        )}
        {x.error &&
          (denied ? <span className="muted">Negado</span> : <span className="red">Falló</span>)}
      </summary>
      <pre className="code selectable">
        {[
          x.text.includes('\n') ? x.text : '',
          x.result || (x.live ? 'Todavía sin resultado.' : 'Sin salida.'),
        ]
          .filter(Boolean)
          .join('\n\n')}
      </pre>
    </details>
  );
}
