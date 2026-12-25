import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Meter } from '@lacrax/components/ui/Meter';
import { Option } from '@lacrax/components/ui/Option';
import { useNow } from '@lacrax/hooks/useNow';
import { type AiInfo, aiNames, aiState, standingOf } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import styles from './AiRow.module.css';

// At the foot of the sidebar: whether it is connected, and how much of its plan is used.
export function AiRow({ ai }: { ai: AiInfo }) {
  const app = useApp();
  const t = useT();
  const now = useNow(60000);
  const { used, words, tone } = standingOf(t, ai, now);
  const name = aiNames[ai.id];
  return (
    <Option
      className={styles.row}
      title={`${name}: ${words}`}
      aria-current={app.view === 'ais'}
      onClick={() => app.showView('ais')}
    >
      <AiOrb ai={ai.id} state={aiState(ai, app.tasks, now)} />
      <span className="grow label">{name}</span>
      <span className={`unfolded-only ${tone}`}>{words}</span>
      {used !== undefined && (
        <span className={classes(styles.bar, 'unfolded-only')}>
          <Meter className={styles.meter} name={t`How much of ${name} is used`} used={used} />
        </span>
      )}
    </Option>
  );
}
