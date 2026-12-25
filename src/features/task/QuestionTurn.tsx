import { useT } from '@verbaly/react';
import { Button } from '@lacrax/components/ui/Button';
import { addToDraft, useDraft } from '@lacrax/hooks/useDraft';
import { api, type Prompt, type Task } from '@lacrax/lib/api';
import { emptyPrompt, joinPrompts } from '@lacrax/utils/tasks';
import { Composer } from '@lacrax/components/Composer';
import { DecisionCard } from '@lacrax/components/DecisionCard';
import { TaskFace } from '@lacrax/components/TaskFace';
import { useSettle } from './useSettle';
import styles from './QuestionTurn.module.css';

// One of its options, or the person's own words.
export function QuestionTurn({ task }: { task: Task }) {
  const t = useT();
  const { question, options } = task.decision ?? {};
  const empty = emptyPrompt(task);
  const [prompt, write, clear] = useDraft<Prompt>(`${task.id} question`, empty);
  const { busy, settled, settle } = useSettle(task);
  const isWritten = !!prompt.text.trim();
  const reply = (answer: Prompt) =>
    void settle(
      () => api.send(task.id, answer),
      t`Answer sent.`,
      () => {
        if (answer !== prompt && isWritten) addToDraft(task.id, prompt, joinPrompts);
        clear();
      },
    );
  const send = () => isWritten && reply(prompt);
  return (
    <DecisionCard
      face={<TaskFace task={task} size={24} />}
      title={question}
      busy={busy}
      settled={settled}
      about={
        !!options?.length && (
          <div className={styles.options}>
            {options.map((text) => (
              <Button key={text} disabled={busy} onClick={() => reply({ ...empty, text })}>
                {text}
              </Button>
            ))}
          </div>
        )
      }
    >
      <Composer
        prompt={prompt}
        onChange={write}
        send={send}
        label={t`Another answer`}
        placeholder={t`Another answer`}
        only="images"
        after={
          <Button variant="primary" disabled={busy || !isWritten} onClick={send}>
            {t`Answer`}
          </Button>
        }
      />
    </DecisionCard>
  );
}
