import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Meter } from '@lacrax/components/ui/Meter';
import { Option } from '@lacrax/components/ui/Option';
import { useNow } from '@lacrax/hooks/useNow';
import { aiState, leftOf, tightest } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { formatMoment } from '@lacrax/utils/format';
import styles from './AiRow.module.css';

// At the foot of the sidebar: whether it is connected, and what is left before it stops.
export function AiRow() {
  const app = useApp();
  const t = useT();
  const now = useNow(60000);
  const limit = tightest(app.limits, now);
  const left = limit && leftOf(limit, now);
  const moment = formatMoment(limit?.resets_at ?? 0);
  const [state, tone] = app.claude?.error
    ? [t`Missing`, 'red']
    : app.account && !app.account.signed_in
      ? [t`Sign in`, 'amber']
      : left === undefined
        ? [app.account?.plan ?? '', 'muted']
        : left > 0
          ? [t`{${left}:percent} left`, 'muted']
          : [t`Back ${moment}`, 'amber'];
  return (
    <Option
      className={styles.row}
      title={`Claude: ${state}`}
      aria-current={app.view === 'ais'}
      onClick={() => app.showView('ais')}
    >
      <AiOrb ai="claude" state={aiState(app, now)} />
      <span className="grow label">Claude</span>
      <span className={`unfolded-only ${tone}`}>{state}</span>
      {left !== undefined && tone !== 'red' && (
        <span className={classes(styles.bar, 'unfolded-only')}>
          <Meter className={styles.meter} name={t`What is left of Claude`} left={left} />
        </span>
      )}
    </Option>
  );
}
