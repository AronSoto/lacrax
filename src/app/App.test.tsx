import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import type { AppState } from '@lacrax/lib/api';
import { backend, failure, permission, settings, state, task } from '@lacrax/test/backend';
import { moveClock } from '@lacrax/test/clock';
import { choose, decision, open, opened, sidebar, start } from '@lacrax/test/window';
import { App } from './App';

moveClock();

test('if the history does not open, it says why and offers the versions', async () => {
  const rust = backend({ load_state: failure('history_newer') });
  render(<App />);
  const alert = within(await screen.findByRole('alert'));
  expect(alert.getByRole('heading').textContent).toBe('Lacrax could not open');
  await userEvent.click(alert.getByRole('button', { name: 'See the versions' }));
  expect(rust.asked('open_link')[0]!.url).toContain('/releases');
  // With nothing to answer from it, there is no icon next to the clock to come back by
  expect(rust.asked('update_tray')).toEqual([]);
  rust.answer('diagnosis', 'Could not open: HistoryNewer');
  await userEvent.click(alert.getByRole('button', { name: 'Copy a diagnosis' }));
  expect(await screen.findByText('Could not open: HistoryNewer')).toBeTruthy();
});

test('from anywhere, one key or the logo goes back to write', async () => {
  const { person } = await open({ load_state: state([task('running')]) });
  await person.keyboard('{Control>}n{/Control}');
  expect(document.activeElement).toBe(start().getByRole('textbox'));
  await person.click(screen.getByRole('button', { name: /^shop/ }));
  await person.click(screen.getByRole('button', { name: 'Lacrax, to the start' }));
  expect(document.activeElement).toBe(start().getByRole('textbox'));
});

test.each([
  ['Settings', 'Settings', ''],
  ['Search', 'New chat', '{Control>}k{/Control}'],
])('closing %s gives the keyboard its place back', async (name, button, keys) => {
  const { person } = await open({ load_state: state([task('running')]) });
  const opener = screen.getByRole('button', { name: button });
  opener.focus();
  await person.keyboard(keys || '{Enter}');
  const dialog = await screen.findByRole('dialog', { name });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
  expect(document.activeElement === opener).toBe(true);
});

