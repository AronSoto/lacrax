import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import type { AppState, Decision, Message, Task, TrayWords } from '@lacrax/lib/api';
import {
  backend,
  claude,
  codex,
  failure,
  fromHeader,
  goToTasks,
  message,
  missing,
  permission,
  program,
  programs,
  project,
  pullCheck,
  settings,
  state,
  task,
} from '@lacrax/test/backend';
import { formatMoment } from '@lacrax/utils/format';
import { App } from './App';

// Clicks wait 700 ms after a decision: this clock moves on its own, and never back between tests
let now = Date.now();
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

// Lacrax begins at the start: most of what is tested here is in the first task of a project
async function open(answers: Record<string, unknown> = {}, isInProject = true) {
  const rust = backend(answers);
  render(<App />);
  await screen.findByRole('heading', { name: /Projects|Proyectos/ });
  if (isInProject) goToTasks();
  return { rust, person: userEvent.setup() };
}
// Under the box of a project, all its tasks
const list = () => within(screen.getByRole('region', { name: 'Tasks' }));
const sidebar = () => within(screen.getByRole('complementary'));
const choose = (person: ReturnType<typeof userEvent.setup>, title: string) =>
  person.click(sidebar().getByText(title));
const opened = () => screen.getByRole('main').querySelector('h1')!.textContent;
const decision = () =>
  within(screen.getByRole('region', { name: /^(Pending decision|Decisión pendiente)$/ }));
const box = () => within(screen.getByRole('main')).getByRole<HTMLTextAreaElement>('textbox');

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

const start = () => within(screen.getByRole('main', { name: 'Start' }));

test('it opens ready to write, and what is asked with no project is a chat', async () => {
  const chat = task('running', { id: 'new', project: '', title: 'hello', is_named: false });
  const { rust, person } = await open(
    { load_state: state([], { projects: [] }), create_task: chat },
    false,
  );
  expect(document.activeElement).toBe(start().getByRole('textbox'));
  expect(start().getByText(/^A conversation\. It opens no folder/)).toBeTruthy();
  await person.keyboard('hello');
  rust.answer('load_state', state([chat], { projects: [] }));
  await person.keyboard('{Enter}');
  expect(rust.asked('create_task')).toMatchObject([{ project: '', prompt: { text: 'hello' } }]);
  // Alone on the sheet, with nothing of a repository in it.
  expect(await screen.findByRole('heading', { level: 1, name: 'New chat' })).toBeTruthy();
  expect(screen.queryByRole('tab')).toBeNull();
  // Its answer asks for nothing: it goes on, and nobody has to close it.
  const answered = { ...chat, status: 'idle' as const, title: 'A greeting', is_named: true };
  rust.answer('load_state', state([answered], { projects: [] }));
  await rust.tell('tasks');
  expect(await screen.findByRole('heading', { level: 1, name: 'A greeting' })).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Pending decision' })).toBeNull();
  await person.type(box(), 'and more{Enter}');
  expect(rust.asked('send_message')).toMatchObject([{ task: 'new', prompt: { text: 'and more' } }]);
});

test('from anywhere, one key or the logo goes back to write', async () => {
  const { person } = await open({ load_state: state([task('running')]) });
  await person.keyboard('{Control>}n{/Control}');
  expect(document.activeElement).toBe(start().getByRole('textbox'));
  await person.click(screen.getByRole('button', { name: /^shop/ }));
  await person.click(screen.getByRole('button', { name: 'Lacrax, to the start' }));
  expect(document.activeElement).toBe(start().getByRole('textbox'));
});

test('under the box of the start is what waits for the person, and it opens whole', async () => {
  const { person } = await open({ load_state: state([permission(), task('running')]) }, false);
  const waiting = within(start().getByRole('region', { name: 'Need you' }));
  expect(waiting.getAllByRole('button', { name: /A task in/ })).toHaveLength(1);
  await person.click(waiting.getByRole('button', { name: /A task in permission/ }));
  expect(opened()).toBe('A task in permission');
});

const projects = ['shop', 'blog'].map((id) => project({ id, name: id, path: `C:/${id}` }));

test('the sidebar is agents, projects with their tasks, and chats', async () => {
  const chat = task('idle', { id: 'chat', project: '', title: 'About dates' });
  const tasks = [permission(), task('done'), chat];
  const { person, saved } = await openKeeping({ tasks, projects });
  const parts = sidebar().getAllByRole('heading', { level: 2 });
  expect(parts.map((x) => x.textContent)).toEqual(['Agents', 'Projects', 'Chats', 'Your AIs']);
  // One that waits is told in words too, on its row and on the one of its project
  expect(sidebar().getByRole('button', { name: /^shop, Needs you/ })).toBeTruthy();
  await person.click(
    sidebar().getByRole('button', { name: 'A task in permission Claude. Permission' }),
  );
  expect(opened()).toBe('A task in permission');
  // The arrow only folds it, and it stays so
  await person.click(sidebar().getByRole('button', { name: 'Fold shop' }));
  expect(opened()).toBe('A task in permission');
  expect(sidebar().queryByRole('button', { name: /^A task in/ })).toBeNull();
  expect(saved()).toEqual(['project shop']);
  // Its name leads to its page and unfolds it, and once there it folds it too
  await person.click(sidebar().getByRole('button', { name: /^shop/ }));
  expect(screen.getByRole('main', { name: 'shop' })).toBeTruthy();
  expect(sidebar().getAllByRole('button', { name: /^A task in/ })).toHaveLength(2);
  await person.click(sidebar().getByRole('button', { name: /^shop/ }));
  expect(sidebar().queryByRole('button', { name: /^A task in/ })).toBeNull();
  // With nothing under it, there is nothing to fold
  expect(sidebar().queryByRole('button', { name: /old blog$/ })).toBeNull();
});

test('of many closed tasks only the last ones are in the sidebar, and all of them in its page', async () => {
  const tasks = Array.from({ length: 8 }, (_, i) =>
    task('done', { id: `${i}`, title: `Old ${i}`, since: i, created_at: i }),
  );
  const { person } = await open({ load_state: state(tasks) }, false);
  const names = sidebar().getAllByRole('button', { name: /^Old/ });
  expect(names.map((x) => x.textContent)).toEqual(
    [7, 6, 5, 4, 3].map((i) => `Old ${i}Claude. Done`),
  );
  await person.click(sidebar().getByRole('button', { name: 'See all 8' }));
  expect(list().getAllByRole('button', { name: /Old/ })).toHaveLength(8);
});

