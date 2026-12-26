import { ArrowLeft, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { IconButton } from './IconButton';
import { ResizeHandle } from './ResizeHandle';
import styles from './SidePanel.module.css';

// As it opens the first time, and never narrower: what is in it is made for this.
export const NARROWEST = 324;
const WIDEST = 640;

// What is next to a page only while it is wanted. In a narrow sheet it goes over it.
export function SidePanel({
  title,
  back,
  onBack,
  close,
  onClose,
  width,
  resize,
  onResize,
  children,
}: {
  title: string;
  // The names of its buttons. There is a way back only with something to go back to.
  back?: string;
  onBack?: () => void;
  close: string;
  onClose: () => void;
  width: number;
  // The name of the edge that makes it wider.
  resize: string;
  onResize: (width: number) => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  // Whoever opened it goes on from here, also with the keyboard.
  const isOpen = useRef(false);
  useEffect(() => {
    // What was pressed in it left with what was there. Who writes in another place stays there.
    const isFree = document.activeElement === document.body;
    if (!isOpen.current || isFree) panel.current?.focus({ preventScroll: true });
    isOpen.current = true;
  }, [title]);
  return (
    <div className={styles.frame}>
      <ResizeHandle
        name={resize}
        edge="left"
        value={width}
        min={NARROWEST}
        max={WIDEST}
        onChange={onResize}
      />
      <aside
        ref={panel}
        className={styles.panel}
        style={{ width }}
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
    </div>
  );
}
