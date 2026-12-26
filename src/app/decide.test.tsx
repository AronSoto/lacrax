import { act, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Decision, Message } from '@lacrax/lib/api';
import { message, permission, state, task } from '@lacrax/test/backend';
import { moveClock, stopClock } from '@lacrax/test/clock';
import {
  box,
  choose,
  decision,
  inMain,
  open,
  opened,
  projects,
  sidebar,
} from '@lacrax/test/window';

moveClock();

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
  const clock = stopClock();
  const { rust, person } = await open({ load_state: state([permission()]) });
  await choose(person, 'A task in permission');
  clock.pass(600);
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
  const clock = stopClock();
  const { rust, person } = await open({ load_state: state([permission()]) });
  const allow = () => person.click(decision().getByRole('button', { name: 'Allow' }));
  // The second click on the row that opened it lands here
  await allow();
  clock.pass(600);
  // Something above has just come, and the button is where another thing was
  grows();
  clock.pass(200);
  await allow();
  expect(rust.asked('answer_permission')).toEqual([]);
  clock.pass(400);
  await allow();
  expect(rust.asked('answer_permission')).toHaveLength(1);
  vi.unstubAllGlobals();
});

test('a click repeated while the answer is slow does not approve the next request', async () => {
  const clock = stopClock();
  let saved: () => void = () => {};
  const asks = (request: string, since: number) => {
    const { decision } = permission();
    return state([permission({ since, decision: { ...decision, id: request, code: request } })]);
  };
  const { rust, person } = await open({
    load_state: asks('first', 1),
    answer_permission: () => new Promise<void>((done) => (saved = done)),
  });
  clock.pass(600);
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  clock.pass(900);
  await act(async () => saved());
  // The same agent asks for something else, in the same place
  rust.answer('load_state', asks('second', 2));
  await rust.tell('tasks');
  await waitFor(() => expect(decision().getByText('second')).toBeTruthy());
  clock.pass(300);
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toHaveLength(1);
  clock.pass(500);
  await person.click(decision().getByRole('button', { name: 'Allow' }));
  expect(rust.asked('answer_permission')).toMatchObject([
    { request: 'first' },
    { request: 'second' },
  ]);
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

test('an action that was cut short is not told as done', async () => {
  const cut = message({ kind: 'action', text: 'rm all', verb: 'run', unfinished: true });
  await open({ load_state: state([task('stopped')]), conversation: [cut] });
  // On its own row, and in the line that sums the turn up
  for (const text of await screen.findAllByText('rm all'))
    expect(text.closest('details')!.textContent).toMatch(/^Runs.*It did not finish/);
});
