import { useT } from '@verbaly/react';
import { useApp } from '@lacrax/state/context';
import { useNewTask, useSaved } from '@lacrax/state/useNewTask';
import { agentName, hereOf } from '@lacrax/utils/agents';
import { statusLabels, titleOf } from '@lacrax/utils/tasks';

export interface Entry {
  name: string;
  // What it is, or the keys that do the same.
  kind: string;
  run: () => void;
}

// All that can be done or opened from anywhere: first what is done, and then what there is.
export function useEntries(): Entry[] {
  const app = useApp();
  const t = useT();
  const startTask = useNewTask();
  const again = useSaved();
  const isLight = app.theme === 'light';
  const statuses = statusLabels(t);
  return [
    { name: t`New chat`, kind: 'Ctrl N', run: app.goHome },
    { name: t`Settings`, kind: 'Ctrl ,', run: () => app.openDialog('settings') },
    { name: t`Create an agent`, kind: t`Action`, run: () => app.showView('new-agent') },
    { name: t`Add project`, kind: t`Action`, run: () => void app.addProject() },
    {
      name: app.folded ? t`Show the sidebar` : t`Fold the sidebar`,
      kind: 'Ctrl B',
      run: app.toggleSidebar,
    },
    {
      name: isLight ? t`Switch to the dark theme` : t`Switch to the light theme`,
      kind: t`Action`,
      run: () => app.updateSettings({ theme: isLight ? 'dark' : 'light' }),
    },
    { name: t`Go to your chats`, kind: t`View`, run: () => app.showView('chats') },
    { name: t`Go to your AIs`, kind: t`View`, run: () => app.showView('ais') },
    ...app.projects.map((p) => ({
      name: p.name,
      kind: t`Project`,
      run: () => app.openPlace('project', p.id),
    })),
    ...hereOf(app.agents).map((agent) => ({
      name: agentName(t, agent),
      kind: agent.job || t`Agent`,
      run: () => app.openPlace('agent', agent.id),
    })),
    ...app.saved.map((s) => ({
      name: s.name,
      kind: t`Saved task`,
      run: () => startTask((draft) => again(draft, s)),
    })),
    ...app.tasks.map((x) => ({
      name: titleOf(t, x),
      kind: statuses[x.status],
      run: () => app.openTask(x.id),
    })),
  ];
}
