import { type ReactNode, useEffect, useRef } from 'react';
import styles from './Dialog.module.css';

// Native dialog: traps focus, closes with Escape and gives focus back.
export function Dialog({
  name,
  width,
  onClose,
  children,
}: {
  name: string;
  width: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // Otherwise the browser picks the first button, which is the one that closes it.
    d.querySelector<HTMLElement>('textarea, [data-variant=primary]')?.focus();
    return () => d.close();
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
      {children}
    </dialog>
  );
}
