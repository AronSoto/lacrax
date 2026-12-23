import { useT } from '@verbaly/react';
import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../../app/context';
import { StatusIcon } from '../../components/StatusIcon';
import { api, type Prompt, type Task } from '../../lib/api';
import { useDraft } from '../../lib/drafts';
import { emptyPrompt, isActive, isClosed } from '../../lib/tasks';
import { Composer } from './Composer';
import { DecisionCard } from './DecisionCard';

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
      <div className="dock">
        <div className="panel at-work">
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
          <button className="button" onClick={stop}>
            {t`Stop`}
          </button>
        </div>
      </div>
    );

  // While it waits for a permission, Claude reads nothing else.
  if (isActive(task) || (!isClosed(task) && !writing))
    return (
      <div className="dock">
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
    <form className="dock composer" onSubmit={(e) => e.preventDefault()}>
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
