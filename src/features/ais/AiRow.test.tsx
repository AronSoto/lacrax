import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '@lacrax/app/context';
import type { Task } from '@lacrax/lib/api';
import { showOrb } from '@lacrax/lib/orbs';
import { account, aiInfo, task } from '@lacrax/test/backend';
import type { AiInfo } from '@lacrax/utils/ais';
import { AiRow } from './AiRow';

vi.mock('../../lib/orbs', () => ({ showOrb: vi.fn(() => () => {}) }));

const row = (change: Partial<AiInfo> = {}, tasks: Task[] = []) => (
  <AppContext value={{ tasks } as unknown as AppValue}>
    <AiRow ai={aiInfo(change)} />
  </AppContext>
);
const shown = () => vi.mocked(showOrb).mock.lastCall![0];

test('the bar fills with what is used, and warns when little is left', () => {
  const resets_at = Date.now() + 3600000;
  const at = (used: number) =>
    row({ limits: [{ kind: 'session', scope: '', used, resets_at, days: 0 }] });
  const { rerender } = render(at(79));
  const bar = () => screen.getByRole('meter', { name: 'How much of Claude is used' });
  expect(bar().getAttribute('aria-valuenow')).toBe('79');
  expect((bar().firstElementChild as HTMLElement).style.width).toBe('79%');
  const calm = bar().className;
  rerender(at(80));
  expect(screen.getByRole('button').textContent).toBe('Claude80% used');
  expect(bar().className).not.toBe(calm);
});

test('the sphere of each AI follows its agents and its limit', () => {
  const { rerender } = render(row());
  expect(shown()).toMatchObject({ ai: 'claude', state: 'rest' });
  rerender(row({}, [task('running')]));
  expect(shown().state).toBe('working');
  const resets_at = Date.now() + 3600000;
  const limit = { kind: 'session', scope: '', used: 100, resets_at, days: 0 };
  rerender(row({ limits: [limit] }));
  expect(shown().state).toBe('spent');
  expect(screen.getByRole('button').textContent).toContain('Back');
  // Nobody knows when it is back: it is not told as a date.
  rerender(row({ limits: [{ ...limit, resets_at: 0 }] }));
  expect(screen.getByRole('button').textContent).toContain('Limit reached');
  rerender(row({ account: account({ signed_in: false }) }));
  expect(shown().state).toBe('off');
  expect(screen.getByRole('button').textContent).toContain('Sign in');
  rerender(row({ id: 'codex', account: account({ plan: 'free' }) }));
  expect(shown().ai).toBe('codex');
  expect(screen.getByRole('button').textContent).toBe('CodexFree account');
});
