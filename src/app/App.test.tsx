import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import type { AppState, Decision, Message } from '../lib/api';
import { backend, failure, permission, settings, state, task } from '../test/backend';
import { App } from './App';

// Clicks wait 700 ms after a decision: this clock moves on its own, and never back between tests
let now = Date.now();
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

async function open(answers: Record<string, unknown> = {}) {
  const rust = backend(answers);
  render(<App />);
  await screen.findByRole('heading', { level: 1 });
  return { rust, person: userEvent.setup() };
}
const choose = (person: ReturnType<typeof userEvent.setup>, title: string) =>
  person.click(screen.getByText(title));
const decision = () => within(screen.getByRole('region', { name: 'Pending decision' }));

test('if the history does not open, it says why and offers the versions', async () => {
  const rust = backend({ load_state: failure('history_newer') });
  render(<App />);
  const alert = within(await screen.findByRole('alert'));
  expect(alert.getByRole('heading').textContent).toBe('Lacrax could not open');
  await userEvent.click(alert.getByRole('button', { name: 'See the versions' }));
  expect(rust.asked('open_link')[0]!.url).toContain('/releases');
});

test('with no projects, the first step is adding one', async () => {
  await open({ load_state: state([], { projects: [] }) });
  expect(screen.getByText('Add your first project')).toBeTruthy();
});

test('without Claude Code, it says so before anything else', async () => {
  const error = { reason: 'claude_missing', detail: '' };
  await open({ claude_info: { path: '', version: '', error } });
  expect(await screen.findByText('Claude Code is missing')).toBeTruthy();
});

test('what waits longest for the person comes first', async () => {
  const old = permission({ id: 'old', title: 'Old', since: Date.now() - 9e6 });
  await open({ load_state: state([task('question', { title: 'New' }), old, task('running')]) });
  const rows = within(screen.getByRole('region', { name: 'Need you' })).getAllByRole('rowheader');
  expect(rows.map((row) => row.querySelector('b')!.textContent)).toEqual(['Old', 'New']);
});

test('allowing sends the request that is on screen, and only that', async () => {
  const { rust, person } = await open({ load_state: state([permission()]) });
  await choose(person, 'A task in permission');
  expect(decision().getByText('npm run migrate')).toBeTruthy();
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toEqual([
    { task: 'permission', request: 'request-1', allow: true, message: '', always: false },
  ]);
});

