import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { IconButton } from '@lacrax/components/ui/IconButton';
import type { Task } from '@lacrax/lib/api';
import { titleOf } from '@lacrax/utils/tasks';
import { MergeOffer } from './MergeOffer';
import styles from './FinishedCard.module.css';

const READ_IN = 8000;

// The next task is already open: this one says where its work is, and lets it go on from here.
export function FinishedCard({ task, onClose }: { task: Task; onClose: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const [isSettled, setSettled] = useState(false);
  useEffect(() => {
    if (!isSettled) return;
    const i = setTimeout(onClose, READ_IN);
    return () => clearTimeout(i);
  }, [isSettled, onClose]);
  const { merged_into, pull_request } = task;
  const own = titleOf(t, task);
  const title = !isSettled
    ? ''
    : merged_into
      ? t`Merged into ${merged_into}`
      : pull_request && t`Its PR is on GitHub`;
  return (
    <section
      className={styles.card}
      aria-label={t`Task done`}
      style={{ width: settings.queue_width - 20 }}
    >
      <h2 className="truncate" data-tip={own}>
        {title || t`Done: ${own}`}
      </h2>
      <MergeOffer task={task} onSettled={() => setSettled(true)} />
      <IconButton name={t`Close notice`} className={styles.close} onClick={onClose}>
        <X size={14} />
      </IconButton>
    </section>
  );
}
