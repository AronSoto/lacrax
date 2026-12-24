import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import type { AppState, Decision, Message, Task } from '@lacrax/lib/api';
import { account, backend, failure, permission, settings, state, task } from '@lacrax/test/backend';
import { App } from './App';

// Clicks wait 700 ms after a decision: this clock moves on its own, and never back between tests
let now = Date.now();
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

async function open(answers: Record<string, unknown> = {}) {
  const rust = backend(answers);
  render(<App />);
  await screen.findByRole('heading', { name: /Projects|Proyectos/ });
  return { rust, person: userEvent.setup() };
}
const list = () => within(screen.getByRole('navigation', { name: 'Tasks' }));
const choose = (person: ReturnType<typeof userEvent.setup>, title: string) =>
  person.click(list().getByText(title));
const opened = () => screen.getByRole('main').querySelector('h1')!.textContent;
const decision = () => within(screen.getByRole('region', { name: 'Pending decision' }));
const box = () => within(screen.getByRole('main')).getByRole<HTMLTextAreaElement>('textbox');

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
  const rows = within(screen.getByRole('region', { name: 'Need you' })).getAllByRole('button');
  expect(rows.map((row) => row.querySelector('b')!.textContent)).toEqual(['Old', 'New']);
  expect(opened()).toBe('Old');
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

test('denying takes one click', async () => {
  const { rust, person } = await open({ load_state: state([permission()]) });
  await person.click(decision().getByRole('button', { name: 'Deny' }));
  expect(rust.asked('answer_permission')).toEqual([
    { task: 'permission', request: 'request-1', allow: false, message: '', always: false },
  ]);
});

test('what is written goes with the denial, and no key sends it', async () => {
  const { rust, person } = await open({ load_state: state([permission()]) });
  await person.type(decision().getByRole('textbox'), 'use the test database{Enter}');
  expect(rust.asked('answer_permission')).toEqual([]);
  await person.click(decision().getByRole('button', { name: 'Deny and send' }));
  expect(rust.asked('answer_permission')[0]).toMatchObject({
    allow: false,
    message: 'use the test database',
    always: false,
  });
});

