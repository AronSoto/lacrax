import { useT } from '@verbaly/react';
import { FileText, Folder, X } from 'lucide-react';
import { IconButton } from '@lacrax/components/ui/IconButton';
import type { Attached } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import styles from './AttachedList.module.css';

// The files and the folders of a message, in its box or once it is sent.
export function AttachedList({
  attached,
  className,
  onRemove,
}: {
  attached: Attached[];
  className?: string;
  // Only while it is not sent.
  onRemove?: (at: number) => void;
}) {
  const t = useT();
  if (!attached.length) return null;
  return (
    <ul className={classes(styles.list, className)} aria-label={t`Attached`}>
      {attached.map(({ name, path, is_folder }, i) => {
        const Icon = is_folder ? Folder : FileText;
        return (
          <li key={`${i} ${path}`} data-tip={path} className="arrives">
            <Icon size={14} className="muted" aria-hidden />
            <span className="truncate">{name}</span>
            {is_folder && <small className="muted">{t`read only`}</small>}
            {onRemove && (
              <IconButton
                name={t`Remove ${name}`}
                className={styles.remove}
                onClick={() => onRemove(i)}
              >
                <X size={12} />
              </IconButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}
