import { useT } from '@verbaly/react';
import { ChevronRight, Copy, FileDiff, Image, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { AgentText } from '@lacrax/components/AgentText';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Button } from '@lacrax/components/ui/Button';
import type { Ai, FileChange, Status } from '@lacrax/lib/api';
import { aiNames } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import {
  blocksOf,
  hasColumns,
  isChange,
  marksOf,
  type Step,
  summaryOf,
  type Turn,
} from '@lacrax/utils/turns';
import { ConversationAction, LookedAt, Summary } from './ConversationAction';
import styles from './ConversationTurn.module.css';

interface Around {
  status: Status;
  changes: FileChange[];
  // To the changes of the task, and of this file if there is one.
  openChanges: (path?: string) => void;
}

// What the person asked, what the agent did about it, and what it said at the end.
export function ConversationTurn({ turn, ai, ...around }: { turn: Turn; ai: Ai } & Around) {
  const app = useApp();
  const t = useT();
  const { asked, work, answer, isLast } = turn;
  const hasActions = work.some((step) => step.kind === 'action');
  const isThinking = isLast && around.status === 'running' && !work.at(-1)?.live;
  return (
    <>
      {asked && <Asked message={asked} />}
      {(work.length > 0 || answer || isThinking) && (
        <div className={styles.agent}>
          <AiOrb ai={ai} size={22} />
          <div>
            <h2 className="visually-hidden">{aiNames[ai]}</h2>
            {hasActions ? (
              <Work turn={turn} {...around} />
            ) : (
              work.map((step) => <AgentText key={step.at}>{step.text}</AgentText>)
            )}
            {isThinking && (
              <p className={classes(styles.thinking, 'row muted')} role="status">
                <LoaderCircle size={15} className="spin" aria-hidden />
                {t`Thinking…`}
              </p>
            )}
            {answer && (
              <>
                <AgentText>{answer.text}</AgentText>
                <div className={styles.foot}>
                  <Button
                    variant="faint"
                    onClick={() =>
                      void app.run(() => navigator.clipboard.writeText(answer.text), t`Copied.`)
                    }
                  >
                    <Copy size={14} aria-hidden />
                    {t`Copy`}
                  </Button>
                  {around.changes.length > 0 && work.some(isChange) && (
                    <Button variant="faint" onClick={() => around.openChanges()}>
                      <FileDiff size={14} aria-hidden />
                      {t`See the changes`}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

const LINES = 10;
const LETTERS = 700;

function Asked({ message: { text, images } }: { message: Step }) {
  const t = useT();
  const [isWhole, setWhole] = useState(false);
  const isLong = text.split('\n').length > LINES || text.length > LETTERS;
  return (
    <div className={styles.asked}>
      <h2 className="visually-hidden">{t`You`}</h2>
      <div className={styles.bubble}>
        <div className={classes(styles.words, 'selectable', isLong && !isWhole && styles.cut)}>
          {text.split(/(\n{2,})/).map((part, i) =>
            hasColumns(part) ? (
              <span key={i} className="code">
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </div>
        {isLong && (
          <Button
            variant="faint"
            className={styles.more}
            aria-expanded={isWhole}
            onClick={() => setWhole(!isWhole)}
          >
            {isWhole ? t`See less` : t`See the whole message`}
          </Button>
        )}
        {images > 0 && (
          <small className={classes(styles.images, 'row muted')}>
            <Image size={14} aria-hidden />
            {t`{${images} | one: # image attached | other: # images attached}`}
          </small>
        )}
      </div>
    </div>
  );
}

function Work({
  turn: { work, answer, isLast },
  status,
  changes,
  openChanges,
}: { turn: Turn } & Around) {
  const t = useT();
  // Open while it works. When it ends it stays so: nothing folds under who is reading.
  const [isOpen, setOpen] = useState(isLast && !answer);
  const row = (step: Step) => {
    if (step.kind === 'text')
      return (
        <AgentText key={step.at} className={styles.said}>
          {step.text}
        </AgentText>
      );
    const hasDiff = changes.some(({ path }) => path === step.text);
    // Codex asks for several files at once, and each one brings the same answer.
    const next = work[work.indexOf(step) + 1];
    const isToldNext = next?.denied === step.denied && next?.result === step.result;
    return (
      <ConversationAction
        key={step.at}
        step={step}
        asks={step.live && isLast && status === 'permission'}
        isToldNext={isToldNext}
        onOpenFile={hasDiff ? () => openChanges(step.text) : undefined}
      />
    );
  };
  return (
    <details className={styles.work} open={isOpen} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <ChevronRight size={15} className={styles.chevron} aria-hidden />
        <span className="grow">
          <Summary of={summaryOf(t, work)} />
        </span>
        {marksOf(t, work).map(({ text, isBad }) => (
          <span key={text} className={classes(styles.mark, isBad && 'red')}>
            {text}
          </span>
        ))}
      </summary>
      {isOpen && (
        <div className={styles.steps}>
          {blocksOf(work).map((steps) =>
            steps.length > 1 ? (
              <LookedAt key={steps[0]!.at} steps={steps}>
                {steps.map(row)}
              </LookedAt>
            ) : (
              row(steps[0]!)
            ),
          )}
        </div>
      )}
    </details>
  );
}
