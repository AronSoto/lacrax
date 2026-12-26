import type { ReactNode } from 'react';
import type { ItemAt } from '@lacrax/state/context';
import { useNaming } from '@lacrax/state/useNaming';
import { NameBox } from './NameBox';
import styles from './SheetHeader.module.css';

// Whose sheet it is, in two lines, and what can be done with it.
export function SheetHeader({
  picture,
  name,
  item,
  about,
  children,
}: {
  picture: ReactNode;
  name: string;
  // Whose name it is, when it can be changed.
  item?: ItemAt;
  about: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      {picture}
      <div className="grow">
        {item ? <OwnName item={item} name={name} /> : <Name>{name}</Name>}
        <p className="muted truncate">{about}</p>
      </div>
      {children}
    </header>
  );
}

const Name = ({ children }: { children: string }) => (
  <h1 className="truncate selectable">{children}</h1>
);

function OwnName({ item, name }: { item: ItemAt; name: string }) {
  const { isNaming, onEnd } = useNaming(item, name);
  return isNaming ? <NameBox large name={name} onEnd={onEnd} /> : <Name>{name}</Name>;
}
