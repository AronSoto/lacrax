import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Task } from '@lacrax/lib/api';
import {
  backend,
  claude,
  codex,
  failure,
  goToTasks,
  missing,
  program,
  programs,
  settings,
  state,
  task,
} from '@lacrax/test/backend';
import { App } from './App';

// Clicks wait 700 ms after a decision: this clock moves on its own, and never back between tests
let now = Date.now();
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

const inAnHour = () => Date.now() + 3600000;
const month = (used: number) => [
  { kind: 'window', scope: '', used, resets_at: inAnHour(), days: 30 },
];
const both = { program_info: programs({ codex: program('0.180.0') }) };

async function open(tasks: Task[], answers: Record<string, unknown> = {}, change = {}) {
  const accounts = [claude(), codex({}, month(82))];
  const rust = backend({ load_state: state(tasks, { accounts, ...change }), ...both, ...answers });
  render(<App />);
  await screen.findByRole('heading', { name: 'Projects' });
  goToTasks();
  return { rust, person: userEvent.setup() };
}
const sidebar = () =>
  within(within(screen.getByRole('complementary')).getByRole('region', { name: 'Your AIs' }));
const decision = () => within(screen.getByRole('region', { name: 'Pending decision' }));

test('each AI has its place, with what is used of it', async () => {
  const { person, rust } = await open([task('running', { ai: 'codex' })]);
  expect(sidebar().getByText('Claude')).toBeTruthy();
  await person.click(sidebar().getByRole('button', { name: /Codex.*82% used/ }));
  const card = within(screen.getByRole('article', { name: 'Codex' }));
  expect(card.getByText('ana@example.org')).toBeTruthy();
  expect(card.getByText('Free account')).toBeTruthy();
  expect(card.getByRole('meter', { name: '30 days' }).getAttribute('aria-valuenow')).toBe('82');
  const before = rust.asked('refresh_account').length;
  await person.click(card.getByRole('button', { name: 'Check now' }));
  expect(rust.asked('refresh_account').slice(before)).toEqual([{ ai: 'codex' }]);
  // Each model with those of its AI.
  expect(screen.getByRole('row', { name: /GPT-6-Luna/ })).toBeTruthy();
  expect(screen.getByRole('row', { name: /Opus/ })).toBeTruthy();
});

test('without Codex there is nothing to choose, and its card says how to add it', async () => {
  const { person, rust } = await open(
    [task('review')],
    { program_info: programs() },
    {
      accounts: [claude()],
    },
  );
  await waitFor(() => expect(sidebar().queryByText('Codex')).toBeNull());
  await person.click(sidebar().getByRole('button'));
  const card = within(screen.getByRole('article', { name: 'Codex' }));
  expect(card.getByText('Not connected')).toBeTruthy();
  // It is not a failure of anything.
  expect(card.queryByRole('alert')).toBeNull();
  await person.click(card.getByRole('button', { name: 'How to install Codex' }));
  expect(rust.asked('open_link')[0]!.url).toContain('codex');
  // Once it is installed, it is there without opening Lacrax again.
  rust.answer('program_info', programs({ codex: program('0.180.0') }));
  await person.click(card.getByRole('button', { name: 'Look for it again' }));
  await waitFor(() => expect(sidebar().getByText('Codex')).toBeTruthy());
});

test('a session of Codex is opened by Codex', async () => {
  const accounts = [claude(), codex({ signed_in: false, email: '', plan: '' })];
  const { person, rust } = await open([task('review')], {}, { accounts });
  await person.click(sidebar().getByRole('button', { name: /Codex.*Sign in/ }));
  const card = within(screen.getByRole('article', { name: 'Codex' }));
  expect(card.getByText(/on the page of OpenAI/)).toBeTruthy();
  await person.click(card.getByRole('button', { name: 'Sign in' }));
  expect(rust.asked('sign_in')).toEqual([{ ai: 'codex' }]);
});

test('a session that expired is told in its task, and signing in is right there', async () => {
  const decision = { reason: 'codex_signed_out' as const, detail: 'unauthorized' };
  const { person, rust } = await open([task('stopped', { ai: 'codex', decision })]);
  const card = within(screen.getByRole('region', { name: 'Pending decision' }));
  expect(card.getByRole('heading').textContent).toBe('Your Codex session expired');
  await person.click(card.getByRole('button', { name: 'Sign in' }));
  expect(rust.asked('sign_in')).toEqual([{ ai: 'codex' }]);
  // Whoever does not want to wait for that has the rest at hand too.
  expect(card.getByRole('button', { name: 'Resume' })).toBeTruthy();
});

