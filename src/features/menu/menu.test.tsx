import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from '@lacrax/app/App';
import type { AppState } from '@lacrax/lib/api';
import {
  agent,
  backend,
  fromHeader,
  permission,
  project,
  settings,
  state,
  task,
} from '@lacrax/test/backend';

// This clock moves on its own, and never back between tests
let now = Date.now() + 2e8;
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

const chat = task('idle', { id: 'chat', project: '', title: 'About dates', is_seen: true });
const done = task('done', { title: 'The filter' });

async function open(change: Partial<AppState> = {}, answers: Record<string, unknown> = {}) {
  const load_state = state([task('review'), done, chat], { agents: [agent()], ...change });
  const rust = backend({ load_state, ...answers });
  render(<App />);
  await screen.findByRole('button', { name: /^New chat/ });
  return { rust, person: userEvent.setup() };
}
type Person = Awaited<ReturnType<typeof open>>['person'];
const side = () => within(screen.getAllByRole('complementary')[0]!);
const row = (name: RegExp) => side().getByRole('button', { name });
const rightClick = (el: Element) =>
  fireEvent.contextMenu(el, { button: 2, clientX: 40, clientY: 90 });
const lines = () => screen.queryAllByRole('menuitem').map((x) => x.textContent);
const press = (person: Person, name: string | RegExp) =>
  person.click(screen.getByRole('menuitem', { name }));
const dialog = (name: RegExp) => within(screen.getByRole('dialog', { name }));
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });

const OF_AN_AGENT = [
  'Ask it for something',
  'Configure',
  'Change its name',
  'Duplicate',
  'Pin to the top',
  'Delete the agent…',
];

test('the right button, the three dots and its page have the same list, one at a time', async () => {
  const { person } = await open();
  // The box of the start has menus of its own, and here they are always in sight
  await person.click(row(/^About dates/));
  const others = lines().length;
  const own = () => lines().slice(others);
  rightClick(row(/^Mara/));
  expect(own()).toEqual(OF_AN_AGENT);
  expect(screen.getByRole('menu', { name: 'More about Mara' })).toBeTruthy();
  rightClick(row(/^About dates/));
  expect(own()).toEqual(['Change the title', 'Pin to the top', 'Open its folder', 'Delete…']);
  const dots = side().getByRole('button', { name: 'More about Mara' });
  await person.click(dots);
  expect(own()).toEqual(OF_AN_AGENT);
  expect(dots.getAttribute('aria-expanded')).toBe('true');
  // The same dots close it: pressing them is pressing outside of it
  await person.click(dots);
  expect(own()).toEqual(OF_AN_AGENT);
  await press(person, 'Configure');
  expect(await screen.findByText('You are changing how Mara is.')).toBeTruthy();
  const before = lines().length;
  const page = within(screen.getByRole('main'));
  await person.click(page.getByRole('button', { name: 'More about this agent' }));
  expect(lines().slice(before)).toEqual(OF_AN_AGENT);
});

test.each([
  [
    'an agent that nobody created',
    /^Mara/,
    { agents: [agent({ is_draft: true, builder: 'claude' })] },
    ['Stop', 'Discard the agent…'],
  ],
  [
    'a project',
    /^shop/,
    {},
    [
      'New task here',
      'See its details',
      'Open in VS Code',
      'Open the folder',
      'See on GitHubLooking for it…',
      'Change its name',
      'Pin to the top',
      'Remove from Lacrax…',
    ],
  ],
  [
    'an open task',
    /^A task in review/,
    {},
    [
      'Change the title',
      'Save it to repeat it',
      'Open in VS Code',
      'Copy the name of the branch',
      'Delete…Finish it or discard it first',
      'Discard the work…',
    ],
  ],
  [
    'a closed task',
    /^The filter/,
    {},
    [
      'Change the title',
      'Save it to repeat it',
      'Copy the name of the branch',
      'Delete…',
      'Discard the work…',
    ],
  ],
] as const)('what can be done with %s', async (_, name, change, expected) => {
  await open(change as Partial<AppState>);
  const others = lines().length;
  rightClick(row(name));
  expect(lines().slice(others)).toEqual(expected);
});

