import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '@lacrax/app/context';
import { showOrb } from '@lacrax/lib/orbs';
import { account, state, task } from '@lacrax/test/backend';
import { AiRow } from './AiRow';

vi.mock('../../lib/orbs', () => ({ showOrb: vi.fn(() => () => {}) }));

const row = (change: Partial<AppValue>) => (
  <AppContext value={{ ...state(), account: account(), claude: null, ...change } as AppValue}>
    <AiRow />
  </AppContext>
);
const shown = () => vi.mocked(showOrb).mock.lastCall![0].state;

test('the sphere of Claude follows its agents and its limit', () => {
  const { rerender } = render(row({}));
  expect(shown()).toBe('rest');
  rerender(row({ tasks: [task('running')] }));
  expect(shown()).toBe('working');
  const resets_at = Date.now() + 3600000;
  rerender(row({ limits: [{ kind: 'session', scope: '', used: 100, resets_at }] }));
  expect(shown()).toBe('spent');
  expect(screen.getByRole('button').textContent).toContain('Back');
  rerender(row({ account: account({ signed_in: false }) }));
  expect(shown()).toBe('off');
  expect(screen.getByRole('button').textContent).toContain('Sign in');
});
