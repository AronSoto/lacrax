import { useT } from '@verbaly/react';
import { CodeText } from '@lacrax/components/talk/CodeText';
import type { DiffLine } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import styles from './CodeLines.module.css';

const MAX_LINES = 4000;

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
  const language = path.split('.').pop()!.toLowerCase();
  return (
    <div
      className={classes(styles.code, 'code selectable')}
      tabIndex={0}
      role="region"
      aria-label={t`Contents of ${path}`}
    >
      {lines.slice(0, MAX_LINES).map((l, i) =>
        l.sign === '@' ? (
          i > 0 && <div key={i} className={styles.gap} />
        ) : (
          <div key={i} className={{ '+': styles.added, '-': styles.removed, ' ': '' }[l.sign]}>
            <span className={styles.number} aria-hidden>
              {l.n}
            </span>
            {diff && <span className={styles.sign}>{l.sign}</span>}
            <CodeText text={l.text} language={language} className={styles.line} />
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