test('what cannot be done says why, and pressing it does nothing', async () => {
  const { rust, person } = await open({ tasks: [{ ...chat, status: 'running' }] });
  rightClick(row(/^About dates/));
  const off = screen.getByRole('menuitem', { name: 'Delete… Stop the chat first' });
  expect(off.getAttribute('aria-disabled')).toBe('true');
  await person.click(off);
  expect(screen.queryByRole('dialog', { name: /^Delete/ })).toBeNull();
  expect(rust.asked('delete_task')).toEqual([]);
});

test('with the key for it, the menu opens under what has the focus', async () => {
  await open();
  const one = row(/^Mara/);
  const at = { x: 10, y: 200, width: 210, height: 32 };
  vi.spyOn(one.parentElement!, 'getBoundingClientRect').mockReturnValue(at as DOMRect);
  // That is how a browser tells it: with no button, and wherever the mouse was left
  fireEvent.contextMenu(one, { button: 0, clientX: 900, clientY: 5 });
  const menu = screen.getByRole('menu', { name: 'More about Mara' });
  const { style } = menu.previousElementSibling as HTMLElement;
  expect([style.left, style.top, style.height]).toEqual(['10px', '200px', '32px']);
});

test('a name is changed in its own row: Enter keeps it, and Escape does not', async () => {
  const { rust, person } = await open();
  const rename = async (what: RegExp, line: string) => {
    row(what).focus();
    rightClick(row(what));
    await press(person, line);
  };
  await rename(/^shop/, 'Change its name');
  expect(field('Name').value).toBe('shop');
  expect(document.activeElement).toBe(field('Name'));
  await person.keyboard('Another{Escape}');
  expect(rust.asked('rename_project')).toEqual([]);
  expect(row(/^shop/)).toBeTruthy();
  await rename(/^shop/, 'Change its name');
  await person.keyboard('My shop{Enter}');
  expect(rust.asked('rename_project')).toEqual([{ project: 'shop', name: 'My shop' }]);
  // Of an agent only its name: what it is for and its face stay
  await rename(/^Mara/, 'Change its name');
  await person.keyboard('Noa{Enter}');
  expect(rust.asked('set_agent_look')).toEqual([
    { agent: 'mara', name: 'Noa', job: 'Texts', face: 'mara' },
  ]);
  // Going somewhere else keeps it, once
  await rename(/^About dates/, 'Change the title');
  await person.keyboard('Dates');
  await person.click(row(/^New chat/));
  expect(rust.asked('rename_task')).toEqual([{ task: 'chat', title: 'Dates' }]);
  // With nothing written, it is as it was
  await rename(/^shop/, 'Change its name');
  await person.keyboard('{Backspace}{Enter}');
  expect(rust.asked('rename_project')).toHaveLength(1);
});

test('in the page of a project, its tasks and its own name are changed right there', async () => {
  const { rust, person } = await open();
  await person.click(row(/^shop/));
  const list = within(screen.getByRole('region', { name: 'Tasks' }));
  rightClick(list.getByRole('button', { name: /^The filter/ }));
  await press(person, 'Change the title');
  // Not also in the sidebar, where it is too
  expect(screen.getAllByRole('textbox', { name: 'Title' })).toHaveLength(1);
  expect(list.getByRole('textbox', { name: 'Title' })).toBeTruthy();
  await person.keyboard('Dates{Enter}');
  expect(rust.asked('rename_task')).toEqual([{ task: 'done', title: 'Dates' }]);
  await fromHeader(person, 'Change its name');
  await person.keyboard('My shop{Enter}');
  expect(rust.asked('rename_project')).toEqual([{ project: 'shop', name: 'My shop' }]);
});

test('with only its icon in sight, a name is changed in its page', async () => {
  const { rust, person } = await open({ settings: { ...settings, folded: ['sidebar'] } });
  rightClick(row(/^Mara/));
  await press(person, 'Change its name');
  // And not in the box to ask it for something, which is also there
  expect(document.activeElement).toBe(within(screen.getByRole('main')).getByLabelText('Name'));
  await person.keyboard('Noa{Enter}');
  expect(rust.asked('set_agent_look')).toMatchObject([{ agent: 'mara', name: 'Noa' }]);
});

