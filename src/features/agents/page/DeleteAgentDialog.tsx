import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/app/context';
import { Button } from '@lacrax/components/ui/Button';
import { Dialog } from '@lacrax/components/ui/Dialog';
import { type Agent, api } from '@lacrax/lib/api';
import { agentName } from '@lacrax/utils/agents';

// What goes away with an agent, and what does not.
export function DeleteAgentDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const name = agentName(t, agent);
  const title = agent.is_draft ? t`Discard ${name}` : t`Delete ${name}`;
  return (
    <Dialog
      name={title}
      width={460}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" onClick={onClose}>
            {t`Keep it`}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              const told = agent.is_draft
                ? t`Discarded. Nothing was created.`
                : t`${name} was deleted.`;
              void app.run(() => api.deleteAgent(agent.id), told);
            }}
          >
            {agent.is_draft ? t`Discard` : t`Delete`}
          </Button>
        </>
      }
    >
      <p>
        {agent.is_draft
          ? t`What was built so far goes away, and there is no way back.`
          : t`Its instructions, its skills and its hooks are deleted from this PC, and there is no way back. The tasks it did stay in their projects, and one that it has open goes on.`}
      </p>
    </Dialog>
  );
}
