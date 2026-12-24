import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '@lacrax/app/context';
import { backend, failure, settings, task } from '@lacrax/test/backend';
import { UpdateCard } from './UpdateCard';

function open(answers: Record<string, unknown>, check_updates = true) {
  const rust = backend(answers);
  const tasks = [task('running'), task('permission')];
  const app = { settings: { ...settings, check_updates }, tasks, selected: tasks[1] } as AppValue;
  render(
    <AppContext value={app}>
      <UpdateCard />
    </AppContext>,
  );
  return rust;
}
const card = () => screen.queryByRole('region', { name: 'New version' });

test('a new version comes on its own, and goes in only when asked', async () => {
  let arrived: () => void = () => {};
  const rust = open({
    check_update: '0.2.0',
    download_update: () => new Promise<void>((done) => (arrived = done)),
    install_update: () => new Promise(() => {}),
  });
  expect((await screen.findByRole('status')).textContent).toBe('Getting 0.2.0 ready');
  expect(card()).toBeNull();
  arrived();
  expect((await screen.findByRole('heading')).textContent).toBe('Lacrax 0.2.0 is ready');
  expect(rust.asked('install_update')).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Restart' }));
  const cover = screen.getByRole('status');
  expect(cover.textContent).toContain('Updating to 0.2.0');
  expect(cover.textContent).toContain('Your agent keeps working');
  await waitFor(() => expect(rust.asked('install_update')).toEqual([{ task: 'permission' }]), {
    timeout: 2000,
  });
});

test('up to date or with no connection, it stays quiet', async () => {
  const current = open({ check_update: null });
  await waitFor(() => expect(current.asked('check_update')).toHaveLength(1));
  expect(card()).toBeNull();
  const offline = open({ check_update: failure('update_unknown', 'no network') });
  await waitFor(() => expect(offline.asked('check_update')).toHaveLength(1));
  expect(card()).toBeNull();
  expect(offline.asked('download_update')).toEqual([]);
});

test('turned off, it does not even ask', () => {
  expect(open({ check_update: '0.2.0' }, false).asked('check_update')).toEqual([]);
  expect(card()).toBeNull();
});

test('a download without our signature is refused, and can be tried again', async () => {
  const rust = open({ check_update: '0.2.0', download_update: failure('update_unsigned', 'x') });
  expect((await screen.findByRole('alert')).textContent).toContain('nothing was installed');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(rust.asked('download_update')).toHaveLength(2));
  expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
});

test('an even newer version is not offered until it is here too', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const rust = open({ check_update: '0.2.0' });
  await screen.findByRole('button', { name: 'Restart' });
  rust.answer('check_update', '0.3.0');
  rust.answer('download_update', () => new Promise(() => {}));
  await act(() => vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000));
  expect(screen.getByRole('status').textContent).toBe('Getting 0.3.0 ready');
  expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
  vi.useRealTimers();
});

test('if it cannot go in, Lacrax is still there and says why', async () => {
  open({ check_update: '0.2.0', install_update: failure('update_failed', 'disk full') });
  await userEvent.click(await screen.findByRole('button', { name: 'Restart' }));
  const alert = await screen.findByRole('alert', {}, { timeout: 2000 });
  expect(alert.textContent).toContain('disk full');
  expect(screen.queryByText(/Updating to/)).toBeNull();
});
