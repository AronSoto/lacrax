import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from './IconButton';
import styles from './Stepper.module.css';

// One of many, going to the one before or to the next, and around.
export function Stepper({
  name,
  value,
  before,
  next,
  onStep,
}: {
  name: string;
  // Which one it is, in words.
  value: string;
  before: string;
  next: string;
  onStep: (step: 1 | -1) => void;
}) {
  return (
    <div role="group" aria-label={name} className={styles.stepper}>
      <span className="grow">{name}</span>
      <IconButton name={before} onClick={() => onStep(-1)}>
        <ChevronLeft size={16} />
      </IconButton>
      <output className={styles.value}>{value}</output>
      <IconButton name={next} onClick={() => onStep(1)}>
        <ChevronRight size={16} />
      </IconButton>
    </div>
  );
}
