import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { FirstSteps } from './FirstSteps';

// What takes the place of the tasks when there are none in the list.
export function NothingHere() {
  const app = useApp();
  const t = useT();
  if (!app.tasks.length) return <FirstSteps />;
  if (app.view === 'history')
    return (
      <EmptyState title={t`The history is empty`}>
        <p>{t`The tasks you mark as done or cancel stay here.`}</p>
      </EmptyState>
    );
  return (
    <EmptyState title={t`Nothing pending`}>
      <p>
        {t`Create a task and get on with your own work. If the agent needs something, it will show up here and Windows will notify you.`}
      </p>
      <Button variant="primary" onClick={() => app.openDialog('new-task')}>
        {t`New task`}
      </Button>
    </EmptyState>
  );
}
