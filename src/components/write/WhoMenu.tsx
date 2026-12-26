import { useT } from '@verbaly/react';
import { ChevronDown, Plus } from 'lucide-react';
import { useApp } from '@lacrax/state/context';
import { Button } from '@lacrax/components/ui/Button';
import { Choice } from '@lacrax/components/ui/Choice';
import { Option } from '@lacrax/components/ui/Option';
import { Popover } from '@lacrax/components/ui/Popover';
import { useLeftOut } from '@lacrax/hooks/useLeftOut';
import { useUsage } from '@lacrax/hooks/useUsage';
import type { Prompt } from '@lacrax/lib/api';
import { askedOf, crewOf } from '@lacrax/utils/agents';
import { type AiInfo, aiNames, canWork } from '@lacrax/utils/ais';
import { moveFocus } from '@lacrax/utils/focus';
import { choiceFor } from '@lacrax/utils/models';
import { Face } from '@lacrax/components/who/Face';
import styles from './WhoMenu.module.css';

// Who does it: an AI as it comes, or an agent of the person, with its model and what it can do.
export function WhoMenu({
  prompt,
  onChange,
}: {
  prompt: Prompt;
  onChange: (prompt: Prompt) => void;
}) {
  const app = useApp();
  const t = useT();
  const { ais, settings } = app;
  const agent = app.agent(prompt.agent);
  const own = ais.find((ai) => ai.id === prompt.ai) ?? ais[0]!;
  const leavesOut = useLeftOut(prompt.agent)(own.id);
  const offered = ais.filter((ai) => ai === own || canWork(ai));
  // An agent waits for the AI that does its tasks.
  const crew = ais.some(canWork) ? crewOf(app.agents) : [];
  const name = agent?.name ?? aiNames[own.id];
  return (
    <Popover
      name={t`Who does it`}
      role="menu"
      side="above"
      start="[aria-checked=true]"
      onKeyDown={(e) => moveFocus(e, '[role=menuitemradio], [role=menuitem]')}
      button={(opens) => (
        <Button variant="quiet" aria-label={t`Who does it: ${name}`} {...opens}>
          <Face ai={prompt.ai} seed={agent?.face} size={18} />
          <span className="truncate">{name}</span>
          <ChevronDown size={14} aria-hidden />
        </Button>
      )}
    >
      {(close) => {
        const choose = (next: Prompt) => {
          close();
          onChange(next);
        };
        return (
          <>
            {offered.map((ai) => (
              <AiLine
                key={ai.id}
                ai={ai}
                isChosen={!agent && ai === own}
                onChoose={() => {
                  // What an agent can do on its own is only for the agent.
                  const alone = agent && { agent: '', permissions: settings.permissions };
                  const isOther = ai !== own || !!agent;
                  choose(isOther ? { ...prompt, ...choiceFor(t, ai, settings), ...alone } : prompt);
                }}
              />
            ))}
            {crew.length > 0 && <hr className={styles.line} />}
            {crew.map((one) => (
              <Choice
                key={one.id}
                picture={<Face ai={one.ai} seed={one.face} size={24} />}
                name={one.name}
                note={one.job}
                isChosen={one.id === prompt.agent}
                onChoose={() => choose(askedOf(t, ais, { prompt }, one).prompt)}
              />
            ))}
            {agent && leavesOut && <p className={styles.note}>{leavesOut.whole}</p>}
            {ais.some(canWork) && (
              <Option
                role="menuitem"
                onClick={() => {
                  close();
                  app.showView('new-agent');
                }}
              >
                <Plus size={16} aria-hidden />
                {t`Create an agent`}
              </Option>
            )}
          </>
        );
      }}
    </Popover>
  );
}

function AiLine({
  ai,
  isChosen,
  onChoose,
}: {
  ai: AiInfo;
  isChosen: boolean;
  onChoose: () => void;
}) {
  const { words, tone } = useUsage(ai);
  return (
    <Choice
      picture={<Face ai={ai.id} size={24} />}
      name={aiNames[ai.id]}
      note={words && <span className={tone}>{words}</span>}
      isChosen={isChosen}
      onChoose={onChoose}
    />
  );
}
