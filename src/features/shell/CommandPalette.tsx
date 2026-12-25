import { useT } from '@verbaly/react';
import { useMemo, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { useNewTask } from '@lacrax/app/useNewTask';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { agentName, askedOf } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import { statusLabels } from '@lacrax/utils/tasks';
import styles from './CommandPalette.module.css';

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Ctrl+K: finds tasks and projects, or runs an action.
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const startTask = useNewTask();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const entries = useMemo(
    () => [
      { name: t`New task`, kind: 'Ctrl N', f: () => app.openDialog('new-task') },
      { name: t`Settings`, kind: 'Ctrl ,', f: () => app.openDialog('settings') },
      { name: t`Create an agent`, kind: t`Action`, f: () => app.openDialog('new-agent') },
      { name: t`Add project`, kind: t`Action`, f: () => void app.addProject() },
      {
        name: app.folded ? t`Show the sidebar` : t`Fold the sidebar`,
        kind: 'Ctrl B',
        f: app.toggleSidebar,
      },
      {
        name: app.theme === 'light' ? t`Switch to the dark theme` : t`Switch to the light theme`,
        kind: t`Action`,
        f: () => app.updateSettings({ theme: app.theme === 'light' ? 'dark' : 'light' }),
      },
      { name: t`Go to the inbox`, kind: t`View`, f: () => app.showView('inbox') },
      { name: t`Go to the history`, kind: t`View`, f: () => app.showView('history') },
      { name: t`Go to your AIs`, kind: t`View`, f: () => app.showView('ais') },
      ...app.projects.map((p) => ({
        name: p.name,
        kind: t`Project`,
        f: () => app.openPlace('project', p.id),
      })),
      ...app.agents
        .filter((agent) => !agent.is_gone)
        .map((agent) => ({
          name: agentName(t, agent),
          kind: agent.job || t`Agent`,
          f: () => app.openPlace('agent', agent.id),
        })),
      ...app.saved.map((s) => ({
        name: s.name,
        kind: t`Saved task`,
        f: () =>
          startTask((draft) => {
            const next = {
              project: s.project,
              prompt: { ...draft.prompt, text: s.instruction, agent: '' },
            };
            const agent = app.agent(s.agent);
            return agent && !agent.is_gone ? askedOf(next, agent) : next;
          }),
      })),
      ...app.tasks.map((x) => ({
        name: x.title,
        kind: statusLabels(t)[x.status],
        f: () => app.openTask(x.id),
      })),
    ],
    [app, t, startTask],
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
    <Dialog name={t`Search`} width={560} onClose={onClose}>
      <input
        className={styles.search}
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
      <ul id="palette" className={styles.results} role="listbox" aria-label={t`Results`}>
        {results.map((x, k) => (
          <li
            key={k}
            id={`palette-${k}`}
            role="option"
            aria-selected={k === n}
            className={styles.result}
            onMouseMove={() => setIndex(k)}
            onClick={() => runEntry(x)}
          >
            <span className="grow truncate">{x.name}</span>
            <span className={styles.kind}>{x.kind}</span>
          </li>
        ))}
        {!results.length && (
          <li className={classes(styles.nothing, 'muted')}>{t`Nothing matches “${query}”.`}</li>
        )}
      </ul>
    </Dialog>
  );
}
