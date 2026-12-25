import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from '@lacrax/components/ui/IconButton';
import type { Task } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { farewell } from '@lacrax/utils/farewell';
import { titleOf } from '@lacrax/utils/tasks';
import { MergeOffer } from './MergeOffer';
import styles from './FinishedCard.module.css';

const READ_IN = 8000;

// The next task is already open: this one says where its work is, and lets it go on from here.
export function FinishedCard({ task, onClose }: { task: Task; onClose: () => void }) {
  const t = useT();
  const [isSettled, setSettled] = useState(false);
  useEffect(() => {
    if (!isSettled) return;
    const i = setTimeout(onClose, READ_IN);
    return () => clearTimeout(i);
  }, [isSettled, onClose]);
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const own = card.current!;
    return () => farewell(own);
  }, []);
  const { merged_into, pull_request } = task;
  const own = titleOf(t, task);
  const title = !isSettled
    ? ''
    : merged_into
      ? t`Merged into ${merged_into}`
      : pull_request && t`Its PR is on GitHub`;
  return (
    <section ref={card} className={classes(styles.card, 'arrives')} aria-label={t`Task done`}>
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
