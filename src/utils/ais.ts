import type { Account, Ai, Limit, Model, ProgramInfo, Task } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { formatMoment } from './format';
import type { Problem } from './problems';

// Everything the window knows of one AI.
export interface AiInfo {
  id: Ai;
  // Its program on this PC. Nothing while it is looked for.
  program: ProgramInfo | null;
  // As it last said it: also of the last time Lacrax was open.
  account: Account | null;
  limits: Limit[];
  // Asking it for its account takes a few seconds.
  checking: boolean;
  // Bringing a newer version of its program takes longer.
  updating: boolean;
  // It has not brought one in a while, and it can.
  isOld: boolean;
  error: Problem | null;
  refresh: () => Promise<void>;
  // Looks for its program again.
  find: () => void;
  update: () => Promise<void>;
}

export const aiNames: Record<Ai, string> = { claude: 'Claude', codex: 'Codex' };
// The program that does the work, which is what is installed.
export const programNames: Record<Ai, string> = { claude: 'Claude Code', codex: 'Codex' };

// In days. They bring a version almost every day, and new models only come with one.
export const OLD = 14;

export const isHere = ({ program, account }: AiInfo) => (program ? !program.error : !!account);

// It can take a task right now.
export const canWork = (ai: AiInfo) => isHere(ai) && ai.account?.signed_in !== false;

// Until Claude Code tells its own. Codex chooses for itself when it is asked for none.
const KNOWN: Record<Ai, Model[]> = {
  claude: ['Opus', 'Sonnet', 'Haiku'].map((name) => ({
    id: name.toLowerCase(),
    name,
    note: '',
    efforts: ['low', 'medium', 'high'],
    default_effort: 'medium',
  })),
  codex: [],
};

const notes = (t: T): Record<string, string> => ({
  opus: t`For long or difficult work`,
  sonnet: t`A balance between quality and usage`,
  haiku: t`The fastest, for simple tasks`,
  fable: t`For the hardest and longest work`,
  'gpt-6-luna': t`Fast and affordable, for easier tasks`,
  'gpt-5.6-luna': t`The one before, for simpler tasks`,
});

// The models to choose from, each with what it is good for.
export const modelsOf = (t: T, { id, account }: AiInfo): Model[] =>
  (account?.models.length ? account.models : KNOWN[id]).map((m) => ({
    ...m,
    note: notes(t)[m.id] ?? m.note,
  }));

interface Effort {
  id: string;
  name: string;
  // What it is good for, or what it costs.
  note: string;
}

// How hard a model tries. Each AI calls it by the name of its own app, and so each of its steps.
export const effortWord = (t: T, ai: Ai) => ({ claude: t`Effort`, codex: t`Reasoning` })[ai];

const scales = (t: T): Record<Ai, Effort[]> => ({
  claude: [
    { id: 'low', name: t`Low`, note: t`For quick things.` },
    { id: 'medium', name: t`Medium`, note: t`For every day.` },
    { id: 'high', name: t`High`, note: t`When it matters to check it well.` },
    { id: 'xhigh', name: t`Extra`, note: t`It thinks more, and uses more of your plan.` },
    { id: 'max', name: t`Max`, note: t`For the most difficult. It uses much more of your plan.` },
  ],
  codex: [
    { id: 'minimal', name: t`Minimal`, note: t`It answers almost without reasoning.` },
    { id: 'low', name: t.id('effort.light')`Light`, note: t`It answers soon and reasons little.` },
    { id: 'medium', name: t`Medium`, note: t`For every day.` },
    { id: 'high', name: t`High`, note: t`It reasons more, for complex problems.` },
    { id: 'xhigh', name: t`Extra high`, note: t`It reasons more, and uses more of your plan.` },
    { id: 'max', name: t`Max`, note: t`All it can reason. It uses much more of your plan.` },
    {
      id: 'ultra',
      name: t`Ultra`,
      note: t`Several helpers at once. It uses your plan the fastest.`,
    },
  ],
});

const modelOf = (t: T, ai: AiInfo, model: string) => modelsOf(t, ai).find((m) => m.id === model);

// Only the ones this model takes.
export function effortsOf(t: T, ai: AiInfo, model: string) {
  const taken = modelOf(t, ai, model)?.efforts ?? [];
  return scales(t)[ai.id].filter((x) => taken.includes(x.id));
}

// The one it will work with: what was chosen or, without that, the one its app starts with.
export function effortOf(t: T, ai: AiInfo, model: string, effort: string): Effort | undefined {
  const all = effortsOf(t, ai, model);
  const start = modelOf(t, ai, model)?.default_effort;
  return all.find((x) => x.id === effort) ?? all.find((x) => x.id === start) ?? all[0];
}

