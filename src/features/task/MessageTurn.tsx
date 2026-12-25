import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api, type Prompt, type Task } from '@lacrax/lib/api';
import { aiNames } from '@lacrax/utils/ais';
import { explain, toProblem } from '@lacrax/utils/problems';
import { emptyPrompt, hasChanges, isChat, isClosed, isSignedOut } from '@lacrax/utils/tasks';
import { Composer } from '@lacrax/components/Composer';
import { DecisionCard } from '@lacrax/components/DecisionCard';
import { TaskFace } from '@lacrax/components/TaskFace';
import { useSettle } from './useSettle';
import styles from './MessageTurn.module.css';

// One box while it works, when it ends and once closed: nobody loses what they were writing.
export function MessageTurn({ task, onStop }: { task: Task; onStop: () => void }) {
  const app = useApp();
  const t = useT();
  const { status, branch } = task;
  const [prompt, write, clear] = useDraft<Prompt>(task.id, emptyPrompt(task));
  const { busy, settled, settle } = useSettle(task);
  const isWritten = !!prompt.text.trim();
  const isWorking = status === 'running' || status === 'queued';
  const isChanged = hasChanges(task);

  const done = () => clear(emptyPrompt(prompt));
  const send = () =>
    isWritten && void settle(() => api.send(task.id, prompt), t`Message sent.`, done);
  const resume = () =>
    void settle(
      () => api.resume(task.id, prompt, t`Go on from where you left off.`),
      t`Task resumed.`,
      done,
    );
  const close = (approved: boolean) => {
    const isOffered = approved && isChanged;
    const notice = approved
      ? isChanged
        ? ''
        : t`Done.`
      : isChanged
        ? t`Task cancelled. Its changes are in the branch ${branch}.`
        : t`Task cancelled.`;
    // What was written stays: it is what picks the task up again.
    void settle(
      () => api.close(task.id, approved),
      notice,
      () => app.offerMerge(isOffered ? task.id : ''),
    );
  };

  const box = {
    prompt,
    onChange: write,
    label: t`Instruction for the agent`,
    note: t`It applies from your next message.`,
  };
  if (task.discarded)
    return (
      <DecisionCard
        waits={false}
        about={
          <p className="muted">{t`You discarded the work of this task. To try again, ask for it in a new one.`}</p>
        }
        busy={false}
        settled={false}
      />
    );
  if (status === 'review' || status === 'stopped') {
    const isReview = status === 'review';
    const isOut = isSignedOut(task);
    const name = aiNames[task.ai];
    return (
      <DecisionCard
        face={<TaskFace task={task} size={24} />}
        title={
          isReview
            ? t`Finished and waits for your review`
            : isOut
              ? t`Your ${name} session expired`
              : t`The task stopped`
        }
        about={
          !isReview && (
            <p className={styles.reason}>
              {isOut
                ? t`Sign in again and Lacrax sends your message by itself. Nothing was lost.`
                : explain(t, toProblem(task.decision ?? {}))}
            </p>
          )
        }
        busy={busy}
        settled={settled}
      >
        <Composer
          {...box}
          send={isReview ? send : () => isWritten && resume()}
          placeholder={
            isReview ? t`Ask for an adjustment` : t`Tell it how to go on, if it needs it`
          }
          before={
            isReview ? (
              <>
                <Button variant="primary" disabled={busy} onClick={() => close(true)}>
                  {t`Mark as done`}
                </Button>
                <Button disabled={busy || !isWritten} onClick={send}>
                  {t`Ask for the adjustment`}
                </Button>
              </>
            ) : (
              <>
                {isOut && (
                  <Button variant="primary" onClick={() => void app.run(() => api.signIn(task.ai))}>
                    {t`Sign in`}
                  </Button>
                )}
                <Button variant={isOut ? undefined : 'primary'} disabled={busy} onClick={resume}>
                  {t`Resume`}
                </Button>
                {!isChat(task) && (
                  <Button disabled={busy} onClick={() => close(false)}>
                    {t`Cancel task`}
                  </Button>
                )}
              </>
            )
          }
        />
      </DecisionCard>
    );
  }
  return (
    <DecisionCard
      waits={false}
      about={
        status === 'queued' && (
          <p className="muted">{t`All slots are taken. It starts on its own as soon as one is free.`}</p>
        )
      }
      busy={busy}
      settled={settled}
    >
      <Composer
        {...box}
        send={isWorking ? undefined : send}
        only={isWorking ? 'images' : undefined}
        placeholder={
          isClosed(task)
            ? t`Write to pick this task up again`
            : status === 'idle'
              ? t`Reply, or ask for something else`
              : t`Write what comes next: you send it when the agent finishes`
        }
        after={
          <>
            {isWorking && <Button onClick={onStop}>{t`Stop`}</Button>}
            <Button variant="primary" disabled={busy || isWorking || !isWritten} onClick={send}>
              {t`Send`}
            </Button>
          </>
        }
      />
    </DecisionCard>
  );
}
