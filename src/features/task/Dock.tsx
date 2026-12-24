import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { StatusIcon } from '@lacrax/components/StatusIcon';
import { Button } from '@lacrax/components/ui/Button';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api, type Prompt, type Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { emptyPrompt, isActive, isClosed } from '@lacrax/utils/tasks';
import { Composer } from './Composer';
import { DecisionCard } from './DecisionCard';
import styles from './Dock.module.css';

// The one place where the person acts on a task: it holds whatever is their turn to do.
export function Dock({ task }: { task: Task }) {
  const app = useApp();
  const t = useT();
  const [prompt, write, clear] = useDraft<Prompt>(task.id, emptyPrompt(task));
  // Something half written is what the person was at.
  const [writing, setWriting] = useState(() => !!prompt.text || prompt.images.length > 0);
  const stop = () => void app.run(() => api.stop(task.id), t`Task stopped.`);

  if (task.status === 'running' || task.status === 'queued')
    return (
      <div className={styles.dock}>
        <div className={classes('panel', styles.working)}>
          {task.status === 'running' ? (
            <LoaderCircle size={16} className="spin muted" aria-hidden />
          ) : (
            <StatusIcon status="queued" />
          )}
          <span className="grow">
            {task.status === 'running'
              ? t`The agent is working. You can write to it when it finishes.`
              : t`All slots are taken. It starts on its own as soon as one is free.`}
          </span>
          <Button onClick={stop}>{t`Stop`}</Button>
        </div>
      </div>
    );

  // While it waits for a permission, Claude reads nothing else.
  if (isActive(task) || (!isClosed(task) && !writing))
    return (
      <div className={styles.dock}>
        <DecisionCard
          key={`${task.since} ${task.decision?.id}`}
          task={task}
          onWrite={() => setWriting(true)}
          onStop={stop}
        />
      </div>
    );

  const send = async () => {
    if (!prompt.text.trim()) return;
    if (await app.run(() => api.send(task.id, prompt), t`Message sent.`)) {
      clear(emptyPrompt(prompt));
      setWriting(false);
      app.goOn(task.id);
    }
  };
  return (
    <form className={styles.dock} onSubmit={(e) => e.preventDefault()}>
      <Composer
        autoFocus={!isClosed(task)}
        prompt={prompt}
        onChange={write}
        send={() => void send()}
        onBack={isClosed(task) ? undefined : () => setWriting(false)}
        submitLabel={t`Send`}
        note={t`It applies from your next message.`}
        placeholder={
          isClosed(task)
            ? t`Write to pick this task up again`
            : t`Write an instruction or paste an image`
        }
      />
    </form>
  );
}
