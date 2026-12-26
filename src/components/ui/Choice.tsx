import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Option } from './Option';
import styles from './Choice.module.css';

// One of the things to choose from in a menu: its name, what it means, and which one it is now.
export function Choice({
  picture,
  name,
  mark,
  note,
  isChosen,
  onChoose,
}: {
  picture?: ReactNode;
  name: string;
  // Next to its name.
  mark?: ReactNode;
  note?: ReactNode;
  isChosen: boolean;
  onChoose: () => void;
}) {
  return (
    <Option
      tall
      role="menuitemradio"
      aria-checked={isChosen}
      className={styles.choice}
      onClick={onChoose}
    >
      {picture}
      <span className="grow">
        <b>
          <span className="truncate">{name}</span>
          {mark}
        </b>
        {note && <small className="muted">{note}</small>}
      </span>
      {isChosen && <Check size={16} aria-hidden />}
    </Option>
  );
}
