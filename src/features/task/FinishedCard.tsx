import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import type { Task } from '@lacrax/lib/api';
import { MergeOffer } from './MergeOffer';
import styles from './FinishedCard.module.css';

const READ_IN = 8000;

// The next task is already open: this one says where its work is, and lets it go on from here.
export function FinishedCard({ task, onClose }: { task: Task; onClose: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const [isPlaced, setPlaced] = useState(false);
  useEffect(() => {
    if (!isPlaced) return;
    const i = setTimeout(onClose, READ_IN);
    return () => clearTimeout(i);
  }, [isPlaced, onClose]);
  const { merged_into } = task;
  return (
    <section
      className={styles.card}
      aria-label={t`Task done`}
      style={{ width: settings.queue_width - 20 }}
    >
      <h2 className="truncate" title={task.title}>
        {isPlaced && merged_into ? t`Merged into ${merged_into}` : t`Done: ${task.title}`}
      </h2>
      <MergeOffer task={task} onPlaced={() => setPlaced(true)} />
      <IconButton name={t`Close notice`} className={styles.close} onClick={onClose}>
        <X size={14} />
      </IconButton>
    </section>
  );
}
