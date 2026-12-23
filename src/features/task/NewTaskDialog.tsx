import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../../app/context';
import { Dialog } from '../../components/Dialog';
import { api } from '../../lib/api';
import { explain, type Problem, toProblem } from '../../lib/problems';
import { emptyPrompt } from '../../lib/tasks';
import { Composer } from './Composer';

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
      <div className="form">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ fontSize: 15, fontWeight: 600 }}>{t`New task`}</h2>
          <button className="icon-button" aria-label={t`Close`} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {app.projects.length ? (
          <>
            <label>
              {t`Project`}
              <select
                className="field"
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                {app.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="composer" style={{ marginTop: 8 }}>
              <Composer
                prompt={prompt}
                onChange={setPrompt}
                send={() => void create()}
                submitLabel={creating ? t`Creating…` : t`Create task`}
                placeholder={t`Describe the result you expect. You can also paste an image`}
              />
            </div>
            {error && (
              <p className="red selectable" role="alert" style={{ marginTop: 10 }}>
                {explain(t, error)}
              </p>
            )}
            <p className="muted" style={{ marginTop: 10 }}>
              {t`It will work on a separate copy of the project: your last commit and your .env files. It will not see what you have not committed.`}
            </p>
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: '10px 0 14px' }}>
              {t`First add a project: the folder of a git repository.`}
            </p>
            <button className="button primary" onClick={() => void app.addProject()}>
              {t`Choose folder`}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
