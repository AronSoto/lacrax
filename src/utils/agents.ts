import type { Agent, AppState, Piece, PieceKind, Prompt, Task } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { type AiInfo, aiNames, canWork } from './ais';

// How the settings call what was explained once, and the invitation that was put away.
export const EXPLAINED = 'agents';
export const INVITATION = 'agents-invitation';

// Until the AI that builds it gives it one.
export const agentName = (t: T, agent?: Agent) => agent?.name || t`New agent`;

// Who does a task, by its name: an agent or, without one, its AI.
export const whoDoes = (
  { agent }: { agent: (id: string) => Agent | undefined },
  task: Pick<Task, 'ai' | 'agent'>,
) => agent(task.agent)?.name || aiNames[task.ai];

// Those that can be asked for something, in the order they were created.
export const crewOf = (agents: Agent[]) => agents.filter((a) => !a.is_draft && !a.is_gone);

// Lacrax invites to build the first one. Only Claude can be one of them, so it has to be here.
export const invitesToAgents = (app: Pick<AppState, 'agents' | 'settings'> & { ais: AiInfo[] }) =>
  !app.agents.length &&
  !app.settings.seen.includes(INVITATION) &&
  app.ais.some((ai) => ai.id === 'claude' && canWork(ai));

// A new task for that agent, the way it works. What was written stays.
export const askedOf = <D extends { prompt: Prompt }>(draft: D, agent: Agent): D => {
  const { id, model, effort, permissions } = agent;
  return {
    ...draft,
    prompt: { ...draft.prompt, ai: 'claude', agent: id, model, effort, permissions },
  };
};

export const kindNames = (t: T): Record<PieceKind, string> => ({
  instructions: t`Instructions`,
  rule: t`Rules`,
  skill: t`Skills`,
  helper: t`Helpers`,
  hook: t`Hooks`,
  server: t`Connections`,
});

const moments = (t: T): Record<string, string> => ({
  SessionStart: t`When it starts`,
  UserPromptSubmit: t`When it gets a message of yours`,
  PreToolUse: t`Before an action`,
  PostToolUse: t`After an action`,
  PostToolUseFailure: t`After an action that fails`,
  SubagentStop: t`When one of its helpers ends`,
  PreCompact: t`Before it sums up a long conversation`,
  Stop: t`Before it says that it finished`,
  SessionEnd: t`When it ends`,
});

// When a hook runs. A project can have some that Lacrax does not know: those, by their name.
export function whenRuns(t: T, { when, tools }: Pick<Piece, 'when' | 'tools'>) {
  const moment = moments(t)[when] ?? when;
  return tools ? `${moment} (${tools.replaceAll('|', ', ')})` : moment;
}

// What a proposal changes, with a line around it to know where. The rest is only named.
export function nearChanges(lines: string) {
  const all = lines.split('\n');
  const isChange = (line?: string) => line?.startsWith('+') || line?.startsWith('-');
  const isNear = (i: number) => [i - 1, i, i + 1].some((k) => isChange(all[k]));
  return all.flatMap((line, i) => {
    if (isNear(i)) return [line];
    return i > 0 && isNear(i - 1) ? ['…'] : [];
  });
}

const LONGEST = { instructions: 200, skill: 500 };
const linesOf = (text: string) => text.split('\n').length;

// How it follows the guide of Anthropic for the plugins of Claude Code.
export function guideOf(t: T, pieces: Piece[]) {
  const of = (kind: PieceKind) => pieces.filter((p) => p.kind === kind);
  const [skills, hooks] = [of('skill'), of('hook')];
  const lines = linesOf(of('instructions')[0]?.text ?? '');
  const isShort = lines <= LONGEST.instructions;
  const long = skills.filter((s) => linesOf(s.text) > LONGEST.skill).length;
  return [
    {
      isGood: isShort,
      text: isShort
        ? t`Short instructions: {${lines} | one: # line | other: # lines}, and 200 is the most it should have`
        : t`Its instructions are long: ${lines} lines, and 200 is the most it should have`,
    },
    {
      isGood: !long,
      text: long
        ? t`{${long} | one: # skill is | other: # skills are} too long: more than 500 lines`
        : skills.length
          ? t`{${skills.length} | one: # skill, that says | other: # skills, and each one says} when to use it`
          : t`No skills: all it knows is in its instructions`,
    },
    {
      isGood: true,
      text: hooks.length
        ? t`{${hooks.length} | one: # hook, approved | other: # hooks, approved} by you`
        : t`No hooks: nothing runs on its own`,
    },
  ];
}
