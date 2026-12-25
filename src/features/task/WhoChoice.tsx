import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { Option } from '@lacrax/components/ui/Option';
import { useLeft } from '@lacrax/hooks/useLeft';
import { useNow } from '@lacrax/hooks/useNow';
import type { Prompt } from '@lacrax/lib/api';
import { askedOf, crewOf } from '@lacrax/utils/agents';
import { type AiInfo, aiNames, canWork, choiceFor, tightest } from '@lacrax/utils/ais';
import styles from './WhoChoice.module.css';

// Who does a new task: an AI as it comes, or an agent. With only one there is nothing to choose.
export function WhoChoice({ prompt, onChange }: { prompt: Prompt; onChange: (p: Prompt) => void }) {
  const app = useApp();
  const t = useT();
  const ready = app.ais.filter(canWork);
  // They are plugins of Claude Code: without it, nobody can be one of them.
  const crew = ready.some((ai) => ai.id === 'claude') ? crewOf(app.agents) : [];
  if (ready.length + crew.length < 2) return null;
  const chosen = app.agent(prompt.agent);
  return (
    <div className={styles.choice} role="group" aria-label={t`Who does it`}>
      <Group name={crew.length ? t`An AI, as it comes` : t`Who does it`}>
        {ready.map((ai) => (
          <One
            key={ai.id}
            ai={ai}
            chosen={!prompt.agent && ai.id === prompt.ai}
            onChoose={() => {
              if (!prompt.agent && ai.id === prompt.ai) return;
              // Those of an agent are its own. Between two AIs, what was chosen stays.
              const { permissions } = prompt.agent ? app.settings : prompt;
              onChange({ ...prompt, permissions, ...choiceFor(t, ai, app.settings), agent: '' });
            }}
          />
        ))}
      </Group>
      {crew.length > 0 && (
        <Group name={t`Or an agent of yours`}>
          {crew.map((agent) => (
            <Option
              key={agent.id}
              className={styles.one}
              aria-pressed={agent.id === prompt.agent}
              onClick={() => onChange(askedOf({ prompt }, agent).prompt)}
            >
              <Face ai="claude" seed={agent.face} />
              <span>
                <b className="truncate">{agent.name}</b>
                <small className="muted truncate">{agent.job}</small>
              </span>
            </Option>
          ))}
        </Group>
      )}
      {chosen && (
        <p className="muted">
          {t`${chosen.name} brings its instructions, its skills and its hooks, and reads what the project already has.`}
        </p>
      )}
    </div>
  );
}

const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <span className={styles.name} aria-hidden>
      {name}
    </span>
    <div className={styles.all}>{children}</div>
  </>
);

function One({ ai, chosen, onChoose }: { ai: AiInfo; chosen: boolean; onChoose: () => void }) {
  const { words, tone } = useLeft(tightest(ai.limits, useNow(60000)));
  return (
    <Option className={styles.one} aria-pressed={chosen} onClick={onChoose}>
      <Face ai={ai.id} />
      <span>
        <b>{aiNames[ai.id]}</b>
        <small className={tone}>{words}</small>
      </span>
    </Option>
  );
}
