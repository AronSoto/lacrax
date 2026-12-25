import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import type { Limit } from '@lacrax/lib/api';
import { account, aiInfo, codex, missing, task } from '@lacrax/test/backend';
import {
  type AiInfo,
  aiState,
  effortFor,
  effortOf,
  effortsOf,
  firstChoice,
  limitName,
  limitTitle,
  modelsOf,
  planName,
  tightest,
  usedOf,
} from './ais';

const { t } = verbaly;
const limit = (kind: string, used: number, resets_at = 0, scope = '', days = 0): Limit => ({
  kind,
  used,
  resets_at,
  scope,
  days,
});
const gone = missing('codex_missing') as AiInfo['program'];

test('the models are those of the account, and the known ones until it answers', () => {
  expect(modelsOf(t, aiInfo()).map((m) => m.name)).toEqual(['Opus 5.5', 'Haiku 4.5', 'Nova 1']);
  expect(modelsOf(t, aiInfo({ account: null })).map((m) => m.name)).toEqual([
    'Opus',
    'Sonnet',
    'Haiku',
  ]);
  // Ours in the language of the person; of a new one, what Claude Code says.
  expect(modelsOf(t, aiInfo())[0]!.note).toBe('For long or difficult work');
  expect(modelsOf(t, aiInfo())[2]!.note).toBe('A new one');
  // Codex chooses its own while it has not said which ones there are.
  expect(modelsOf(t, aiInfo({ id: 'codex', account: null }))).toEqual([]);
});

test('each AI has its own scale, with the names of its app', () => {
  const every = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
  const models = [{ id: 'm', name: 'M', note: '', efforts: every, default_effort: 'medium' }];
  const names = (id: 'claude' | 'codex') =>
    effortsOf(t, aiInfo({ id, account: account({ models }) }), 'm').map((x) => x.name);
  expect(names('claude')).toEqual(['Low', 'Medium', 'High', 'Extra', 'Max']);
  expect(names('codex')).toEqual([
    'Minimal',
    'Light',
    'Medium',
    'High',
    'Extra high',
    'Max',
    'Ultra',
  ]);
});

test('without a choice, the effort is the one its app starts with', () => {
  const of = (effort: string, model = 'opus') => effortOf(t, aiInfo(), model, effort)?.id;
  expect(of('')).toBe('high');
  expect(of('max')).toBe('max');
  expect(of('ultra')).toBe('high');
  expect(of('', 'haiku')).toBeUndefined();
});

test('a model offers only the efforts it takes', () => {
  const ids = (model: string) => effortsOf(t, aiInfo(), model).map((x) => x.id);
  expect(ids('opus')).toEqual(['low', 'high', 'max']);
  expect(ids('haiku')).toEqual([]);
  expect(effortFor(t, aiInfo(), 'opus', 'max')).toBe('max');
  expect(effortFor(t, aiInfo(), 'haiku', 'max')).toBe('');
});

test('what is used counts from the last answer, and a renewed window starts again', () => {
  expect(usedOf(limit('session', 62), 1000)).toBeCloseTo(0.62);
  expect(usedOf(limit('session', 62, 500), 1000)).toBe(0);
  expect(usedOf(limit('session', 104, 5000), 1000)).toBe(1);
  const limits = [limit('session', 90, 500), limit('weekly_all', 40, 5000)];
  expect(tightest(limits, 1000)!.kind).toBe('weekly_all');
  expect(tightest([], 1000)).toBeUndefined();
});

test('a window that Claude adds is still told, without its inner name', () => {
  expect(limitName(t, limit('session', 1))).toBe('5 hours');
  expect(limitName(t, limit('weekly_scoped', 1, 0, 'Opus'))).toBe('Week, only Opus');
  expect(limitName(t, limit('session', 1, 0, 'Spark'))).toBe('5 hours, only Spark');
  expect(limitName(t, limit('window', 1, 0, '', 30))).toBe('30 days');
  expect(limitName(t, limit('monthly_new', 1))).toBe('Another limit');
});

test('a limit that ran out is told by its window', () => {
  expect(limitTitle(t, 'claude', limit('weekly_all', 100))).toBe('Claude reached its weekly limit');
  const month = limit('window', 100, 0, '', 30);
  expect(limitTitle(t, 'codex', month)).toBe('Codex reached its 30-day limit');
  expect(limitTitle(t, 'claude', limit('x', 100, 0, 'Opus'))).toMatch(/limit for Opus$/);
  expect(limitTitle(t, 'codex', limit('', 0))).toBe('Codex reached its limit');
  expect(limitTitle(t, 'codex')).toBe('Codex reached its limit');
});

test('a plan is called by its name', () => {
  expect([planName(t, 'free'), planName(t, 'Max'), planName(t, 'plus'), planName(t, '')]).toEqual([
    'Free account',
    'Max',
    'Plus',
    '',
  ]);
});

test('a new task goes to the AI of the settings, or to one that can do it', () => {
  const settings = { ai: 'claude' as const, model: 'haiku', effort: '' };
  const own = aiInfo({ id: 'codex', account: codex().account });
  expect(firstChoice(t, [aiInfo(), own], settings)).toEqual(settings);
  const out = aiInfo({ account: account({ signed_in: false }) });
  const other = { ai: 'codex', model: 'gpt-6-luna', effort: '' };
  expect(firstChoice(t, [out, own], settings)).toEqual(other);
  // With none, it is as it was chosen: starting says what is missing.
  expect(firstChoice(t, [out, aiInfo({ id: 'codex', program: gone })], settings)).toEqual(settings);
});

test('the sphere says the same as the words next to it', () => {
  const state = (change: Partial<AiInfo>, tasks = [task('review')]) =>
    aiState(aiInfo(change), tasks, 1000);
  const spent = [limit('session', 100, 5000), limit('weekly_all', 40, 9000)];
  expect(state({})).toBe('rest');
  expect(state({}, [task('running')])).toBe('working');
  // One that waits for the person or for its turn is not working, nor is that of another AI.
  expect(state({}, [task('permission'), task('queued')])).toBe('rest');
  expect(state({}, [task('running', { ai: 'codex' })])).toBe('rest');
  expect(state({ limits: spent })).toBe('spent');
  expect(aiState(aiInfo({ limits: spent }), [], 6000)).toBe('rest');
  expect(state({ limits: spent }, [task('running')])).toBe('working');
  expect(state({ account: account({ signed_in: false }) })).toBe('off');
  expect(state({ program: gone })).toBe('off');
  // Not known yet: nothing says it is missing.
  expect(state({ account: null, program: null })).toBe('rest');
});
