import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { NEW_TASK, type NewTask, useEmptyTask } from '@lacrax/app/useNewTask';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { FormField } from '@lacrax/components/ui/FormField';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Select } from '@lacrax/components/ui/Select';
import { useDraft } from '@lacrax/hooks/useDraft';
import { api, type SavedTask } from '@lacrax/lib/api';
import { askedOf } from '@lacrax/utils/agents';
import { choiceFor } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { WhoChoice } from './WhoChoice';
import { Composer } from '@lacrax/components/Composer';
import styles from './NewTaskDialog.module.css';

export function NewTaskDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const [draft, write, clear] = useDraft<NewTask>(NEW_TASK, useEmptyTask());
  const { prompt, project } = draft;
  const isWritten = !!prompt.text.trim();
  const [keeps, setKeeps] = useState(false);
  const saved = app.saved.find((s) => s.instruction === prompt.text.trim());
  const pick = (s: SavedTask) => {
    const next = { prompt: { ...prompt, text: s.instruction }, project: s.project };
    const agent = app.agent(s.agent);
    if (agent && !agent.is_gone) return write(askedOf(next, agent));
    const ai = app.ais.find((x) => x.id === s.ai) ?? app.ais[0]!;
    write({ ...next, prompt: { ...next.prompt, ...choiceFor(t, ai, app.settings), agent: '' } });
  };
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const create = async () => {
    if (creating || !isWritten) return;
    setCreating(true);
    setError(null);
    try {
      const { id } = await api.create(project, prompt);
      if (keeps && !saved) await api.saveTask(project, prompt);
      await app.reload();
      clear();
      onClose();
      app.openTask(id);
    } catch (e) {
      setError(toProblem(e));
      setCreating(false);
    }
  };
  // With nothing written, the next one starts from the settings again.
  const close = () => {
    if (!isWritten && !prompt.images.length) clear();
    onClose();
  };
  return (
    <Dialog name={t`New task`} width={680} onClose={close}>
      <div className={styles.form}>
        <div className={styles.header}>
          <h2>{t`New task`}</h2>
          <IconButton name={t`Close`} onClick={close}>
            <X size={16} />
          </IconButton>
        </div>
        {app.projects.length ? (
          <>
            {app.saved.length > 0 && (
              <div className={styles.saved} role="group" aria-label={t`Saved`}>
                <span className="muted" aria-hidden>{t`Saved`}</span>
                {app.saved.map((s) => (
                  <Button
                    key={s.id}
                    className={styles.one}
                    aria-pressed={s === saved}
                    title={s.instruction}
                    onClick={() => pick(s)}
                  >
                    <span className="truncate">{s.name}</span>
                  </Button>
                ))}
              </div>
            )}
            <FormField label={t`Project`} className={styles.project}>
              <Select
                options={app.projects.map((p) => [p.id, p.name])}
                value={project}
                onChange={(e) => write({ prompt, project: e.target.value })}
              />
            </FormField>
            <WhoChoice prompt={prompt} onChange={(next) => write({ prompt: next, project })} />
            <div className={classes(styles.prompt, 'panel')}>
              <Composer
                tall
                prompt={prompt}
                onChange={(next) => write({ prompt: next, project })}
                send={() => void create()}
                label={t`Instruction for the agent`}
                placeholder={t`Describe the result you expect. You can also paste an image`}
                after={
                  <Button
                    variant="primary"
                    disabled={creating || !isWritten}
                    onClick={() => void create()}
                  >
                    {creating ? t`Creating…` : t`Create task`}
                  </Button>
                }
              />
            </div>
            {saved ? (
              <Button
                variant="faint"
                className={styles.keep}
                onClick={() =>
                  void app.run(() => api.forgetSaved(saved.id), t`It is no longer saved.`)
                }
              >
                {t`Stop saving it`}
              </Button>
            ) : (
              <label className={classes(styles.keep, 'row')}>
                <input
                  type="checkbox"
                  checked={keeps}
                  onChange={(e) => setKeeps(e.target.checked)}
                />
                {t`Save it to repeat it`}
              </label>
            )}
            {error && (
              <p className={classes(styles.note, 'red selectable')} role="alert">
                {explain(t, error)}
              </p>
            )}
            <p className={classes(styles.note, 'muted')}>
              {t`It will work on a separate copy of the project: your last commit and your .env files. It will not see what you have not committed.`}
            </p>
          </>
        ) : (
          <>
            <p className={classes(styles.first, 'muted')}>
              {t`First add a project: the folder of a git repository.`}
            </p>
            <Button variant="primary" onClick={() => void app.addProject()}>
              {t`Choose folder`}
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}