test('an old Claude Code says so, and brings the newest one without leaving Lacrax', async () => {
  const old = { ...program('2.1.288'), days: 83 };
  const { person, rust } = await open([task('review')], {
    program_info: programs({ claude: old }),
  });
  await person.click(sidebar().getByRole('button'));
  const card = within(screen.getByRole('article', { name: 'Claude' }));
  expect(card.getByText('Claude Code 2.1.288, 83 days old')).toBeTruthy();
  rust.answer('update_program', () =>
    rust.answer('program_info', programs({ claude: { ...program('2.1.358'), days: 0 } })),
  );
  const asked = rust.asked('refresh_account').length;
  await person.click(card.getByRole('button', { name: 'Update' }));
  expect(rust.asked('update_program')).toEqual([{ ai: 'claude' }]);
  await waitFor(() => expect(card.getByText('Claude Code 2.1.358')).toBeTruthy());
  expect(card.queryByRole('button', { name: 'Update' })).toBeNull();
  // Its models are those of the new one.
  await waitFor(() => expect(rust.asked('refresh_account').length).toBeGreaterThan(asked));
});

test('when there is nothing newer, it stops offering it, and a failure says why', async () => {
  const old = { ...program('2.1.288'), days: 83 };
  const { person, rust } = await open([task('review')], {
    program_info: programs({ claude: old }),
    update_program: failure('claude_not_updated', 'no space left'),
  });
  await person.click(sidebar().getByRole('button'));
  const card = within(screen.getByRole('article', { name: 'Claude' }));
  await person.click(card.getByRole('button', { name: 'Update' }));
  expect((await card.findByRole('alert')).textContent).toContain('no space left');
  rust.answer('update_program', null);
  await person.click(card.getByRole('button', { name: 'Update' }));
  await waitFor(() => expect(card.getByText('Claude Code 2.1.288')).toBeTruthy());
  expect(card.queryByRole('button', { name: 'Update' })).toBeNull();
});

test('who does a new task is chosen, with a model of its own', async () => {
  const { person, rust } = await open([task('review')], {
    create_task: { id: 'new' },
  });
  await person.click(screen.getByRole('button', { name: 'New chat' }));
  const dialog = within(screen.getByRole('main', { name: 'Start' }));
  const who = within(dialog.getByRole('menu', { name: 'Who does it' }));
  expect(who.getByRole('menuitemradio', { name: /^Claude/, checked: true })).toBeTruthy();
  await person.type(dialog.getByRole('textbox'), 'Fix the cart');
  // How much is used of each plan is known before choosing
  await person.click(who.getByRole('menuitemradio', { name: /^Codex.*82% used$/ }));
  expect(dialog.getByRole('button', { name: 'Model: GPT-6-Luna, Light' })).toBeTruthy();
  // With the words of its app, and not those of the other one.
  expect(dialog.getByRole('slider', { name: 'Reasoning' })).toBeTruthy();
  // From the menu too, where each AI has its models.
  const models = within(dialog.getByRole('menu', { name: 'Model' }));
  expect(models.queryByRole('menuitemradio', { name: /Opus/ })).toBeNull();
  await person.click(models.getByRole('menuitemradio', { name: /^GPT-7/ }));
  await person.click(dialog.getByRole('menuitemradio', { name: /^shop/ }));
  await person.click(dialog.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[0]!.project).toBe('shop');
  expect(rust.asked('create_task')[0]!.prompt).toMatchObject({ ai: 'codex', model: 'gpt-7' });
});

test('a task goes on with the AI that started it', async () => {
  const { rust, person } = await open([task('review', { ai: 'codex', model: 'gpt-6-luna' })]);
  const models = within(screen.getByRole('menu', { name: 'Model' }));
  const names = models.getAllByRole('menuitemradio').map((x) => x.querySelector('b')!.textContent);
  expect(names).toEqual(['GPT-6-Luna', 'GPT-7']);
  await person.type(screen.getByRole('textbox'), 'Shorter{Enter}');
  expect(rust.asked('send_message')[0]!.prompt).toMatchObject({ ai: 'codex', model: 'gpt-6-luna' });
});

