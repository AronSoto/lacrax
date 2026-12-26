import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import { agent, emptyPrompt, piece } from '@lacrax/test/backend';
import {
  agentName,
  askedOf,
  guideOf,
  leftOut,
  nearChanges,
  sentencesOf,
  whenRuns,
  whoDoes,
} from './agents';

const { t } = verbaly;

test('a task says who does it, also when that agent is gone', () => {
  const mara = agent({ is_gone: true });
  const app = { agent: (id: string) => (id === 'mara' ? mara : undefined) };
  expect(whoDoes(app, { ai: 'claude', agent: 'mara' })).toBe('Mara');
  expect(whoDoes(app, { ai: 'codex', agent: '' })).toBe('Codex');
  expect(agentName(t, agent({ name: '' }))).toBe('New agent');
});

test('a task for an agent is done its way, with what was already written', () => {
  const mara = agent({ model: 'haiku', permissions: 'plan' });
  const { prompt } = askedOf(t, [], { prompt: { ...emptyPrompt, ai: 'codex', text: 'Hi' } }, mara);
  expect(prompt).toMatchObject({
    ai: 'claude',
    agent: 'mara',
    model: 'haiku',
    permissions: 'plan',
  });
  expect(prompt.text).toBe('Hi');
});

test('what an AI leaves out of an agent is only what is there and is on', () => {
  const [hook, helper] = [piece({ kind: 'hook' }), piece({ kind: 'helper' })];
  const said = (...pieces: Parameters<typeof leftOut>[2]) => leftOut(t, 'codex', pieces)?.whole;
  expect(leftOut(t, 'claude', [hook, helper])).toBeUndefined();
  expect(said(hook, helper)).toBe('With Codex, its hooks and its helpers do not run.');
  expect(said(piece(), hook)).toBe('With Codex, its hooks do not run.');
  expect(said({ ...hook, is_on: false }, helper)).toBe('With Codex, its helpers do not run.');
  expect(said(piece(), { ...hook, is_on: false })).toBeUndefined();
});

test('a hook says when it runs, and one that nobody knows says its name', () => {
  expect(whenRuns(t, { when: 'Stop', tools: '' })).toBe('Before it says that it finished');
  expect(whenRuns(t, { when: 'PreToolUse', tools: 'Bash|Edit' })).toBe(
    'Before an action (Bash, Edit)',
  );
  expect(whenRuns(t, { when: 'Brand', tools: '' })).toBe('Brand');
});

test('of a long file only what is near a change is shown', () => {
  const lines = ['  a', '  b', '  c', '+ d', '  e', '  f', '  g', '- h'].join('\n');
  expect(nearChanges(lines)).toEqual(['  c', '+ d', '  e', '…', '  g', '- h']);
  expect(nearChanges('+ a')).toEqual(['+ a']);
});

test('the guide says what is too long', () => {
  const good = (...pieces: Parameters<typeof guideOf>[1]) =>
    guideOf(t, pieces).map((x) => x.isGood);
  const skill = piece({ kind: 'skill', when: 'To write' });
  expect(good(piece(), skill)).toEqual([true, true, true]);
  expect(good(piece({ text: 'x\n'.repeat(300) }), skill)).toEqual([false, true, true]);
  expect(good(piece(), { ...skill, text: 'x\n'.repeat(600) })).toEqual([true, false, true]);
});

test('how it works is told line by line, and nothing is left out in silence', () => {
  const list =
    '# Clara\n\nAnswers customers.\n\n- Short\n  answers.\n* Never **guess**.\n\n1. Ask first.';
  expect(sentencesOf(list)).toEqual({
    lines: ['Answers customers.', 'Short answers.', 'Never **guess**.', 'Ask first.'],
    hasMore: false,
  });
  // An example is not a line of it, but it is there
  const words = '## How\nOne idea\nper text.\n\n```\n- not this\n```\nAnd it signs.';
  expect(sentencesOf(words)).toEqual({
    lines: ['One idea per text.', 'And it signs.'],
    hasMore: true,
  });
  expect(sentencesOf('')).toEqual({ lines: [], hasMore: false });
});
