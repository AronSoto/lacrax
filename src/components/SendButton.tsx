import { ArrowUp } from 'lucide-react';
import { Button } from '@lacrax/components/ui/Button';
import styles from './SendButton.module.css';

// The one of every box where something is written. What it does is said by its name.
export function SendButton({
  name,
  disabled,
  onClick,
}: {
  name: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="primary"
      className={styles.send}
      aria-label={name}
      tip={name}
      disabled={disabled}
      onClick={onClick}
    >
      <ArrowUp size={16} aria-hidden />
    </Button>
  );
}
