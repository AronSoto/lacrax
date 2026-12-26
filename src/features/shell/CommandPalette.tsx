import { useT } from '@verbaly/react';
import { type KeyboardEvent, useState } from 'react';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { classes } from '@lacrax/utils/classes';
import { searchIn } from '@lacrax/utils/search';
import { type Entry, useEntries } from './useEntries';
import styles from './CommandPalette.module.css';

// Ctrl+K: finds tasks and projects, or runs an action.
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const results = searchIn(useEntries(), query);
  const n = Math.min(index, results.length - 1);
  const runEntry = (entry?: Entry) => {
    if (!entry) return;
    onClose();
    entry.run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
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
  };
  return (
    <Dialog bare name={t`Search`} width={560} onClose={onClose}>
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
        onKeyDown={onKeyDown}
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
