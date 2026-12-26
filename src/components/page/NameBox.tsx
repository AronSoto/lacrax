import { useT } from '@verbaly/react';
import { useEffect, useRef, useState } from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './NameBox.module.css';

// Where a name is written, in its own place. Enter keeps it, and Escape leaves the one it had.
export function NameBox({
  name,
  label,
  large,
  onEnd,
}: {
  name: string;
  // What it is, if it is not a name.
  label?: string;
  // In the header of a page.
  large?: boolean;
  onEnd: (written: string) => void;
}) {
  const t = useT();
  const box = useRef<HTMLInputElement>(null);
  const isOver = useRef(false);
  const [written, write] = useState(name);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    box.current?.select();
    return () => {
      // It took the focus with it: back to what opened it.
      if (document.activeElement === document.body) before?.focus();
    };
  }, []);
  const end = (last: string) => {
    // On leaving the page it loses the focus, and that would end it twice.
    if (!isOver.current) onEnd(last);
    isOver.current = true;
  };
  return (
    <input
      ref={box}
      className={classes(styles.box, large && styles.large)}
      aria-label={label ?? t`Name`}
      maxLength={90}
      value={written}
      onChange={(e) => write(e.target.value)}
      onBlur={() => end(written)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) end(written);
        if (e.key === 'Escape') end(name);
      }}
    />
  );
}
