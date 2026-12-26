import { screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { failure, fromHeader, permission, state, task } from '@lacrax/test/backend';
import { moveClock } from '@lacrax/test/clock';
import { choose, decision, done, inMain, open, opened, start } from '@lacrax/test/window';

moveClock();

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

test('work that cannot be saved is not closed, and it says so', async () => {
  const close_task = failure('work_not_saved', 'new.txt: Permission denied');
  const { person } = await open({ load_state: state([task('review')]), close_task });
  await person.click(decision().getByRole('button', { name: 'Mark as done' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/still open.*new\.txt/);
  expect(decision().getByRole('button', { name: 'Mark as done' })).toBeTruthy();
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

test('work that is only an image can be merged too', async () => {
  await open({ load_state: state([task('done', { files: 1 })]) });
  expect(await inMain().findByRole('button', { name: 'Merge into develop' })).toBeTruthy();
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

test('the work of an agent that goes on is not discarded', async () => {
  const { person } = await open({ load_state: state([permission({ added: 3 })]) });
  await fromHeader(person, 'Discard the work… Stop it first');
  expect(screen.queryByRole('dialog', { name: /^Discard/ })).toBeNull();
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
