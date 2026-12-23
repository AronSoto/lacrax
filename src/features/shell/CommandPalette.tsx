import { useMemo, useState } from 'react';
import { useApp } from '../../app/context';
import { Dialog } from '../../components/Dialog';
import { STATUS_LABELS, THEME_LABELS } from '../../lib/tasks';

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Ctrl+K: finds tasks and projects, or runs an action.
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const entries = useMemo(
    () => [
      { name: 'Nueva tarea', kind: 'Ctrl N', f: () => app.openDialog('new-task') },
      { name: 'Configuración', kind: 'Ctrl ,', f: () => app.openDialog('settings') },
      { name: 'Agregar proyecto', kind: 'Acción', f: () => void app.addProject() },
      {
        name: `Cambiar a tema ${THEME_LABELS[app.theme === 'light' ? 'dark' : 'light']}`,
        kind: 'Acción',
        f: () => app.updateSettings({ theme: app.theme === 'light' ? 'dark' : 'light' }),
      },
      { name: 'Ir a la bandeja', kind: 'Vista', f: () => app.showView('inbox') },
      { name: 'Ir a en curso', kind: 'Vista', f: () => app.showView('running') },
      { name: 'Ir al historial', kind: 'Vista', f: () => app.showView('history') },
      ...app.projects.map((p) => ({
        name: p.name,
        kind: 'Proyecto',
        f: () => {
          app.filterByProject(p.id);
          app.showView('inbox');
        },
      })),
      ...app.tasks.map((t) => ({
        name: t.title,
        kind: STATUS_LABELS[t.status],
        f: () => app.openTask(t.id),
      })),
    ],
    [app],
  );
  const words = fold(query).split(/\s+/).filter(Boolean);
  const results = entries
    .filter((x) => {
      const n = fold(`${x.name} ${x.kind}`);
      return words.every((p) => n.includes(p));
    })
    .slice(0, 40);
  const n = Math.min(index, results.length - 1);
  const runEntry = (x?: (typeof entries)[number]) => {
    if (x) {
      onClose();
      x.f();
    }
  };
  return (
    <Dialog name="Buscar" width={560} className="palette" onClose={onClose}>
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="palette"
        aria-activedescendant={results.length ? `palette-${n}` : undefined}
        aria-label="Buscar tareas o acciones"
        placeholder="Buscar tareas o acciones"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step && results.length) {
            e.preventDefault();
            const next = (n + step + results.length) % results.length;
            setIndex(next);
            document.getElementById(`palette-${next}`)?.scrollIntoView({ block: 'nearest' });
          } else if (e.key === 'Enter') {
            e.preventDefault();
            runEntry(results[n]);
          }
        }}
      />
      <ul id="palette" role="listbox" aria-label="Resultados">
        {results.map((x, k) => (
          <li
            key={k}
            id={`palette-${k}`}
            role="option"
            aria-selected={k === n}
            className="option"
            onMouseMove={() => setIndex(k)}
            onClick={() => runEntry(x)}
          >
            <span className="grow truncate">{x.name}</span>
            <span className="kind">{x.kind}</span>
          </li>
        ))}
        {!results.length && (
          <li className="muted" style={{ padding: 12 }}>
            Nada coincide con “{query}”.
          </li>
        )}
      </ul>
    </Dialog>
  );
}
