import { useT } from '@verbaly/react';
import { leftOf, limitName } from '../lib/ais';
import type { Limit } from '../lib/api';
import { formatMoment } from '../lib/format';
import { useNow } from '../lib/hooks';

// How much is left of one window of the plan. The bar empties as it is used.
export function LimitMeter({ limit }: { limit: Limit }) {
  const t = useT();
  const now = useNow(60000);
  const left = leftOf(limit, now);
  const name = limitName(t, limit);
  const moment = formatMoment(limit.resets_at);
  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span>{name}</span>
        <span className="muted">
          {limit.resets_at < now
            ? t`{${left}:percent} left`
            : left > 0
              ? t`{${left}:percent} left, renews ${moment}`
              : t`Back ${moment}`}
        </span>
      </div>
      <MeterBar name={name} left={left} />
    </div>
  );
}

export const MeterBar = ({ name, left }: { name: string; left: number }) => (
  <div
    role="meter"
    aria-label={name}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(left * 100)}
    className={`meter ${left <= 0.2 ? 'low' : ''}`}
  >
    <div style={{ width: `${left * 100}%` }} />
  </div>
);