test.each([
  ['Allow', 'running'],
  ['Stop', 'stopped'],
] as const)('what was written is not lost by pressing %s', async (name, status) => {
  const { rust, person } = await open({ load_state: state([permission({ id: name })]) });
  await person.type(decision().getByRole('textbox'), 'And then the tests');
  await person.click(decision().getByRole('button', { name }));
  expect(rust.asked('answer_permission').map(({ message }) => message)).toEqual(
    name === 'Allow' ? [''] : [],
  );
  rust.answer('load_state', state([task(status, { id: name })]));
  await rust.tell('tasks');
  await waitFor(() => expect(box().value).toBe('And then the tests'));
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
  const asks = (since: number) =>
    state([
      task('question', {
        since,
        decision: { question: 'Blue or green?', options: ['Blue', 'Green'] },
      }),
    ]);
  const { rust, person } = await open({ load_state: asks(1) });
  await choose(person, 'A task in question');
  await person.click(decision().getByRole('button', { name: 'Green' }));
  // It asks the same again, so fast that the window never saw it work
  rust.answer('load_state', asks(2));
  await rust.tell('tasks');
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
  const { rust } = await open({ load_state: state([task('done', { since: 1 })]) });
  expect(screen.getByRole('heading', { name: 'Nothing pending' })).toBeTruthy();
  rust.answer('load_state', state([permission()]));
  await rust.tell('tasks');
  await waitFor(() => expect(opened()).toBe('A task in permission'));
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
  await waitFor(() => expect(opened()).toBe('A task in review'));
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

test('the decision is outside what scrolls, so nothing moves it under the click', async () => {
  let answer: (messages: Message[]) => void = () => {};
  await open({
    load_state: state([permission()]),
    conversation: () => new Promise((done) => (answer = done)),
  });
  expect(await screen.findByText('Loading the conversation…')).toBeTruthy();
  const button = decision().getByRole('button', { name: 'Allow' });
  expect(button.closest('[role=tabpanel]')).toBeNull();
  await act(async () => answer([]));
  expect(button.isConnected).toBe(true);
});

test('after a decision the next one opens, and the piece goes into its place', async () => {
  const tasks = [
    permission({ id: 'one', title: 'One', since: 1 }),
    task('question', { title: 'Two', since: 2, decision: { question: 'Blue?' } }),
  ];
  const { person } = await open({ load_state: state(tasks) });
  expect(opened()).toBe('One');
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  const card = screen.getByRole('region', { name: 'Pending decision' });
  expect(card.dataset.settled).toBe('true');
  await waitFor(() => expect(opened()).toBe('Two'));
  expect(decision().getByText('Blue?')).toBeTruthy();
  // Someone with a keyboard goes on from here, and Enter approves nothing
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Pending decision' }));
});

test('a click repeated while the answer is slow does not approve the next request', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  let saved: () => void = () => {};
  const tasks = ['One', 'Two'].map((title, since) =>
    permission({ id: title, title, since: since + 1 }),
  );
  const { rust, person } = await open({
    load_state: state(tasks),
    answer_permission: () => new Promise<void>((done) => (saved = done)),
  });
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  clock.mockReturnValue((now += 900));
  await act(async () => saved());
  await waitFor(() => expect(opened()).toBe('Two'));
  clock.mockReturnValue((now += 300));
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toHaveLength(1);
  clock.mockReturnValue((now += 500));
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toHaveLength(2);
});

test('Inbox shows every project again', async () => {
  const projects = ['shop', 'blog'].map((id) => ({ id, name: id, path: `C:/${id}` }));
  const tasks = [permission({ title: 'Of the shop' }), task('review', { project: 'blog' })];
  const { person } = await open({ load_state: state(tasks, { projects }) });
  await person.click(screen.getByRole('button', { name: /^blog/ }));
  expect(list().queryByText('Of the shop')).toBeNull();
  await person.click(screen.getByRole('button', { name: /^Inbox/ }));
  expect(list().getByText('Of the shop')).toBeTruthy();
});

test('who moved to another task is not taken from it', async () => {
  const tasks = ['One', 'Two', 'Three'].map((title, since) =>
    permission({ id: title, title, since: since + 1 }),
  );
  const { person } = await open({ load_state: state(tasks) });
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  await choose(person, 'Three');
  await new Promise((done) => setTimeout(done, 400));
  expect(opened()).toBe('Three');
});

test('what was being written is there again after looking at another task', async () => {
  const review = task('review', { id: 'draft' });
  const { rust, person } = await open({ load_state: state([review, task('done')]) });
  await person.type(box(), 'Shorter names');
  await choose(person, 'A task in done');
  expect(box().value).toBe('');
  await choose(person, 'A task in review');
  expect(box().value).toBe('Shorter names');
  expect(decision().getByRole('button', { name: 'Mark as done' })).toBeTruthy();
  await person.click(decision().getByRole('button', { name: 'Ask for the adjustment' }));
  expect(rust.asked('send_message')[0]).toMatchObject({ prompt: { text: 'Shorter names' } });
});

test('a working agent says what it is on, and cannot be written to yet', async () => {
  const doing = { verb: 'edit', text: 'src/cart.ts' } as const;
  const { rust, person } = await open({ load_state: state([task('running', { doing })]) });
  expect(list().getByText('Edits cart.ts')).toBeTruthy();
  const main = within(screen.getByRole('main'));
  expect(main.getByRole('button', { name: 'Stop' })).toBeTruthy();
  await person.type(box(), 'And the tests{Enter}');
  expect(main.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true);
  expect(rust.asked('send_message')).toEqual([]);
});

test('what is written while it works is there to send when it finishes', async () => {
  const at = (status: 'running' | 'review', since: number) =>
    state([task(status, { id: 'finishes', since, added: 3 })]);
  const { rust, person } = await open({ load_state: at('running', 1) });
  await person.type(box(), 'And the');
  rust.answer('load_state', at('review', 2));
  await rust.tell('tasks');
  await screen.findByRole('region', { name: 'Pending decision' });
  // Still writing: neither the box nor the tab moved from under the person
  await person.keyboard(' tests');
  expect(box().value).toBe('And the tests');
  expect(screen.getByRole('tab', { name: 'Conversation', selected: true })).toBeTruthy();
  await person.keyboard('{Enter}');
  expect(rust.asked('send_message')[0]).toMatchObject({ prompt: { text: 'And the tests' } });
});

test('a review opens in what changed, if something did', async () => {
  const tasks = [
    task('review', { id: 'code', title: 'With code', since: 1, added: 3 }),
    task('review', { id: 'words', title: 'Only words', since: 2 }),
  ];
  const { person } = await open({ load_state: state(tasks) });
  expect(opened()).toBe('With code');
  expect(screen.getByRole('tab', { name: /^Changes/, selected: true })).toBeTruthy();
  await choose(person, 'Only words');
  expect(screen.getByRole('tab', { name: 'Conversation', selected: true })).toBeTruthy();
  await choose(person, 'With code');
  expect(screen.getByRole('tab', { name: /^Changes/, selected: true })).toBeTruthy();
});

test('a stopped task goes on with what was written, or with nothing', async () => {
  const stopped = (since: number) => state([task('stopped', { since })]);
  const { rust, person } = await open({ load_state: stopped(1) });
  await person.click(decision().getByRole('button', { name: 'Resume' }));
  rust.answer('load_state', stopped(2));
  await rust.tell('tasks');
  await person.type(box(), 'Skip the emails');
  await person.click(decision().getByRole('button', { name: 'Resume' }));
  const texts = rust.asked('resume_task').map(({ prompt }) => (prompt as { text: string }).text);
  expect(texts).toEqual(['', 'Skip the emails']);
  expect(rust.asked('resume_task')[0]!.otherwise).toBeTruthy();
});

test('a new task keeps what was written until it is created', async () => {
  const projects = ['shop', 'blog'].map((id) => ({ id, name: id, path: `C:/${id}` }));
  const { rust, person } = await open({
    load_state: state([permission()], { projects }),
    create_task: task('queued'),
  });
  const dialog = () => within(screen.getByRole('dialog', { name: 'New task' }));
  const start = () => person.click(screen.getByRole('button', { name: 'New task' }));
  await start();
  await person.selectOptions(dialog().getByRole('combobox', { name: 'Project' }), 'blog');
  await person.type(dialog().getByRole('textbox'), 'Rework the prices');
  await person.click(dialog().getByRole('button', { name: 'Close' }));
  await start();
  expect(dialog().getByRole<HTMLTextAreaElement>('textbox').value).toBe('Rework the prices');
  await person.click(dialog().getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[0]).toMatchObject({
    project: 'blog',
    prompt: { text: 'Rework the prices' },
  });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New task' })).toBeNull());
  await start();
  expect(dialog().getByRole<HTMLTextAreaElement>('textbox').value).toBe('');
});

test('the news of a version are shown until they are read, on the task that was open', async () => {
  const tasks = [permission(), task('review', { id: 'left', title: 'Left open' })];
  const news = { version: '0.1.0', notes: '- Something new' };
  const { rust, person } = await open({ load_state: state(tasks, { news, reopen: 'left' }) });
  expect(opened()).toBe('Left open');
  const card = within(screen.getByRole('region', { name: 'What is new' }));
  expect(card.getByText('Something new')).toBeTruthy();
  rust.answer('load_state', state(tasks));
  await person.click(card.getByRole('button', { name: 'Got it' }));
  expect(rust.asked('dismiss_news')).toHaveLength(1);
  await waitFor(() => expect(screen.queryByRole('region', { name: 'What is new' })).toBeNull());
});

test('an old task opens in the history, wherever it is asked for', async () => {
  const old = task('done', { id: 'old', title: 'Old one', since: 1 });
  const { rust } = await open({ load_state: state([permission(), old]) });
  expect(list().queryByText('Old one')).toBeNull();
  await rust.tell('open-task', 'old');
  expect(await screen.findByRole('heading', { name: 'History' })).toBeTruthy();
  expect(opened()).toBe('Old one');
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

const done = (change: Partial<Task> = {}) => task('done', { added: 3, ...change });
const inMain = () => within(screen.getByRole('main'));

test('a task that is done says where its work is, while the next one opens', async () => {
  const tasks = [task('review', { id: 'one', title: 'One', since: 1, added: 3 }), permission()];
  const { rust, person } = await open({ load_state: state(tasks) });
  await person.click(decision().getByRole('button', { name: 'Mark as done' }));
  rust.answer('load_state', state([done({ id: 'one', title: 'One' }), permission()]));
  await rust.tell('tasks');
  await waitFor(() => expect(opened()).toBe('A task in permission'));
  const card = within(await screen.findByRole('region', { name: 'Task done' }));
  expect(card.getByText('Done: One')).toBeTruthy();
  rust.answer('check_merge', { fit: 'placed', into: 'develop', files: [] });
  rust.answer('merge_task', () => {
    const merged = done({ id: 'one', title: 'One', merged_into: 'develop' });
    rust.answer('load_state', state([merged, permission()]));
  });
  await person.click(await card.findByRole('button', { name: 'Merge into develop' }));
  expect(rust.asked('merge_task')).toEqual([{ task: 'one', into: 'develop' }]);
  await rust.tell('tasks');
  expect(await card.findByText('Merged into develop')).toBeTruthy();
  expect(card.getByText(/in your folder, ready and with no commit/)).toBeTruthy();
  await person.click(card.getByRole('button', { name: 'Close notice' }));
  expect(screen.queryByRole('region', { name: 'Task done' })).toBeNull();
});

test('closing a task with nothing in it only says so', async () => {
  const { rust, person } = await open({ load_state: state([task('stopped')]) });
  await person.click(decision().getByRole('button', { name: 'Cancel task' }));
  expect(await screen.findByText('Task cancelled.')).toBeTruthy();
  rust.answer('load_state', state([task('cancelled')]));
  await rust.tell('tasks');
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'Pending decision' })).toBeNull(),
  );
  expect(rust.asked('check_merge')).toEqual([]);
});

