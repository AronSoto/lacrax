import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { TaskFace } from '@lacrax/components/who/TaskFace';
import { Option } from '@lacrax/components/ui/Option';
import type { Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { chatsOf, lastChats } from '@lacrax/utils/lists';
import { isUnread, needsYou, titleOf } from '@lacrax/utils/tasks';
import { Row } from './Row';
import { Section } from './Section';
import styles from './ChatSection.module.css';

// The rest are in their own page.
const RECENT = 5;

// What they talk about with no project: the last ones, and all of those that wait or work.
export function ChatSection() {
  const app = useApp();
  const t = useT();
  const chats = chatsOf(app.tasks);
  const last = lastChats(chats, RECENT);
  if (!chats.length) return null;
  return (
    <Section id="chats" name={t`Chats`} count={chats.length} waits={chats.some(needsYou)}>
      {last.map((chat) => (
        <ChatRow key={chat.id} chat={chat} />
      ))}
      {chats.length > last.length && (
        <Option
          className={classes(styles.all, 'unfolded-only')}
          aria-current={app.view === 'chats'}
          onClick={() => app.showView('chats')}
        >
          {t`See all of them`}
        </Option>
      )}
    </Section>
  );
}

function ChatRow({ chat }: { chat: Task }) {
  const app = useApp();
  const t = useT();
  const title = titleOf(t, chat);
  return (
    <Row
      kind="task"
      id={chat.id}
      name={title}
      isPinned={chat.is_pinned}
      tip={title}
      aria-current={app.selected?.id === chat.id}
      onClick={() => app.openTask(chat.id)}
    >
      <TaskFace task={chat} size={18} works={chat.status === 'running'} waits={needsYou(chat)} />
      <span className="grow truncate label">{title}</span>
      {isUnread(chat) && (
        <>
          <i className={classes(styles.unread, 'unfolded-only')} aria-hidden />
          <span className="visually-hidden">{t`Not read yet`}</span>
        </>
      )}
    </Row>
  );
}
