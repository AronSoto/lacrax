import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { TrayWords } from '@lacrax/lib/api';
import {
  claude,
  codex,
  limits,
  permission,
  program,
  programs,
  state,
  task,
} from '@lacrax/test/backend';
import { moveClock } from '@lacrax/test/clock';
import { choose, open, opened, sidebar } from '@lacrax/test/window';
import { formatMoment } from '@lacrax/utils/format';

moveClock();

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