// In a word, for where the model is already said. One that takes none has nothing to say.
export function effortNameOf(t: T, ais: AiInfo[], by: Choice) {
  const ai = ais.find((x) => x.id === by.ai);
  return ai && effortOf(t, ai, by.model, by.effort)?.name;
}

// Another model may not take the effort of the one before.
export const effortFor = (t: T, ai: AiInfo, model: string, effort: string) =>
  effortsOf(t, ai, model).some(({ id }) => id === effort) ? effort : '';

export interface Choice {
  ai: Ai;
  model: string;
  effort: string;
}

// What a task would be done with by that AI: what the settings say, or the first of its models.
export function choiceFor(t: T, ai: AiInfo, settings: Choice): Choice {
  if (settings.ai === ai.id) return { ai: ai.id, model: settings.model, effort: settings.effort };
  return { ai: ai.id, model: modelsOf(t, ai)[0]?.id ?? '', effort: '' };
}

// The one of the settings, unless it cannot work and another one can.
export function firstChoice(t: T, ais: AiInfo[], settings: Choice): Choice {
  const chosen = ais.find((ai) => ai.id === settings.ai);
  const ready = chosen && canWork(chosen) ? chosen : (ais.find(canWork) ?? chosen);
  return ready ? choiceFor(t, ready, settings) : settings;
}

export function limitName(t: T, { kind, scope, days }: Limit) {
  if (scope && kind === 'session') return t`5 hours, only ${scope}`;
  if (scope) return t`Week, only ${scope}`;
  if (kind === 'session') return t`5 hours`;
  if (days) return t`{${days} | one: # day | other: # days}`;
  return kind === 'weekly_all' ? t`Week` : t`Another limit`;
}

// Why a task stopped: which AI, and which of its windows.
export function limitTitle(t: T, ai: Ai, limit?: Limit) {
  const name = aiNames[ai];
  const { kind, scope, days } = limit ?? { kind: '', scope: '', days: 0 };
  if (scope) return t`${name} reached its limit for ${scope}`;
  if (kind === 'session') return t`${name} reached its 5-hour limit`;
  if (kind === 'weekly_all') return t`${name} reached its weekly limit`;
  return days ? t`${name} reached its ${days}-day limit` : t`${name} reached its limit`;
}

// "free" is a word, and the rest are the names of what is sold: "plus" is Plus.
export const planName = (t: T, plan: string) =>
  plan === 'free' ? t`Free account` : `${plan.slice(0, 1).toUpperCase()}${plan.slice(1)}`;

// From 0 to 1. The figure is of the last answer: once its window has renewed, it starts again.
export const usedOf = ({ used, resets_at }: Limit, now: number) =>
  resets_at > 0 && resets_at < now ? 0 : Math.min(1, used / 100);

// The one that will stop the work first.
export const tightest = (limits: Limit[], now: number): Limit | undefined =>
  [...limits].sort((a, b) => usedOf(b, now) - usedOf(a, now))[0];

interface Usage {
  // From 0 to 1. Nothing when it is not known.
  used?: number;
  words: string;
  tone: string;
}

// What is used of a window of the plan, in a few words, or when it is back.
export function usageOf(t: T, limit: Limit | undefined, now: number): Usage {
  if (!limit) return { words: '', tone: 'muted' };
  const used = usedOf(limit, now);
  if (used < 1) return { used, words: t`{${used}:percent} used`, tone: 'muted' };
  const moment = formatMoment(limit.resets_at);
  return { used, words: limit.resets_at ? t`Back ${moment}` : t`Limit reached`, tone: 'amber' };
}

// Those the person has. With none, the first one says what is missing.
export function ownAis(ais: AiInfo[]) {
  const here = ais.filter(isHere);
  return here.length ? here : ais.slice(0, 1);
}

// Whether an AI can work and, if it can, how much of its plan is used.
export function standingOf(t: T, ai: AiInfo, now: number): Usage {
  if (ai.program?.error) return { words: t`Missing`, tone: 'red' };
  const usage = usageOf(t, tightest(ai.limits, now), now);
  if (ai.account && !ai.account.signed_in) return { ...usage, words: t`Sign in`, tone: 'amber' };
  if (usage.used === undefined)
    return { words: planName(t, ai.account?.plan ?? ''), tone: 'muted' };
  return usage;
}

export type AiState = 'working' | 'rest' | 'spent' | 'off';

// What its sphere shows. An agent at work says more than a limit, which is of the last answer.
export function aiState(ai: AiInfo, tasks: Task[], now: number): AiState {
  if (!canWork(ai) && (ai.program || ai.account)) return 'off';
  if (tasks.some((task) => task.ai === ai.id && task.status === 'running')) return 'working';
  const limit = tightest(ai.limits, now);
  return limit && usedOf(limit, now) >= 1 ? 'spent' : 'rest';
}
