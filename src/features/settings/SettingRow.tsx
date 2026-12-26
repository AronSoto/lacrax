import type { ReactNode } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './SettingRow.module.css';

// One setting: what it is, what it does and the control that changes it.
export function SettingRow({
  name,
  note,
  children,
}: {
  name: string;
  // Its words, or their shape while they come.
  note: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <span className="grow">
        <b>{name}</b>
        <span className={classes(styles.note, 'muted selectable')}>{note}</span>
      </span>
      {children}
    </div>
  );
}