test('what fails is said, and the window goes on', async () => {
  const { person } = await open({
    load_state: state([permission()]),
    answer_permission: failure('request_gone'),
  });
  await choose(person, 'A task in permission');
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('no longer waiting');
  await person.click(within(alert).getByRole('button', { name: 'Close notice' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a change in the backend reaches the screen', async () => {
  const { rust } = await open({ load_state: state([]) });
  expect(screen.queryByRole('region', { name: 'Tasks' })).toBeNull();
  rust.answer('load_state', state([permission()]));
  await rust.tell('tasks');
  const tasks = within(await screen.findByRole('region', { name: 'Tasks' }));
  expect(tasks.getByText('A task in permission')).toBeTruthy();
});

test('many changes in a row ask once more, and the last answer is the one that stays', async () => {
  const { rust } = await open();
  const waiting: ((state: AppState) => void)[] = [];
  rust.answer('load_state', () => new Promise((answer) => waiting.push(answer)));
  for (let i = 0; i < 5; i++) await rust.tell('tasks');
  expect(waiting).toHaveLength(1);
  await act(async () => waiting[0]!(state([task('running')])));
  await waitFor(() => expect(waiting).toHaveLength(2));
  await act(async () => waiting[1]!(state([task('review')])));
  expect(await sidebar().findByText('A task in review')).toBeTruthy();
  expect(waiting).toHaveLength(2);
});

test('what is chosen in settings outlives an answer that was already on its way', async () => {
  const { rust, person } = await open();
  let saved = settings;
  const waiting: (() => void)[] = [];
  rust.answer('save_settings', (args: { settings: typeof settings }) => {
    saved = args.settings;
  });
  rust.answer('load_state', () => {
    const now = state([], { settings: saved });
    return new Promise((answer) => waiting.push(() => answer(now)));
  });
  await rust.tell('tasks');
  await person.keyboard('{Control>},{/Control}');
  await person.click(screen.getByRole('button', { name: 'Appearance' }));
  await person.click(screen.getByRole('radio', { name: 'Light' }));
  await act(async () => waiting[0]!());
  await waitFor(() => expect(waiting).toHaveLength(2));
  await act(async () => waiting[1]!());
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
});

test('if the tasks cannot be read again, those on screen stay', async () => {
  const { rust } = await open({ load_state: state([permission()]) });
  rust.answer('load_state', failure('history_error', 'the disk is full'));
  await rust.tell('tasks');
  expect((await screen.findByRole('alert')).textContent).toContain('the disk is full');
  expect(opened()).toBe('A task in permission');
});

test('what fails behind the window is said too', async () => {
  const { rust } = await open();
  await rust.tell('trouble', { reason: 'unexpected', detail: 'index out of bounds' });
  expect((await screen.findByRole('alert')).textContent).toContain('index out of bounds');
});

test('the news of a version are shown until they are read, on the task that was open', async () => {
  const tasks = [permission(), task('review', { id: 'left', title: 'Left open' })];
  const news = { version: '0.1.0', notes: '- Something new' };
  const { rust, person } = await open(
    { load_state: state(tasks, { news, reopen: 'left' }) },
    false,
  );
  expect(opened()).toBe('Left open');
  const card = within(screen.getByRole('region', { name: 'What is new' }));
  expect(card.getByText('Something new')).toBeTruthy();
  rust.answer('load_state', state(tasks));
  await person.click(card.getByRole('button', { name: 'Got it' }));
  expect(rust.asked('dismiss_news')).toHaveLength(1);
  await waitFor(() => expect(screen.queryByRole('region', { name: 'What is new' })).toBeNull());
});

test('staying open is a setting, and the diagnosis is read before it is copied', async () => {
  let arrived: (text: string) => void = () => {};
  const { rust, person } = await open({
    diagnosis: () => new Promise((done) => (arrived = done)),
  });
  await person.keyboard('{Control>},{/Control}');
  await person.click(screen.getByRole('switch', { name: 'Stay open when you close the window' }));
  expect(rust.asked('save_settings')[0]).toMatchObject({ settings: { stay_open: false } });
  await person.click(screen.getByRole('button', { name: 'See and copy' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Copy a diagnosis' }));
  // It takes a moment, and meanwhile the keyboard is already where it is needed
  expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Copy' }));
  await person.keyboard('{Enter}');
  await act(async () => arrived('Lacrax 0.1.0\nProjects 1'));
  await dialog.findByText(/Projects 1/);
  expect(dialog.queryByRole('button', { name: 'Copied' })).toBeNull();
  await person.keyboard('{Enter}');
  expect(await dialog.findByRole('button', { name: 'Copied' })).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe('Lacrax 0.1.0\nProjects 1');
});

test('a notice is written here, in the language of the person', async () => {
  const spanish = { ...settings, language: 'es' };
  const { rust } = await open({ load_state: state([permission()], { settings: spanish }) });
  expect(decision().getByRole('button', { name: 'Permitir' })).toBeTruthy();
  const { id, title, status, decision: asked } = permission();
  await rust.tell('notice', { task: id, title, project: 'shop', status, decision: asked });
  await waitFor(() => expect(rust.asked('notify')).toHaveLength(1));
  expect(rust.asked('notify')[0]).toMatchObject({ task: id, title, project: 'shop' });
  expect(rust.asked('notify')[0]!.body).toMatch(/^Pide permiso para ejecutar /);
});

test('a click on a notice opens its task', async () => {
  const { rust } = await open({ load_state: state([task('question'), permission()]) });
  await rust.tell('open-task', 'permission');
  await waitFor(() => expect(opened()).toBe('A task in permission'));
});

test('an old task opens from a notice too', async () => {
  const old = task('done', { id: 'old', title: 'Old one', since: 1 });
  const { rust } = await open({ load_state: state([permission(), old]) }, false);
  await rust.tell('open-task', 'old');
  expect(opened()).toBe('Old one');
});
