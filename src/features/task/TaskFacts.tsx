import { useT } from '@verbaly/react';
import { useApp } from '../../app/context';
import { StatusLabel } from '../../components/StatusLabel';
import type { Task } from '../../lib/api';
import { formatMoment, formatTokens } from '../../lib/format';
import { modelName } from '../../lib/tasks';

export function TaskFacts({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  return (
    <dl className="facts">
      <dt>{t`Status`}</dt>
      <dd>
        <StatusLabel status={task.status} />
      </dd>
      <dt>{t`Project`}</dt>
      <dd>{app.project(task.project)?.name}</dd>
      <dt>{t`Branch`}</dt>
      <dd className="selectable">{task.branch}</dd>
      <dt>{t`Model`}</dt>
      <dd>{modelName(t, task)}</dd>
      <dt>{t`Machine`}</dt>
      <dd>{t`This PC`}</dd>
      <dt>{t`Created`}</dt>
      <dd>{formatMoment(task.created_at)}</dd>
      <dt>{t`Usage`}</dt>
      <dd
        title={t`What was read for the first time plus what was written. It updates when each turn ends.`}
      >
        {task.tokens ? formatTokens(t, task.tokens) : t`No data yet`}
      </dd>
    </dl>
  );
}
