import { useT } from '@verbaly/react';
import {
  Ban,
  Blocks,
  Bot,
  ChevronRight,
  Eye,
  FilePlus,
  Globe,
  ListTodo,
  LoaderCircle,
  Pencil,
  Search,
  SquareTerminal,
  Trash2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Verb } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { classes } from '@lacrax/utils/classes';
import { fileName } from '@lacrax/utils/format';
import { OF_A_FILE, verbFor } from '@lacrax/utils/tasks';
import { isChange, lastLine, type Step, summaryOf } from '@lacrax/utils/turns';
import styles from './ConversationAction.module.css';

const ICONS: Record<Verb, typeof Eye> = {
  read: Eye,
  edit: Pencil,
  write: FilePlus,
  delete: Trash2,
  run: SquareTerminal,
  search: Search,
  open: Globe,
  delegate: Bot,
  use: Blocks,
  propose: ListTodo,
};

// What the person decided is told as theirs, once it is over: it is where they look for it later.
const saidOf = (t: T, step: Step) =>
  step.denied === 'person'
    ? t`You denied`
    : step.allowed && !step.live && !step.unfinished
      ? t`You allowed`
      : verbFor(t, step);

// What the agent did, on what and how it ended. It opens to tell the whole of it.
export function ConversationAction({
  step,
  asks,
  isToldNext,
  onOpenFile,
}: {
  step: Step;
  // It waits for the person to allow it.
  asks: boolean;
  // Why it was denied is said in the one after it, which is of the same request.
  isToldNext: boolean;
  // To its changes. Without it, there are none of that file.
  onOpenFile?: () => void;
}) {
  const t = useT();
  const { verb, text, result, denied, error, live, unfinished } = step;
  const kind = verb ?? 'use';
  const Icon = denied ? Ban : ICONS[kind];
  const [line = ''] = text.split('\n');
  const name = OF_A_FILE.includes(kind) ? fileName(line) : line;
  const folder = line.slice(0, line.length - name.length);
  const end = lastLine(step);

  const inside = (
    <>
      <Icon size={15} aria-hidden />
      <span className={styles.verb}>{asks ? t`Asks` : saidOf(t, step)}</span>
      <span className="code truncate" data-tip={text}>
        {folder && <span className="muted">{folder}</span>}
        {name}
      </span>
      <span className={classes(styles.end, 'truncate')}>
        {asks ? (
          <b className="brand-text">{t`Waits for your permission`}</b>
        ) : live ? (
          <LoaderCircle size={14} className="spin" aria-label={t`Running`} />
        ) : unfinished ? (
          t`It did not finish`
        ) : denied ? (
          denied === 'time' && t`Denied`
        ) : error ? (
          <b className="red">{t`Failed`}</b>
        ) : (
          kind === 'run' && end
        )}
      </span>
    </>
  );

  if (denied)
    return (
      <>
        <div className={styles.line}>{inside}</div>
        {isToldNext ? null : denied === 'time' ? (
          <p className={classes(styles.note, 'muted')}>
            {t`Nobody answered in time, so it was denied.`}
          </p>
        ) : (
          result && <p className={classes(styles.reply, 'selectable')}>{result}</p>
        )}
      </>
    );
  if (isChange(step) && onOpenFile)
    return (
      <button type="button" className={styles.line} onClick={onOpenFile}>
        {inside}
      </button>
    );
  return (
    <>
      <details>
        <summary className={styles.line}>{inside}</summary>
        <pre className={classes(styles.output, 'code selectable')}>
          {[
            text.includes('\n') ? text : '',
            result ||
              (live
                ? t`No result yet.`
                : unfinished
                  ? t`It was stopped before it ended.`
                  : t`No output.`),
          ]
            .filter(Boolean)
            .join('\n\n')}
        </pre>
      </details>
      {error && end && <p className={classes(styles.why, 'code selectable')}>{end}</p>}
    </>
  );
}

// What it read or searched in a row, in one line that opens.
export function LookedAt({ steps, children }: { steps: Step[]; children: ReactNode }) {
  const t = useT();
  const now = steps.find((step) => step.live);
  return (
    <details>
      <summary className={styles.line}>
        <Eye size={15} aria-hidden />
        <span className="truncate muted">
          {now ? `${verbFor(t, now)} ${now.text}` : <Summary of={summaryOf(t, steps)} plain />}
        </span>
        <ChevronRight size={14} className={styles.chevron} aria-hidden />
        {now && (
          <span className={styles.end}>
            <LoaderCircle size={14} className="spin" aria-label={t`Running`} />
          </span>
        )}
      </summary>
      <div className={styles.inside}>{children}</div>
    </details>
  );
}

export function Summary({ of, plain }: { of: ReturnType<typeof summaryOf>; plain?: boolean }) {
  return of.map(({ text, isName }, i) =>
    isName && !plain ? (
      <span key={i} className={styles.name}>
        {text}
      </span>
    ) : (
      text
    ),
  );
}
