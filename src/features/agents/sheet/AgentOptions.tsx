import { useT } from '@verbaly/react';
import { Info } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@lacrax/state/context';
import { ModelMenu } from '@lacrax/components/write/ModelMenu';
import { PermissionMenu } from '@lacrax/components/write/PermissionMenu';
import { Button } from '@lacrax/components/ui/Button';
import { type Agent, api, type Piece, type Prompt } from '@lacrax/lib/api';
import { agentName } from '@lacrax/utils/agents';
import { aiNames } from '@lacrax/utils/ais';
import { worksWith } from '@lacrax/utils/models';
import { leftOut } from '@lacrax/utils/pieces';
import { emptyPrompt, permissionModes } from '@lacrax/utils/tasks';
import styles from './AgentOptions.module.css';

// With what an agent does its tasks, one line for each thing.
export function Works({ prompt, onChange }: { prompt: Prompt; onChange: (p: Prompt) => void }) {
  const t = useT();
  return (
    <div className={styles.works}>
      <div>
        <span className="grow">{t`Model`}</span>
        <ModelMenu forAgent side="end" prompt={prompt} onChange={onChange} />
      </div>
      <div>
        <span className="grow">{t`Permissions`}</span>
        <PermissionMenu forAgent side="end" prompt={prompt} onChange={onChange} />
      </div>
    </div>
  );
}

// It is for all its tasks: with some behind it already, nothing changes until it is saved.
export function AgentOptions({ agent, pieces }: { agent: Agent; pieces: Piece[] }) {
  const app = useApp();
  const t = useT();
  const { id } = agent;
  const now = { ...emptyPrompt(agent), agent: id };
  const [next, setNext] = useState<Prompt>();
  const chosen = next ?? now;
  const works = (x: Prompt | Agent) => worksWith(t, app.ais, x);
  const can = (x: Prompt | Agent) =>
    permissionModes(t).find(([mode]) => mode === x.permissions)?.[1] ?? '';
  const [isOther, canOther] = [works(chosen) !== works(agent), can(chosen) !== can(agent)];
  const told = (x: Prompt | Agent) =>
    [isOther && works(x), canOther && can(x)].filter(Boolean).join(', ');
  const [before, after] = [told(agent), told(chosen)];
  const name = agentName(t, agent);
  const whole = aiNames.claude;
  const leavesOut = leftOut(t, chosen.ai, pieces);
  const save = async (x: Prompt, notice = '') => {
    const { ai, model, effort, permissions } = x;
    const set = () => api.setAgentOptions(id, ai, model, effort, permissions);
    if (!(await app.run(set, notice))) return;
    await app.reload();
    setNext(undefined);
  };
  return (
    <>
      <Works
        prompt={chosen}
        onChange={(x) => {
          setNext(x);
          // Nobody has asked it for anything yet: there is nothing to compare it with.
          if (agent.is_draft) void save(x);
        }}
      />
      {!agent.is_draft && (isOther || canOther) && (
        <div className={styles.save} role="status">
          <p>{t`From ${before} to ${after}. The tasks that already started stay the same.`}</p>
          <Button
            variant="primary"
            onClick={() => void save(chosen, t`Saved. ${name} works like this from its next task.`)}
          >
            {t`Save in ${name}`}
          </Button>
          <Button variant="quiet" onClick={() => setNext(undefined)}>
            {t`Discard`}
          </Button>
        </div>
      )}
      {leavesOut && (
        <p className={styles.leftOut}>
          <Info size={15} aria-hidden />
          <span>{`${leavesOut.whole} ${t`Everything else, as with ${whole}.`}`}</span>
        </p>
      )}
    </>
  );
}