test('after deciding nobody is taken away, and the next one that waits is offered', async () => {
  const other = permission({ id: 'b', title: 'Of the blog', project: 'blog', since: 5 });
  const works = task('running', { id: 'works', title: 'At work' });
  const { rust, person } = await open(
    { load_state: state([permission({ since: 1 }), other, works], { projects }) },
    false,
  );
  // Whoever only reads is not told to leave
  await person.click(sidebar().getByRole('button', { name: /^At work/ }));
  expect(inMain().queryByRole('button', { name: /^Also waiting for you/ })).toBeNull();
  await person.click(sidebar().getByRole('button', { name: /^A task in permission/ }));
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  rust.answer('load_state', state([task('running', { id: 'permission' }), other], { projects }));
  await rust.tell('tasks');
  const next = await screen.findByRole('button', { name: 'Also waiting for you: Of the blog' });
  expect(opened()).toBe('A task in running');
  // The button that was pressed is gone: whoever has a keyboard goes on in the box
  await waitFor(() => expect(document.activeElement).toBe(box()));
  await person.click(next);
  expect(opened()).toBe('Of the blog');
});

test('an answer that nobody has read is told apart, and only until it is opened', async () => {
  const chat = (is_seen: boolean) =>
    task('idle', { id: 'chat', project: '', title: 'About dates', is_seen });
  const { rust, person } = await open({ load_state: state([chat(false)]) }, false);
  const row = () => sidebar().getByRole('button', { name: /^About dates/ });
  expect(row().textContent).toContain('Not read yet');
  await person.click(row());
  await waitFor(() => expect(rust.asked('see_task')).toEqual([{ task: 'chat' }]));
  rust.answer('load_state', state([chat(true)]));
  await rust.tell('tasks');
  await waitFor(() => expect(row().textContent).not.toContain('Not read yet'));
  // Nor is it said again
  dispatchEvent(new Event('focus'));
  expect(rust.asked('see_task')).toHaveLength(1);
});

test('what ended needs the person until it is opened, and then it is still there to close', async () => {
  const review = (is_seen: boolean) => state([task('review', { is_seen })]);
  const { rust, person } = await open({ load_state: review(false) }, false);
  const front = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  await person.click(sidebar().getByRole('button', { name: /^A task in review/ }));
  // With the window behind another one, nobody has seen anything
  expect(rust.asked('see_task')).toEqual([]);
  expect(sidebar().getByRole('button', { name: /^shop, Needs you/ })).toBeTruthy();
  front.mockReturnValue(true);
  dispatchEvent(new Event('focus'));
  await waitFor(() => expect(rust.asked('see_task')).toEqual([{ task: 'review' }]));
  rust.answer('load_state', review(true));
  await rust.tell('tasks');
  await waitFor(() =>
    expect(sidebar().queryByRole('button', { name: /^shop, Needs you/ })).toBeNull(),
  );
  expect(decision().getByRole('button', { name: 'Mark as done' })).toBeTruthy();
});

test('every chat is in its own page, and the last ones in the sidebar', async () => {
  const chats = Array.from({ length: 7 }, (_, i) =>
    task('idle', { id: `${i}`, project: '', title: `Chat ${i}`, since: i }),
  );
  const { person } = await open({ load_state: state(chats) }, false);
  expect(sidebar().getAllByRole('button', { name: /^Chat \d/ })).toHaveLength(5);
  await person.click(sidebar().getByRole('button', { name: 'See all of them' }));
  const page = within(screen.getByRole('main', { name: 'Chats' }));
  expect(page.getAllByRole('button')).toHaveLength(7);
  await person.click(page.getByRole('button', { name: /Chat 0/ }));
  expect(opened()).toBe('Chat 0');
});

test('a folded part of the sidebar says that something in it waits', async () => {
  const chat = permission({ id: 'c', title: 'A chat', project: '' });
  const { person } = await openKeeping({ tasks: [permission(), chat], projects });
  for (const name of ['Projects', 'Chats']) {
    // Open, it is said by the row that waits
    expect(sidebar().queryByRole('button', { name: new RegExp(`^${name}.*Needs you`) })).toBeNull();
    await person.click(sidebar().getByRole('button', { name: new RegExp(`^${name}`) }));
    expect(sidebar().getByRole('button', { name: new RegExp(`^${name}.*Needs you`) })).toBeTruthy();
  }
  await person.click(sidebar().getByRole('button', { name: 'Agents' }));
  expect(sidebar().getByRole('button', { name: 'Agents' })).toBeTruthy();
});

test('a chat that waits stays in the sidebar, however old it is', async () => {
  const old = permission({ id: 'old', title: 'Chat that waits', project: '', since: 0 });
  const chats = Array.from({ length: 6 }, (_, i) =>
    task('idle', { id: `${i}`, project: '', title: `Chat ${i}`, since: i + 1 }),
  );
  await open({ load_state: state([old, ...chats.map((x) => ({ ...x, is_seen: true }))]) }, false);
  const names = sidebar().getAllByRole('button', { name: /^Chat (\d|that)/ });
  expect(names.map((x) => x.textContent)).toEqual([
    ...[5, 4, 3, 2].map((i) => `Chat ${i}`),
    'Chat that waits',
  ]);
});

test('a project is added from the box, and the work goes to it', async () => {
  const { rust, person } = await open({ load_state: state([], { projects: [] }) }, false);
  const added = project({ id: 'blog', name: 'blog', path: 'C:/blog' });
  rust.answer('plugin:dialog|open', 'C:/blog');
  rust.answer('add_project', () => {
    rust.answer('load_state', state([], { projects: [added] }));
    return added;
  });
  await person.click(start().getByRole('menuitem', { name: 'Add a project…' }));
  expect(await start().findByRole('button', { name: 'Where: blog' })).toBeTruthy();
  expect(start().getByText(/^It works on a separate copy of blog/)).toBeTruthy();
  expect(start().getByRole('button', { name: 'Create task' })).toBeTruthy();
});

test('a title is changed by pressing it, and Escape leaves it as it was', async () => {
  const { rust, person } = await open({ load_state: state([task('review')]) });
  const title = () => screen.getByRole('button', { name: 'A task in review' });
  await person.click(title());
  const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Title' });
  expect(field().value).toBe('A task in review');
  await person.clear(field());
  await person.type(field(), 'Another{Escape}');
  expect(rust.asked('rename_task')).toEqual([]);
  expect(document.activeElement).toBe(title());
  await fromHeader(person, 'Change the title');
  await person.clear(field());
  await person.type(field(), 'The cart{Enter}');
  expect(rust.asked('rename_task')).toEqual([{ task: 'review', title: 'The cart' }]);
});

test('a chat is deleted for good after asking, and the start takes its place', async () => {
  const chat = task('idle', { project: '', title: 'About dates' });
  const { rust, person } = await open({ load_state: state([chat]) }, false);
  await person.click(screen.getByRole('button', { name: /^About dates/ }));
  await fromHeader(person, 'Delete…');
  const ask = within(screen.getByRole('dialog', { name: 'Delete “About dates”?' }));
  expect(document.activeElement).toBe(ask.getByRole('button', { name: 'Keep it' }));
  rust.answer('delete_task', () => rust.answer('load_state', state([])));
  await person.click(ask.getByRole('button', { name: 'Delete' }));
  expect(rust.asked('delete_task')).toEqual([{ task: 'idle' }]);
  await waitFor(() => expect(start()).toBeTruthy());
  expect(screen.queryByRole('heading', { name: 'Chats' })).toBeNull();
});

