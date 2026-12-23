import { FileText } from 'lucide-react';
import { useState } from 'react';
import { ChangeCount } from '../../components/ChangeCount';
import { EmptyState } from '../../components/EmptyState';
import { api, type FileChange, type Task } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { CodeLines } from './CodeLines';

export function Changes({
  task: t,
  changes,
  error,
}: {
  task: Task;
  changes?: FileChange[];
  error?: string;
}) {
  const [selected, setSelected] = useState('');
  const current = changes?.find((c) => c.path === selected) ?? changes?.[0];
  const key = current ? `${t.id} ${current.path} ${current.added} ${current.removed}` : '';
  const diff = useLoad(key, () => (current ? api.diff(t.id, current.path) : Promise.resolve([])));
  if (error)
    return (
      <EmptyState title="No se pudieron leer los cambios">
        <p>{error}</p>
      </EmptyState>
    );
  if (!changes) return <p className="empty muted">Buscando cambios…</p>;
  if (!current)
    return (
      <EmptyState title="Todavía no hay cambios">
        <p>Aquí verás cada archivo que el agente modifique, comparado con el punto de partida.</p>
      </EmptyState>
    );
  return (
    <>
      <nav className="tree" aria-label="Archivos modificados">
        {changes.map((c) => (
          <button
            key={c.path}
            className="option"
            title={c.path}
            aria-current={c === current}
            onClick={() => setSelected(c.path)}
          >
            <FileText size={16} aria-hidden />
            <span className="grow truncate">{c.path.split('/').pop()}</span>
            <small>
              <ChangeCount {...c} />
            </small>
          </button>
        ))}
      </nav>
      <section className="viewer" aria-label="Cambios del archivo">
        <div className="file-path">
          <span className="grow code selectable truncate" title={current.path}>
            {current.path}
          </span>
          <span className="muted">Comparado con el inicio de la tarea</span>
        </div>
        {diff.error ? (
          <p className="empty muted">{diff.error}</p>
        ) : diff.data ? (
          <CodeLines lines={diff.data} path={current.path} diff />
        ) : (
          <p className="empty muted">Cargando…</p>
        )}
      </section>
    </>
  );
}
