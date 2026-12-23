import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { AppContext, type AppValue } from '../../app/context';
import { backend, failure, settings } from '../../test/backend';
import { UpdateCard } from './UpdateCard';

function open(answers: Record<string, unknown>, check_updates = true) {
  const rust = backend(answers);
  const app = { settings: { ...settings, check_updates } } as AppValue;
  render(
    <AppContext value={app}>
      <UpdateCard />
    </AppContext>,
  );
  return rust;
}
const card = () => screen.queryByRole('region', { name: 'New version' });

test('with a new version it says which one, and installs it only when asked', async () => {
  const rust = open({ check_update: '0.2.0', install_update: () => new Promise(() => {}) });
  expect((await screen.findByRole('heading')).textContent).toBe('Lacrax 0.2.0');
  expect(rust.asked('install_update')).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Update' }));
  expect(rust.asked('install_update')).toHaveLength(1);
  expect(screen.queryByRole('button')).toBeNull();
  await rust.tell('update-progress', 42);
  expect(screen.getByRole('status').textContent).toBe('Downloading, 42%');
  await rust.tell('update-progress', 100);
  expect(screen.getByRole('status').textContent).toContain('Installing');
});

test('up to date or with no connection, it stays quiet', async () => {
  const current = open({ check_update: null });
  await waitFor(() => expect(current.asked('check_update')).toHaveLength(1));
  expect(card()).toBeNull();
  const offline = open({ check_update: failure('update_unknown', 'no network') });
  await waitFor(() => expect(offline.asked('check_update')).toHaveLength(1));
  expect(card()).toBeNull();
});

test('turned off, it does not even ask', () => {
  expect(open({ check_update: '0.2.0' }, false).asked('check_update')).toEqual([]);
  expect(card()).toBeNull();
});

test('a download without our signature is refused, and can be tried again', async () => {
  const rust = open({ check_update: '0.2.0', install_update: failure('update_unsigned', 'x') });
  await userEvent.click(await screen.findByRole('button', { name: 'Update' }));
  expect((await screen.findByRole('alert')).textContent).toContain('nothing was installed');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(rust.asked('install_update')).toHaveLength(2);
});
