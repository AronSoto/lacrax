import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { NEW_TASK, useEmptyTask, useSaved } from '@lacrax/state/useNewTask';
import { StartBox, useStart } from '@lacrax/components/write/StartBox';
import { TaskList } from '@lacrax/components/page/TaskList';
import { Button } from '@lacrax/components/ui/Button';
import { api } from '@lacrax/lib/api';
import { waitingOf } from '@lacrax/utils/lists';
import styles from './Home.module.css';

// Where Lacrax begins. What is written here is a chat or, with a project, a task in its copy.
export function Home() {
  const app = useApp();
  const t = useT();
  const start = useStart(NEW_TASK, useEmptyTask(), true);
  const again = useSaved();
  const { draft, write } = start;
  const saved = app.saved.find((s) => s.instruction === draft.prompt.text.trim());
  return (
    <main className={styles.home} aria-label={t`Start`}>
      <StartBox
        isPage
        start={start}
        title={t`What can I help you with?`}
        placeholder={t`Ask something, or ask for some work`}
      >
        {app.saved.length > 0 && (
          <div className={styles.saved} role="group" aria-label={t`Saved`}>
            <span className="muted" aria-hidden>{t`Saved`}</span>
            {app.saved.map((s) => (
              <Button
                key={s.id}
                className={styles.one}
                aria-pressed={s === saved}
                tip={s.instruction}
                onClick={() => write(again(draft, s))}
              >
                <span className="truncate">{s.name}</span>
              </Button>
            ))}
            {saved && (
              <Button
                variant="faint"
                onClick={() =>
                  void app.run(() => api.forgetSaved(saved.id), t`It is no longer saved.`)
                }
              >
                {t`Stop saving it`}
              </Button>
            )}
          </div>
        )}
        <TaskList title={t`Need you`} tasks={waitingOf(app.tasks)} />
      </StartBox>
    </main>
  );
}
