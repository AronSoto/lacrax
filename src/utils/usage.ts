import type { Ai, Limit, Task } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';
import { type AiInfo, aiNames, canWork } from './ais';
import { formatMoment } from './format';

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
