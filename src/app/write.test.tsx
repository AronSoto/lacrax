import { act, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { message, permission, state, task } from '@lacrax/test/backend';
import { moveClock, stopClock } from '@lacrax/test/clock';
import { box, choose, decision, inMain, list, open, sidebar } from '@lacrax/test/window';

moveClock();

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
  const clock = stopClock();
  const { rust, person } = await open({ load_state: state([task('running', { id: 'fast' })]) });
  rust.answer('load_state', state([permission({ id: 'fast' })]));
  await rust.tell('tasks');
  await screen.findByRole('region', { name: 'Pending decision' });
  clock.pass(100);
  await person.type(box(), 'Not that one{Enter}');
  expect(rust.asked('answer_permission')).toMatchObject([{ message: 'Not that one' }]);
});

test('a permission that comes while the person sends something is not denied by it', async () => {
  const clock = stopClock();
  const { rust, person } = await open({ load_state: state([task('running', { id: 'one' })]) });
  await person.type(box(), 'And the tests');
  rust.answer('load_state', state([permission({ id: 'one' })]));
  await rust.tell('tasks');
  await screen.findByRole('region', { name: 'Pending decision' });
  clock.pass(300);
  await person.keyboard('{Enter}');
  expect(rust.asked('answer_permission')).toEqual([]);
  expect(box().value).toBe('And the tests');
  // Once there was time to read what it means now, it is what they want
  clock.pass(500);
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
