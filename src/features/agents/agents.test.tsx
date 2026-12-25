import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from '@lacrax/app/App';
import type { AppState } from '@lacrax/lib/api';
import {
  agent,
  agentPage,
  backend,
  claude,
  codex,
  failure,
  permission,
  piece,
  program,
  programs,
  state,
  task,
} from '@lacrax/test/backend';

// After a decision clicks wait 700 ms: this clock moves on its own, and never back
let now = Date.now() + 1e8;
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
});

const hook = piece({
  kind: 'hook',
  name: 'Spelling',
  file: 'hooks/hooks.json',
  when: 'Stop',
  text: 'npx cspell .',
  hook: 'Stop  npx cspell .',
});
const proposal = agentPage({
  suggestion: {
    id: 'proposal-1',
    edits: [{ file: 'instructions.md', lines: '  One idea.\n+ No exclamation marks.' }],
  },
  to_approve: [hook],
  seen: 'what acts alone',
  talk: [{ asked: 'No exclamation marks', answer: 'Like this.', by: 'codex' }],
});

async function open(change: Partial<AppState> = {}, answers: Record<string, unknown> = {}) {
  const load_state = state([task('running')], {
    agents: [agent()],
    accounts: [claude(), codex()],
    ...change,
  });
  const program_info = programs({ codex: program('0.180.0') });
  const rust = backend({ load_state, program_info, ...answers });
  render(<App />);
  await screen.findByRole('heading', { name: 'Projects' });
  return { rust, person: userEvent.setup() };
}
type Person = Awaited<ReturnType<typeof open>>['person'];
const side = () => within(screen.getByRole('complementary'));
const goTo = (person: Person, name: RegExp) => person.click(side().getByRole('button', { name }));
const page = async (name: string) => within(await screen.findByRole('main', { name }));
const card = async () => within(await screen.findByRole('region', { name: 'Pending decision' }));
const dialog = (name: string) => within(screen.getByRole('dialog', { name }));

test('an agent starts from what the person wants it for, and opens while it is built', async () => {
  const { rust, person } = await open({ agents: [] }, { build_agent: 'lia' });
  expect(side().getByText('No agents yet.')).toBeTruthy();
  await goTo(person, /^Create an agent/);
  const ask = dialog('Create an agent');
  await person.type(ask.getByRole('textbox'), 'Answers customers');
  await person.selectOptions(ask.getByRole('combobox'), 'codex');
  const lia = agent({ id: 'lia', name: '', job: '', about: '', is_draft: true, builder: 'codex' });
  rust.answer('load_state', state([], { agents: [lia], accounts: [claude(), codex()] }));
  rust.answer('agent_page', agentPage({ pieces: [] }));
  await person.click(ask.getByRole('button', { name: 'Build the agent' }));
  expect(rust.asked('build_agent')[0]!.prompt).toMatchObject({
    ai: 'codex',
    model: 'gpt-6-luna',
    text: 'Answers customers',
  });
  const draft = await page('New agent');
  expect(draft.getByText('Codex is putting it together. It takes a minute or two.')).toBeTruthy();
  await person.click(draft.getByRole('button', { name: 'Stop' }));
  expect(rust.asked('stop_agent')).toEqual([{ agent: 'lia' }]);
});

test('what cannot start is said there, and what was written stays', async () => {
  const { person } = await open({}, { build_agent: failure('claude_missing') });
  await goTo(person, /^Create an agent/);
  const ask = dialog('Create an agent');
  await person.click(ask.getByRole('button', { name: 'Support' }));
  await person.click(ask.getByRole('button', { name: 'Build the agent' }));
  expect((await ask.findByRole('alert')).textContent).toContain('Claude Code is not on this PC');
  expect(ask.getByRole<HTMLTextAreaElement>('textbox').value).toContain('Answers the questions');
});

