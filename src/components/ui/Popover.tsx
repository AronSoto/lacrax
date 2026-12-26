import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useRef,
} from 'react';
import { classes } from '@lacrax/utils/classes';
import styles from './Popover.module.css';

// What its button has to carry, for the browser to open it and to know where it goes.
export interface Opens {
  popoverTarget: string;
  'aria-haspopup': 'dialog' | 'menu';
  style: CSSProperties;
}

// What floats from its button until something else is pressed. Inside of what scrolls, it is whole.
export function Popover({
  ref,
  name,
  role = 'dialog',
  side = 'below',
  className,
  button,
  start,
  onKeyDown,
  onClosed,
  children,
}: {
  // For who opens it without its button.
  ref?: Ref<HTMLDivElement>;
  name: string;
  role?: 'dialog' | 'menu';
  // Where there is room. "end" is under its button, and lined up with where it ends.
  side?: 'below' | 'end' | 'above';
  className?: string;
  button: (opens: Opens) => ReactNode;
  // What gets the focus on opening, as a selector.
  start?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  // Once it has left, and not when it begins to.
  onClosed?: () => void;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const anchor = `--${id}`;
  useImperativeHandle(ref, () => panel.current!);
  // The tests have no popovers, and there it is always in sight
  const close = () => document.getElementById(id)?.hidePopover?.();
  return (
    <>
      {button({ popoverTarget: id, 'aria-haspopup': role, style: { anchorName: anchor } })}
      <div
        ref={panel}
        id={id}
        popover="auto"
        role={role}
        aria-label={name}
        data-side={side}
        className={classes(styles.popover, className)}
        style={{ positionAnchor: anchor }}
        onKeyDown={onKeyDown}
        onToggle={(e) => {
          const el = e.currentTarget;
          if (e.newState === 'open') {
            if (start) el.querySelector<HTMLElement>(start)?.focus();
          } else if (onClosed) {
            const leaving = el.getAnimations().map((x) => x.finished);
            void Promise.allSettled(leaving).then(onClosed);
          }
        }}
      >
        {typeof children === 'function' ? children(close) : children}
      </div>
    </>
  );
}
