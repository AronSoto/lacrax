import { useT } from '@verbaly/react';
import { addToDraft } from '@lacrax/hooks/useDraft';
import type { Prompt, SavedTask } from '@lacrax/lib/api';
import { askedOf, crewOf } from '@lacrax/utils/agents';
import { choiceFor, firstChoice } from '@lacrax/utils/ais';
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
  return agent && !agent.is_draft ? askedOf(t, app.ais, task, agent) : task;
}

// What was written, for whoever can still do it: its agent may have been deleted meanwhile.
export function usePossible() {
  const app = useApp();
  const t = useT();
  return (draft: NewTask): NewTask => {
    const { agent } = draft.prompt;
    if (!agent || crewOf(app.agents).some((a) => a.id === agent)) return draft;
    const { permissions } = app.settings;
    const choice = firstChoice(t, app.ais, app.settings);
    return { ...draft, prompt: { ...draft.prompt, ...choice, permissions, agent: '' } };
  };
}

// A task that was kept, for who it was kept for. Nothing stays of who was chosen before.
export function useSaved() {
  const app = useApp();
  const t = useT();
  const possible = usePossible();
  return (draft: NewTask, saved: SavedTask): NewTask => {
    const next = { prompt: { ...draft.prompt, text: saved.instruction }, project: saved.project };
    const agent = app.agent(saved.agent);
    if (agent && !agent.is_gone) return possible(askedOf(t, app.ais, next, agent));
    const { permissions } = app.settings;
    const ai = app.ais.find((x) => x.id === saved.ai) ?? app.ais[0]!;
    const choice = choiceFor(t, ai, app.settings);
    return { ...next, prompt: { ...next.prompt, ...choice, permissions, agent: '' } };
  };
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
