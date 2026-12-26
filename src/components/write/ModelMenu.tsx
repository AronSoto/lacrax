import { useT } from '@verbaly/react';
import { ChevronDown } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Choice } from '@lacrax/components/ui/Choice';
import { Popover } from '@lacrax/components/ui/Popover';
import { useLeftOut } from '@lacrax/hooks/useLeftOut';
import type { Prompt } from '@lacrax/lib/api';
import { aiNames, canWork } from '@lacrax/utils/ais';
import { moveFocus } from '@lacrax/utils/focus';
import { choiceFor, effortFor, effortOf, modelsOf } from '@lacrax/utils/models';
import { AiOrb } from '@lacrax/components/who/AiOrb';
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
  const { ais, settings } = app;
  const t = useT();
  const own = ais.find((ai) => ai.id === prompt.ai) ?? ais[0]!;
  const offered = forAgent ? ais.filter((ai) => ai === own || canWork(ai)) : [];
  const leavesOut = useLeftOut(forAgent ? prompt.agent : '');
  const models = modelsOf(t, own);
  const name = models.find((m) => m.id === prompt.model)?.name ?? (prompt.model || aiNames[own.id]);
  const effort = effortOf(t, own, prompt.model, prompt.effort);
  const level = effort?.name;
  const found = forAgent ? undefined : app.agent(prompt.agent);
  const agent = found?.is_gone ? undefined : found;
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
      {offered.length > 1 && (
        <div className={styles.ais} role="group" aria-label={t`Which AI`}>
          {offered.map((ai) => (
            <button
              key={ai.id}
              aria-pressed={ai === own}
              onClick={() => ai !== own && onChange({ ...prompt, ...choiceFor(t, ai, settings) })}
            >
              <AiOrb ai={ai.id} size={14} />
              {aiNames[ai.id]}
            </button>
          ))}
        </div>
      )}
      {offered.map((ai) => {
        const [name, without] = [aiNames[ai.id], leavesOut(ai.id)?.short];
        // Of all of them, to know it before choosing.
        return without && <p key={ai.id} className={styles.note}>{`${name}: ${without}`}</p>;
      })}
      <div
        role="menu"
        aria-label={t`Model`}
        onKeyDown={(e) => moveFocus(e, '[role=menuitemradio]')}
      >
        {models.map((m) => {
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
