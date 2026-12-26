import { useT } from '@verbaly/react';
import { Pencil } from 'lucide-react';
import { type ItemAt, useApp } from '@lacrax/state/context';
import { useNaming } from '@lacrax/state/useNaming';
import { NameBox } from '@lacrax/components/page/NameBox';
import type { Task } from '@lacrax/lib/api';
import { titleOf } from '@lacrax/utils/tasks';
import styles from './TaskTitle.module.css';

// What it is called. Pressing it changes it, and from then on only the person does.
export function TaskTitle({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const title = titleOf(t, task);
  const item: ItemAt = { kind: 'task', id: task.id, spot: 'page' };
  const { isNaming, onEnd } = useNaming(item, title);
  return (
    <>
      {isNaming && <NameBox large name={title} label={t`Title`} onEnd={onEnd} />}
      <h1 className={styles.title} hidden={isNaming}>
        <button
          type="button"
          data-tip={title}
          aria-description={t`Change the title`}
          onClick={() => app.setNaming(item)}
        >
          <span className="truncate">{title}</span>
          <Pencil size={13} aria-hidden />
        </button>
      </h1>
    </>
  );
}
