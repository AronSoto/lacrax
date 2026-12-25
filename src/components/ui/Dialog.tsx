import { X } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { classes } from '@lacrax/utils/classes';
import { farewell } from '@lacrax/utils/farewell';
import { IconButton } from './IconButton';
import styles from './Dialog.module.css';

interface Frame {
  // The X, by its name. What only asks something has its buttons for that.
  close?: string;
  // Next to its title.
  tools?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

// Native dialog: traps focus, closes with Escape and gives focus back.
export function Dialog({
  name,
  width,
  bare,
  onClose,
  children,
  ...frame
}: {
  name: string;
  width: number;
  // It draws all of itself: no title, no margins.
  bare?: boolean;
  onClose: () => void;
  children: ReactNode;
} & Frame) {
  const ref = useRef<HTMLDialogElement>(null);
  // Before it leaves the page: closed later, the focus has nowhere to go back from.
  useLayoutEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // Otherwise the browser picks the first button, which is the one that closes it.
    d.querySelector<HTMLElement>('textarea, [data-variant=primary]')?.focus();
    return () => {
      d.close();
      farewell(d, true);
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={name}
      className={styles.dialog}
      style={{ maxWidth: width }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {bare ? (
        children
      ) : (
        <div className={classes(styles.body, frame.className)}>
          <header className={styles.header}>
            <h2 className="grow">{name}</h2>
            {frame.tools}
            {frame.close && (
              <IconButton name={frame.close} onClick={onClose}>
                <X size={16} />
              </IconButton>
            )}
          </header>
          {children}
          {frame.actions && <footer className={styles.actions}>{frame.actions}</footer>}
        </div>
      )}
    </dialog>
  );
}
