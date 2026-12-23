import { useT } from '@verbaly/react';
import hljs from 'highlight.js/lib/common';
import { useMemo } from 'react';
import type { DiffLine } from '../../lib/api';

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
      className="code-lines code selectable"
      tabIndex={0}
      role="region"
      aria-label={t`Contents of ${path}`}
    >
      {rows.map((l, i) =>
        l.sign === '@' ? (
          i > 0 && <div key={i} className="gap" />
        ) : (
          <div key={i} className={{ '+': 'added', '-': 'removed', ' ': '' }[l.sign]}>
            <span className="number" aria-hidden>
              {l.n}
            </span>
            {diff && <span className="sign">{l.sign}</span>}
            {l.html === null ? (
              <span className="line">{l.text}</span>
            ) : (
              <span className="line" dangerouslySetInnerHTML={{ __html: l.html }} />
            )}
          </div>
        ),
      )}
      {lines.length > MAX_LINES && (
        <p className="muted" style={{ padding: '10px 52px' }}>
          {t`Showing ${MAX_LINES} lines of ${lines.length}. Open the rest in your editor.`}
        </p>
      )}
    </div>
  );
}
