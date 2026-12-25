import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { useDraft } from '@lacrax/hooks/useDraft';
import { useNow } from '@lacrax/hooks/useNow';
import { api, type Prompt, type Task } from '@lacrax/lib/api';
import { aiNames, limitTitle } from '@lacrax/utils/ais';
import { formatMoment } from '@lacrax/utils/format';
import { emptyPrompt, isChat, waitsForLimit } from '@lacrax/utils/tasks';
import { Composer } from '@lacrax/components/Composer';
import { DecisionCard } from '@lacrax/components/DecisionCard';
import { TaskFace } from '@lacrax/components/TaskFace';
import { useSettle } from './useSettle';
import styles from './LimitTurn.module.css';

// Its AI has no plan left: the task waits for it by itself, or the person goes on another way.
export function LimitTurn({ task, onStop }: { task: Task; onStop: () => void }) {
  const t = useT();
  const now = useNow(60000);
  // The box of the task: what is written here is still there if it stops.
  const [prompt, write, clear] = useDraft<Prompt>(task.id, emptyPrompt(task));
  const { busy, settled, settle } = useSettle(task);
  const app = useApp();
  const name = aiNames[task.ai];
  const limit = task.decision?.limit;
  const resets_at = limit?.resets_at ?? 0;
  const [back, start] = [formatMoment(resets_at), formatMoment(task.starts_at)];
  const goOn = t`Go on from where you left off.`;
  const done = () => clear(emptyPrompt(prompt));

  if (waitsForLimit(task))
    return (
      <DecisionCard
        waits={false}
        about={
          <p className="muted">
            {t`${name} has no plan left until ${start}. Then the task goes on by itself or, if Lacrax is closed, as soon as you open it.`}
          </p>
        }
        busy={busy}
        settled={settled}
      >
        <div className={styles.actions}>
          <Button onClick={onStop}>{t`Stop waiting`}</Button>
        </div>
      </DecisionCard>
    );

  const canWait = resets_at > now;
  const wait = () =>
    void settle(
      () => api.waitForLimit(task.id, prompt, goOn),
      t`The task goes on by itself when ${name} is back.`,
      done,
    );
  const tryNow = () => void settle(() => api.resume(task.id, prompt, goOn), t`Task resumed.`, done);
  const cancel = () =>
    void settle(
      () => api.close(task.id, false),
      t`Task cancelled. Its changes are in the branch ${task.branch}.`,
      () => app.offerMerge(''),
    );
  return (
    <DecisionCard
      face={<TaskFace task={task} size={24} />}
      title={limitTitle(t, task.ai, limit)}
      about={
        <p className={styles.about}>
          {canWait
            ? t`What it did is saved. It can go on by itself when the limit is back, or you can try now with another model.`
            : t`What it did is saved. You can go on now, or try with another model.`}
        </p>
      }
      busy={busy}
      settled={settled}
    >
      <Composer
        prompt={prompt}
        onChange={write}
        label={t`Instruction for the agent`}
        placeholder={t`Tell it how to go on, if it needs it`}
        note={t`It applies from your next message.`}
        before={
          <>
            {canWait && (
              <Button variant="primary" disabled={busy} onClick={wait}>
                {t`Wait until ${back}`}
              </Button>
            )}
            <Button variant={canWait ? undefined : 'primary'} disabled={busy} onClick={tryNow}>
              {canWait ? t`Try now` : t`Resume`}
            </Button>
            {!isChat(task) && (
              <Button disabled={busy} onClick={cancel}>
                {t`Cancel task`}
              </Button>
            )}
          </>
        }
      />
    </DecisionCard>
  );
}
