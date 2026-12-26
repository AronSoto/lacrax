import { useT } from '@verbaly/react';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Choice } from '@lacrax/components/ui/Choice';
import { Popover } from '@lacrax/components/ui/Popover';
import type { Prompt } from '@lacrax/lib/api';
import { moveFocus } from '@lacrax/utils/focus';
import { permissionModes } from '@lacrax/utils/tasks';
import { OnlyHere, Usual } from './Usual';
import styles from './PermissionMenu.module.css';

// What it can do without asking, each with what it means.
export function PermissionMenu({
  prompt,
  inChat,
  forAgent,
  side = 'above',
  onChange,
}: {
  prompt: Prompt;
  inChat?: boolean;
  // For all the tasks of the agent from now on.
  forAgent?: boolean;
  side?: 'above' | 'below' | 'end';
  onChange: (prompt: Prompt) => void;
}) {
  const app = useApp();
  const t = useT();
  const modes = permissionModes(t);
  const name = modes.find(([id]) => id === prompt.permissions)?.[1] ?? modes[0]![1];
  const found = forAgent ? undefined : app.agent(prompt.agent);
  const agent = found?.is_gone ? undefined : found;
  return (
    <Popover
      name={t`Permissions`}
      side={side}
      start="[aria-checked=true]"
      button={(opens) => (
        <Button variant="quiet" aria-label={t`Permissions: ${name}`} tip={name} {...opens}>
          <ShieldCheck size={16} aria-hidden />
          <span className={styles.wide}>{name}</span>
          <ChevronDown size={14} aria-hidden />
        </Button>
      )}
    >
      {agent && <OnlyHere agent={agent} inChat={inChat} />}
      <div
        role="menu"
        aria-label={t`Permissions`}
        onKeyDown={(e) => moveFocus(e, '[role=menuitemradio]')}
      >
        {modes.map(([id, mode, note]) => (
          <Choice
            key={id}
            name={mode}
            mark={agent?.permissions === id && <Usual agent={agent} />}
            note={note}
            isChosen={id === prompt.permissions}
            onChoose={() => onChange({ ...prompt, permissions: id })}
          />
        ))}
      </div>
    </Popover>
  );
}