test.each([
  ['ready', /^Its work is in lacrax\/done\. It started from develop/, 'Merge into other'],
  ['merged', /already in other/, null],
  ['placed', /ready and with no commit/, 'Open your folder'],
  [
    'clash',
    /clashes with what changed in other: a\.ts, b\.ts, c\.ts and 2 more/,
    'Ask the agent to solve it',
  ],
  ['changed', /first commit or put away/, 'Open your folder'],
  ['in_the_way', /which git does not watch/, 'Open your folder'],
  ['no_branch', /switch to a branch/, null],
])('a closed task that is %s says it, and offers what can be done', async (fit, words, action) => {
  const files = fit === 'ready' ? [] : ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'];
  await open({ load_state: state([done()]), check_merge: { fit, into: 'other', files } });
  expect(await inMain().findByText(words)).toBeTruthy();
  const offers = ['Merge into other', 'Open your folder', 'Ask the agent to solve it'];
  for (const name of offers)
    expect(!!inMain().queryByRole('button', { name }), name).toBe(name === action);
});

test('coming back to the window looks again at how it fits', async () => {
  const changed = { fit: 'changed', into: 'develop', files: ['a.ts'] };
  const { rust } = await open({ load_state: state([done()]), check_merge: changed });
  expect(await inMain().findByText(/first commit or put away/)).toBeTruthy();
  rust.answer('check_merge', { fit: 'ready', into: 'develop', files: [] });
  dispatchEvent(new Event('focus'));
  expect(await inMain().findByRole('button', { name: 'Merge into develop' })).toBeTruthy();
});