test('if the AI of the settings cannot work, a new task is offered to the other', async () => {
  const program_info = programs({ claude: missing('claude_missing'), codex: program('0.180.0') });
  const { person } = await open([task('review')], { program_info });
  await waitFor(() => expect(sidebar().getAllByRole('button')).toHaveLength(1));
  await person.click(screen.getByRole('button', { name: 'New chat' }));
  const dialog = within(screen.getByRole('main', { name: 'Start' }));
  expect(dialog.getByRole('button', { name: 'Model: GPT-6-Luna, Light' })).toBeTruthy();
  // Next to it, only the agents, that can work with this one too
  const who = within(dialog.getByRole('menu', { name: 'Who does it' }));
  const names = who.getAllByRole('menuitemradio').map((x) => x.querySelector('b')!.textContent);
  expect(names).toEqual(['Codex']);
  expect(who.getByRole('menuitem', { name: 'Create an agent' })).toBeTruthy();
});

test('with only Codex, the first chat can start too', async () => {
  const program_info = programs({ claude: missing('claude_missing'), codex: program('0.180.0') });
  const { person, rust } = await open([], { program_info, create_task: { id: 'new' } });
  await person.click(screen.getAllByRole('button', { name: 'New chat' })[0]!);
  const start = within(screen.getByRole('main', { name: 'Start' }));
  await person.type(start.getByRole('textbox'), 'hello{Enter}');
  expect(rust.asked('create_task')[0]).toMatchObject({ project: '', prompt: { ai: 'codex' } });
});

test('the AI of new tasks is a setting, together with its model', async () => {
  const { person, rust } = await open([]);
  await person.click(screen.getByRole('button', { name: 'Settings' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }));
  await person.click(dialog.getByRole('button', { name: 'Model' }));
  const own = within(dialog.getByRole('group', { name: 'Codex' }));
  await person.click(own.getByRole('radio', { name: /GPT-7/ }));
  const saved = rust.asked('save_settings')[0]!.settings;
  expect(saved).toEqual({ ...settings, ai: 'codex', model: 'gpt-7' });
});

const limit = (resets_at: number) => ({
  limit: { kind: 'window', scope: '', used: 100, resets_at, days: 30 },
});
const spent = (resets_at: number, change: Partial<Task> = {}) =>
  task('limit', { ai: 'codex', model: 'gpt-6-luna', decision: limit(resets_at), ...change });

test('without plan left, the task asks what to do and can wait for it', async () => {
  const { person, rust } = await open([spent(inAnHour())]);
  expect(decision().getByText('Codex reached its 30-day limit')).toBeTruthy();
  await person.click(decision().getByRole('button', { name: /^Wait until/ }));
  expect(rust.asked('wait_for_limit')[0]).toMatchObject({
    task: 'limit',
    otherwise: 'Go on from where you left off.',
  });
  // Waiting, it no longer asks for anything, and it can stop.
  const waits = spent(0, { status: 'queued', starts_at: inAnHour(), decision: null });
  rust.answer('load_state', state([waits], { accounts: [claude(), codex()] }));
  await rust.tell('tasks');
  const waiting = await screen.findByRole('region', { name: 'Waiting for its plan' });
  expect(within(waiting).getByText(/^Codex has no plan left until/)).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Pending decision' })).toBeNull();
  await person.click(screen.getByRole('button', { name: 'Stop waiting' }));
  expect(rust.asked('stop_task')).toEqual([{ task: 'limit' }]);
});

test('a limit does not stop who wants to go on with another model', async () => {
  const { person, rust } = await open([spent(inAnHour())]);
  await person.click(screen.getByRole('menuitemradio', { name: /GPT-7/ }));
  await person.type(screen.getByRole('textbox'), 'be brief');
  await person.click(decision().getByRole('button', { name: 'Try now' }));
  expect(rust.asked('resume_task')[0]!.prompt).toMatchObject({ model: 'gpt-7', text: 'be brief' });
});

test('when nobody knows when it is back, or it already is, there is nothing to wait for', async () => {
  for (const resets_at of [0, Date.now() - 60000]) {
    const { person, rust } = await open([spent(resets_at)]);
    expect(decision().queryByRole('button', { name: /^Wait/ })).toBeNull();
    await person.click(decision().getByRole('button', { name: 'Resume' }));
    expect(rust.asked('resume_task')).toHaveLength(1);
    document.body.innerHTML = '';
  }
});

test('a command for another folder says where before it is allowed', async () => {
  const decisionOf = {
    id: 'r',
    kind: 'command' as const,
    code: 'npm test',
    detail: '',
    command: null,
  };
  await open([
    task('permission', { ai: 'codex', decision: { ...decisionOf, outside: 'C:/Windows' } }),
  ]);
  expect(decision().getByText('It runs in another folder: C:/Windows')).toBeTruthy();
  expect(decision().queryByRole('button', { name: 'Always allow' })).toBeNull();
});
