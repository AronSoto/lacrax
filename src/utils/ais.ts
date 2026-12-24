import type { Account, AppState, ClaudeInfo, Limit, Model } from '@lacrax/lib/api';
import type { T } from '@lacrax/lib/i18n';

// Until Claude Code tells its own.
const KNOWN: Model[] = ['Opus', 'Sonnet', 'Haiku'].map((name) => ({
  id: name.toLowerCase(),
  name,
  note: '',
  efforts: ['low', 'medium', 'high'],
}));

const notes = (t: T): Record<string, string> => ({
  opus: t`For long or difficult work`,
  sonnet: t`A balance between quality and usage`,
  haiku: t`The fastest, for simple tasks`,
  fable: t`For the hardest and longest work`,
});

// The models to choose from, each with what it is good for.
export const modelsOf = (t: T, account: Account | null): Model[] =>
  (account?.models.length ? account.models : KNOWN).map((m) => ({
    ...m,
    note: notes(t)[m.id] ?? m.note,
  }));

const effortNames = (t: T): Record<string, string> => ({
  low: t`Low effort`,
  medium: t`Medium effort`,
  high: t`High effort`,
  xhigh: t`Very high effort`,
  max: t`Maximum effort`,
});

// Only the ones this model takes; the first leaves it to Claude.
export function effortsOf(t: T, account: Account | null, model: string) {
  const taken = modelsOf(t, account).find((m) => m.id === model)?.efforts ?? [];
  const names = effortNames(t);
  return [
    ['', t`Normal effort`] as const,
    ...taken.filter((e) => names[e]).map((e) => [e, names[e]!] as const),
  ];
}

// Another model may not take the effort of the one before.
export const effortFor = (t: T, account: Account | null, model: string, effort: string) =>
  effortsOf(t, account, model).some(([id]) => id === effort) ? effort : '';

export function limitName(t: T, { kind, scope }: Limit) {
  if (scope) return t`Week, only ${scope}`;
  if (kind === 'session') return t`5 hours`;
  return kind === 'weekly_all' ? t`Week` : t`Another limit`;
}

// From 0 to 1. The figure is of the last answer: once its window has renewed, it is whole again.
export const leftOf = ({ used, resets_at }: Limit, now: number) =>
  resets_at > 0 && resets_at < now ? 1 : Math.max(0, 1 - used / 100);

// The one that will stop the work first.
export const tightest = (limits: Limit[], now: number): Limit | undefined =>
  [...limits].sort((a, b) => leftOf(a, now) - leftOf(b, now))[0];

export type AiState = 'working' | 'rest' | 'spent' | 'off';

// What its sphere shows. An agent at work says more than a limit, which is of the last answer.
export function aiState(
  app: Pick<AppState, 'account' | 'limits' | 'tasks'> & { claude: ClaudeInfo | null },
  now: number,
): AiState {
  if (app.claude?.error || app.account?.signed_in === false) return 'off';
  if (app.tasks.some((task) => task.status === 'running')) return 'working';
  const limit = tightest(app.limits, now);
  return limit && leftOf(limit, now) <= 0 ? 'spent' : 'rest';
}
