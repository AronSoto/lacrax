import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { AppContext, type AppValue } from '@lacrax/state/context';
import { backend, failure, settings, task } from '@lacrax/test/backend';
import { UpdateButton } from './UpdateButton';

const offerVersion = vi.fn();

function open(answers: Record<string, unknown>, check_updates = true) {
  const rust = backend(answers);
  const tasks = [task('running'), task('permission')];
  const known = { settings: { ...settings, check_updates }, tasks, selected: tasks[1] };
  const app = { ...known, offerVersion } as unknown as AppValue;
  render(
    <AppContext value={app}>
      <UpdateButton />
    </AppContext>,
  );
  return rust;
}
const button = () => screen.queryByRole('button', { name: 'Update' });

test('a new version comes on its own, and goes in only when asked', async () => {
  let arrived: () => void = () => {};
  const rust = open({
    check_update: '0.2.0',
    download_update: () => new Promise<void>((done) => (arrived = done)),
    install_update: () => new Promise(() => {}),
  });
  // Until it is here there is nothing to do about it, so nothing is said
  await waitFor(() => expect(rust.asked('download_update')).toHaveLength(1));
  expect(button()).toBeNull();
  arrived();
  expect(await screen.findByRole('button', { name: 'Update' })).toBeTruthy();
  expect(screen.getByRole('heading').textContent).toBe('Lacrax 0.2.0 is ready');
  expect(rust.asked('install_update')).toEqual([]);
  // From now on it can be asked for next to the clock too, a moment after it is drawn
  await waitFor(() => expect(offerVersion.mock.calls).toEqual([[''], ['0.2.0']]));
  await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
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
  expect(button()).toBeNull();
  const offline = open({ check_update: failure('update_unknown', 'no network') });
  await waitFor(() => expect(offline.asked('check_update')).toHaveLength(1));
  expect(button()).toBeNull();
  expect(offline.asked('download_update')).toEqual([]);
});

test('turned off, it does not even ask', () => {
  expect(open({ check_update: '0.2.0' }, false).asked('check_update')).toEqual([]);
  expect(button()).toBeNull();
});

test('a download without our signature is refused, and can be tried again', async () => {
  const rust = open({ check_update: '0.2.0', download_update: failure('update_unsigned', 'x') });
  expect((await screen.findByRole('alert')).textContent).toContain('nothing was installed');
  expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
  let arrived: () => void = () => {};
  rust.answer('download_update', () => new Promise<void>((done) => (arrived = done)));
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  // Asked for by the person, who sees it come
  expect(screen.getByRole('status').textContent).toBe('Getting 0.2.0 ready');
  arrived();
  expect(await screen.findByRole('button', { name: 'Restart now' })).toBeTruthy();
});

test('an even newer version is not offered until it is here too', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const rust = open({ check_update: '0.2.0' });
  await screen.findByRole('button', { name: 'Restart now' });
  rust.answer('check_update', '0.3.0');
  rust.answer('download_update', () => new Promise(() => {}));
  await act(() => vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000));
  expect(rust.asked('download_update')).toHaveLength(2);
  expect(button()).toBeNull();
  vi.useRealTimers();
});

test('if it cannot go in, Lacrax is still there and says why', async () => {
  open({ check_update: '0.2.0', install_update: failure('update_failed', 'disk full') });
  await userEvent.click(await screen.findByRole('button', { name: 'Restart now' }));
  const alert = await screen.findByRole('alert', {}, { timeout: 2000 });
  expect(alert.textContent).toContain('disk full');
  expect(screen.queryByText(/Updating to/)).toBeNull();
});
