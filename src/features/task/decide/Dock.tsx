import { useT } from '@verbaly/react';
import { ChevronRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useApp } from '@lacrax/state/context';
import { Composer } from '@lacrax/components/write/Composer';
import { HowMenus } from '@lacrax/components/write/HowMenus';
import { SendButton } from '@lacrax/components/write/SendButton';
import { Button } from '@lacrax/components/ui/Button';
import { MergeOffer } from '@lacrax/features/task/finish/MergeOffer';
import type { Task } from '@lacrax/lib/api';
import { waitingOf } from '@lacrax/utils/lists';
import { hasWork, isActive, isBlocked, isChat, isClosed, titleOf } from '@lacrax/utils/tasks';
import type { Answer } from './useAnswer';
import styles from './Dock.module.css';

// The box of a task, always the same one and always free. What is decided is in the chat.
export function Dock({ task, answer }: { task: Task; answer: Answer }) {
  const t = useT();
  const { status } = task;
  const { prompt, write, written, busy, isWorking, send, stop } = answer;
  const dock = useRef<HTMLDivElement>(null);
  // The button that decided took the focus with it. In the box, no key allows anything.
  const isFree = answer.hasDecided && !isBlocked(task);
  useEffect(() => {
    if (isFree && document.activeElement === document.body)
      dock.current?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [isFree, task.since]);
  if (task.discarded)
    return (
      <p className={styles.gone}>
        {t`You discarded the work of this task. To try again, ask for it in a new one.`}
      </p>
    );
  const asks = {
    queued: t`Write to it while it works`,
    running: t`Write to it while it works`,
    permission: t`Or tell it what to do instead`,
    question: t`Or answer in your own words`,
    review: t`Ask for an adjustment, or go on with something else`,
    stopped: t`Tell it how to go on, if it needs it`,
    limit: t`Tell it how to go on, if it needs it`,
    idle: t`Reply, or ask for something else`,
    done: t`Write to pick this task up again`,
    cancelled: t`Write to pick this task up again`,
  }[status];
  const isAsking = status === 'permission';
  return (
    <div ref={dock} className={styles.dock}>
      {hasWork(task) && (
        <div className={styles.offer}>
          <MergeOffer task={task} />
        </div>
      )}
      <Next task={task} isOffered={answer.hasDecided} />
      <section className="panel" aria-label={t`Write to the agent`} aria-busy={busy}>
        <Composer
          prompt={prompt}
          onChange={write}
          send={send}
          label={t`Your message`}
          placeholder={asks}
          tail={
            isAsking
              ? t`On sending it you deny this permission, and it goes on with what you tell it.`
              : undefined
          }
          onlyText={isAsking}
          tools={
            // At work it does not change: what is chosen is for the message after this one.
            !isAsking &&
            !isWorking && <HowMenus prompt={prompt} inChat={isChat(task)} onChange={write} />
          }
          after={
            <>
              {isActive(task) && (
                <Button variant="quiet" onClick={stop}>
                  {t`Stop`}
                </Button>
              )}
              <SendButton
                name={isAsking ? t`Deny and send` : t`Send`}
                disabled={busy || !written}
                onClick={send}
              />
            </>
          }
        />
      </section>
    </div>
  );
}

// Nobody is taken from what they were reading: the next one that waits is one press away.
function Next({ task, isOffered }: { task: Task; isOffered: boolean }) {
  const app = useApp();
  const t = useT();
  const next = waitingOf(app.tasks).find((x) => x.id !== task.id);
  if (!isOffered || !next || isBlocked(task)) return null;
  const title = titleOf(t, next);
  return (
    <button type="button" className={styles.next} onClick={() => app.openTask(next.id)}>
      <i className="piece" aria-hidden />
      <span className="truncate">
        {isClosed(task) ? t`Next:` : t`Also waiting for you:`} <b>{title}</b>
      </span>
      <ChevronRight size={16} aria-hidden />
    </button>
  );
}
