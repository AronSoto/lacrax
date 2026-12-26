import { useT } from '@verbaly/react';
import { ChevronDown } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Choice } from '@lacrax/components/ui/Choice';
import { Popover } from '@lacrax/components/ui/Popover';
import type { Prompt } from '@lacrax/lib/api';
import { agentOf } from '@lacrax/utils/agents';
import { aiOf } from '@lacrax/utils/ais';
import { moveFocus } from '@lacrax/utils/focus';
import { effortFor, effortOf, modelNameOf, modelsOf } from '@lacrax/utils/models';
import { AiOrb } from '@lacrax/components/who/AiOrb';
import { AiChoice } from './AiChoice';
import { EffortChoice } from './EffortChoice';
import { OnlyHere, Usual } from './Usual';
import styles from './ModelMenu.module.css';

// With which model, and how hard it tries. In a task of an agent, it is only for that task.
export function ModelMenu({
  prompt,
  inChat,
  forAgent,
  side = 'above',
  onChange,
}: {
  prompt: Prompt;
  inChat?: boolean;
  // How the agent works from now on, and not one of its tasks: any AI can do them.
  forAgent?: boolean;
  side?: 'above' | 'below' | 'end';
  onChange: (prompt: Prompt) => void;
}) {
  const app = useApp();
  const t = useT();
  const own = aiOf(app.ais, prompt.ai);
  const name = modelNameOf(t, own, prompt.model);
  const effort = effortOf(t, own, prompt.model, prompt.effort);
  const level = effort?.name;
  const agent = forAgent ? undefined : agentOf(app, prompt);
  // With the other AI, none of these is the one it works with.
  const usual = agent?.ai === own.id ? agent : undefined;
  const about = t`Model and effort`;
  return (
    <Popover
      name={about}
      side={side}
      start="[aria-checked=true]"
      button={(opens) => (
        <Button
          variant="quiet"
          aria-label={level ? t`Model: ${name}, ${level}` : t`Model: ${name}`}
          tip={about}
          {...opens}
        >
          {forAgent && <AiOrb ai={own.id} />}
          <span className="truncate">{name}</span>
          {level && <span className={styles.second}>{level}</span>}
          <ChevronDown size={14} aria-hidden />
        </Button>
      )}
    >
      {agent && <OnlyHere agent={agent} inChat={inChat} />}
      {forAgent && <AiChoice prompt={prompt} onChange={onChange} />}
      <div
        role="menu"
        aria-label={t`Model`}
        onKeyDown={(e) => moveFocus(e, '[role=menuitemradio]')}
      >
        {modelsOf(t, own).map((m) => {
          const isChosen = m.id === prompt.model;
          const isUsual = m.id === usual?.model;
          return (
            <Choice
              key={m.id}
              name={m.name}
              mark={isUsual && <Usual agent={usual!} />}
              note={m.note}
              isChosen={isChosen}
              onChoose={() => {
                // Back to the one of the agent, it tries as hard as it always does.
                const wanted = isUsual && !isChosen ? usual!.effort : prompt.effort;
                const effort = effortFor(t, own, m.id, wanted);
                onChange({ ...prompt, ai: own.id, model: m.id, effort });
              }}
            />
          );
        })}
      </div>
      {effort && (
        <div className={styles.setting}>
          <EffortChoice
            ai={own}
            model={prompt.model}
            effort={prompt.effort}
            usual={usual}
            onChange={(next) => onChange({ ...prompt, effort: next })}
          />
        </div>
      )}
    </Popover>
  );
}
