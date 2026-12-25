import type { CSSProperties } from 'react';
import styles from './Slider.module.css';

// To choose one of a few steps that go from less to more. The keyboard moves it with its arrows.
export function Slider<Id extends string>({
  name,
  steps,
  value,
  onChange,
}: {
  name: string;
  steps: readonly { id: Id; name: string }[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  const last = steps.length - 1;
  const at = Math.max(
    0,
    steps.findIndex((step) => step.id === value),
  );
  return (
    <input
      type="range"
      className={styles.slider}
      min={0}
      max={last}
      value={at}
      aria-label={name}
      aria-valuetext={steps[at]?.name}
      style={{ '--at': `${(at / Math.max(1, last)) * 100}%` } as CSSProperties}
      onChange={(e) => onChange(steps[Number(e.target.value)]!.id)}
    />
  );
}
