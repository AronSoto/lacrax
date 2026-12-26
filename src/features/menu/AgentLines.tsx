import { useT } from '@verbaly/react';
import { CopyPlus, MessageCircle, SlidersHorizontal, Square, Trash2 } from 'lucide-react';
import { type OpenMenu, useApp } from '@lacrax/state/context';
import { type Agent, api } from '@lacrax/lib/api';
import { Lines } from './Lines';
import { useActions } from './useActions';

export function AgentLines({
  agent,
  menu,
  close,
  onDelete,
}: {
  agent: Agent;
  menu: OpenMenu;
  close: () => void;
  onDelete: () => void;
}) {
  const app = useApp();
  const t = useT();
  const { rename, pin } = useActions(menu);
  const { id } = agent;
  const duplicate = async () => {
    const copy = await api.duplicateAgent(id);
    await app.reload();
    app.openPlace('agent', copy, true);
  };
  // Until it is created, there is nothing in it to use or to copy.
  if (agent.is_draft)
    return (
      <Lines
        close={close}
        groups={[
          [
            !!agent.builder && {
              icon: Square,
              text: t`Stop`,
              run: () => app.run(() => api.stopAgent(id)),
            },
          ],
          [{ icon: Trash2, text: t`Discard the agent…`, run: onDelete, loses: true }],
        ]}
      />
    );
  return (
    <Lines
      close={close}
      groups={[
        [
          {
            icon: MessageCircle,
            text: t`Ask it for something`,
            run: () => app.openPlace('agent', id),
          },
          {
            icon: SlidersHorizontal,
            text: t`Configure`,
            run: () => app.openPlace('agent', id, true),
          },
        ],
        [
          rename(t`Change its name`),
          {
            icon: CopyPlus,
            text: t`Duplicate`,
            run: () => app.run(duplicate, t`Duplicated. Change what you need in this one.`),
          },
          pin(agent.is_pinned),
        ],
        [{ icon: Trash2, text: t`Delete the agent…`, run: onDelete, loses: true }],
      ]}
    />
  );
}
