import { classes } from '@lacrax/utils/classes';
import styles from './Meter.module.css';

export const isNearEnd = (used: number) => used >= 0.8;

// From 0 to 1, what is used of something: the bar fills, and turns amber near the end.
export function Meter({
  name,
  used,
  className,
}: {
  name: string;
  used: number;
  className?: string;
}) {
  return (
    <div
      role="meter"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used * 100)}
      className={classes(styles.meter, isNearEnd(used) && styles.high, className)}
    >
      <div style={{ width: `${used * 100}%` }} />
    </div>
  );
}
