import { useT } from '@verbaly/react';
import { Meter } from '@lacrax/components/ui/Meter';
import { useNow } from '@lacrax/hooks/useNow';
import type { Limit } from '@lacrax/lib/api';
import { formatMoment } from '@lacrax/utils/format';
import { limitName, usedOf } from '@lacrax/utils/usage';
import styles from './LimitMeter.module.css';

// How much is used of one window of the plan.
export function LimitMeter({ limit }: { limit: Limit }) {
  const t = useT();
  const now = useNow(60000);
  const used = usedOf(limit, now);
  const name = limitName(t, limit);
  const moment = formatMoment(limit.resets_at);
  return (
    <div>
      <div className={styles.words}>
        <span>{name}</span>
        <span className="muted">
          {limit.resets_at < now
            ? t`{${used}:percent} used`
            : used < 1
              ? t`{${used}:percent} used, renews ${moment}`
              : t`Back ${moment}`}
        </span>
      </div>
      <Meter className={styles.meter} name={name} used={used} />
    </div>
  );
}
