import { useT } from '@verbaly/react';
import { Check, ChevronDown } from 'lucide-react';
import { useId, useRef } from 'react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
import { Select } from '@lacrax/components/ui/Select';
import { useLeftOut } from '@lacrax/hooks/useLeftOut';
import { useUsage } from '@lacrax/hooks/useUsage';
import type { Prompt } from '@lacrax/lib/api';
import { type AiInfo, aiNames, canWork, effortFor, effortsOf, modelsOf } from '@lacrax/utils/ais';
import { moveFocus } from '@lacrax/utils/focus';
import { permissionModes } from '@lacrax/utils/tasks';
import styles from './ModelMenu.module.css';

// How the agent will work: with which model, how hard it tries and what it can do on its own.
export function ModelMenu({
  prompt,
  note,
  keepsAi,
  onChange,
}: {
  prompt: Prompt;
  note?: string;
  // A task that goes on does it with the AI that started it.
  keepsAi?: boolean;
  onChange: (p: Prompt) => void;
}) {
  const { ais } = useApp();
  const t = useT();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const own = ais.find((ai) => ai.id === prompt.ai) ?? ais[0]!;
  const offered = keepsAi ? [own] : ais.filter((ai) => ai === own || canWork(ai));
  const leavesOut = useLeftOut(keepsAi ? '' : prompt.agent);
  const chosen = modelsOf(t, own).find((m) => m.id === prompt.model);
  const name = chosen?.name ?? (prompt.model || aiNames[own.id]);
  const about = t`Model, effort and permissions`;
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
        <AiOrb ai={own.id} />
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
        <div
          role="menu"
          aria-label={t`Model`}
          onKeyDown={(e) => moveFocus(e, '[role=menuitemradio]')}
        >
          {offered.map((ai) => (
            <div
              key={ai.id}
              role="group"
              aria-label={[aiNames[ai.id], leavesOut(ai.id)?.short].filter(Boolean).join(': ')}
            >
              {offered.length > 1 && <Heading ai={ai} without={leavesOut(ai.id)?.short} />}
              {modelsOf(t, ai).map((m) => {
                const isChosen = ai === own && m.id === prompt.model;
                return (
                  <Option
                    key={m.id}
                    role="menuitemradio"
                    aria-checked={isChosen}
                    className={styles.choice}
                    onClick={() => {
                      const effort = effortFor(t, ai, m.id, prompt.effort);
                      onChange({ ...prompt, ai: ai.id, model: m.id, effort });
                      // Where there are no popovers, as in the tests, there is nothing to hide
                      panel.current?.hidePopover?.();
                    }}
                  >
                    <span className="grow">
                      <b>{m.name}</b>
                      {offered.length === 1 && <small className="muted">{m.note}</small>}
                    </span>
                    {isChosen && <Check size={16} aria-hidden />}
                  </Option>
                );
              })}
            </div>
          ))}
        </div>
        <div className={styles.setting}>
          <span className="grow">{t`Effort`}</span>
          <Select
            variant="quiet"
            aria-label={t`Effort`}
            options={effortsOf(t, own, prompt.model)}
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

// With several AIs, which one the models under it are of, and how much of it is used.
function Heading({ ai, without }: { ai: AiInfo; without?: string }) {
  const { words, tone } = useUsage(ai);
  return (
    <div className={styles.heading} aria-hidden>
      <AiOrb ai={ai.id} size={14} />
      <span className="grow">{aiNames[ai.id]}</span>
      <span className={tone}>{words}</span>
      {without && <small>{without}</small>}
    </div>
  );
}
