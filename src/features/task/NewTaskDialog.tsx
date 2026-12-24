import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { FormField } from '@lacrax/components/ui/FormField';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Select } from '@lacrax/components/ui/Select';
import { api } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { explain, type Problem, toProblem } from '@lacrax/utils/problems';
import { emptyPrompt } from '@lacrax/utils/tasks';
import { Composer } from './Composer';
import styles from './NewTaskDialog.module.css';

export function NewTaskDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const [prompt, setPrompt] = useState(() => emptyPrompt(app.settings));
  const [project, setProject] = useState(
    app.projectFilter || app.selected?.project || app.projects[0]?.id || '',
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const create = async () => {
    if (creating || !prompt.text.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const { id } = await api.create(project, prompt);
      await app.reload();
      onClose();
      app.openTask(id);
    } catch (e) {
      setError(toProblem(e));
      setCreating(false);
    }
  };
  return (
    <Dialog name={t`New task`} width={680} onClose={onClose}>
      <div className={styles.form}>
        <div className={styles.header}>
          <h2>{t`New task`}</h2>
          <IconButton name={t`Close`} onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        {app.projects.length ? (
          <>
            <FormField label={t`Project`} className={styles.project}>
              <Select
                options={app.projects.map((p) => [p.id, p.name])}
                value={project}
                onChange={(e) => setProject(e.target.value)}
              />
            </FormField>
            <div className={styles.prompt}>
              <Composer
                tall
                prompt={prompt}
                onChange={setPrompt}
                send={() => void create()}
                submitLabel={creating ? t`Creating…` : t`Create task`}
                placeholder={t`Describe the result you expect. You can also paste an image`}
              />
            </div>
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
