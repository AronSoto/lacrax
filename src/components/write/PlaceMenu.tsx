import { useT } from '@verbaly/react';
import { ChevronDown, Folder, FolderPlus, MessageCircle } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Choice } from '@lacrax/components/ui/Choice';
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
        return (
          <>
            <Choice
              picture={<MessageCircle size={16} aria-hidden />}
              name={none}
              note={t`Questions and quick things`}
              isChosen={!project}
              onChoose={() => choose('')}
            />
            <hr className={styles.line} />
            {app.projects.map((p) => (
              <Choice
                key={p.id}
                picture={<Folder size={16} aria-hidden />}
                name={p.name}
                note={p.path}
                isChosen={p.id === project}
                onChoose={() => choose(p.id)}
              />
            ))}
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
