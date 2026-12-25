import { Check, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import styles from './CheckIcon.module.css';

const SHOWN = 1200;

// It turns while something is asked again, ends the turn it is on, and says that it went well.
export function CheckIcon({ isOn, isBad }: { isOn: boolean; isBad?: boolean }) {
  const [stage, setStage] = useState<'still' | 'turning' | 'done'>('still');
  if (isOn && stage !== 'turning') setStage('turning');
  useEffect(() => {
    if (stage !== 'done') return;
    const i = setTimeout(() => setStage('still'), SHOWN);
    return () => clearTimeout(i);
  }, [stage]);
  if (stage === 'done') return <Check size={14} className="green arrives" aria-hidden />;
  return (
    <RefreshCw
      size={14}
      aria-hidden
      className={stage === 'turning' ? styles.turning : undefined}
      onAnimationIteration={() => {
        if (!isOn) setStage(isBad ? 'still' : 'done');
      }}
    />
  );
}
