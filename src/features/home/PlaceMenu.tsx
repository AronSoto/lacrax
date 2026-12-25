import { useT } from '@verbaly/react';
import { Check, ChevronDown, Folder, FolderPlus, MessageCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
import { Popover } from '@lacrax/components/ui/Popover';
import { moveFocus } from '@lacrax/utils/focus';
import styles from './PlaceMenu.module.css';

const LINES = '[role=menuitemradio], [role=menuitem]';

// Where it works: nowhere, which is a chat, or in a copy of a project.
export function PlaceMenu({
  project,
  onChange,
}: {
  // Empty: a chat.
  project: string;
  onChange: (project: string) => void;
}) {
  const app = useApp();
  const t = useT();
  const none = t`No project`;
  const name = app.project(project)?.name ?? none;
  const line = (
    choose: (next: string) => void,
    [id, icon, text, note]: [string, ReactNode, string, string],
  ) => (
    <Option
      key={id}
      role="menuitemradio"
      aria-checked={id === project}
      className={styles.place}
      onClick={() => choose(id)}
    >
      {icon}
      <span className="grow">
        <b className="truncate">{text}</b>
        <small className="muted truncate">{note}</small>
      </span>
      {id === project && <Check size={16} aria-hidden />}
    </Option>
  );
  return (
    <Popover
      name={t`Where`}
      role="menu"
      start="[aria-checked=true]"
      onKeyDown={(e) => moveFocus(e, LINES)}
      button={(opens) => (
        <Button variant="quiet" className={styles.button} aria-label={t`Where: ${name}`} {...opens}>
          {project ? <Folder size={16} aria-hidden /> : <MessageCircle size={16} aria-hidden />}
          <span className="truncate">{name}</span>
          <ChevronDown size={14} aria-hidden />
        </Button>
      )}
    >
      {(close) => {
        const choose = (next: string) => {
          close();
          onChange(next);
        };
        const alone = <MessageCircle size={16} aria-hidden />;
        const folder = <Folder size={16} aria-hidden />;
        return (
          <>
            {line(choose, ['', alone, none, t`Questions and quick things`])}
            <hr className={styles.line} />
            {app.projects.map((p) => line(choose, [p.id, folder, p.name, p.path]))}
            <Option
              role="menuitem"
              onClick={() => void app.addProject().then((added) => added && choose(added.id))}
            >
              <FolderPlus size={16} aria-hidden />
              {t`Add a project…`}
            </Option>
          </>
        );
      }}
    </Popover>
  );
}