test('a double click does not approve the next request', async () => {
  vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  const { rust, person } = await open({ load_state: state([permission()]) });
  await choose(person, 'A task in permission');
  await person.dblClick(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toHaveLength(1);
});

test('no single key approves anything', async () => {
  const { rust, person } = await open({ load_state: state([permission()]) });
  await choose(person, 'A task in permission');
  await person.keyboard('aAyYsSpP{Enter}');
  expect(rust.asked('answer_permission')).toEqual([]);
});

test('denying can say what to do instead', async () => {
  const { rust, person } = await open({ load_state: state([permission()]) });
  await choose(person, 'A task in permission');
  await person.click(decision().getByRole('button', { name: 'Deny' }));
  expect(rust.asked('answer_permission')).toEqual([]);
  await person.type(decision().getByRole('textbox'), 'use the test database');
  await person.click(decision().getByRole('button', { name: 'Deny' }));
  expect(rust.asked('answer_permission')[0]).toMatchObject({
    allow: false,
    message: 'use the test database',
    always: false,
  });
});

test('"Always allow" exists only for commands', async () => {
  const edit: Decision = {
    id: 'e',
    kind: 'edit',
    code: '- a\n+ b',
    detail: 'src/a.ts',
    command: null,
  };
  const tasks = [permission(), permission({ id: 'edit', title: 'An edit', decision: edit })];
  const { rust, person } = await open({ load_state: state(tasks) });
  await choose(person, 'An edit');
  expect(decision().queryByRole('button', { name: 'Always allow' })).toBeNull();
  await choose(person, 'A task in permission');
  await person.click(decision().getByRole('button', { name: 'Always allow' }));
  expect(rust.asked('answer_permission')[0]).toMatchObject({ allow: true, always: true });
});

test('a question is answered with an option or with your own words', async () => {
  const asks = task('question', {
    decision: { question: 'Blue or green?', options: ['Blue', 'Green'] },
  });
  const { rust, person } = await open({ load_state: state([asks]) });
  await choose(person, 'A task in question');
  await person.click(decision().getByRole('button', { name: 'Green' }));
  await person.type(decision().getByRole('textbox'), 'Neither{Enter}');
  const texts = rust.asked('send_message').map(({ prompt }) => (prompt as { text: string }).text);
  expect(texts).toEqual(['Green', 'Neither']);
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
  const { rust } = await open();
  expect(screen.getByRole('heading', { name: 'Nothing pending' })).toBeTruthy();
  rust.answer('load_state', state([permission()]));
  await rust.tell('tasks');
  expect(await screen.findByText('A task in permission')).toBeTruthy();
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
  expect(await screen.findByText('A task in review')).toBeTruthy();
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
  expect(screen.getByText('A task in permission')).toBeTruthy();
});

test('what fails behind the window is said too', async () => {
  const { rust } = await open();
  await rust.tell('trouble', { reason: 'unexpected', detail: 'index out of bounds' });
  expect((await screen.findByRole('alert')).textContent).toContain('index out of bounds');
});

test('a decision waits for the conversation, so nothing moves under the click', async () => {
  let answer: (messages: Message[]) => void = () => {};
  const { rust } = await open({
    load_state: state([permission()]),
    conversation: () => new Promise((done) => (answer = done)),
  });
  await rust.tell('open-task', 'permission');
  expect(await screen.findByText('Loading the conversation…')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Pending decision' })).toBeNull();
  await act(async () => answer([]));
  expect(decision().getByRole('button', { name: 'Allow' })).toBeTruthy();
});

test('an edit of every match says so before it is allowed', async () => {
  const edit: Decision = { id: 'e', kind: 'edit', code: '- a\n+ b', detail: 'src/a.ts' };
  const one = permission({
    id: 'one',
    title: 'One match',
    decision: { ...edit, everywhere: false },
  });
  const all = permission({
    id: 'all',
    title: 'Every one',
    decision: { ...edit, everywhere: true },
  });
  const { person } = await open({ load_state: state([one, all]) });
  await choose(person, 'One match');
  expect(decision().queryByText(/every match/)).toBeNull();
  await choose(person, 'Every one');
  expect(decision().getByText(/every match/)).toBeTruthy();
});

test('closing a task promises only what is true: its changes are in its copy', async () => {
  const { person } = await open({ load_state: state([task('review'), task('stopped')]) });
  await choose(person, 'A task in review');
  await person.click(decision().getByRole('button', { name: 'Mark as done' }));
  expect(await screen.findByText(/^Done\. .*copy/)).toBeTruthy();
  await choose(person, 'A task in stopped');
  await person.click(decision().getByRole('button', { name: 'Cancel task' }));
  expect(await screen.findByText(/^Task cancelled\. .*copy/)).toBeTruthy();
});

test('a notice is written here, in the language of the person', async () => {
  const spanish = { ...settings, language: 'es' };
  const { rust } = await open({ load_state: state([], { settings: spanish }) });
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Bandeja');
  const { id, title, status, decision: asked } = permission();
  await rust.tell('notice', { task: id, title, status, decision: asked });
  await waitFor(() => expect(rust.asked('notify')).toHaveLength(1));
  expect(rust.asked('notify')[0]).toMatchObject({ task: id, title });
  expect(rust.asked('notify')[0]!.body).toContain('ejecutar un comando');
});

test('a click on a notice opens its task', async () => {
  const { rust } = await open({ load_state: state([permission()]) });
  await rust.tell('open-task', 'permission');
  expect(await screen.findByRole('tab', { name: /Conversation/ })).toBeTruthy();
});
