import { useT } from '@verbaly/react';
import type { ReactNode } from 'react';
import { useApp } from '@lacrax/app/context';
import { Face } from '@lacrax/components/Face';
import { Option } from '@lacrax/components/ui/Option';
import { useLeftOut } from '@lacrax/hooks/useLeftOut';
import { useUsage } from '@lacrax/hooks/useUsage';
import type { Prompt } from '@lacrax/lib/api';
import { askedOf, crewOf, invitesToAgents } from '@lacrax/utils/agents';
import { type AiInfo, aiNames, canWork, choiceFor } from '@lacrax/utils/ais';
import { classes } from '@lacrax/utils/classes';
import styles from './WhoChoice.module.css';

// Who does a new task: an AI as it comes, or an agent. With only one there is nothing to choose.
export function WhoChoice({
  prompt,
  onChange,
  onInvite,
}: {
  prompt: Prompt;
  onChange: (p: Prompt) => void;
  // To build an agent, while there is none to choose.
  onInvite: () => void;
}) {
  const app = useApp();
  const t = useT();
  const ready = app.ais.filter(canWork);
  const crew = ready.length ? crewOf(app.agents) : [];
  const leavesOut = useLeftOut(prompt.agent)(prompt.ai);
  const invites = invitesToAgents(app);
  if (ready.length + crew.length < 2 && !invites) return null;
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
        {invites && (
          <Option className={classes(styles.one, styles.invite)} onClick={onInvite}>
            <span className={styles.frame} aria-hidden>
              <svg width={18} height={18} viewBox="8 8 104 104" fill="none">
                <path d="M70 22H22V98H98V50" stroke="currentColor" strokeWidth={16} />
              </svg>
            </span>
            <span>
              <b>{t`Create an agent`}</b>
              <small className="muted">{t`Your way`}</small>
            </span>
          </Option>
        )}
      </Group>
      {crew.length > 0 && (
        <Group name={t`Or an agent of yours`}>
          {crew.map((agent) => (
            <Option
              key={agent.id}
              className={styles.one}
              aria-pressed={agent.id === prompt.agent}
              onClick={() => onChange(askedOf(t, app.ais, { prompt }, agent).prompt)}
            >
              <Face ai={agent.ai} seed={agent.face} />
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
          {leavesOut
            ? t`${chosen.name} brings its instructions, its skills and its connections, and reads what the project already has.`
            : t`${chosen.name} brings its instructions, its skills and its hooks, and reads what the project already has.`}{' '}
          {leavesOut?.whole}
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
  const { words, tone } = useUsage(ai);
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
