import { useT } from '@verbaly/react';
import { X } from 'lucide-react';
import { IconButton } from '@lacrax/components/ui/IconButton';
import type { ImageAttachment } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import styles from './AttachedImages.module.css';

// The images of a message that is not sent yet, each with the way to take it out.
export function AttachedImages({
  images,
  className,
  onRemove,
}: {
  images: ImageAttachment[];
  className?: string;
  onRemove: (at: number) => void;
}) {
  const t = useT();
  if (!images.length) return null;
  return (
    <div className={classes(styles.images, className)}>
      {images.map((image, i) => {
        const n = i + 1;
        return (
          <div key={i}>
            <img src={`data:${image.mime};base64,${image.data}`} alt={t`Attached image ${n}`} />
            <IconButton name={t`Remove image ${n}`} onClick={() => onRemove(i)}>
              <X size={12} />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
