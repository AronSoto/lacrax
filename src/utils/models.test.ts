import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import { account, aiInfo, codex, missing } from '@lacrax/test/backend';
import type { AiInfo } from './ais';
import { effortFor, effortOf, effortsOf, firstChoice, modelsOf } from './models';

const { t } = verbaly;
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
