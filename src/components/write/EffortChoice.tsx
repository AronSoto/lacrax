import { useT } from '@verbaly/react';
import { Slider } from '@lacrax/components/ui/Slider';
import type { Agent } from '@lacrax/lib/api';
import { type AiInfo } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { effortOf, effortsOf, effortWord } from '@lacrax/utils/models';
import styles from './EffortChoice.module.css';

// How hard a model tries, with the scale of its AI. One that takes none has nothing to choose.
export function EffortChoice({
  ai,
  model,
  effort,
  forEveryTask,
  usual,
  onChange,
}: {
  ai: AiInfo;
  model: string;
  // Empty: the one its app starts with.
  effort: string;
  forEveryTask?: boolean;
  // The agent that does it, and how hard it always tries.
  usual?: Pick<Agent, 'name' | 'model' | 'effort'>;
  onChange: (effort: string) => void;
}) {
  const t = useT();
  // As in Claude Code: the most of it is chosen each time, and never stays on its own.
  const steps = effortsOf(t, ai, model).filter(
    (x) => !(forEveryTask && ai.id === 'claude' && x.id === 'max'),
  );
  const start = effortOf(t, ai, model, '');
  if (!start) return null;
  const now = steps.find((x) => x.id === effort) ?? start;
  const name = effortWord(t, ai.id);
  const own = usual && effortOf(t, ai, usual.model, usual.effort);
  const { name: whose } = usual ?? {};
  const always = own?.name;
  const note = own
    ? own.id === now.id
      ? t`It is ${whose}'s.`
      : t`${whose} uses ${always}.`
    : now.id === start.id && t`It is where it starts.`;
  return (
    <div className={styles.effort}>
      <div className={styles.line} aria-hidden>
        <span>{name}</span>
        <b>{now.name}</b>
      </div>
      <Slider
        name={name}
        steps={steps}
        value={now.id}
        onChange={(id) => onChange(id === start.id ? '' : id)}
      />
      <div className={classes(styles.line, styles.ends)} aria-hidden>
        <span>{t`Faster`}</span>
        <span>{t`More thorough`}</span>
      </div>
      <p>{[now.note, note].filter(Boolean).join(' ')}</p>
    </div>
  );
}
