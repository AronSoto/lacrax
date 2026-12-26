import { useT } from '@verbaly/react';
import { addToDraft } from '@lacrax/hooks/useDraft';
import type { Agent, Prompt, SavedTask } from '@lacrax/lib/api';
import { askedOf, crewOf } from '@lacrax/utils/agents';
import { choiceFor, firstChoice } from '@lacrax/utils/models';
import { emptyPrompt } from '@lacrax/utils/tasks';
import { useApp } from './context';

// With its project: what was written for one is not sent to another. Without one, it is a chat.
export interface NewTask {
  prompt: Prompt;
  project: string;
}
export const NEW_TASK = 'new task';

// What the box of the start holds before anybody writes in it.
export function useEmptyTask(): NewTask {
  const app = useApp();
  const t = useT();
  const choice = firstChoice(t, app.ais, app.settings);
  return { prompt: emptyPrompt({ ...app.settings, ...choice }), project: '' };
}

// What was written, for whoever can still do it: its agent or its project may be gone by now.
export function usePossible() {
  const app = useApp();
  const t = useT();
  return (kept: NewTask): NewTask => {
    const draft = app.project(kept.project) ? kept : { ...kept, project: '' };
    const { agent } = draft.prompt;
    if (!agent || crewOf(app.agents).some((a) => a.id === agent)) return draft;
    const { permissions } = app.settings;
    const choice = firstChoice(t, app.ais, app.settings);
    return { ...draft, prompt: { ...draft.prompt, ...choice, permissions, agent: '' } };
  };
}

// What a box begins with where the place, or who does it, is already known.
export function useOwnTask({ project = '', agent }: { project?: string; agent?: Agent }): NewTask {
  const app = useApp();
  const t = useT();
  const empty = { ...useEmptyTask(), project };
  return agent ? askedOf(t, app.ais, empty, agent) : empty;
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

// Goes to the start with something chosen already. What was written before stays.
export function useNewTask() {
  const app = useApp();
  const empty = useEmptyTask();
  return (change: (draft: NewTask) => NewTask) => {
    addToDraft(NEW_TASK, change(empty), change);
    app.goHome();
  };
}
