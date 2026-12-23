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
  const now = useNow(60000);
  const expired = resetsAt > 0 && resetsAt * 1000 < now;
  const n = expired ? 0 : Math.round(fraction * 100);
  const when = expired ? 'Ya se renovó' : `Se renueva: ${formatMoment(resetsAt * 1000)}`;
  return (
    <div title={when}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted">{name}</span>
        <span>{n} %</span>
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
