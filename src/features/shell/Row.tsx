import { useT } from '@verbaly/react';
import { Pin } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import type { ItemAt } from '@lacrax/state/context';
import { useItemMenu } from '@lacrax/state/useItemMenu';
import { useNaming } from '@lacrax/state/useNaming';
import { ItemDots } from '@lacrax/components/page/ItemDots';
import { NameBox } from '@lacrax/components/page/NameBox';
import { Option } from '@lacrax/components/ui/Option';
import { classes } from '@lacrax/utils/classes';
import styles from './Row.module.css';

// A row of the sidebar: what it opens, what can be done with it, and where its name is changed.
export function Row({
  kind,
  id,
  name,
  isPinned,
  dense,
  className,
  children,
  beside,
  ...option
}: Pick<ItemAt, 'kind' | 'id'> & {
  name: string;
  isPinned?: boolean;
  // Something else that is pressed in it, at its end.
  beside?: ReactNode;
} & Omit<ComponentProps<typeof Option>, 'name' | 'id'>) {
  const t = useT();
  const item: ItemAt = { kind, id, spot: 'sidebar' };
  const { isOpen, onContextMenu } = useItemMenu(item);
  const { isNaming, onEnd } = useNaming(item, name);
  return (
    <>
      {isNaming && <NameBox name={name} onEnd={onEnd} />}
      <div
        className={styles.row}
        hidden={isNaming}
        data-asked={isOpen || undefined}
        data-beside={!!beside || undefined}
        data-dense={dense}
        onContextMenu={onContextMenu}
      >
        <Option dense={dense} className={classes(styles.option, className)} {...option}>
          {children}
          {isPinned && (
            <>
              <Pin size={12} className={classes(styles.pin, 'unfolded-only')} aria-hidden />
              <span className="visually-hidden">{t`Pinned`}</span>
            </>
          )}
        </Option>
        <ItemDots
          item={item}
          name={t`More about ${name}`}
          className={classes(styles.dots, 'unfolded-only')}
        />
        {beside}
      </div>
    </>
  );
}
