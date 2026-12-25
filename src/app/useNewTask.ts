import { useT } from '@verbaly/react';
import { addToDraft } from '@lacrax/hooks/useDraft';
import type { Prompt } from '@lacrax/lib/api';
import { askedOf } from '@lacrax/utils/agents';
import { firstChoice } from '@lacrax/utils/ais';
import { emptyPrompt } from '@lacrax/utils/tasks';
import { useApp } from './context';

// With its project: what was written for one is not sent to another.
export interface NewTask {
  prompt: Prompt;
  project: string;
}
export const NEW_TASK = 'new task';

// What a new task is before anybody writes in it: for whoever is on the page.
export function useEmptyTask(): NewTask {
  const app = useApp();
  const t = useT();
  const task = {
    prompt: emptyPrompt({ ...app.settings, ...firstChoice(t, app.ais, app.settings) }),
    project:
      (app.view === 'project' && app.place) || app.selected?.project || app.projects[0]?.id || '',
  };
  const agent = app.view === 'agent' ? app.agent(app.place) : undefined;
  return agent && !agent.is_draft ? askedOf(task, agent) : task;
}

// Opens a new task with something chosen already. What was written before stays.
export function useNewTask() {
  const app = useApp();
  const empty = useEmptyTask();
  return (change: (draft: NewTask) => NewTask) => {
    addToDraft(NEW_TASK, change(empty), change);
    app.openDialog('new-task');
  };
}
