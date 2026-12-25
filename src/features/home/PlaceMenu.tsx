import { useT } from '@verbaly/react';
import { Check, ChevronDown, Folder, FolderPlus, MessageCircle } from 'lucide-react';
import { type ReactNode, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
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
  const panel = useRef<HTMLDivElement>(null);
  const none = t`No project`;
  const name = app.project(project)?.name ?? none;
  // The tests have no popovers, and there it is always in sight
  const choose = (next: string) => {
    panel.current?.hidePopover?.();
    onChange(next);
  };
  const line = (id: string, icon: ReactNode, text: string, note: string) => (
    <Option
      key={id}
      role="menuitemradio"
      aria-checked={id === project}
      className={styles.line}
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
    <>
      <Button
        variant="quiet"
        className={styles.button}
        popoverTarget="place-menu"
        aria-haspopup="menu"
        aria-label={t`Where: ${name}`}
      >
        {project ? <Folder size={16} aria-hidden /> : <MessageCircle size={16} aria-hidden />}
        <span className="truncate">{name}</span>
        <ChevronDown size={14} aria-hidden />
      </Button>
      <div
        ref={panel}
        id="place-menu"
        popover="auto"
        role="menu"
        aria-label={t`Where`}
        className={styles.panel}
        onKeyDown={(e) => moveFocus(e, LINES)}
        onToggle={(e) => {
          if (e.newState === 'open')
            panel.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
        }}
      >
        {line('', <MessageCircle size={16} aria-hidden />, none, t`Questions and quick things`)}
        <hr />
        {app.projects.map((p) => line(p.id, <Folder size={16} aria-hidden />, p.name, p.path))}
        <Option
          role="menuitem"
          onClick={() => void app.addProject().then((added) => added && choose(added.id))}
        >
          <FolderPlus size={16} aria-hidden />
          {t`Add a project…`}
        </Option>
      </div>
    </>
  );
}
