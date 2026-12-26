import { useLayoutEffect, useRef } from 'react';
import { classes } from '@lacrax/utils/classes';
import { farewell } from '@lacrax/utils/farewell';
import styles from './Toast.module.css';

// What has just happened, said for a moment. Its holder decides where, and for how long.
export function Toast({ className, children }: { className?: string; children: string }) {
  return (
    <div className={classes(styles.toast, className)} role="status">
      {children && <Said key={children} text={children} />}
    </div>
  );
}

function Said({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const own = ref.current!;
    return () => farewell(own);
  }, []);
  return (
    <p ref={ref} className="arrives">
      {text}
    </p>
  );
}
