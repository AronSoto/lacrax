import { useT } from '@verbaly/react';
import { Check, Pencil, Plug, Sparkles, UserRound, Zap } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { AgentText } from '@lacrax/components/talk/AgentText';
import { Face } from '@lacrax/components/who/Face';
import { Button } from '@lacrax/components/ui/Button';
import { Input } from '@lacrax/components/ui/Input';
import { Lines } from '@lacrax/components/ui/Skeleton';
import type { Ai, Piece, PieceKind } from '@lacrax/lib/api';
import { sentencesOf, whenRuns } from '@lacrax/utils/agents';
import { FaceDialog } from './FaceDialog';
import styles from './AgentSheet.module.css';

const LONGEST = 40;
// Of how it works, as much as is read at a glance. The rest is in its file.
const SHOWN = 8;

export interface Look {
  name: string;
  job: string;
  face: string;
}

// How an agent is, in the words of who uses it. What it is made of, file by file, is a step away.
export function AgentSheet({
  id,
  ai,
  look,
  about,
  works,
  pieces,
  isComing,
  onLook,
  onOpen,
  onTurn,
  children,
}: {
  id: string;
  ai: Ai;
  look: Look;
  about?: string;
  // With what it does its tasks.
  works: ReactNode;
  // Nothing: nobody has asked for it yet.
  pieces?: Piece[];
  // Its AI is still writing: what is missing is on its way.
  isComing?: boolean;
  onLook: (change: Partial<Look>) => Promise<unknown> | void;
  // To read all that one of them says.
  onOpen?: (piece: Piece) => void;
  onTurn?: (hook: string, on: boolean) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const [isDressing, setDressing] = useState(false);
  const of = (kind: PieceKind) => pieces?.filter((p) => p.kind === kind) ?? [];
  const how = of('instructions')[0];
  const { lines, hasMore } = sentencesOf(how?.text ?? '');
  const more = lines.length - SHOWN;
  const knows = [...of('skill'), ...of('helper')];
  const alone = [...of('hook'), ...of('server')];
  const face = t`Change its face`;
  return (
    <div className={styles.sheet}>
      <div className={styles.look}>
        <button
          type="button"
          className={styles.face}
          aria-label={face}
          data-tip={face}
          onClick={() => setDressing(true)}
        >
          <Face ai={ai} seed={look.face} size={72} />
          <span aria-hidden>
            <Pencil size={12} />
          </span>
        </button>
        <div className={styles.fields}>
          <Field
            label={t`Name`}
            placeholder={t`Name: its AI gives it one`}
            value={look.name}
            isNeeded={!!pieces}
            onSave={(name) => onLook({ name })}
          />
          <Field
            label={t`What it does`}
            placeholder={t`What it does`}
            value={look.job}
            onSave={(job) => onLook({ job })}
          />
        </div>
      </div>
      {about && <p className="muted selectable">{about}</p>}
      <section>
        <h3>{t`What it does its tasks with`}</h3>
        {works}
        <p className={styles.hint}>
          {t`It is for all of them. In one task you can change it without touching this.`}
        </p>
      </section>
      {!pieces ? (
        <section>
          <h3>{t`It fills in by itself`}</h3>
          <p className="muted">
            {t`How it works and what it knows how to do appear here while your AI builds it.`}
          </p>
        </section>
      ) : (
        <>
          <section aria-label={t`How it works`}>
            <h3>{t`How it works`}</h3>
            {lines.length > 0 ? (
              <ul className={styles.list}>
                {lines.slice(0, SHOWN).map((line) => (
                  <li key={line} className="arrives">
                    <Check size={15} aria-hidden />
                    <AgentText className={styles.line}>{line}</AgentText>
                  </li>
                ))}
              </ul>
            ) : isComing ? (
              <Lines of={3} />
            ) : (
              <p className="muted">{t`It says nothing yet.`}</p>
            )}
            {(more > 0 || hasMore) && onOpen && (
              <Button variant="faint" className={styles.more} onClick={() => onOpen(how!)}>
                {more > 0 ? t`{${more} | one: # line | other: # lines} more` : t`Read it whole`}
              </Button>
            )}
          </section>
          {(knows.length > 0 || isComing) && (
            <section aria-label={t`What it knows how to do`}>
              <h3>{t`What it knows how to do`}</h3>
              <ul className={styles.list}>
                {knows.map((piece) => (
                  <li key={piece.file} className="arrives">
                    {piece.kind === 'skill' ? (
                      <Sparkles size={15} aria-hidden />
                    ) : (
                      <UserRound size={15} aria-hidden />
                    )}
                    <span className="selectable">
                      <b>{piece.name}</b>
                      {piece.when && <small className="muted">{piece.when}</small>}
                    </span>
                  </li>
                ))}
              </ul>
              {!knows.length && <Lines of={2} />}
            </section>
          )}
          {!isComing && (
            <section aria-label={t`Runs on its own, without asking you`}>
              <h3>{t`Runs on its own, without asking you`}</h3>
              {alone.length ? (
                <ul className={styles.list}>
                  {alone.map((piece) => (
                    <li key={piece.hook || piece.name}>
                      {piece.kind === 'hook' ? (
                        <Zap size={15} aria-hidden />
                      ) : (
                        <Plug size={15} aria-hidden />
                      )}
                      <span className="selectable">
                        <b>{piece.name}</b>
                        <small className="muted">
                          {piece.kind === 'hook' ? whenRuns(t, piece) : t`Connection`}
                        </small>
                      </span>
                      {piece.kind === 'hook' && onTurn && (
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={piece.name}
                          checked={piece.is_on}
                          onChange={(e) => onTurn(piece.hook, e.target.checked)}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{t`Nothing. If you ask for it one day, you will have to approve it.`}</p>
              )}
            </section>
          )}
        </>
      )}
      {children}
      {isDressing && (
        <FaceDialog
          id={id}
          ai={ai}
          face={look.face}
          onSave={(face) => void onLook({ face })}
          onClose={() => setDressing(false)}
        />
      )}
    </div>
  );
}

// What is written is kept on leaving it, or with Enter.
function Field({
  label,
  placeholder,
  value,
  isNeeded,
  onSave,
}: {
  label: string;
  placeholder: string;
  value: string;
  // Left blank, it goes back to what it was.
  isNeeded?: boolean;
  onSave: (value: string) => Promise<unknown> | void;
}) {
  // Only what the person writes: its AI may give it one with this open.
  const [written, write] = useState<string>();
  const save = async () => {
    const next = written?.trim();
    if (next !== undefined && next !== value && (next || !isNeeded)) await onSave(next);
    write(undefined);
  };
  return (
    <Input
      aria-label={label}
      placeholder={placeholder}
      maxLength={LONGEST}
      value={written ?? value}
      onChange={(e) => write(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
        // It is of the field: the panel stays open.
        if (e.key === 'Escape' && written !== undefined) {
          e.stopPropagation();
          write(undefined);
        }
      }}
    />
  );
}
