import { useT } from '@verbaly/react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { AiOrb } from '@lacrax/components/AiOrb';
import { EffortChoice } from '@lacrax/components/EffortChoice';
import { Face } from '@lacrax/components/Face';
import { Button } from '@lacrax/components/ui/Button';
import { Option } from '@lacrax/components/ui/Option';
import { Select } from '@lacrax/components/ui/Select';
import { useLeftOut } from '@lacrax/hooks/useLeftOut';
import { useUsage } from '@lacrax/hooks/useUsage';
import type { Prompt } from '@lacrax/lib/api';
import { askedOf, crewOf } from '@lacrax/utils/agents';
import {
  type AiInfo,
  aiNames,
  canWork,
  choiceFor,
  effortFor,
  effortOf,
  modelsOf,
} from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import { moveFocus } from '@lacrax/utils/focus';
import { permissionModes } from '@lacrax/utils/tasks';
import styles from './ModelMenu.module.css';

// How the agent will work: with which model, how hard it tries and what it can do on its own.
export function ModelMenu({
  prompt,
  note,
  crew,
  keepsAi,
  onChange,
}: {
  prompt: Prompt;
  note?: string;
  // The agents of the person can do it too.
  crew?: boolean;
  // A task that goes on does it with the AI that started it.
  keepsAi?: boolean;
  onChange: (p: Prompt) => void;
}) {
  const app = useApp();
  const { ais, settings } = app;
  const t = useT();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const own = ais.find((ai) => ai.id === prompt.ai) ?? ais[0]!;
  const offered = keepsAi ? [own] : ais.filter((ai) => ai === own || canWork(ai));
  const leavesOut = useLeftOut(keepsAi ? '' : prompt.agent);
  const chosen = modelsOf(t, own).find((m) => m.id === prompt.model);
  const name = chosen?.name ?? (prompt.model || aiNames[own.id]);
  const effort = effortOf(t, own, prompt.model, prompt.effort)?.name;
  const agent = crew ? app.agent(prompt.agent) : undefined;
  const [isInCrew, setInCrew] = useState(false);
  const showsCrew = crew && (isInCrew || !!agent);
  // An agent waits for the AI that does its tasks.
  const isAnyReady = ais.some(canWork);
  const about = t`Model, effort and permissions`;
  const doer = agent ? agent.name : name;
  return (
    <div className={styles.model}>
      <Button
        variant="quiet"
        className={styles.button}
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-label={
          agent
            ? t`Agent: ${doer}, with ${name}`
            : effort
              ? t`Model: ${name}, ${effort}`
              : t`Model: ${name}`
        }
        tip={about}
      >
        {agent ? <Face ai={agent.ai} seed={agent.face} size={18} /> : <AiOrb ai={own.id} />}
        {doer}
        {(agent || effort) && <span className={styles.effort}>{agent ? name : effort}</span>}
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
        {(offered.length > 1 || crew) && (
          <div className={styles.ais} role="group" aria-label={crew ? t`Who does it` : t`Which AI`}>
            {offered.map((ai) => (
              <button
                key={ai.id}
                aria-pressed={!showsCrew && ai === own}
                onClick={() => {
                  setInCrew(false);
                  // What an agent can do on its own is only for the agent.
                  const alone = agent && { agent: '', permissions: settings.permissions };
                  if (ai !== own || agent)
                    onChange({ ...prompt, ...choiceFor(t, ai, settings), ...alone });
                }}
              >
                <AiOrb ai={ai.id} size={14} />
                {aiNames[ai.id]}
              </button>
            ))}
            {crew && isAnyReady && (
              <button aria-pressed={showsCrew} onClick={() => setInCrew(true)}>
                {t`Agents`}
              </button>
            )}
          </div>
        )}
        {showsCrew ? (
          <Crew prompt={prompt} onChange={onChange} />
        ) : (
          offered.length > 1 && <Standing ai={own} />
        )}
        {crew
          ? agent && leavesOut(own.id) && <p>{leavesOut(own.id)!.whole}</p>
          : offered.map((ai) => {
              const [name, without] = [aiNames[ai.id], leavesOut(ai.id)?.short];
              // Of all of them, to know it before choosing.
              return without && <p key={ai.id}>{`${name}: ${without}`}</p>;
            })}
        {(!showsCrew || agent) && (
          <>
            <div
              role="menu"
              aria-label={t`Model`}
              onKeyDown={(e) => moveFocus(e, '[role=menuitemradio]')}
            >
              {modelsOf(t, own).map((m) => {
                const isChosen = m.id === prompt.model;
                return (
                  <Option
                    key={m.id}
                    role="menuitemradio"
                    aria-checked={isChosen}
                    className={styles.choice}
                    onClick={() => {
                      const kept = effortFor(t, own, m.id, prompt.effort);
                      onChange({ ...prompt, ai: own.id, model: m.id, effort: kept });
                    }}
                  >
                    <span className="grow">
                      <b>{m.name}</b>
                      <small className="muted">{m.note}</small>
                    </span>
                    {isChosen && <Check size={16} aria-hidden />}
                  </Option>
                );
              })}
            </div>
            {effort && (
              <div className={styles.setting}>
                <EffortChoice
                  ai={own}
                  model={prompt.model}
                  effort={prompt.effort}
                  onChange={(next) => onChange({ ...prompt, effort: next })}
                />
              </div>
            )}
            <div className={styles.setting}>
              <span className="grow">{t`Permissions`}</span>
              <Select
                aria-label={t`Permissions`}
                options={permissionModes(t)}
                value={prompt.permissions}
                onChange={(e) => onChange({ ...prompt, permissions: e.target.value })}
              />
            </div>
          </>
        )}
        {note && <p>{note}</p>}
      </div>
    </div>
  );
}

// The agents of the person. Each one brings its AI, its model and what it can do on its own.
function Crew({ prompt, onChange }: { prompt: Prompt; onChange: (p: Prompt) => void }) {
  const app = useApp();
  const t = useT();
  const crew = crewOf(app.agents);
  return (
    <div
      role="menu"
      aria-label={t`Agents`}
      className={styles.crew}
      onKeyDown={(e) => moveFocus(e, 'button')}
    >
      {crew.map((agent) => (
        <Option
          key={agent.id}
          role="menuitemradio"
          aria-checked={agent.id === prompt.agent}
          className={styles.choice}
          onClick={() => onChange(askedOf(t, app.ais, { prompt }, agent).prompt)}
        >
          <Face ai={agent.ai} seed={agent.face} size={26} />
          <span className="grow">
            <b>{agent.name}</b>
            <small className="muted">{agent.job}</small>
          </span>
          {agent.id === prompt.agent && <Check size={16} aria-hidden />}
        </Option>
      ))}
      <Option role="menuitem" onClick={() => app.openDialog('new-agent')}>
        <Plus size={16} aria-hidden />
        {t`Create an agent`}
      </Option>
    </div>
  );
}

// With several AIs, how much is used of the one in sight.
function Standing({ ai }: { ai: AiInfo }) {
  const { words, tone } = useUsage(ai);
  return words && <div className={classes(styles.standing, tone)}>{words}</div>;
}