test('a clash goes to its agent, that knows what it did', async () => {
  const check_merge = { fit: 'clash', into: 'develop', files: ['src/cart.ts'] };
  const { rust, person } = await open({ load_state: state([done()]), check_merge });
  await person.click(await inMain().findByRole('button', { name: 'Ask the agent to solve it' }));
  const { prompt } = rust.asked('send_message')[0] as { prompt: { text: string } };
  expect(prompt.text).toMatch(/Merge develop into your branch/);
  expect(prompt.text).toContain('src/cart.ts');
});

test('discarding says what is lost, and at first keeps it', async () => {
  const { rust, person } = await open({ load_state: state([task('review', { added: 4 })]) });
  const start = () => person.click(screen.getByRole('button', { name: 'Discard the work…' }));
  const dialog = () => within(screen.getByRole('dialog', { name: /^Discard the work of/ }));
  await start();
  // As it is now, and not the 4 of when its agent ended
  expect(await dialog().findByText(/12 new lines that are nowhere else/)).toBeTruthy();
  expect(document.activeElement).toBe(dialog().getByRole('button', { name: 'Keep it' }));
  await person.keyboard('{Enter}');
  expect(rust.asked('discard_task')).toEqual([]);
  await start();
  rust.answer('load_state', state([task('cancelled', { discarded: true })]));
  await person.click(dialog().getByRole('button', { name: 'Discard' }));
  expect(rust.asked('discard_task')).toEqual([{ task: 'review' }]);
  // There is nothing to go on with: its branch is gone
  expect(await inMain().findByText(/You discarded the work of this task\. To try/)).toBeTruthy();
  expect(inMain().queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Discard the work…' })).toBeNull();
});

test('discarding only promises that the work is safe when it is', async () => {
  const merged = done({ merged_into: 'develop' });
  const { rust, person } = await open({ load_state: state([merged]) });
  const start = () => person.click(screen.getByRole('button', { name: 'Discard the work…' }));
  const dialog = () => within(screen.getByRole('dialog', { name: /^Discard the work of/ }));
  await start();
  expect(await dialog().findByText(/nowhere else/)).toBeTruthy();
  await person.click(dialog().getByRole('button', { name: 'Keep it' }));
  rust.answer('discard_loss', { files: 1, added: 3, kept_in: 'develop' });
  await start();
  expect(await dialog().findByText(/already in develop, and stays there/)).toBeTruthy();
});

test('work that is only an image can be merged too', async () => {
  await open({ load_state: state([task('done', { files: 1 })]) });
  expect(list().getByText('In its branch, shop')).toBeTruthy();
  expect(await inMain().findByRole('button', { name: 'Merge into develop' })).toBeTruthy();
});

test('the work of an agent that goes on is not discarded', async () => {
  await open({ load_state: state([permission({ added: 3 })]) });
  expect(screen.getByRole('button', { name: 'Copy the name of the branch' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Discard the work…' })).toBeNull();
});

test('an action that was cut short is not told as done', async () => {
  const cut: Message = {
    kind: 'action',
    text: 'rm all',
    verb: 'run',
    result: '',
    images: 0,
    denied: null,
    error: false,
    live: false,
    unfinished: true,
  };
  await open({ load_state: state([task('stopped')]), conversation: [cut] });
  const row = (await screen.findByText('rm all')).closest('details')!;
  expect(row.textContent).toMatch(/^Runs.*It did not finish/);
});

test('work that cannot be saved is not closed, and it says so', async () => {
  const close_task = failure('work_not_saved', 'new.txt: Permission denied');
  const { person } = await open({ load_state: state([task('review')]), close_task });
  await person.click(decision().getByRole('button', { name: 'Mark as done' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/still open.*new\.txt/);
  expect(decision().getByRole('button', { name: 'Mark as done' })).toBeTruthy();
});

test('a closed task has no copy to open in the editor, and its files are still read', async () => {
  const load_state = state([task('review'), task('done')]);
  const { person } = await open({ load_state, list_files: ['src/cart.ts'] });
  expect(screen.getByRole('button', { name: 'Open in VS Code' })).toBeTruthy();
  await person.click(screen.getByRole('button', { name: 'History' }));
  await choose(person, 'A task in done');
  expect(screen.queryByRole('button', { name: 'Open in VS Code' })).toBeNull();
  await person.click(screen.getByRole('tab', { name: 'Files' }));
  expect(await screen.findByText(/as the agent left it/)).toBeTruthy();
});

test('a notice is written here, in the language of the person', async () => {
  const spanish = { ...settings, language: 'es' };
  const { rust } = await open({ load_state: state([permission()], { settings: spanish }) });
  expect(screen.getAllByRole('heading', { level: 1 })[0]!.textContent).toBe('Bandeja');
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

const limits = [
  { kind: 'session', scope: '', used: 62, resets_at: Date.now() + 3600000 },
  { kind: 'weekly_all', scope: '', used: 20, resets_at: Date.now() + 90000000 },
];

test('the foot of the sidebar says what is left of Claude, and opens its page', async () => {
  const { person, rust } = await open({
    load_state: state([task('review')], { account: account(), limits }),
  });
  expect(rust.asked('refresh_account')).toHaveLength(1);
  // The window that ends first, and not the week.
  const row = screen.getByRole('button', { name: /Claude.*38%? ?%? left/ });
  await person.click(row);
  expect(screen.getByRole('heading', { level: 1, name: 'Your AIs' })).toBeTruthy();
  expect(screen.getByText('ana@example.com')).toBeTruthy();
  expect(screen.getByRole('meter', { name: 'Week' }).getAttribute('aria-valuenow')).toBe('80');
  await person.click(screen.getByRole('button', { name: 'Check now' }));
  expect(rust.asked('refresh_account')).toHaveLength(2);
  // Whatever opens a task leaves this page.
  await rust.tell('open-task', 'review');
  expect(screen.getByRole('heading', { level: 1, name: 'A task in review' })).toBeTruthy();
});

test('each model says how it did with what the person approved', async () => {
  const model_records = [
    { model: 'claude-opus-5-5', tasks: 2, first_try: 1 },
    { model: 'claude-opus-5-5-20261001', tasks: 3, first_try: 3 },
  ];
  const { person } = await open({ load_state: state([], { account: account() }), model_records });
  await person.click(screen.getByRole('button', { name: /^Claude/ }));
  expect((await screen.findByRole('row', { name: /Opus 5\.5/ })).textContent).toMatch(/54 of 5$/);
  expect(screen.getByRole('row', { name: /Haiku 4\.5/ }).textContent).toContain('None yet');
});

test('without a session, Claude Code opens its own sign-in, and coming back checks it', async () => {
  const signedOut = account({ signed_in: false, email: '', plan: '' });
  const { person, rust } = await open({
    load_state: state([task('review')], { account: signedOut }),
  });
  await person.click(screen.getByRole('button', { name: /Claude.*Sign in/ }));
  await person.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(rust.asked('sign_in')).toHaveLength(1);
  const before = rust.asked('refresh_account').length;
  dispatchEvent(new Event('focus'));
  await waitFor(() => expect(rust.asked('refresh_account')).toHaveLength(before + 1));
});

// A backend that keeps the settings, as the real one does
async function openKeeping(change: Partial<AppState> = {}, answers: Record<string, unknown> = {}) {
  const tasks = [permission()];
  const { rust, person } = await open({ load_state: state(tasks, change), ...answers });
  rust.answer('save_settings', (args: { settings: typeof settings }) =>
    rust.answer('load_state', state(tasks, { ...change, settings: args.settings })),
  );
  const saved = () => (rust.asked('save_settings').at(-1)!.settings as typeof settings).folded;
  return { rust, person, saved };
}

test('the sidebar folds with its button or with Ctrl B, and stays as it was left', async () => {
  const { person, saved, rust } = await openKeeping();
  await person.click(screen.getByRole('button', { name: 'Fold the sidebar' }));
  expect(saved()).toContain('sidebar');
  await rust.tell('tasks');
  const show = screen.getByRole('button', { name: 'Show the sidebar' });
  expect(show.getAttribute('aria-expanded')).toBe('false');
  // Folded, everything it leads to is still one click away
  expect(screen.getByRole('button', { name: /^Inbox/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^shop/ })).toBeTruthy();
  await person.keyboard('{Control>}b{/Control}');
  expect(saved()).not.toContain('sidebar');
  expect(screen.getByRole('button', { name: 'Fold the sidebar' })).toBeTruthy();
});

test('each section of the sidebar folds on its own', async () => {
  const external_sessions = [
    { folder: 'C:/other/one', status: 'busy', session: '1' },
    { folder: 'C:/other/two', status: 'idle', session: '2' },
  ];
  const { person, saved } = await openKeeping({}, { external_sessions });
  // What cannot be managed from here starts folded, and says how many there are
  const elsewhere = await screen.findByRole('button', { name: /^Open elsewhere/ });
  expect(elsewhere.getAttribute('aria-expanded')).toBe('false');
  expect(elsewhere.closest('section')!.textContent).toContain('2');
  expect(screen.queryByText('one')).toBeNull();
  await person.click(elsewhere);
  expect(screen.getByText('one')).toBeTruthy();
  await person.click(screen.getByRole('button', { name: 'Projects' }));
  expect(screen.queryByRole('button', { name: /^shop/ })).toBeNull();
  expect(saved()).toEqual(['projects']);
});

test('a narrow window folds the sidebar by itself, without changing what was chosen', async () => {
  const width = (n: number) => act(async () => window.happyDOM.setViewport({ width: n }));
  const { person, rust } = await openKeeping();
  await width(1279);
  await person.click(await screen.findByRole('button', { name: 'Show the sidebar' }));
  expect(screen.getByRole('button', { name: 'Fold the sidebar' })).toBeTruthy();
  await width(1400);
  await width(1279);
  expect(await screen.findByRole('button', { name: 'Show the sidebar' })).toBeTruthy();
  await width(1400);
  expect(await screen.findByRole('button', { name: 'Fold the sidebar' })).toBeTruthy();
  expect(rust.asked('save_settings')).toEqual([]);
});
