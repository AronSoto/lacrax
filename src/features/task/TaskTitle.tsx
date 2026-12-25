import { useT } from '@verbaly/react';
import { Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { api, type Task } from '@lacrax/lib/api';
import { titleOf } from '@lacrax/utils/tasks';
import styles from './TaskTitle.module.css';

// What it is called. Pressing it changes it, and from then on only the person does.
export function TaskTitle({
  task,
  isOpen,
  onOpen,
}: {
  task: Task;
  // Its menu opens it too.
  isOpen: boolean;
  onOpen: (open: boolean) => void;
}) {
  const app = useApp();
  const t = useT();
  const title = titleOf(t, task);
  const box = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [written, write] = useState('');
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) box.current?.select();
    // The box took the focus with it.
    else if (wasOpen.current && document.activeElement === document.body) button.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);
  const [shown, setShown] = useState(isOpen);
  if (shown !== isOpen) {
    setShown(isOpen);
    if (isOpen) write(title);
  }
  const keep = () => {
    if (!isOpen) return;
    onOpen(false);
    const next = written.trim();
    if (next && next !== title) void app.run(() => api.rename(task.id, next));
  };
  if (isOpen)
    return (
      <input
        ref={box}
        className={styles.box}
        aria-label={t`Title`}
        maxLength={90}
        value={written}
        onChange={(e) => write(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) keep();
          if (e.key === 'Escape') onOpen(false);
        }}
      />
    );
  return (
    <h1 className={styles.title}>
      <button
        ref={button}
        type="button"
        data-tip={title}
        aria-description={t`Change the title`}
        onClick={() => onOpen(true)}
      >
        <span className="truncate">{title}</span>
        <Pencil size={13} aria-hidden />
      </button>
    </h1>
  );
}
