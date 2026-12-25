import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { EmptyState } from '@lacrax/components/ui/EmptyState';

// What takes the place of the tasks when there are none in the list.
export function NothingHere() {
  const app = useApp();
  const t = useT();
  if (app.view === 'history')
    return (
      <EmptyState title={t`The history is empty`}>
        <p>{t`Your chats, and the tasks you mark as done or cancel, stay here.`}</p>
      </EmptyState>
    );
  return (
    <EmptyState title={t`Nothing pending`}>
      <p>
        {t`Ask for something and get on with your own work. If an agent needs you, it will show up here and Windows will notify you.`}
      </p>
      <Button variant="primary" onClick={app.goHome}>
        {t`New chat`}
      </Button>
    </EmptyState>
  );
}
