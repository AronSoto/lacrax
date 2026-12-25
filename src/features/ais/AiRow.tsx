import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Meter } from '@lacrax/components/ui/Meter';
import { Option } from '@lacrax/components/ui/Option';
import { useLeft } from '@lacrax/hooks/useLeft';
import { useNow } from '@lacrax/hooks/useNow';
import { type AiInfo, aiNames, aiState, planName, tightest } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import styles from './AiRow.module.css';

// At the foot of the sidebar: whether it is connected, and what is left before it stops.
export function AiRow({ ai }: { ai: AiInfo }) {
  const app = useApp();
  const t = useT();
  const now = useNow(60000);
  const { left, words, tone: ofLeft } = useLeft(tightest(ai.limits, now));
  const name = aiNames[ai.id];
  const [state, tone] = ai.program?.error
    ? [t`Missing`, 'red']
    : ai.account && !ai.account.signed_in
      ? [t`Sign in`, 'amber']
      : left === undefined
        ? [planName(t, ai.account?.plan ?? ''), 'muted']
        : [words, ofLeft];
  return (
    <Option
      className={styles.row}
      title={`${name}: ${state}`}
      aria-current={app.view === 'ais'}
      onClick={() => app.showView('ais')}
    >
      <AiOrb ai={ai.id} state={aiState(ai, app.tasks, now)} />
      <span className="grow label">{name}</span>
      <span className={`unfolded-only ${tone}`}>{state}</span>
      {left !== undefined && tone !== 'red' && (
        <span className={classes(styles.bar, 'unfolded-only')}>
          <Meter className={styles.meter} name={t`What is left of ${name}`} left={left} />
        </span>
      )}
    </Option>
  );
}
