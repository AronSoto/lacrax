import { useT } from '@verbaly/react';
import { type ReactNode, useState } from 'react';
import { useApp } from '@lacrax/app/context';
import { ModelMenu } from '@lacrax/components/ModelMenu';
import { PermissionMenu } from '@lacrax/components/PermissionMenu';
import { Button } from '@lacrax/components/ui/Button';
import { type Agent, api, type Prompt } from '@lacrax/lib/api';
import { agentName, worksWith } from '@lacrax/utils/agents';
import { emptyPrompt, permissionModes } from '@lacrax/utils/tasks';
import styles from './AgentOptions.module.css';

// What it does its tasks with. It is for all of them, so nothing changes until it is saved.
export function AgentOptions({ agent, children }: { agent: Agent; children?: ReactNode }) {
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
  const save = () =>
    void app
      .run(
        () => api.setAgentOptions(id, chosen.ai, chosen.model, chosen.effort, chosen.permissions),
        t`Saved. ${name} works like this from its next task.`,
      )
      .then(async (isSaved) => {
        if (!isSaved) return;
        await app.reload();
        setNext(undefined);
      });
  return (
    <>
      <div className={styles.options}>
        <ModelMenu forAgent side="below" prompt={chosen} onChange={setNext} />
        <PermissionMenu forAgent side="below" prompt={chosen} onChange={setNext} />
        {children}
      </div>
      {(isOther || canOther) && (
        <div className={styles.save} role="status">
          <p className="grow">
            {t`From ${before} to ${after}. The tasks that already started stay the same.`}
          </p>
          <Button variant="quiet" onClick={() => setNext(undefined)}>
            {t`Discard`}
          </Button>
          <Button variant="primary" onClick={save}>
            {t`Save in ${name}`}
          </Button>
        </div>
      )}
    </>
  );
}
