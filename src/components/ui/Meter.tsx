import { classes } from '@lacrax/utils/classes';
import styles from './Meter.module.css';

// From 0 to 1, what is left of something: the bar empties, and turns amber when there is little.
export function Meter({
  name,
  left,
  className,
}: {
  name: string;
  left: number;
  className?: string;
}) {
  return (
    <div
      role="meter"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(left * 100)}
      className={classes(styles.meter, left <= 0.2 && styles.low, className)}
    >
      <div style={{ width: `${left * 100}%` }} />
    </div>
  );
}
