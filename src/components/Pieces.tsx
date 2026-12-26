import { useT } from '@verbaly/react';
import { BookOpen, FileText, Pencil, Plug, Sparkles, UserRound, Zap } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { AgentText } from '@lacrax/components/AgentText';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { Lines, Skeleton } from '@lacrax/components/ui/Skeleton';
import type { Piece, PieceKind } from '@lacrax/lib/api';
import { kindNames, whenRuns } from '@lacrax/utils/agents';
import { classes } from '@lacrax/utils/classes';
import { fileName } from '@lacrax/utils/format';
import styles from './Pieces.module.css';

const ICONS: Record<PieceKind, typeof Zap> = {
  instructions: FileText,
  rule: BookOpen,
  skill: Sparkles,
  helper: UserRound,
  hook: Zap,
  server: Plug,
};
const KINDS = Object.keys(ICONS) as PieceKind[];

// What an agent or a project is made of: on one side its pieces, and on the other what each says.
export function Pieces({
  pieces,
  general,
  note,
  idle,
  onEdit,
  onTurn,
}: {
  pieces: Piece[];
  // What the instructions are called, since their file does not say it.
  general: string;
  note?: ReactNode;
  // Those that do not run now, and why.
  idle?: { has: (piece: Piece) => boolean; label: string; note: string };
  // Without it there is no file yet.
  onEdit?: (file: string) => void;
  // Turns a hook on and off, where that is of the person.
  onTurn?: (hook: string, on: boolean) => void;
}) {
  const t = useT();
  const [chosen, choose] = useState(0);
  const piece = pieces[Math.min(chosen, pieces.length - 1)];
  if (!piece) return null;
  const nameOf = (p: Piece) => p.name || general;
  const acts = piece.kind === 'hook' || piece.kind === 'server';
  const edit = t`Edit it by hand`;
  return (
    <div className={styles.pieces}>
      <nav aria-label={t`Pieces`}>
        {KINDS.map((kind) => {
          const own = pieces.filter((p) => p.kind === kind);
          const Icon = ICONS[kind];
          return (
            own.length > 0 && (
              <section key={kind} aria-label={kindNames(t)[kind]}>
                <h2>{kindNames(t)[kind]}</h2>
                {own.map((p) => {
                  const at = pieces.indexOf(p);
                  return (
                    <Option
                      key={at}
                      tip={nameOf(p)}
                      aria-current={p === piece}
                      className={classes(styles.one, idle?.has(p) && 'muted')}
                      onClick={() => choose(at)}
                    >
                      <Icon size={15} aria-hidden />
                      <span className="grow truncate">{nameOf(p)}</span>
                      {!p.is_on && <small className="muted">{t`Off`}</small>}
                      {idle?.has(p) && <small className={styles.idle}>{idle.label}</small>}
                    </Option>
                  );
                })}
              </section>
            )
          );
        })}
      </nav>
      <article className={styles.piece} aria-label={nameOf(piece)} tabIndex={0}>
        <div>
          <header>
            <h2 className="grow">{nameOf(piece)}</h2>
            {onEdit && (
              <IconButton name={edit} onClick={() => onEdit(piece.file)}>
                <Pencil size={15} />
              </IconButton>
            )}
          </header>
          <p className="code muted selectable">{piece.file}</p>
          <dl className={styles.facts}>
            {piece.when && (
              <>
                <dt>{piece.kind === 'rule' ? t`Only in` : t`When`}</dt>
                <dd>{piece.kind === 'hook' ? whenRuns(t, piece) : piece.when}</dd>
              </>
            )}
            {acts && (
              <>
                <dt>{t`What it runs`}</dt>
                <dd className="code selectable">{piece.text}</dd>
              </>
            )}
            {piece.kind === 'hook' && onTurn && (
              <>
                <dt>{t`State`}</dt>
                <dd>
                  <label className="row">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={piece.is_on}
                      onChange={(e) => onTurn(piece.hook, e.target.checked)}
                    />
                    {piece.is_on ? t`On` : t`Off`}
                  </label>
                </dd>
              </>
            )}
          </dl>
          {!acts && <AgentText className={styles.text}>{piece.text}</AgentText>}
          {piece.docs.length > 0 && (
            <>
              <h3>{acts ? t`What it opens` : t`Documents it looks at`}</h3>
              {piece.docs.map((doc) => (
                <details key={doc.path} className={styles.doc}>
                  <summary>
                    <FileText size={14} aria-hidden />
                    {fileName(doc.path)}
                  </summary>
                  <pre className="code selectable">{doc.text}</pre>
                </details>
              ))}
            </>
          )}
          {idle?.has(piece) && <p className={styles.note}>{idle.note}</p>}
          {piece.kind === 'hook' && (
            <p className={styles.note}>
              {t`A hook runs on its own, without asking you each time. That is why you approve it, and if its command changes, you are asked again.`}
            </p>
          )}
          {note && <p className={styles.note}>{note}</p>}
        </div>
      </article>
    </div>
  );
}

// The same shape while they are read: until then nobody knows if there are any.
export function PiecesComing() {
  const t = useT();
  return (
    <Skeleton name={t`Loading…`} className={classes(styles.pieces, styles.coming)}>
      <Lines of={3} />
      <Lines of={6} />
    </Skeleton>
  );
}
