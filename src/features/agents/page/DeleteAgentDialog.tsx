import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { ConfirmDialog } from '@lacrax/components/page/ConfirmDialog';
import { type Agent, api } from '@lacrax/lib/api';
import { agentName } from '@lacrax/utils/agents';

// What goes away with an agent, and what does not.
export function DeleteAgentDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const app = useApp();
  const t = useT();
  const name = agentName(t, agent);
  const title = agent.is_draft ? t`Discard ${name}` : t`Delete ${name}`;
  const told = agent.is_draft ? t`Discarded. Nothing was created.` : t`${name} was deleted.`;
  const remove = () => {
    onClose();
    void app.run(() => api.deleteAgent(agent.id), told);
  };
  return (
    <ConfirmDialog
      name={title}
      lose={agent.is_draft ? t`Discard` : t`Delete`}
      onLose={remove}
      onClose={onClose}
    >
      <p>
        {agent.is_draft
          ? t`What was built so far goes away, and there is no way back.`
          : t`Its instructions, its skills and its hooks are deleted from this PC, and there is no way back. The tasks it did stay in their projects, and one that it has open goes on.`}
      </p>
    </ConfirmDialog>
  );
}
