import { useT } from '@verbaly/react';
import { useNow } from '../lib/hooks';
import { formatMoment } from '../lib/format';

// The figure comes with each Claude answer: once its window has reset, it is zero.
export function UsageMeter({
  name,
  fraction,
  resetsAt,
  detail,
}: {
  name: string;
  fraction: number;
  resetsAt: number;
  detail?: boolean;
}) {
  const t = useT();
  const now = useNow(60000);
  const expired = resetsAt > 0 && resetsAt * 1000 < now;
  const used = expired ? 0 : fraction;
  const n = Math.round(used * 100);
  const moment = formatMoment(resetsAt * 1000);
  const when = expired ? t`Already renewed` : t`Renews: ${moment}`;
  return (
    <div title={when}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted">{name}</span>
        <span>{t`{${used}:percent}`}</span>
      </div>
      <div
        role="meter"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={n}
        className={`meter ${n >= 80 ? 'high' : ''}`}
      >
        <div style={{ width: `${Math.min(n, 100)}%` }} />
      </div>
      {detail && <p className="muted">{when}</p>}
    </div>
  );
}
