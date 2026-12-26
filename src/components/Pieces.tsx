import { useT } from '@verbaly/react';
import {
  BookOpen,
  ChevronRight,
  FileText,
  Pencil,
  Plug,
  Sparkles,
  UserRound,
  Zap,
} from 'lucide-react';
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

// Those that do not run now, and why.
interface Idle {
  has: (piece: Piece) => boolean;
  label: string;
  note: string;
}

// By what they are. Pressing one is to read it.
export function PieceList({
  pieces,
  chosen,
  general,
  idle,
  onChoose,
}: {
  pieces: Piece[];
  // Nothing: the one that is pressed takes the place of the list.
  chosen?: Piece;
  // What the instructions are called, since their file does not say it.
  general: string;
  idle?: Idle;
  onChoose: (at: number) => void;
}) {
  const t = useT();
  return (
    <nav className={styles.list} aria-label={t`Pieces`}>
      {KINDS.map((kind) => {
        const own = pieces.filter((p) => p.kind === kind);
        const Icon = ICONS[kind];
        return (
          own.length > 0 && (
            <section key={kind} aria-label={kindNames(t)[kind]}>
              <h3>{kindNames(t)[kind]}</h3>
              {own.map((p) => {
                const at = pieces.indexOf(p);
                const name = p.name || general;
                return (
                  <Option
                    key={at}
                    tip={name}
                    aria-current={chosen && p === chosen}
                    className={classes(styles.one, idle?.has(p) && 'muted')}
                    onClick={() => onChoose(at)}
                  >
                    <Icon size={15} aria-hidden />
                    <span className="grow truncate">{name}</span>
                    {!p.is_on && <small className="muted">{t`Off`}</small>}
                    {idle?.has(p) && <small className={styles.idle}>{idle.label}</small>}
                    {!chosen && <ChevronRight size={14} className="muted" aria-hidden />}
                  </Option>
                );
              })}
            </section>
          )
        );
      })}
    </nav>
  );
}

// All that one of them says, and what can be done with it.
export function PieceText({
  piece,
  general,
  isTitled = true,
  note,
  idle,
  onEdit,
  onTurn,
}: {
  piece: Piece;
  general: string;
  // Without it, whoever holds it says already what it is.
  isTitled?: boolean;
  note?: ReactNode;
  idle?: Idle;
  // Without it there is no file yet.
  onEdit?: (file: string) => void;
  // Turns a hook on and off, where that is of the person.
  onTurn?: (hook: string, on: boolean) => void;
}) {
  const t = useT();
  const name = piece.name || general;
  const acts = piece.kind === 'hook' || piece.kind === 'server';
  const edit = t`Edit it by hand`;
  const file = <p className="code muted selectable">{piece.file}</p>;
  return (
    <article className={styles.piece} aria-label={name}>
      <header>
        {isTitled ? <h2 className="grow">{name}</h2> : <div className="grow">{file}</div>}
        {onEdit && (
          <IconButton name={edit} onClick={() => onEdit(piece.file)}>
            <Pencil size={15} />
          </IconButton>
        )}
      </header>
      {isTitled && file}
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
    </article>
  );
}

// What an agent is made of: on one side its pieces, and on the other what each says.
export function Pieces({
  pieces,
  general,
  idle,
  ...rest
}: Omit<Parameters<typeof PieceText>[0], 'piece'> & { pieces: Piece[] }) {
  const [at, choose] = useState(0);
  const piece = pieces[Math.min(at, pieces.length - 1)];
  if (!piece) return null;
  const own = { general, idle };
  return (
    <div className={styles.pieces}>
      <PieceList pieces={pieces} chosen={piece} {...own} onChoose={choose} />
      <div className={styles.page} tabIndex={0} role="group" aria-label={piece.name || general}>
        <PieceText piece={piece} {...own} {...rest} />
      </div>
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
