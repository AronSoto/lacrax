import { act, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { permission, state, task } from '@lacrax/test/backend';
import { moveClock } from '@lacrax/test/clock';
import { decision, list, open, openKeeping, opened, projects, sidebar } from '@lacrax/test/window';

moveClock();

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
