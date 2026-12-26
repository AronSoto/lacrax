import { useT } from '@verbaly/react';
import { Image } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@lacrax/components/ui/Button';
import type { Attached } from '@lacrax/lib/api';
import { classes } from '@lacrax/utils/classes';
import { hasColumns } from '@lacrax/utils/turns';
import { AttachedList } from '@lacrax/components/write/AttachedList';
import styles from './Asked.module.css';

const LINES = 10;
const LETTERS = 700;

// What the person said, on their side of a conversation.
export function Asked({
  text,
  images = 0,
  attached = [],
  waits,
  children,
}: {
  text: string;
  images?: number;
  attached?: Attached[];
  // Nobody has read it yet.
  waits?: boolean;
  children?: ReactNode;
}) {
  const t = useT();
  const [isWhole, setWhole] = useState(false);
  const isLong = text.split('\n').length > LINES || text.length > LETTERS;
  return (
    <div className={styles.asked}>
      <h2 className="visually-hidden">{t`You`}</h2>
      <div className={styles.bubble} data-waits={waits || undefined}>
        <div className={classes(styles.words, 'selectable', isLong && !isWhole && styles.cut)}>
          {text.split(/(\n{2,})/).map((part, i) =>
            hasColumns(part) ? (
              <span key={i} className="code">
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </div>
        {isLong && (
          <Button
            variant="faint"
            className={styles.more}
            aria-expanded={isWhole}
            onClick={() => setWhole(!isWhole)}
          >
            {isWhole ? t`See less` : t`See the whole message`}
          </Button>
        )}
        {images > 0 && (
          <small className={classes(styles.images, 'row muted')}>
            <Image size={14} aria-hidden />
            {t`{${images} | one: # image attached | other: # images attached}`}
          </small>
        )}
        <AttachedList attached={attached} className={styles.attached} />
        {children}
      </div>
    </div>
  );
}
