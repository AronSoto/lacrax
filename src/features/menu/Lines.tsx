import { type LucideIcon } from 'lucide-react';
import { Fragment } from 'react';
import { Option } from '@lacrax/components/ui/Option';
import styles from './Lines.module.css';

export interface Line {
  icon: LucideIcon;
  text: string;
  run: () => unknown;
  note?: string;
  // It cannot be done now, and its note says why: it stays in sight, and does nothing.
  isOff?: boolean;
  // Something is lost with it.
  loses?: boolean;
}

// What can be done with something, in groups. What there is no reason to offer comes as false.
export function Lines({ groups, close }: { groups: (Line | false)[][]; close: () => void }) {
  const all = groups.map((group) => group.filter((line) => line !== false));
  return all
    .filter((group) => group.length > 0)
    .map((group, i) => (
      <Fragment key={group[0]!.text}>
        {i > 0 && <hr className={styles.rule} />}
        {group.map(({ icon: Icon, text, run, note, isOff, loses }) => (
          <Option
            key={text}
            role="menuitem"
            tall={!!note}
            aria-disabled={isOff}
            data-loses={loses}
            className={styles.line}
            onClick={() => {
              if (isOff) return;
              close();
              run();
            }}
          >
            <Icon size={16} aria-hidden />
            <span className="grow">
              {text}
              {note && <small className="truncate">{note}</small>}
            </span>
          </Option>
        ))}
      </Fragment>
    ));
}
