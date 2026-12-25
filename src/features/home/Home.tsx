import { useT } from '@verbaly/react';
import { ArrowUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import {
  NEW_TASK,
  type NewTask,
  useEmptyTask,
  usePossible,
  useSaved,
} from '@lacrax/app/useNewTask';
import { Composer } from '@lacrax/components/Composer';
import { TaskRow } from '@lacrax/components/TaskRow';
import { Button } from '@lacrax/components/ui/Button';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api } from '@lacrax/lib/api';
import { canWork } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { waitingOf } from '@lacrax/utils/queue';
import { ConnectAi } from './ConnectAi';
import { PlaceMenu } from './PlaceMenu';
import styles from './Home.module.css';

// Where Lacrax begins. What is written here is a chat or, with a project, a task in its copy.
export function Home() {
  const app = useApp();
  const t = useT();
  const page = useRef<HTMLElement>(null);
  const [kept, write, clear] = useDraft<NewTask>(NEW_TASK, useEmptyTask());
  const draft = usePossible()(kept);
  const again = useSaved();
  const { prompt, project } = draft;
  const place = app.project(project)?.name;
  const saved = app.saved.find((s) => s.instruction === prompt.text.trim());
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const isReady = app.ais.some(canWork);
  const canSend = !creating && isReady && !!prompt.text.trim();
  const waiting = waitingOf(app.tasks);
  // Whoever comes here comes to write.
  useEffect(() => page.current?.querySelector('textarea')?.focus(), []);
  const send = async () => {
    if (!canSend) return;
    setCreating(true);
    setError(null);
    try {
      const { id } = await api.create(project, prompt);
      await app.reload();
      clear();
      app.openTask(id);
    } catch (e) {
      setError(toProblem(e));
      setCreating(false);
    }
  };
  const does = place ? t`Create task` : t`Send`;
  return (
    <main ref={page} className={styles.home} aria-label={t`Start`}>
      <div className={classes(styles.middle, 'arrives')}>
        <h1>{t`What can I help you with?`}</h1>
        <ConnectAi />
        <div className={classes(styles.box, 'panel')}>
          <Composer
            tall
            crew
            prompt={prompt}
            onChange={(next) => write({ prompt: next, project })}
            send={() => void send()}
            label={t`Your message`}
            placeholder={t`Ask something, or ask for some work`}
            place={
              <PlaceMenu project={project} onChange={(next) => write({ prompt, project: next })} />
            }
            after={
              <Button
                variant="primary"
                className={styles.send}
                aria-label={does}
                tip={does}
                disabled={!canSend}
                onClick={() => void send()}
              >
                <ArrowUp size={16} />
              </Button>
            }
          />
        </div>
        {error && (
          <p className={classes(styles.note, 'red selectable')} role="alert">
            {explain(t, error)}
          </p>
        )}
        <p className={classes(styles.note, 'muted')}>
          {place
            ? t`It works on a separate copy of ${place}: your last commit and your .env files. It will not see what you have not committed.`
            : t`A conversation. It opens no folder of yours and reads no rules of a project.`}
        </p>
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
        {waiting.length > 0 && (
          <section className={styles.waiting} aria-labelledby="home-waiting">
            <h2 id="home-waiting">{t`Need you`}</h2>
            {waiting.map((task) => (
              <TaskRow key={task.id} task={task} onOpen={app.openTask} />
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