test('what is pinned goes first in its part, says so, and can be let go', async () => {
  const chats = Array.from({ length: 7 }, (_, i) => ({
    ...chat,
    id: `${i}`,
    title: `Chat ${i}`,
    since: 10 - i,
    is_pinned: i === 6,
  }));
  const { rust, person } = await open({
    tasks: chats,
    projects: [project({ id: 'blog', name: 'blog' }), project({ is_pinned: true })],
    agents: [agent({ id: 'noa', name: 'Noa' }), agent({ is_pinned: true })],
  });
  const names = (name: RegExp) => side().getAllByRole('button', { name });
  expect(names(/^(Mara|Noa)/).map((x) => x.textContent)).toEqual(['Mara TextsPinned', 'Noa Texts']);
  expect(names(/^(shop|blog)/)[0]!.getAttribute('aria-label')).toBe('shop, Pinned');
  // Also the oldest one, that would not fit
  expect(names(/^Chat \d/).map((x) => x.textContent!.slice(0, 6))).toEqual([
    'Chat 6',
    ...[0, 1, 2, 3].map((i) => `Chat ${i}`),
  ]);
  rightClick(row(/^Mara/));
  await press(person, 'Unpin');
  rightClick(row(/^Chat 1/));
  await press(person, 'Pin to the top');
  expect(rust.asked('pin')).toEqual([
    { what: 'agent', id: 'mara', on: false },
    { what: 'task', id: '1', on: true },
  ]);
});

test('a project with open tasks is not removed: it says how many, and leads to them', async () => {
  const { rust, person } = await open({ tasks: [task('review'), permission(), done] });
  rightClick(row(/^shop/));
  await press(person, 'Remove from Lacrax…');
  const ask = dialog(/^shop cannot be removed yet/);
  expect(ask.getByText(/^It has 2 open tasks\./)).toBeTruthy();
  await person.click(ask.getByRole('button', { name: 'See its tasks' }));
  expect(screen.getByRole('main', { name: 'shop' })).toBeTruthy();
  expect(rust.asked('remove_project')).toEqual([]);
});

test('removing a project says what stays, and leaves its page', async () => {
  const { rust, person } = await open({ tasks: [done] });
  await person.click(row(/^shop/));
  await fromHeader(person, 'Remove from Lacrax…');
  const ask = () => dialog(/^Remove shop from Lacrax/);
  expect(document.activeElement).toBe(ask().getByRole('button', { name: 'Keep it' }));
  expect(ask().getByText('Your folder and its branches stay as they are.')).toBeTruthy();
  expect(ask().getByText(/^Its tasks are no longer seen/)).toBeTruthy();
  await person.click(ask().getByRole('button', { name: 'Keep it' }));
  expect(rust.asked('remove_project')).toEqual([]);
  await fromHeader(person, 'Remove from Lacrax…');
  rust.answer('remove_project', () => rust.answer('load_state', state([], { projects: [] })));
  await person.click(ask().getByRole('button', { name: 'Remove' }));
  expect(rust.asked('remove_project')).toEqual([{ project: 'shop' }]);
  expect(await screen.findByRole('main', { name: 'Start' })).toBeTruthy();
  expect(side().getByText('No projects yet.')).toBeTruthy();
});

test('deleting from the sidebar leaves the keyboard somewhere, and the page as it was', async () => {
  const { rust, person } = await open();
  await person.click(row(/^shop/));
  row(/^About dates/).focus();
  rightClick(row(/^About dates/));
  await press(person, 'Delete…');
  rust.answer('delete_task', () => rust.answer('load_state', state([done])));
  await person.click(dialog(/^Delete “About dates”/).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Delete/ })).toBeNull());
  const page = within(screen.getByRole('main', { name: 'shop' }));
  await waitFor(() => expect(document.activeElement).toBe(page.getByRole('textbox')));
});