test('a change is read before it is applied, with all that would run on its own', async () => {
  const waits = agent({ is_waiting: true });
  const { rust, person } = await open({ agents: [waits] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  const change = await card();
  expect(change.getByText('1 change for Mara. Are they right?')).toBeTruthy();
  expect(change.getByText('+ No exclamation marks.')).toBeTruthy();
  expect(change.getByText('npx cspell .')).toBeTruthy();
  // No key says yes, and a double click says it once
  await person.keyboard('yYaA{Enter}');
  expect(rust.asked('approve_agent')).toEqual([]);
  await person.dblClick(change.getByRole('button', { name: 'Apply' }));
  expect(rust.asked('approve_agent')).toEqual([
    { agent: 'mara', proposal: 'proposal-1', seen: 'what acts alone' },
  ]);
});

test('instead of a yes, it can be asked for something else or be left as it was', async () => {
  const waits = agent({ is_waiting: true });
  const { rust, person } = await open({ agents: [waits] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  const change = await card();
  await person.type(change.getByRole('textbox'), 'Only in the titles');
  await person.click(change.getByRole('button', { name: 'Ask for the change' }));
  // By the same AI that proposed it
  expect(rust.asked('tell_agent')[0]).toMatchObject({
    agent: 'mara',
    prompt: { ai: 'codex', text: 'Only in the titles' },
  });
  await waitFor(() => expect(change.getByRole<HTMLTextAreaElement>('textbox').value).toBe(''));
  await person.click(change.getByRole('button', { name: 'Discard' }));
  expect(rust.asked('discard_proposal')).toEqual([{ agent: 'mara' }]);
});

test('a proposal that is discarded leaves its page', async () => {
  const draft = agent({ is_draft: true, is_waiting: true });
  const { rust, person } = await open({ agents: [draft] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  expect(await screen.findByText('Codex put this agent together. Is it right?')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'More about this agent' })).toBeNull();
  rust.answer('load_state', state([task('running')]));
  await person.click(await (await card()).findByRole('button', { name: 'Discard' }));
  await rust.tell('tasks');
  expect(await screen.findByRole('heading', { name: 'Inbox' })).toBeTruthy();
});

test('what somebody changed by hand is approved again before it takes tasks', async () => {
  const changed = agentPage({ is_changed: true, to_approve: [hook], seen: 'changed' });
  const { rust, person } = await open({}, { agent_page: changed });
  await goTo(person, /^Mara/);
  const change = await card();
  expect(change.getByText('Until you approve it, it takes no tasks.')).toBeTruthy();
  await person.click(change.getByRole('button', { name: 'Approve' }));
  expect(rust.asked('approve_agent')).toEqual([{ agent: 'mara', proposal: '', seen: 'changed' }]);
});

test('its page tells its pieces, and a hook is turned off from there', async () => {
  const skill = piece({
    kind: 'skill',
    name: 'A post',
    file: 'skills/post/SKILL.md',
    when: 'To write',
  });
  const { rust, person } = await open(
    {},
    { agent_page: agentPage({ pieces: [piece(), skill, hook] }) },
  );
  await goTo(person, /^Mara/);
  const mara = await page('Mara');
  expect(await mara.findByText('One idea per text.')).toBeTruthy();
  await person.click(mara.getByRole('button', { name: 'Spelling' }));
  expect(mara.getByText('Before it says that it finished')).toBeTruthy();
  await person.click(mara.getByRole('checkbox', { name: 'On' }));
  expect(rust.asked('turn_hook')).toEqual([{ agent: 'mara', hook: hook.hook, on: false }]);
  await person.click(mara.getByRole('button', { name: 'Edit it by hand' }));
  expect(rust.asked('open_agent_file')).toEqual([{ agent: 'mara', file: 'hooks/hooks.json' }]);
});

test('a task from its page is for it, with its model and what it can do', async () => {
  const mara = agent({ model: 'haiku', permissions: 'plan' });
  const { rust, person } = await open({ agents: [mara] }, { create_task: task('queued') });
  await goTo(person, /^Mara/);
  await person.click((await page('Mara')).getByRole('button', { name: 'New task' }));
  const create = dialog('New task');
  expect(create.getByRole('button', { name: /^Mara/, pressed: true })).toBeTruthy();
  await person.type(create.getByRole('textbox'), 'The news');
  await person.click(create.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[0]!.prompt).toMatchObject({
    agent: 'mara',
    ai: 'claude',
    model: 'haiku',
    permissions: 'plan',
  });
});

test('without an agent it is the AI as it comes, and that is what is chosen', async () => {
  const mara = agent({ permissions: 'plan' });
  const { rust, person } = await open({ agents: [mara] }, { create_task: task('queued') });
  await goTo(person, /^New task/);
  const create = dialog('New task');
  expect(create.getByRole('button', { name: /^Claude/, pressed: true })).toBeTruthy();
  await person.click(create.getByRole('button', { name: /^Mara/ }));
  await person.click(create.getByRole('button', { name: /^Codex/ }));
  await person.type(create.getByRole('textbox'), 'Do it');
  await person.click(create.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[0]!.prompt).toMatchObject({
    agent: '',
    ai: 'codex',
    model: 'gpt-6-luna',
    permissions: 'default',
  });
});

test('without Claude nobody can be an agent, so none is offered', async () => {
  const { person } = await open({ accounts: [claude({ signed_in: false }), codex()] });
  await goTo(person, /^New task/);
  expect(dialog('New task').queryByRole('button', { name: /^Mara/ })).toBeNull();
});

test('who asks is said by its name, also when it was deleted', async () => {
  const tasks = [permission({ agent: 'mara' })];
  await open({ tasks, agents: [agent({ is_gone: true })] });
  expect(screen.getByText('Mara wants to run a command')).toBeTruthy();
  expect(screen.getByText('Mara with Opus 5.6, in shop, branch permission')).toBeTruthy();
  expect(side().queryByRole('button', { name: /^Mara/ })).toBeNull();
});

test('a task is kept to repeat it, and brings back its words, its project and its agent', async () => {
  const projects = ['shop', 'blog'].map((id) => ({ id, name: id, path: `C:/${id}` }));
  const saved = { id: 's', name: 'The news', instruction: 'The news\nof today', project: 'blog' };
  const { rust, person } = await open(
    { projects, saved: [{ ...saved, ai: 'claude', agent: 'mara' }] },
    { create_task: task('queued') },
  );
  await goTo(person, /^New task/);
  const create = dialog('New task');
  await person.type(create.getByRole('textbox'), 'Another one');
  await person.click(create.getByRole('checkbox', { name: 'Save it to repeat it' }));
  await person.click(create.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('save_task')[0]).toMatchObject({ project: 'shop', prompt: { agent: '' } });

  await goTo(person, /^New task/);
  const again = dialog('New task');
  await person.click(again.getByRole('button', { name: 'The news' }));
  expect(again.getByRole<HTMLTextAreaElement>('textbox').value).toBe('The news\nof today');
  expect(again.getByRole('button', { name: /^Mara/, pressed: true })).toBeTruthy();
  await person.click(again.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[1]).toMatchObject({
    project: 'blog',
    prompt: { agent: 'mara' },
  });
  // It was kept already
  expect(rust.asked('save_task')).toHaveLength(1);
});

test('what is saved can be asked for from the search, and stop being saved', async () => {
  const saved = [
    {
      id: 's',
      name: 'The news',
      instruction: 'Write the news',
      project: 'shop',
      ai: 'claude' as const,
      agent: '',
    },
  ];
  const { rust, person } = await open({ saved });
  await person.keyboard('{Control>}k{/Control}');
  await person.type(
    screen.getByRole('combobox', { name: 'Search tasks or actions' }),
    'the news{Enter}',
  );
  const create = within(await screen.findByRole('dialog', { name: 'New task' }));
  expect(create.getByRole<HTMLTextAreaElement>('textbox').value).toBe('Write the news');
  await person.click(create.getByRole('button', { name: 'Stop saving it' }));
  expect(rust.asked('forget_saved')).toEqual([{ saved: 's' }]);
});

test('a project tells what it brings, next to its tasks', async () => {
  const rule = piece({
    kind: 'rule',
    name: 'Styles',
    file: '.claude/rules/styles.md',
    when: 'src/**',
  });
  const project_page = {
    pieces: [piece({ file: 'CLAUDE.md', text: 'Use pnpm.' }), rule],
    branch: 'main',
  };
  const { rust, person } = await open({}, { project_page });
  await goTo(person, /^shop/);
  const shop = await page('shop');
  expect(await shop.findByText('Use pnpm.')).toBeTruthy();
  await person.click(shop.getByRole('button', { name: 'Styles' }));
  await person.click(shop.getByRole('button', { name: 'Edit it by hand' }));
  expect(rust.asked('open_project_file')).toEqual([
    { project: 'shop', file: '.claude/rules/styles.md' },
  ]);
  // A task of it opens without leaving the project
  await person.click(screen.getByRole('button', { name: /A task in running/ }));
  expect(screen.getByRole('main').querySelector('h1')!.textContent).toBe('A task in running');
  expect(screen.getByRole('heading', { name: 'Tasks in shop' })).toBeTruthy();
});

test('deleting an agent says what stays, and at first keeps it', async () => {
  const { rust, person } = await open();
  await goTo(person, /^Mara/);
  await person.click((await page('Mara')).getByRole('button', { name: 'Delete the agent…' }));
  const ask = dialog('Delete Mara');
  expect(ask.getByText(/The tasks it did stay in the history/)).toBeTruthy();
  await person.click(ask.getByRole('button', { name: 'Keep it' }));
  expect(rust.asked('delete_agent')).toEqual([]);
  await person.click((await page('Mara')).getByRole('button', { name: 'Delete the agent…' }));
  await person.click(dialog('Delete Mara').getByRole('button', { name: 'Delete' }));
  expect(rust.asked('delete_agent')).toEqual([{ agent: 'mara' }]);
});
