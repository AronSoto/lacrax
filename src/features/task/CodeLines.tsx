import { useT } from '@verbaly/react';
import hljs from 'highlight.js/lib/common';
import { useMemo } from 'react';
import type { DiffLine } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import styles from './CodeLines.module.css';

const MAX_LINES = 4000;

const LANGUAGE_ALIASES: Record<string, string> = {
  astro: 'xml',
  vue: 'xml',
  svelte: 'xml',
  jsonc: 'json',
  mts: 'typescript',
  cts: 'typescript',
  ps1: 'shell',
  toml: 'ini',
};

// Highlights line by line. highlight.js escapes the text, so the HTML is safe.
function highlightCode(text: string, path: string) {
  const ext = path.split('.').pop()!.toLowerCase();
  const language = LANGUAGE_ALIASES[ext] ?? ext;
  return hljs.getLanguage(language)
    ? hljs.highlight(text, { language: language, ignoreIllegals: true }).value
    : null;
}

export function CodeLines({
  lines,
  path,
  diff,
}: {
  lines: DiffLine[];
  path: string;
  diff?: boolean;
}) {
  const t = useT();
  const rows = useMemo(
    () => lines.slice(0, MAX_LINES).map((l) => ({ ...l, html: highlightCode(l.text, path) })),
    [lines, path],
  );
  return (
    <div
      className={classes(styles.code, 'code selectable')}
      tabIndex={0}
      role="region"
      aria-label={t`Contents of ${path}`}
    >
      {rows.map((l, i) =>
        l.sign === '@' ? (
          i > 0 && <div key={i} className={styles.gap} />
        ) : (
          <div key={i} className={{ '+': styles.added, '-': styles.removed, ' ': '' }[l.sign]}>
            <span className={styles.number} aria-hidden>
              {l.n}
            </span>
            {diff && <span className={styles.sign}>{l.sign}</span>}
            {l.html === null ? (
              <span className={styles.line}>{l.text}</span>
            ) : (
              <span className={styles.line} dangerouslySetInnerHTML={{ __html: l.html }} />
            )}
          </div>
        ),
      )}
      {lines.length > MAX_LINES && (
        <p className={classes(styles.rest, 'muted')}>
          {t`Showing ${MAX_LINES} lines of ${lines.length}. Open the rest in your editor.`}
        </p>
      )}
    </div>
  );
}
