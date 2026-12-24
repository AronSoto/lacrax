import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import type { Limit } from '@lacrax/lib/api';
import { account, state, task } from '@lacrax/test/backend';
import { aiState, effortFor, effortsOf, leftOf, limitName, modelsOf, tightest } from './ais';

const { t } = verbaly;
const limit = (kind: string, used: number, resets_at = 0, scope = ''): Limit => ({
  kind,
  used,
  resets_at,
  scope,
});

test('the models are those of the account, and the known ones until it answers', () => {
  expect(modelsOf(t, account()).map((m) => m.name)).toEqual(['Opus 5.5', 'Haiku 4.5', 'Nova 1']);
  expect(modelsOf(t, null).map((m) => m.name)).toEqual(['Opus', 'Sonnet', 'Haiku']);
  // Ours in the language of the person; of a new one, what Claude Code says.
  expect(modelsOf(t, account())[0]!.note).toBe('For long or difficult work');
  expect(modelsOf(t, account())[2]!.note).toBe('A new one');
});

test('a model offers only the efforts it takes', () => {
  const ids = (model: string) => effortsOf(t, account(), model).map(([id]) => id);
  expect(ids('opus')).toEqual(['', 'low', 'high', 'max']);
  expect(ids('haiku')).toEqual(['']);
  expect(effortFor(t, account(), 'opus', 'max')).toBe('max');
  expect(effortFor(t, account(), 'haiku', 'max')).toBe('');
});

test('what is left counts from the last answer, and a renewed window is whole', () => {
  expect(leftOf(limit('session', 62), 1000)).toBeCloseTo(0.38);
  expect(leftOf(limit('session', 62, 500), 1000)).toBe(1);
  expect(leftOf(limit('session', 104, 5000), 1000)).toBe(0);
  const limits = [limit('session', 90, 500), limit('weekly_all', 40, 5000)];
  expect(tightest(limits, 1000)!.kind).toBe('weekly_all');
  expect(tightest([], 1000)).toBeUndefined();
});

test('a window that Claude adds is still told, without its inner name', () => {
  expect(limitName(t, limit('session', 1))).toBe('5 hours');
  expect(limitName(t, limit('weekly_scoped', 1, 0, 'Opus'))).toBe('Week, only Opus');
  expect(limitName(t, limit('monthly_new', 1))).toBe('Another limit');
});

test('the sphere says the same as the words next to it', () => {
  const claude = { path: 'C:/bin/claude.exe', version: '2.1.288', error: null };
  const app = (change = {}) => ({ ...state(), account: account(), claude, ...change });
  const spent = [limit('session', 100, 5000), limit('weekly_all', 40, 9000)];
  expect(aiState(app(), 1000)).toBe('rest');
  expect(aiState(app({ tasks: [task('running')] }), 1000)).toBe('working');
  // One that waits for the person or for its turn is not working.
  expect(aiState(app({ tasks: [task('permission'), task('queued')] }), 1000)).toBe('rest');
  expect(aiState(app({ limits: spent }), 1000)).toBe('spent');
  expect(aiState(app({ limits: spent }), 6000)).toBe('rest');
  expect(aiState(app({ limits: spent, tasks: [task('running')] }), 1000)).toBe('working');
  expect(aiState(app({ account: account({ signed_in: false }) }), 1000)).toBe('off');
  const error = { reason: 'claude_missing', detail: '' };
  expect(aiState(app({ claude: { ...claude, error } }), 1000)).toBe('off');
  // Not known yet: nothing says it is missing.
  expect(aiState(app({ account: null, claude: null }), 1000)).toBe('rest');
});
