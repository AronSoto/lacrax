import { useT } from '@verbaly/react';
import type { FileChange } from '@lacrax/lib/api';

export function ChangeCount({ added, removed }: Omit<FileChange, 'path'>) {
  const t = useT();
  if (!added && !removed) return <span className="muted">{t`None`}</span>;
  return (
    <span>
      <span className="green">+{added}</span> <span className="red">−{removed}</span>
    </span>
  );
}
