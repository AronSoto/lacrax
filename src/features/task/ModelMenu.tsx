import { useT } from '@verbaly/react';
import { Check, ChevronDown } from 'lucide-react';
import { type KeyboardEvent, useId, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
import { Select } from '@lacrax/components/ui/Select';
import type { Prompt } from '@lacrax/lib/api';
import { effortFor, effortsOf, modelsOf } from '@lacrax/utils/ais';
import { permissionModes } from '@lacrax/utils/tasks';
import styles from './ModelMenu.module.css';

// How the agent will work: with which model, how hard it tries and what it can do on its own.
export function ModelMenu({
  prompt,
  note,
  onChange,
}: {
  prompt: Prompt;
  note?: string;
  onChange: (p: Prompt) => void;
}) {
  const { account } = useApp();
  const t = useT();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const models = modelsOf(t, account);
  const name = models.find((m) => m.id === prompt.model)?.name ?? prompt.model;
  const about = t`Model, effort and permissions`;
  const moveFocus = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...e.currentTarget.children] as HTMLElement[];
    const now = all.indexOf(document.activeElement as HTMLElement);
    all[(now + step + all.length) % all.length]?.focus();
  };
  return (
    <div className={styles.model}>
      <Button
        variant="quiet"
        className={styles.button}
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-label={t`Model: ${name}`}
        title={about}
      >
        <AiOrb ai="claude" />
        {name}
        <ChevronDown size={14} aria-hidden />
      </Button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={about}
        className={styles.panel}
        onToggle={(e) => {
          if (e.newState === 'open')
            panel.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
        }}
      >
        <div role="menu" aria-label={t`Model`} onKeyDown={moveFocus}>
          {models.map((m) => (
            <Option
              key={m.id}
              role="menuitemradio"
              aria-checked={m.id === prompt.model}
              className={styles.choice}
              onClick={() => {
                const effort = effortFor(t, account, m.id, prompt.effort);
                onChange({ ...prompt, model: m.id, effort });
                // Where there are no popovers, as in the tests, there is nothing to hide
                panel.current?.hidePopover?.();
              }}
            >
              <span className="grow">
                <b>{m.name}</b>
                <small className="muted">{m.note}</small>
              </span>
              {m.id === prompt.model && <Check size={16} aria-hidden />}
            </Option>
          ))}
        </div>
        <div className={styles.setting}>
          <span className="grow">{t`Effort`}</span>
          <Select
            variant="quiet"
            aria-label={t`Effort`}
            options={effortsOf(t, account, prompt.model)}
            value={prompt.effort}
            onChange={(e) => onChange({ ...prompt, effort: e.target.value })}
          />
        </div>
        <div className={styles.setting}>
          <span className="grow">{t`Permissions`}</span>
          <Select
            variant="quiet"
            aria-label={t`Permissions`}
            options={permissionModes(t)}
            value={prompt.permissions}
            onChange={(e) => onChange({ ...prompt, permissions: e.target.value })}
          />
        </div>
        {note && <p>{note}</p>}
      </div>
    </div>
  );
}
