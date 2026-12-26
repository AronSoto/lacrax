import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import type { Task } from '@lacrax/lib/api';
import { formatMoment, formatTokens } from '@lacrax/utils/format';
import { isChat, modelName } from '@lacrax/utils/tasks';
import { ChangeCount } from '@lacrax/features/task/code/ChangeCount';
import styles from './TaskFacts.module.css';

export function TaskFacts({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  return (
    <dl className={styles.facts}>
      {!isChat(task) && (
        <>
          <dt>{t`Project`}</dt>
          <dd>{app.project(task.project)?.name}</dd>
          <dt>{t`Branch`}</dt>
          <dd className="selectable">{task.branch}</dd>
        </>
      )}
      <dt>{t`Model`}</dt>
      <dd>{modelName(t, task)}</dd>
      {!isChat(task) && (
        <>
          <dt>{t`Changes`}</dt>
          <dd>
            <ChangeCount added={task.added} removed={task.removed} />
          </dd>
        </>
      )}
      <dt>{t`Created`}</dt>
      <dd>{formatMoment(task.created_at)}</dd>
      <dt>{t`Usage`}</dt>
      <dd
        data-tip={t`What was read for the first time plus what was written. It updates when each turn ends.`}
      >
        {task.tokens ? formatTokens(t, task.tokens) : t`No data yet`}
      </dd>
    </dl>
  );
}
