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
import type { ComponentProps, ReactNode } from 'react';
import { AgentText } from '@lacrax/components/talk/AgentText';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import type { Piece, PieceKind } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { fileName } from '@lacrax/utils/format';
import { kindNames, whenRuns } from '@lacrax/utils/pieces';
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

// By what they are. The one that is pressed takes the place of the list, to be read.
export function PieceList({
  pieces,
  general,
  idle,
  onChoose,
}: {
  pieces: Piece[];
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
                    className={classes(styles.one, idle?.has(p) && 'muted')}
                    onClick={() => onChoose(at)}
                  >
                    <Icon size={15} aria-hidden />
                    <span className="grow truncate">{name}</span>
                    {!p.is_on && <small className="muted">{t`Off`}</small>}
                    {idle?.has(p) && <small className={styles.idle}>{idle.label}</small>}
                    <ChevronRight size={14} className="muted" aria-hidden />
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

// What acts: it says what it runs, and there is no text of it to read.
const acts = ({ kind }: Piece) => kind === 'hook' || kind === 'server';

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
      <Facts piece={piece} onTurn={onTurn} />
      {!acts(piece) && <AgentText className={styles.text}>{piece.text}</AgentText>}
      <Docs piece={piece} />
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

// When it counts, what it runs, and whether it is on.
function Facts({ piece, onTurn }: Pick<ComponentProps<typeof PieceText>, 'piece' | 'onTurn'>) {
  const t = useT();
  return (
    <dl className={styles.facts}>
      {piece.when && (
        <>
          <dt>{piece.kind === 'rule' ? t`Only in` : t`When`}</dt>
          <dd>{piece.kind === 'hook' ? whenRuns(t, piece) : piece.when}</dd>
        </>
      )}
      {acts(piece) && (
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
  );
}

// The files that go with it, each folded until somebody wants to read it.
function Docs({ piece }: { piece: Piece }) {
  const t = useT();
  if (!piece.docs.length) return null;
  return (
    <>
      <h3>{acts(piece) ? t`What it opens` : t`Documents it looks at`}</h3>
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
  );
}
