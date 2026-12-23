import { X } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../../app/context';
import { Dialog } from '../../components/Dialog';
import { api } from '../../lib/api';
import { emptyPrompt } from '../../lib/tasks';
import { Composer } from './Composer';

export function NewTaskDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [prompt, setPrompt] = useState(() => emptyPrompt(app.settings));
  const [project, setProject] = useState(
    app.projectFilter || app.selected?.project || app.projects[0]?.id || '',
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const create = async () => {
    if (creating || !prompt.text.trim()) return;
    setCreating(true);
    setError('');
    try {
      const { id } = await api.create(project, prompt);
      await app.reload();
      onClose();
      app.openTask(id);
    } catch (e) {
      setError(String(e));
      setCreating(false);
    }
  };
  return (
    <Dialog name="Nueva tarea" width={680} onClose={onClose}>
      <div className="form">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ fontSize: 15, fontWeight: 600 }}>Nueva tarea</h2>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {app.projects.length ? (
          <>
            <label>
              Proyecto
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
                submitLabel={creating ? 'Creando…' : 'Crear tarea'}
                placeholder="Describe el resultado que esperas. También puedes pegar una imagen"
              />
            </div>
            {error && (
              <p className="red selectable" role="alert" style={{ marginTop: 10 }}>
                {error}
              </p>
            )}
            <p className="muted" style={{ marginTop: 10 }}>
              Trabajará en una copia aparte del repo, desde tu último commit. Lo que no hayas
              guardado en git no lo verá.
            </p>
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: '10px 0 14px' }}>
              Primero agrega un proyecto: la carpeta de un repo de git.
            </p>
            <button className="button primary" onClick={() => void app.addProject()}>
              Elegir carpeta
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
