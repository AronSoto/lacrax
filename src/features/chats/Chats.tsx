import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { TaskRow } from '@lacrax/components/page/TaskRow';
import { Button } from '@lacrax/components/ui/Button';
import { EmptyState } from '@lacrax/components/ui/EmptyState';
import { chatsOf } from '@lacrax/utils/lists';
import styles from './Chats.module.css';

// All of them: in the sidebar there is only room for the last ones.
export function Chats() {
  const app = useApp();
  const t = useT();
  const chats = chatsOf(app.tasks);
  if (!chats.length)
    return (
      <EmptyState title={t`No chats yet`}>
        <p>{t`What you ask with no project stays here.`}</p>
        <Button variant="primary" onClick={app.goHome}>
          {t`New chat`}
        </Button>
      </EmptyState>
    );
  return (
    <main className={styles.chats} aria-labelledby="chats">
      <div className="arrives">
        <h1 id="chats">{t`Chats`}</h1>
        {chats.map((chat) => (
          <TaskRow key={chat.id} task={chat} onOpen={app.openTask} />
        ))}
      </div>
    </main>
  );
}
