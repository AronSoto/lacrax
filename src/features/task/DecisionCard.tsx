import { useState } from 'react';
import { useApp } from '../../app/context';
import { AgentText } from '../../components/AgentText';
import { StatusIcon } from '../../components/StatusLabel';
import { api, type Task } from '../../lib/api';

let lastDecision = 0;

// The next decision lands in the same spot: a double click must not approve it.
const tooSoon = () => {
  if (Date.now() - lastDecision < 700) return true;
  lastDecision = Date.now();
  return false;
};

// What the agent needs from the person, with all it takes to settle it in place.
export function DecisionCard({
  task: t,
  inThread,
  onAdjust,
}: {
  task: Task;
  inThread?: boolean;
  onAdjust: () => void;
}) {
  const app = useApp();
  const [denying, setDenying] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const d = t.decision ?? {};
  const waiting = app.tasks.filter((x) => x.status === 'permission').length;

  const run = async (f: () => Promise<unknown>, notice: string) => {
    if (busy || tooSoon()) return;
    setBusy(true);
    if (await app.run(f, notice)) {
      setDenying(false);
      setText('');
    }
    setBusy(false);
  };
  const reply = (response: string) =>
    run(
      () =>
        api.send(t.id, {
          text: response,
          images: [],
          model: t.model,
          effort: t.effort,
          permissions: t.permissions,
        }),
      'Respuesta enviada.',
    );
  const answerPermission = (allowed: boolean, always = false) =>
    run(
      () =>
        api
          .answer(t.id, d.id!, allowed, text, always)
          .then(() => (always ? app.reload() : undefined)),
      allowed
        ? always
          ? 'Permitido. No volverá a preguntar por este comando.'
          : 'Permitido. El agente continúa.'
        : 'Negado. No se ejecutó.',
    );

  const title = {
    permission: d.title,
    question: d.question,
    review: 'Terminó y espera tu revisión',
    stopped: 'La tarea se detuvo',
    queued: 'Espera un lugar para empezar',
    running: '',
    done: '',
    cancelled: '',
  }[t.status];
  if (!title) return null;

  return (
    <section className="decision" aria-label="Decisión pendiente">
      <h3 className="request" style={{ margin: 0 }}>
        <StatusIcon status={t.status} />
        <span className="selectable">{title}</span>
      </h3>

      {t.status === 'permission' && (
        <>
          <div
            className="preview code selectable"
            tabIndex={0}
            role="region"
            aria-label="Contenido de la solicitud"
          >
            {d.tool === 'Edit' || d.tool === 'Write'
              ? d.code?.split('\n').map((l, i) => (
                  <div key={i} className={{ '+': 'added', '-': 'removed' }[l[0]!]}>
                    {l}
                  </div>
                ))
              : d.code}
          </div>
          {d.detail && <p className="selectable">{d.detail}</p>}
          {denying && (
            <label>
              Qué debería hacer en su lugar (opcional)
              <input
                className="field"
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setDenying(false);
                  }
                }}
              />
            </label>
          )}
          <div className="actions">
            {denying ? (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => void answerPermission(false)}
                >
                  Negar
                </button>
                <button className="button" onClick={() => setDenying(false)}>
                  Volver
                </button>
              </>
            ) : (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => void answerPermission(true)}
                >
                  Permitir
                </button>
                <button className="button" disabled={busy} onClick={() => setDenying(true)}>
                  Negar
                </button>
                {d.command && (
                  <button
                    className="button"
                    disabled={busy}
                    title={`Solo este comando exacto, en ${app.project(t.project)?.name}`}
                    onClick={() => void answerPermission(true, true)}
                  >
                    Permitir siempre
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {t.status === 'question' && (
        <>
          {!!d.options?.length && (
            <div className="actions">
              {d.options.map((o) => (
                <button key={o} className="button" disabled={busy} onClick={() => void reply(o)}>
                  {o}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void reply(text);
            }}
          >
            <input
              className="field grow"
              aria-label="Otra respuesta"
              placeholder="Otra respuesta"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="button" disabled={busy || !text.trim()}>
              Responder
            </button>
          </form>
        </>
      )}

      {t.status === 'review' && (
        <>
          {d.summary && !inThread && (
            <div style={{ marginTop: 10 }}>
              <AgentText>{d.summary}</AgentText>
            </div>
          )}
          <div className="actions">
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api.close(t.id, true),
                  `Terminada. Los cambios quedan en la rama ${t.branch}.`,
                )
              }
            >
              Marcar como terminada
            </button>
            {t.added + t.removed > 0 && (
              <button className="button" onClick={() => app.openTask(t.id, 'changes')}>
                Ver cambios
              </button>
            )}
            <button className="button" onClick={onAdjust}>
              Pedir ajustes
            </button>
          </div>
        </>
      )}

      {t.status === 'stopped' && (
        <>
          <p className="selectable">{d.reason}</p>
          <div className="actions">
            <button
              className="button primary"
              disabled={busy}
              onClick={() => void run(() => api.resume(t.id), 'Tarea reanudada.')}
            >
              Reanudar
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                void run(() => api.close(t.id, false), 'Tarea cancelada. La rama se conserva.')
              }
            >
              Cancelar tarea
            </button>
          </div>
        </>
      )}

      {t.status === 'queued' && (
        <p>
          No hay lugar libre
          {waiting > 0 &&
            `: ${waiting === 1 ? 'un agente espera' : `${waiting} agentes esperan`} tu respuesta`}
          . Empieza sola cuando termine un agente.
        </p>
      )}
    </section>
  );
}
