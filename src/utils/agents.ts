import type { Agent, AppState, Project, Prompt, Task } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { type AiInfo, aiNames, canWork } from './ais';
import { firstChoice } from './models';

// How the settings call what was explained once, and the invitation that was put away.
export const EXPLAINED = 'agents';
export const INVITATION = 'agents-invitation';

// A window with room for how an agent is next to its conversation.
export const ROOMY = '(min-width: 1280px)';

// Until the AI that builds it gives it one.
export const agentName = (t: T, agent?: Agent) => agent?.name || t`New agent`;

// Who does a task, by its name: an agent or, without one, its AI.
export const whoDoes = (
  { agent }: { agent: (id: string) => Agent | undefined },
  task: Pick<Task, 'ai' | 'agent'>,
) => agent(task.agent)?.name || aiNames[task.ai];

// Without those that were deleted, that are known only for what they did.
export const hereOf = (agents: Agent[]) => agents.filter((a) => !a.is_gone);

// Those that can be asked for something, in the order they were created.
export const crewOf = (agents: Agent[]) => hereOf(agents).filter((a) => !a.is_draft);

// The agent that something is asked of, if it is still here.
export function agentOf(
  { agent }: { agent: (id: string) => Agent | undefined },
  asked: Pick<Prompt, 'agent'>,
) {
  const found = agent(asked.agent);
  return found?.is_gone ? undefined : found;
}

// Lacrax invites to build the first one, if there is an AI that can be it.
export const invitesToAgents = (app: Pick<AppState, 'agents' | 'settings'> & { ais: AiInfo[] }) =>
  !app.agents.length && !app.settings.seen.includes(INVITATION) && app.ais.some(canWork);

// A new task for that agent, the way it works or with the AI there is. What was written stays.
export const askedOf = <D extends { prompt: Prompt }>(
  t: T,
  ais: AiInfo[],
  draft: D,
  agent: Agent,
): D => {
  const { id, permissions } = agent;
  const choice = firstChoice(t, ais, agent);
  return { ...draft, prompt: { ...draft.prompt, ...choice, agent: id, permissions } };
};

// Where its last task was, if that project is still here: the next one is often there too.
export function lastPlaceOf(tasks: Task[], projects: Project[]) {
  const last = tasks.reduce<Task | undefined>(
    (last, x) => (!last || x.created_at > last.created_at ? x : last),
    undefined,
  );
  return projects.some((p) => p.id === last?.project) ? last!.project : '';
}
