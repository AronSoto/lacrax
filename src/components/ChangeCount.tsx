import type { FileChange } from '../lib/api';

export function ChangeCount({ added, removed }: Omit<FileChange, 'path'>) {
  if (!added && !removed) return <span className="muted">Ninguno</span>;
  return (
    <span>
      <span className="green">+{added}</span> <span className="red">−{removed}</span>
    </span>
  );
}
