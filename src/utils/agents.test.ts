import { verbaly } from 'verbaly/app';
import { expect, test } from 'vitest';
import { agent, emptyPrompt } from '@lacrax/test/backend';
import { agentName, askedOf, whoDoes } from './agents';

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
