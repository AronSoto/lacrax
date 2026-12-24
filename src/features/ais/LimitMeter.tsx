import { useT } from '@verbaly/react';
import { Meter } from '@lacrax/components/ui/Meter';
import { useNow } from '@lacrax/hooks/useNow';
import type { Limit } from '@lacrax/lib/api';
import { leftOf, limitName } from '@lacrax/utils/ais';
import { formatMoment } from '@lacrax/utils/format';
import styles from './LimitMeter.module.css';

// How much is left of one window of the plan.
export function LimitMeter({ limit }: { limit: Limit }) {
  const t = useT();
  const now = useNow(60000);
  const left = leftOf(limit, now);
  const name = limitName(t, limit);
  const moment = formatMoment(limit.resets_at);
  return (
    <div>
      <div className={styles.words}>
        <span>{name}</span>
        <span className="muted">
          {limit.resets_at < now
            ? t`{${left}:percent} left`
            : left > 0
              ? t`{${left}:percent} left, renews ${moment}`
              : t`Back ${moment}`}
        </span>
      </div>
      <Meter className={styles.meter} name={name} left={left} />
    </div>
  );
}
