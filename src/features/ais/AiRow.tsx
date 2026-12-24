import { useT } from '@verbaly/react';
import { useApp } from '../../app/context';
import { AiOrb } from '../../components/AiOrb';
import { MeterBar } from '../../components/LimitMeter';
import { aiState, leftOf, tightest } from '../../lib/ais';
import { formatMoment } from '../../lib/format';
import { useNow } from '../../lib/hooks';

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
    <button
      className="option ai-row"
      title={`Claude: ${state}`}
      aria-current={app.view === 'ais'}
      onClick={() => app.showView('ais')}
    >
      <AiOrb ai="claude" state={aiState(app, now)} />
      <span className="grow label">Claude</span>
      <span className={`wide-only ${tone}`}>{state}</span>
      {left !== undefined && tone !== 'red' && (
        <span className="wide-only bar">
          <MeterBar name={t`What is left of Claude`} left={left} />
        </span>
      )}
    </button>
  );
}
