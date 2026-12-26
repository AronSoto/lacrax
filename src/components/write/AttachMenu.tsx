import { useT } from '@verbaly/react';
import { open } from '@tauri-apps/plugin-dialog';
import { FileText, Folder, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '@lacrax/components/ui/IconButton';
import { Option } from '@lacrax/components/ui/Option';
import { Popover } from '@lacrax/components/ui/Popover';
import { moveFocus } from '@lacrax/utils/focus';
import styles from './AttachMenu.module.css';

// What can go with a message. Windows asks which one, and here only its path arrives.
export function AttachMenu({
  folder,
  onChoose,
}: {
  // What is read of it, if it is not all.
  folder?: string;
  onChoose: (paths: string[]) => void;
}) {
  const t = useT();
  const name = t`Attach`;
  const line = (icon: ReactNode, text: string, note: string, choose: () => void) => (
    <Option role="menuitem" className={styles.line} onClick={choose}>
      {icon}
      <span className="grow">
        <b>{text}</b>
        <small className="muted">{note}</small>
      </span>
    </Option>
  );
  return (
    <Popover
      name={name}
      role="menu"
      side="above"
      start="[role=menuitem]"
      onKeyDown={(e) => moveFocus(e, '[role=menuitem]')}
      button={(opens) => (
        <IconButton name={name} {...opens}>
          <Plus size={16} />
        </IconButton>
      )}
    >
      {(close) => {
        const ask = async (directory: boolean, title: string) => {
          close();
          const paths = await open({ directory, multiple: true, title });
          if (paths?.length) onChoose(paths);
        };
        return (
          <>
            {line(
              <FileText size={16} aria-hidden />,
              t`Images and files`,
              t`You can also drop them on the window`,
              () => void ask(false, t`Choose what to attach`),
            )}
            {line(
              <Folder size={16} aria-hidden />,
              t`A folder`,
              folder ?? t`It can read it. To change something in it, it asks you`,
              () => void ask(true, t`Choose the folder to attach`),
            )}
          </>
        );
      }}
    </Popover>
  );
}