test('a copy of an agent opens where it is changed', async () => {
  const copy = agent({ id: 'copy', name: 'Mara 2' });
  const { rust, person } = await open();
  rust.answer('duplicate_agent', () => {
    rust.answer('load_state', state([], { agents: [agent(), copy] }));
    return 'copy';
  });
  rightClick(row(/^Mara/));
  await press(person, 'Duplicate');
  expect(rust.asked('duplicate_agent')).toEqual([{ agent: 'mara' }]);
  expect(await screen.findByText('You are changing how Mara 2 is.')).toBeTruthy();
});

test('one that is being built can be stopped or thrown away from its row', async () => {
  const { rust, person } = await open({ agents: [agent({ is_draft: true, builder: 'claude' })] });
  rightClick(row(/^Mara/));
  await press(person, 'Stop');
  expect(rust.asked('stop_agent')).toEqual([{ agent: 'mara' }]);
  rightClick(row(/^Mara/));
  await press(person, 'Discard the agent…');
  await person.click(dialog(/^Discard Mara/).getByRole('button', { name: 'Discard' }));
  expect(rust.asked('delete_agent')).toEqual([{ agent: 'mara' }]);
});

test('a project is opened from its row, in its page, on this PC and on GitHub', async () => {
  const project_repos = [{ project: 'shop', repo: 'ana/shop' }];
  const { rust, person } = await open({}, { project_repos });
  rightClick(row(/^shop/));
  await person.click(await screen.findByRole('menuitem', { name: 'See on GitHub ana/shop' }));
  expect(rust.asked('open_link')).toEqual([{ url: 'https://github.com/ana/shop' }]);
  rightClick(row(/^shop/));
  await press(person, 'Open the folder');
  expect(rust.asked('open_project_folder')).toEqual([{ project: 'shop' }]);
  rightClick(row(/^shop/));
  await press(person, 'See its details');
  expect(await screen.findByRole('complementary', { name: 'Details' })).toBeTruthy();
  // One that is nowhere else says so, in the same place
  rust.answer('project_repos', [{ project: 'shop', repo: '' }]);
  rightClick(row(/^shop/));
  const off = await screen.findByRole('menuitem', { name: /^See on GitHub It lives only/ });
  expect(off.getAttribute('aria-disabled')).toBe('true');
});

test('what is asked before discarding is always about the task as it is now', async () => {
  const { rust, person } = await open({ tasks: [done] });
  rightClick(row(/^The filter/));
  await press(person, 'Discard the work…');
  const ask = dialog(/^Discard the work of/);
  expect(await ask.findByText(/12 new lines that are nowhere else/)).toBeTruthy();
  // Its PR, which was on its way, arrives with the question open
  const pull_request = 'https://github.com/ana/shop/pull/12';
  rust.answer('load_state', state([{ ...done, pull_request }]));
  await rust.tell('tasks');
  expect(await ask.findByText(/What you uploaded stays on GitHub/)).toBeTruthy();
});

test('going to write somewhere else ends the name, and keeps what was written', async () => {
  const { rust, person } = await open();
  rightClick(row(/^shop/));
  await press(person, 'Change its name');
  await person.keyboard('My shop{Control>}n{/Control}');
  const start = within(screen.getByRole('main', { name: 'Start' }));
  expect(document.activeElement).toBe(start.getByRole('textbox'));
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  expect(rust.asked('rename_project')).toEqual([{ project: 'shop', name: 'My shop' }]);
});

test('what was written for a project that is gone is a chat, as the box says', async () => {
  const chosen = task('running', { id: 'new', project: '', title: 'hello' });
  const { rust, person } = await open({ tasks: [] }, { create_task: chosen });
  const start = () => within(screen.getByRole('main', { name: 'Start' }));
  await person.click(start().getByRole('menuitemradio', { name: /^shop/ }));
  await person.type(start().getByRole('textbox'), 'hello');
  rightClick(row(/^shop/));
  await press(person, 'Remove from Lacrax…');
  rust.answer('remove_project', () => rust.answer('load_state', state([], { projects: [] })));
  await person.click(dialog(/^Remove shop/).getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(side().queryByRole('button', { name: /^shop/ })).toBeNull());
  await person.click(start().getByRole('button', { name: 'Send' }));
  expect(rust.asked('create_task')).toMatchObject([{ project: '', prompt: { text: 'hello' } }]);
});
