import { useT } from '@verbaly/react';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { Option } from '@lacrax/components/ui/Option';
import { useLoad } from '@lacrax/hooks/useLoad';
import { api, type FileChange, type Task } from '@lacrax/lib/api';
import { explain, type Problem } from '@lacrax/utils/problems';
import { ChangeCount } from './ChangeCount';
import { CodeLines } from './CodeLines';
import { Explorer } from './Explorer';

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
  if (!changes) return <EmptyState>{t`Looking for changes…`}</EmptyState>;
  if (!current)
    return (
      <EmptyState title={t`No changes yet`}>
        <p>{t`Each file the agent changes will show up here, compared with where it started.`}</p>
      </EmptyState>
    );
  return (
    <Explorer
      listName={t`Changed files`}
      name={t`Changes in the file`}
      path={current.path}
      note={t`Compared with the start of the task`}
      list={changes.map((c) => (
        <Option
          key={c.path}
          dense
          title={c.path}
          aria-current={c === current}
          onClick={() => setSelected(c.path)}
        >
          <FileText size={16} aria-hidden />
          <span className="grow truncate">{c.path.split('/').pop()}</span>
          <small>
            <ChangeCount {...c} />
          </small>
        </Option>
      ))}
    >
      {diff.error ? (
        <EmptyState>{explain(t, diff.error)}</EmptyState>
      ) : diff.data ? (
        <CodeLines lines={diff.data} path={current.path} diff />
      ) : (
        <EmptyState>{t`Loading…`}</EmptyState>
      )}
    </Explorer>
  );
}
