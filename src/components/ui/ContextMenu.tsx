import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { Popover } from './Popover';
import styles from './ContextMenu.module.css';

// A Popover without a button: it opens where it was asked for, and once closed it is gone.
export function ContextMenu({
  at,
  onClose,
  children,
  ...popover
}: {
  at: { x: number; y: number; width: number; height: number };
  onClose: () => void;
  name: string;
  role: 'dialog' | 'menu';
  side?: 'below' | 'end';
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // The tests have no popovers: there it is seen as soon as it is on the page.
  useLayoutEffect(() => panel.current?.showPopover?.(), []);
  const { x, y, width, height } = at;
  return (
    <Popover
      ref={panel}
      start="[role=menuitem]"
      onClosed={onClose}
      button={({ style }) => (
        <i className={styles.place} style={{ ...style, left: x, top: y, width, height }} />
      )}
      {...popover}
    >
      {(close) =>
        children(() => {
          close();
          if (!panel.current?.hidePopover) onClose();
        })
      }
    </Popover>
  );
}
