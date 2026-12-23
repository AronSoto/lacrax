import { useT } from '@verbaly/react';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { ChangeCount } from '../../components/ChangeCount';
import { EmptyState } from '../../components/EmptyState';
import { api, type FileChange, type Task } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { explain, type Problem } from '../../lib/problems';
import { CodeLines } from './CodeLines';

export function Changes({
  task,
  changes,
  error,
}: {
  task: Task;
  changes?: FileChange[];
  error?: Problem;
}) {
  const t = useT();
  const [selected, setSelected] = useState('');
  const current = changes?.find((c) => c.path === selected) ?? changes?.[0];
  const key = current ? `${task.id} ${current.path} ${current.added} ${current.removed}` : '';
  const diff = useLoad(key, () =>
    current ? api.diff(task.id, current.path) : Promise.resolve([]),
  );
  if (error)
    return (
      <EmptyState title={t`The changes could not be read`}>
        <p>{explain(t, error)}</p>
      </EmptyState>
    );
  if (!changes) return <p className="empty muted">{t`Looking for changes…`}</p>;
  if (!current)
    return (
      <EmptyState title={t`No changes yet`}>
        <p>{t`Each file the agent changes will show up here, compared with where it started.`}</p>
      </EmptyState>
    );
  return (
    <>
      <nav className="tree" aria-label={t`Changed files`}>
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
      <section className="viewer" aria-label={t`Changes in the file`}>
        <div className="file-path">
          <span className="grow code selectable truncate" title={current.path}>
            {current.path}
          </span>
          <span className="muted">{t`Compared with the start of the task`}</span>
        </div>
        {diff.error ? (
          <p className="empty muted">{explain(t, diff.error)}</p>
        ) : diff.data ? (
          <CodeLines lines={diff.data} path={current.path} diff />
        ) : (
          <p className="empty muted">{t`Loading…`}</p>
        )}
      </section>
    </>
  );
}
