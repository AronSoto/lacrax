import { ArrowLeft, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { IconButton } from './IconButton';
import styles from './SidePanel.module.css';

// What is next to a page only while it is wanted. In a narrow sheet it goes over it.
export function SidePanel({
  title,
  back,
  onBack,
  close,
  onClose,
  children,
}: {
  title: string;
  // The names of its buttons. There is a way back only with something to go back to.
  back?: string;
  onBack?: () => void;
  close: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  // Whoever opened it goes on from here, also with the keyboard.
  useEffect(() => panel.current?.focus({ preventScroll: true }), [title]);
  return (
    <aside
      ref={panel}
      className={styles.panel}
      aria-label={title}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') (onBack ?? onClose)();
      }}
    >
      <header>
        {onBack && back && (
          <IconButton name={back} onClick={onBack}>
            <ArrowLeft size={16} />
          </IconButton>
        )}
        <h2 className="grow truncate">{title}</h2>
        <IconButton name={close} onClick={onClose}>
          <X size={16} />
        </IconButton>
      </header>
      <div className={styles.inside}>{children}</div>
    </aside>
  );
}
