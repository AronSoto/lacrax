import { useT } from '@verbaly/react';
import { useMemo, useState } from 'react';
import { useApp } from '../../app/context';
import { Dialog } from '../../components/Dialog';
import { statusLabels } from '../../lib/tasks';

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Ctrl+K: finds tasks and projects, or runs an action.
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const entries = useMemo(
    () => [
      { name: t`New task`, kind: 'Ctrl N', f: () => app.openDialog('new-task') },
      { name: t`Settings`, kind: 'Ctrl ,', f: () => app.openDialog('settings') },
      { name: t`Add project`, kind: t`Action`, f: () => void app.addProject() },
      {
        name: app.theme === 'light' ? t`Switch to the dark theme` : t`Switch to the light theme`,
        kind: t`Action`,
        f: () => app.updateSettings({ theme: app.theme === 'light' ? 'dark' : 'light' }),
      },
      { name: t`Go to the inbox`, kind: t`View`, f: () => app.showView('inbox') },
      { name: t`Go to in progress`, kind: t`View`, f: () => app.showView('running') },
      { name: t`Go to the history`, kind: t`View`, f: () => app.showView('history') },
      ...app.projects.map((p) => ({
        name: p.name,
        kind: t`Project`,
        f: () => {
          app.filterByProject(p.id);
          app.showView('inbox');
        },
      })),
      ...app.tasks.map((x) => ({
        name: x.title,
        kind: statusLabels(t)[x.status],
        f: () => app.openTask(x.id),
      })),
    ],
    [app, t],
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
    <Dialog name={t`Search`} width={560} className="palette" onClose={onClose}>
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="palette"
        aria-activedescendant={results.length ? `palette-${n}` : undefined}
        aria-label={t`Search tasks or actions`}
        placeholder={t`Search tasks or actions`}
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
      <ul id="palette" role="listbox" aria-label={t`Results`}>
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
            {t`Nothing matches “${query}”.`}
          </li>
        )}
      </ul>
    </Dialog>
  );
}