test('what is not closed cannot be deleted, and its work is said to stay', async () => {
  const { person } = await open({ load_state: state([task('review'), done({ files: 1 })]) });
  await choose(person, 'A task in review');
  await fromHeader(person, 'Delete… Finish it or discard it first');
  expect(screen.queryByRole('dialog', { name: /^Delete/ })).toBeNull();
  await choose(person, 'A task in done');
  await fromHeader(person, 'Delete…');
  expect(screen.getByText(/Its work stays in the branch lacrax\/done\.$/)).toBeTruthy();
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

test('without any AI, it says so before anything else', async () => {
  await open({ program_info: programs({ claude: missing('claude_missing') }) }, false);
  expect(await screen.findByText('An AI is missing')).toBeTruthy();
});

test('whoever cannot go on comes before what only ended, and the one that waits longest first', async () => {
  const old = permission({ id: 'old', title: 'Old', since: Date.now() - 9e6 });
  const ended = task('review', { title: 'Ended', since: Date.now() - 9e7 });
  const tasks = [ended, task('question', { title: 'New' }), old, task('running')];
  await open({ load_state: state(tasks) }, false);
  const rows = within(screen.getByRole('region', { name: 'Need you' })).getAllByRole('button');
  expect(rows.map((row) => row.querySelector('b')!.textContent)).toEqual(['Old', 'New', 'Ended']);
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
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  const { rust, person } = await open({ load_state: state([permission()]) });
  await choose(person, 'A task in permission');
  clock.mockReturnValue((now += 600));
  await person.dblClick(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toHaveLength(1);
});

test('a press that was for something else does not decide', async () => {
  // Only what the page does by itself: nobody is scrolling
  let grows: () => void = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(told: () => void) {
        grows = told;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  const { rust, person } = await open({ load_state: state([permission()]) });
  const allow = () => person.click(decision().getByRole('button', { name: 'Allow' }));
  // The second click on the row that opened it lands here
  await allow();
  clock.mockReturnValue((now += 600));
  // Something above has just come, and the button is where another thing was
  grows();
  clock.mockReturnValue((now += 200));
  await allow();
  expect(rust.asked('answer_permission')).toEqual([]);
  clock.mockReturnValue((now += 400));
  await allow();
  expect(rust.asked('answer_permission')).toHaveLength(1);
  vi.unstubAllGlobals();
});

test('what changed has its place in the card before it is read', async () => {
  let answer: (changes: unknown) => void = () => {};
  await open({
    load_state: state([task('review', { id: 'room', files: 9, added: 9 })]),
    list_changes: () => new Promise((done) => (answer = done)),
  });
  const rows = () => decision().getAllByRole('listitem').length;
  const before = rows();
  expect(before).toBe(7);
  const all = Array.from({ length: 9 }, (_, i) => ({ path: `${i}.ts`, added: 1, removed: 0 }));
  await act(async () => answer(all));
  expect(await decision().findByRole('button', { name: '0.ts' })).toBeTruthy();
  expect(rows()).toBe(before);
});

test('changes that cannot be read still have their way in', async () => {
  await open({
    load_state: state([task('review', { id: 'unread', files: 2, added: 2 })]),
    list_changes: () => Promise.reject({ reason: 'git_failed', detail: 'it is locked' }),
  });
  await waitFor(() => expect(decision().queryAllByRole('listitem')).toEqual([]));
  expect(decision().getByRole('button', { name: 'See the changes' })).toBeTruthy();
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

test('what is sent under a permission denies it, and says so before', async () => {
  const { rust, person } = await open({ load_state: state([permission()]) });
  const warning = /^On sending it you deny this permission/;
  expect(screen.queryByText(warning)).toBeNull();
  await person.type(box(), 'use the test database');
  expect(screen.getByText(warning)).toBeTruthy();
  // Shift and Enter is one more line, as in every box
  await person.type(box(), '{Shift>}{Enter}{/Shift}');
  expect(rust.asked('answer_permission')).toEqual([]);
  await person.click(inMain().getByRole('button', { name: 'Deny and send' }));
  expect(rust.asked('answer_permission')).toEqual([
    {
      task: 'permission',
      request: 'request-1',
      allow: false,
      message: 'use the test database',
      always: false,
    },
  ]);
  await waitFor(() => expect(box().value).toBe(''));
});

test('what is written once the permission is in sight goes at once', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  const { rust, person } = await open({ load_state: state([task('running', { id: 'fast' })]) });
  rust.answer('load_state', state([permission({ id: 'fast' })]));
  await rust.tell('tasks');
  await screen.findByRole('region', { name: 'Pending decision' });
  clock.mockReturnValue((now += 100));
  await person.type(box(), 'Not that one{Enter}');
  expect(rust.asked('answer_permission')).toMatchObject([{ message: 'Not that one' }]);
});

test('a permission that comes while the person sends something is not denied by it', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  const { rust, person } = await open({ load_state: state([task('running', { id: 'one' })]) });
  await person.type(box(), 'And the tests');
  rust.answer('load_state', state([permission({ id: 'one' })]));
  await rust.tell('tasks');
  await screen.findByRole('region', { name: 'Pending decision' });
  clock.mockReturnValue((now += 300));
  await person.keyboard('{Enter}');
  expect(rust.asked('answer_permission')).toEqual([]);
  expect(box().value).toBe('And the tests');
  // Once there was time to read what it means now, it is what they want
  clock.mockReturnValue((now += 500));
  await person.keyboard('{Enter}');
  expect(rust.asked('answer_permission')).toMatchObject([{ allow: false }]);
});

test.each([
  ['Allow', 'running'],
  ['Stop', 'stopped'],
] as const)('what was written is not lost by pressing %s', async (name, status) => {
  const { rust, person } = await open({ load_state: state([permission({ id: name })]) });
  await person.type(box(), 'And then the tests');
  await person.click(inMain().getByRole('button', { name }));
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
  await person.type(box(), 'Neither{Enter}');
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

test('the decision is there before the conversation is, and does not move when it comes', async () => {
  let answer: (messages: Message[]) => void = () => {};
  await open({
    load_state: state([permission()]),
    conversation: () => new Promise((done) => (answer = done)),
  });
  expect(await screen.findByText('Loading the conversation…')).toBeTruthy();
  const button = decision().getByRole('button', { name: 'Allow' });
  // It is the last thing of the chat, and the box is out of it
  const chat = screen.getByRole('tabpanel');
  expect(chat.contains(button) && !chat.contains(box())).toBe(true);
  await act(async () => answer([]));
  expect(button.isConnected).toBe(true);
});

test('on deciding, the piece goes into its place', async () => {
  const { person } = await open({ load_state: state([permission()]) });
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  const card = screen.getByRole('region', { name: 'Pending decision' });
  await waitFor(() => expect(card.dataset.settled).toBe('true'));
});

test('a click repeated while the answer is slow does not approve the next request', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue((now += 1000));
  let saved: () => void = () => {};
  const asks = (request: string, since: number) => {
    const { decision } = permission();
    return state([permission({ since, decision: { ...decision, id: request, code: request } })]);
  };
  const { rust, person } = await open({
    load_state: asks('first', 1),
    answer_permission: () => new Promise<void>((done) => (saved = done)),
  });
  clock.mockReturnValue((now += 600));
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  clock.mockReturnValue((now += 900));
  await act(async () => saved());
  // The same agent asks for something else, in the same place
  rust.answer('load_state', asks('second', 2));
  await rust.tell('tasks');
  await waitFor(() => expect(decision().getByText('second')).toBeTruthy());
  clock.mockReturnValue((now += 300));
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toHaveLength(1);
  clock.mockReturnValue((now += 500));
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toMatchObject([
    { request: 'first' },
    { request: 'second' },
  ]);
});

test('the page of a project has only its tasks, and first what waits', async () => {
  const tasks = [
    task('done', { title: 'Closed' }),
    task('running', { title: 'Working' }),
    permission({ title: 'Waiting' }),
    task('review', { id: 'seen', title: 'To close', is_seen: true }),
    task('review', { project: 'blog' }),
  ];
  const { person } = await open({ load_state: state(tasks, { projects }) }, false);
  await person.click(sidebar().getByRole('button', { name: /^shop/ }));
  const rows = list().getAllByRole('button');
  const names = rows.map((row) => row.querySelector('b')!.textContent);
  expect(names).toEqual(['Waiting', 'Working', 'To close', 'Closed']);
  await person.click(sidebar().getByRole('button', { name: /^blog/ }));
  expect(list().getAllByRole('button')).toHaveLength(1);
  expect(list().getByText('A task in review')).toBeTruthy();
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
  await person.click(inMain().getByRole('button', { name: 'Send' }));
  expect(rust.asked('send_message')[0]).toMatchObject({ prompt: { text: 'Shorter names' } });
});

test('a working agent is written to, and what it has not read can be taken back', async () => {
  const doing = { verb: 'edit', text: 'src/cart.ts' } as const;
  const load_state = state([task('running', { doing })]);
  const { rust, person } = await open({ load_state }, false);
  await person.click(sidebar().getByRole('button', { name: /^shop/ }));
  expect(list().getByText('Edits cart.ts')).toBeTruthy();
  await person.click(list().getByRole('button'));
  // What is chosen for a message is not for the one it is on
  expect(inMain().queryByRole('button', { name: /^Model/ })).toBeNull();
  rust.answer('conversation', [message({ kind: 'said', text: 'And the tests', waiting: 'id-1' })]);
  await person.type(box(), 'And the tests{Enter}');
  expect(rust.asked('send_message')).toMatchObject([{ prompt: { text: 'And the tests' } }]);
  await waitFor(() => expect(box().value).toBe(''));
  await rust.tell('conversation', 'running');
  expect(await inMain().findByText('It reads it when this step ends')).toBeTruthy();
  // One more, without waiting for anything
  await person.type(box(), 'And the docs{Enter}');
  expect(rust.asked('send_message')).toHaveLength(2);
  await waitFor(() => expect(box().value).toBe(''));
  await person.type(box(), 'Also');
  rust.answer('take_back', { text: 'And the tests', images: [], attached: [] });
  await person.click(inMain().getByRole('button', { name: 'Remove' }));
  expect(rust.asked('take_back')).toEqual([{ task: 'running', said: 'id-1' }]);
  await waitFor(() => expect(box().value).toBe('And the tests\n\nAlso'));
  // When its agent was faster there is nothing to write again
  rust.answer('take_back', null);
  await person.click(inMain().getByRole('button', { name: 'Remove' }));
  expect(box().value).toBe('And the tests\n\nAlso');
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

test('what is written while a message is on its way stays in the box', async () => {
  const { rust, person } = await open({
    load_state: state([task('running', { id: 'on-its-way' })]),
  });
  let arrived: () => void = () => {};
  rust.answer('send_message', () => new Promise<void>((done) => (arrived = done)));
  await person.type(box(), 'And the tests{Enter}');
  await person.type(box(), ' Also the docs');
  await act(async () => arrived());
  await waitFor(() => expect(box().value).toBe('Also the docs'));
  expect(rust.asked('send_message')).toMatchObject([
    { prompt: { text: 'And the tests' }, atWork: true },
  ]);
});

test('what ended says what changed, and from there it is read and closed', async () => {
  const review = task('review', { title: 'With code', files: 8, added: 3 });
  const list_changes = Array.from({ length: 8 }, (_, i) => ({
    path: `src/${i}.ts`,
    added: i + 1,
    removed: 0,
  }));
  const { person } = await open({ load_state: state([review]), list_changes });
  expect(screen.getByRole('tab', { name: 'Conversation', selected: true })).toBeTruthy();
  const card = decision();
  expect(await card.findByText('2 files more')).toBeTruthy();
  await person.click(card.getByRole('button', { name: 'src/2.ts' }));
  expect(screen.getByRole('tab', { name: /^Changes/, selected: true })).toBeTruthy();
  // Reading the code, the way back to say yes is in sight
  await person.click(screen.getByRole('button', { name: 'It finished. Say if it is good' }));
  expect(decision().getByRole('button', { name: 'Mark as done' })).toBeTruthy();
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
  const { rust, person } = await open({
    load_state: state([permission()], { projects }),
    create_task: task('queued'),
  });
  const go = () => person.click(screen.getByRole('button', { name: 'New chat' }));
  await go();
  await person.click(start().getByRole('menuitemradio', { name: /^blog/ }));
  await person.type(start().getByRole('textbox'), 'Rework the prices');
  await person.click(screen.getByRole('button', { name: /^shop/ }));
  await go();
  expect(start().getByRole<HTMLTextAreaElement>('textbox').value).toBe('Rework the prices');
  rust.answer('load_state', state([permission(), task('queued')], { projects }));
  await person.click(start().getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[0]).toMatchObject({
    project: 'blog',
    prompt: { text: 'Rework the prices' },
  });
  await waitFor(() => expect(screen.queryByRole('main', { name: 'Start' })).toBeNull());
  await go();
  expect(start().getByRole<HTMLTextAreaElement>('textbox').value).toBe('');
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

test('an old task opens from a notice too', async () => {
  const old = task('done', { id: 'old', title: 'Old one', since: 1 });
  const { rust } = await open({ load_state: state([permission(), old]) }, false);
  await rust.tell('open-task', 'old');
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

test('a task that is done says where its work is, and that it was the person who said so', async () => {
  const review = task('review', { id: 'one', title: 'One', added: 3 });
  const { rust, person } = await open({ load_state: state([review]) });
  await person.click(decision().getByRole('button', { name: 'Mark as done' }));
  rust.answer('load_state', state([done({ id: 'one', title: 'One' })]));
  await rust.tell('tasks');
  expect(await screen.findByText('You marked it as done')).toBeTruthy();
  expect(opened()).toBe('One');
  await person.click(await inMain().findByRole('button', { name: 'Merge into develop' }));
  expect(rust.asked('merge_task')).toEqual([{ task: 'one', into: 'develop' }]);
});

test('closing a task with nothing in it only says so', async () => {
  const { rust, person } = await open({ load_state: state([task('stopped')]) });
  await person.click(decision().getByRole('button', { name: 'Cancel task' }));
  expect(rust.asked('close_task')).toEqual([{ task: 'stopped', done: false }]);
  rust.answer('load_state', state([task('cancelled', { id: 'stopped' })]));
  await rust.tell('tasks');
  expect(await screen.findByText('You cancelled it')).toBeTruthy();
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

const onGithub = { pull_offer: { repo: 'ana/shop', is_behind: false } };
const PULL = 'https://github.com/ana/shop/pull/12';
const pullDialog = (name = 'Create a PR') => within(screen.getByRole('dialog', { name }));

test('what is on its way has its shape, and its place, from the start', async () => {
  const never = () => new Promise(() => {});
  const load_state = state([done({ title: 'Fix the cart', added: 3 })]);
  const { rust, person } = await open({ load_state, ...onGithub, check_merge: never });
  const shape = (root: ReturnType<typeof within>, words: string) =>
    expect(root.getByText(words).closest('[aria-busy]'), words).toBeTruthy();
  // Whether it can be merged
  shape(inMain(), 'Loading…');
  rust.answer('discard_loss', never);
  await fromHeader(person, 'Discard the work…');
  const discard = within(screen.getByRole('dialog', { name: /^Discard the work of/ }));
  shape(discard, 'Looking at what would be lost…');
  await person.click(discard.getByRole('button', { name: 'Keep it' }));
  rust.answer('diagnosis', never);
  await person.keyboard('{Control>},{/Control}');
  await person.click(screen.getByRole('button', { name: 'See and copy' }));
  shape(within(await screen.findByRole('dialog', { name: 'Copy a diagnosis' })), 'Gathering it…');
});

test('a PR has its shape while GitHub answers', async () => {
  const check_pull = () => new Promise(() => {});
  const { person } = await open({ load_state: state([done()]), ...onGithub, check_pull });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  expect(pullDialog().getByText('Asking GitHub…').closest('[aria-busy]')).toBeTruthy();
});

test('the projects are in Connections before it is known where each one is', async () => {
  let arrived: (repos: unknown) => void = () => {};
  const project_repos = () => new Promise((done) => (arrived = done));
  const { person } = await open({ load_state: state([task('running')]), project_repos }, false);
  await person.keyboard('{Control>},{/Control}');
  await person.click(screen.getByRole('button', { name: 'Connections' }));
  const dialog = () => within(screen.getByRole('dialog', { name: 'Settings' }));
  const isTold = () => !!dialog().queryByText('It is not on GitHub.');
  expect(dialog().getByRole('heading', { name: 'Projects' })).toBeTruthy();
  expect(dialog().getByText('shop')).toBeTruthy();
  expect(isTold()).toBe(false);
  // What was seen before comes back at once, and it may not have one that was just added
  await act(async () => arrived([]));
  expect(isTold()).toBe(false);
  await person.click(dialog().getByRole('button', { name: 'General' }));
  await person.click(dialog().getByRole('button', { name: 'Connections' }));
  await act(async () => arrived([{ project: 'shop', repo: '' }]));
  expect(isTold()).toBe(true);
});

test('a PR is published as the person read it, and only when they press', async () => {
  const check_pull = pullCheck({}, { base: 'main' });
  const { rust, person } = await open({
    load_state: state([done({ title: 'Fix the cart' })]),
    ...onGithub,
    check_pull,
  });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  const title = await pullDialog().findByRole<HTMLInputElement>('textbox', { name: 'Title' });
  const text = pullDialog().getByRole<HTMLTextAreaElement>('textbox', { name: /^Text/ });
  expect([title.value, text.value]).toEqual(['Fix the cart', 'The cart keeps its prices.']);
  expect(document.activeElement).toBe(title);
  // Where it goes, who can read it and with whose account
  for (const words of ['ana/shop', 'Private', 'lacrax/done', 'main'])
    expect(pullDialog().getByText(words), words).toBeTruthy();
  expect(pullDialog().getByText(/published with your account ana/)).toBeTruthy();
  await person.clear(title);
  expect(pullDialog().getByRole<HTMLButtonElement>('button', { name: 'Create PR' }).disabled).toBe(
    true,
  );
  await person.type(title, 'Keep the prices');
  expect(rust.asked('publish_task')).toEqual([]);
  rust.answer('publish_task', () => {
    rust.answer('load_state', state([done({ pull_request: PULL })]));
  });
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect(rust.asked('publish_task')).toEqual([
    { task: 'done', seen: check_pull.target, title: 'Keep the prices', text: text.value },
  ]);
  expect(await screen.findByText('PR created.')).toBeTruthy();
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
  expect(screen.queryByRole('dialog', { name: 'Create a PR' })).toBeNull();
  await person.click(inMain().getByRole('button', { name: 'See it on GitHub' }));
  expect(rust.asked('open_link')).toEqual([{ url: PULL }]);
  // It can still go to the folder of the person
  expect(inMain().getByRole('button', { name: 'Merge into develop' })).toBeTruthy();
});

test('before publishing it says all that the person may not expect', async () => {
  const surprises = [
    /repository is public: anyone can read/,
    /2 commits of yours go with it/,
    /pre-push.* Lacrax does not run it/,
  ];
  const load_state = state([done()]);
  const check_pull = pullCheck({ own_commits: 2, skips_hook: true }, { is_public: true });
  const { rust, person } = await open({ load_state, ...onGithub, check_pull });
  const start = async () =>
    person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  await start();
  for (const words of surprises) expect(await pullDialog().findByText(words)).toBeTruthy();
  await person.click(pullDialog().getByRole('button', { name: 'Cancel' }));
  rust.answer('check_pull', pullCheck());
  await start();
  await pullDialog().findByRole('textbox', { name: 'Title' });
  for (const words of surprises) expect(pullDialog().queryByText(words)).toBeNull();
});

test('what was written for a PR is not lost when it fails or is closed', async () => {
  const { rust, person } = await open({
    load_state: state([done({ id: 'kept' })]),
    ...onGithub,
    publish_task: failure('pull_changed'),
  });
  const start = async () =>
    person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  const title = () => pullDialog().findByRole<HTMLInputElement>('textbox', { name: 'Title' });
  await start();
  await person.type(await title(), ', at last');
  rust.answer('check_pull', pullCheck({}, { is_public: true }));
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect((await pullDialog().findByRole('alert')).textContent).toMatch(/something changed/);
  // What is on screen is what changed, and pressing again sends that
  expect(await pullDialog().findByText('Public')).toBeTruthy();
  await person.click(pullDialog().getByRole('button', { name: 'Cancel' }));
  await start();
  expect((await title()).value).toBe('A task in done, at last');
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect(rust.asked('publish_task').at(-1)).toMatchObject({ seen: { is_public: true } });
});

test('a failure after closing the dialog is said too', async () => {
  let fail: (e: unknown) => void = () => {};
  const { person } = await open({
    load_state: state([done()]),
    ...onGithub,
    publish_task: () => new Promise((_, no) => (fail = no)),
  });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  await person.click(await pullDialog().findByRole('button', { name: 'Create PR' }));
  expect(pullDialog().getByRole('button', { name: 'Uploading…' })).toBeTruthy();
  // Nothing that looks like it could still be stopped
  expect(pullDialog().queryByRole('button', { name: 'Cancel' })).toBeNull();
  await person.click(pullDialog().getByRole('button', { name: 'Close' }));
  await act(async () => fail({ reason: 'push_failed', detail: 'GH013: it holds a secret' }));
  expect((await screen.findByRole('alert')).textContent).toContain('GH013');
});

test('without GitHub CLI or its session, it is connected from here', async () => {
  const { rust, person } = await open({
    load_state: state([done()]),
    ...onGithub,
    github_info: { state: 'missing', login: '' },
    project_repos: [{ project: 'shop', repo: 'ana/shop' }],
  });
  await person.click(await inMain().findByRole('button', { name: 'Connect GitHub' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }));
  expect(dialog.getByRole('heading', { name: 'Connections' })).toBeTruthy();
  expect(await dialog.findByText('Connect GitHub first')).toBeTruthy();
  await person.click(dialog.getByRole('button', { name: 'How to install it' }));
  expect(rust.asked('open_link')).toEqual([{ url: 'https://cli.github.com' }]);
  // Installed, the person comes back
  rust.answer('github_info', { state: 'signed_out', login: '' });
  dispatchEvent(new Event('focus'));
  await person.click(await dialog.findByRole('button', { name: 'Sign in' }));
  expect(rust.asked('sign_in_github')).toHaveLength(1);
  // The code is copied by GitHub CLI, and this is where it goes
  await waitFor(() =>
    expect(rust.asked('open_link').at(-1)).toEqual({ url: 'https://github.com/login/device' }),
  );
  rust.answer('github_info', { state: 'ready', login: 'ana' });
  dispatchEvent(new Event('focus'));
  expect(await dialog.findByText('Connected as ana, with GitHub CLI.')).toBeTruthy();
  expect(dialog.getByText('Ready for a PR')).toBeTruthy();
  await person.click(dialog.getByRole('button', { name: 'Close settings' }));
  expect(await inMain().findByRole('button', { name: 'Create a PR' })).toBeTruthy();
});

test('a session that ended in the meantime is connected from the dialog', async () => {
  const { person } = await open({
    load_state: state([done()]),
    ...onGithub,
    check_pull: failure('github_signed_out'),
  });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  await person.click(await pullDialog().findByRole('button', { name: 'Connect GitHub' }));
  expect(screen.queryByRole('dialog', { name: 'Create a PR' })).toBeNull();
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
});

test('GitHub is asked for nothing when the project is not there or its work is in', async () => {
  const { rust } = await open({ load_state: state([done()]) });
  await inMain().findByRole('button', { name: 'Merge into develop' });
  expect(inMain().queryByRole('button', { name: 'Create a PR' })).toBeNull();
  expect(rust.asked('github_info')).toEqual([]);
  rust.answer('pull_offer', { repo: 'ana/shop', is_behind: false });
  rust.answer('check_merge', { fit: 'merged', into: 'develop', files: [] });
  dispatchEvent(new Event('focus'));
  expect(await inMain().findByText(/already in develop/)).toBeTruthy();
  expect(inMain().queryByRole('button', { name: 'Create a PR' })).toBeNull();
});

const OFFERS = [
  'Merge into develop',
  'Create a PR',
  'Create another PR',
  'Upload the new work',
  'See it on GitHub',
  'Ask the agent to solve it',
];
test.each([
  ['open', false, /^Its PR is ana\/shop#12\.$/, ['Merge into develop']],
  ['open', true, /without what was done since/, ['Merge into develop', 'Upload the new work']],
  ['closed', false, /was closed without merging/, ['Merge into develop', 'Create another PR']],
  ['closed', true, /was closed without merging/, ['Merge into develop', 'Create another PR']],
  // Merged there and not here: doing it again would only clash with it later
  ['merged', false, /is already merged on GitHub/, []],
  ['merged', true, /was merged without what/, ['Merge into develop', 'Create another PR']],
] as const)('a PR that is %s (behind: %s) says it, and offers what is left', async (...given) => {
  const [pull_state, is_behind, words, offers] = given;
  await open({
    load_state: state([done({ pull_request: PULL })]),
    pull_offer: { repo: 'ana/shop', is_behind },
    pull_state,
  });
  expect(await inMain().findByText(words)).toBeTruthy();
  for (const name of OFFERS) {
    const isThere = name === 'See it on GitHub' || offers.some((offer) => offer === name);
    expect(!!inMain().queryByRole('button', { name }), name).toBe(isThere);
  }
});

test('what stops a merge is said with a PR too', async () => {
  await open({
    load_state: state([done({ pull_request: PULL })]),
    ...onGithub,
    check_merge: { fit: 'clash', into: 'develop', files: ['src/cart.ts'] },
  });
  const line = await inMain().findByText(/^Its PR is ana\/shop#12\. It clashes .*src\/cart\.ts/);
  expect(line).toBeTruthy();
  expect(inMain().getByRole('button', { name: 'Ask the agent to solve it' })).toBeTruthy();
});

test('a PR closed on GitHub is noticed on coming back, and another one can be made', async () => {
  const { rust, person } = await open({
    load_state: state([done({ pull_request: PULL })]),
    ...onGithub,
  });
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
  rust.answer('pull_state', 'closed');
  dispatchEvent(new Event('focus'));
  await person.click(await inMain().findByRole('button', { name: 'Create another PR' }));
  await pullDialog().findByRole('textbox', { name: 'Title' });
  rust.answer('publish_task', () => {
    rust.answer('pull_state', 'open');
    rust.answer('load_state', state([done({ pull_request: PULL.replace('12', '13') })]));
  });
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect(await inMain().findByText('Its PR is ana/shop#13.')).toBeTruthy();
});

test('without an answer of GitHub, the PR is still there and nobody is alarmed', async () => {
  await open({
    load_state: state([done({ pull_request: PULL })]),
    ...onGithub,
    pull_state: failure('github_silent'),
  });
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
  expect(inMain().getByRole('button', { name: 'Merge into develop' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('what is done after a PR is uploaded to it, with no words to write', async () => {
  const load_state = state([done({ pull_request: PULL })]);
  const check_pull = pullCheck({}, { url: PULL });
  const { rust, person } = await open({
    load_state,
    pull_offer: { repo: 'ana/shop', is_behind: true },
    check_pull,
  });
  expect(await inMain().findByText(/without what was done since/)).toBeTruthy();
  await person.click(inMain().getByRole('button', { name: 'Upload the new work' }));
  const dialog = pullDialog('Upload the new work');
  expect(await dialog.findByText(/It goes to ana\/shop#12, which is already open/)).toBeTruthy();
  expect(dialog.queryByRole('textbox')).toBeNull();
  rust.answer('pull_offer', { repo: 'ana/shop', is_behind: false });
  await person.click(dialog.getByRole('button', { name: 'Upload' }));
  expect(rust.asked('publish_task')).toMatchObject([{ task: 'done', seen: check_pull.target }]);
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
});

test('discarding what has a PR says that it stays on GitHub', async () => {
  const { person } = await open({ load_state: state([done({ pull_request: PULL })]) });
  await fromHeader(person, 'Discard the work…');
  expect(
    await screen.findByText(/What you uploaded stays on GitHub.* done after that is lost/),
  ).toBeTruthy();
  expect(screen.queryByText(/nowhere else/)).toBeNull();
});

test('discarding says what is lost, and at first keeps it', async () => {
  const { rust, person } = await open({ load_state: state([task('review', { added: 4 })]) });
  const start = () => fromHeader(person, 'Discard the work…');
  const dialog = () => within(screen.getByRole('dialog', { name: /^Discard the work of/ }));
  await start();
  // As it is now, and not the 4 of when its agent ended
  expect(await dialog().findByText(/12 new lines that are nowhere else/)).toBeTruthy();
  expect(document.activeElement).toBe(dialog().getByRole('button', { name: 'Keep it' }));
  await person.keyboard('{Enter}');
  expect(rust.asked('discard_task')).toEqual([]);
  await start();
  const gone = task('cancelled', { id: 'review', discarded: true });
  rust.answer('load_state', state([gone]));
  await person.click(dialog().getByRole('button', { name: 'Discard' }));
  expect(rust.asked('discard_task')).toEqual([{ task: 'review' }]);
  // What was said stays. There is nothing to go on with: its branch is gone
  expect(await inMain().findByText(/You discarded the work of this task\. To try/)).toBeTruthy();
  expect(inMain().queryByRole('textbox')).toBeNull();
  await person.click(inMain().getByRole('button', { name: 'More about this task' }));
  expect(screen.getByRole('menuitem', { name: 'Delete…' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: /^Discard/ })).toBeNull();
});

test('discarding only promises that the work is safe when it is', async () => {
  const merged = done({ merged_into: 'develop' });
  const { rust, person } = await open({ load_state: state([merged]) });
  const start = () => fromHeader(person, 'Discard the work…');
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
  expect(await inMain().findByRole('button', { name: 'Merge into develop' })).toBeTruthy();
});

test('the work of an agent that goes on is not discarded', async () => {
  const { person } = await open({ load_state: state([permission({ added: 3 })]) });
  await fromHeader(person, 'Discard the work… Stop it first');
  expect(screen.queryByRole('dialog', { name: /^Discard/ })).toBeNull();
});

test('an action that was cut short is not told as done', async () => {
  const cut = message({ kind: 'action', text: 'rm all', verb: 'run', unfinished: true });
  await open({ load_state: state([task('stopped')]), conversation: [cut] });
  // On its own row, and in the line that sums the turn up
  for (const text of await screen.findAllByText('rm all'))
    expect(text.closest('details')!.textContent).toMatch(/^Runs.*It did not finish/);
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
  await choose(person, 'A task in done');
  expect(screen.queryByRole('button', { name: 'Open in VS Code' })).toBeNull();
  await person.click(screen.getByRole('tab', { name: 'Files' }));
  expect(await screen.findByText(/as the agent left it/)).toBeTruthy();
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

const limits = [
  { kind: 'session', scope: '', used: 62, resets_at: Date.now() + 3600000, days: 0 },
  { kind: 'weekly_all', scope: '', used: 20, resets_at: Date.now() + 90000000, days: 0 },
];

test('the foot of the sidebar says what is used of Claude, and opens its page', async () => {
  const { person, rust } = await open({
    load_state: state([task('review')], { accounts: [claude({}, limits)] }),
  });
  expect(rust.asked('refresh_account')).toHaveLength(1);
  // The window that ends first, and not the week.
  const row = screen.getByRole('button', { name: /Claude.*62% used/ });
  await person.click(row);
  expect(screen.getByRole('heading', { level: 1, name: 'Your AIs' })).toBeTruthy();
  expect(screen.getByText('ana@example.com')).toBeTruthy();
  expect(screen.getByRole('meter', { name: 'Week' }).getAttribute('aria-valuenow')).toBe('20');
  await person.click(screen.getByRole('button', { name: 'Check now' }));
  expect(rust.asked('refresh_account')).toHaveLength(2);
  // Whatever opens a task leaves this page.
  await rust.tell('open-task', 'review');
  expect(screen.getByRole('heading', { level: 1, name: 'A task in review' })).toBeTruthy();
});

test('until it is known how each model did, nobody says that it did nothing', async () => {
  let answer: (value: unknown) => void = () => {};
  const model_records = () => new Promise((done) => (answer = done));
  const { person } = await open({ model_records }, false);
  await person.click(sidebar().getByRole('button', { name: /^Claude/ }));
  expect(screen.getByRole('table').textContent).not.toContain('None yet');
  await act(async () => answer([]));
  expect(screen.getByRole('table').textContent).toContain('None yet');
});

test('each model says how it did with what the person approved', async () => {
  const model_records = [
    { model: 'claude-opus-5-5', tasks: 2, first_try: 1 },
    { model: 'claude-opus-5-5-20261001', tasks: 3, first_try: 3 },
  ];
  const { person } = await open({ load_state: state([], { accounts: [claude()] }), model_records });
  await person.click(screen.getByRole('button', { name: /^Claude/ }));
  expect((await screen.findByRole('row', { name: /Opus 5\.5/ })).textContent).toMatch(/54 of 5$/);
  expect(screen.getByRole('row', { name: /Haiku 4\.5/ }).textContent).toContain('None yet');
});

test('without a session, Claude Code opens its own sign-in, and coming back checks it', async () => {
  const signedOut = claude({ signed_in: false, email: '', plan: '' });
  const { person, rust } = await open({
    load_state: state([task('review')], { accounts: [signedOut] }),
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
  expect(screen.getByRole('button', { name: /^shop/ })).toBeTruthy();
  await person.keyboard('{Control>}b{/Control}');
  expect(saved()).not.toContain('sidebar');
  expect(screen.getByRole('button', { name: 'Fold the sidebar' })).toBeTruthy();
});

test('each section of the sidebar folds on its own', async () => {
  const { person, saved } = await openKeeping();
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

test('next to the clock it says how many wait, who works and what is used of each plan', async () => {
  const tasks = ['One', 'Two'].map((id) => permission({ id }));
  const accounts = [
    claude({}, [{ ...limits[0]!, used: 82 }, limits[1]!]),
    codex({}, [{ ...limits[1]!, used: 12 }]),
  ];
  const { rust } = await open({
    load_state: state([...tasks, task('running')], { accounts }),
    program_info: programs({ codex: program('0.180.0') }),
  });
  const said = () => rust.asked('update_tray').at(-1)!.words as TrayWords;
  await waitFor(() => expect(rust.asked('update_tray')).not.toEqual([]));
  expect(said()).toEqual({
    tip: 'Lacrax: 2 tasks wait for you, 1 agent working',
    theme: 'dark',
    language: 'en',
    waiting: '2 waiting',
    open: 'Open Lacrax',
    new_task: 'New chat',
    plans: [
      {
        ai: 'claude',
        name: 'Claude',
        used: 0.82,
        // Near the end, also when it is back: with its hour if it is today.
        words: `82% used, back ${formatMoment(limits[0]!.resets_at, true)}`,
        tone: 'amber',
      },
      { ai: 'codex', name: 'Codex', used: 0.12, words: '12% used', tone: 'muted' },
    ],
    update: '',
    quit: 'Quit Lacrax',
  });
  const times = rust.asked('update_tray').length;
  await rust.tell('tasks');
  await waitFor(() => expect(rust.asked('load_state').length).toBeGreaterThan(1));
  expect(rust.asked('update_tray')).toHaveLength(times);
  rust.answer('load_state', state([task('running')]));
  await rust.tell('tasks');
  await waitFor(() =>
    expect(said()).toMatchObject({ tip: 'Lacrax: 1 agent working', waiting: '' }),
  );
});

test('what the icon says last is what happened last, however slow Windows is', async () => {
  const shown: (() => void)[] = [];
  const { rust } = await open({
    load_state: state([permission()]),
    update_tray: () => new Promise<void>((done) => shown.push(done)),
  });
  for (const status of ['review', 'question', 'running'] as const) {
    rust.answer('load_state', state([task(status)]));
    await rust.tell('tasks');
    await screen.findAllByText(`A task in ${status}`);
  }
  expect(shown).toHaveLength(1);
  await act(async () => shown[0]!());
  await waitFor(() => expect(shown).toHaveLength(2));
  expect(rust.asked('update_tray').at(-1)).toMatchObject({ words: { waiting: '' } });
});

test('a version that is ready can be asked for next to the clock', async () => {
  const { rust } = await open({ load_state: state([permission()]), check_update: '0.2.0' });
  await waitFor(() =>
    expect(rust.asked('update_tray').at(-1)).toMatchObject({
      words: { update: 'Restart with version 0.2.0' },
    }),
  );
  await rust.tell('cue', 'update');
  expect(rust.asked('install_update')).toEqual([{ task: 'permission' }]);
});

test('from the clock it opens on what waits, and leaves alone who is already on it', async () => {
  const tasks = ['One', 'Two'].map((title, since) => permission({ id: title, title, since }));
  const { rust, person } = await open({ load_state: state([...tasks, task('running')]) });
  await choose(person, 'A task in running');
  await rust.tell('cue', 'open');
  await waitFor(() => expect(opened()).toBe('One'));
  await person.click(sidebar().getByRole('button', { name: /^Two/ }));
  await rust.tell('cue', 'open');
  expect(opened()).toBe('Two');
  await rust.tell('cue', 'new_task');
  expect(await screen.findByRole('main', { name: 'Start' })).toBeTruthy();
});

test('from the plan of an AI next to the clock, its page opens', async () => {
  const { rust } = await open({ load_state: state([permission()]) });
  await rust.tell('cue', 'ais');
  expect(await screen.findByRole('heading', { level: 1, name: 'Your AIs' })).toBeTruthy();
  // There is no task there, whatever was open before.
  await rust.tell('cue', 'open');
  await waitFor(() => expect(opened()).toBe('A task in permission'));
});

test('the first time the window closes, a notice says that Lacrax is still there', async () => {
  const { rust } = await open();
  await rust.tell('cue', 'stays');
  expect(rust.asked('notify')).toMatchObject([
    { task: '', project: '', title: 'Lacrax is still open, next to the clock' },
  ]);
});

test('quitting with agents at work says that they stop, and only then stops them', async () => {
  const tasks = [permission(), task('running'), task('queued'), task('review')];
  const { rust, person } = await open({
    load_state: state(tasks),
    quit: () => new Promise(() => {}),
  });
  await rust.tell('cue', 'leaving');
  const dialog = within(await screen.findByRole('dialog', { name: '2 agents are still active' }));
  expect(rust.asked('quit')).toEqual([]);
  await person.click(dialog.getByRole('button', { name: 'Stop and quit' }));
  expect(rust.asked('quit')).toHaveLength(1);
  // They stop one by one, and what it says does not change under the eyes of the person
  rust.answer('load_state', state([task('stopped')]));
  await rust.tell('tasks');
  await waitFor(() => expect(sidebar().getByText('A task in stopped')).toBeTruthy());
  expect(dialog.getByRole('heading').textContent).toBe('2 agents are still active');
  const waits = dialog.getByRole<HTMLButtonElement>('button', { name: 'Stopping…' });
  expect(waits.disabled).toBe(true);
});

test('whoever thinks twice about quitting goes on next to the clock, or where they were', async () => {
  const { rust, person } = await open({ load_state: state([task('running')]) });
  const name = '1 agent is still active';
  const leaving = async () => {
    await rust.tell('cue', 'leaving');
    return screen.findByRole('dialog', { name });
  };
  await person.click(
    within(await leaving()).getByRole('button', { name: 'Stay next to the clock' }),
  );
  expect(rust.asked('stay_open')).toHaveLength(1);
  expect(screen.queryByRole('dialog', { name })).toBeNull();
  fireEvent(await leaving(), new Event('cancel', { cancelable: true }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
  expect(rust.asked('stay_open')).toHaveLength(1);
  expect(rust.asked('quit')).toEqual([]);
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
