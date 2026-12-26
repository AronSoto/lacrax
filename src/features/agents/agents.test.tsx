import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  message,
  missing,
  permission,
  piece,
  program,
  programs,
  settings,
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
// Where a chat or a task begins
const start = () => within(screen.getByRole('main', { name: 'Start' }));
const choose = (person: Person, name: RegExp) =>
  person.click(start().getByRole('menuitemradio', { name }));
const side = () => within(screen.getByRole('complementary'));
const goTo = (person: Person, name: RegExp) => person.click(side().getByRole('button', { name }));
const page = async (name: string) => within(await screen.findByRole('main', { name }));
// How she is, and not what is asked of her
const configure = async (person: Person) => {
  await goTo(person, /^Mara/);
  await person.click(await screen.findByRole('button', { name: 'Configure' }));
};
const card = async () => within(await screen.findByRole('region', { name: 'Pending decision' }));
const dialog = (name: string) => within(screen.getByRole('dialog', { name }));

test('an agent starts from what the person wants it for, and opens while it is built', async () => {
  const known = { ...settings, seen: ['agents', 'agents-invitation'] };
  const { rust, person } = await open({ agents: [], settings: known }, { build_agent: 'lia' });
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
  await person.dblClick((await card()).getByRole('button', { name: 'Apply' }));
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
  expect(await screen.findByRole('main', { name: 'Start' })).toBeTruthy();
});

test('what somebody changed by hand is approved again before it takes tasks', async () => {
  const changed = agentPage({ is_changed: true, to_approve: [hook], seen: 'changed' });
  const waits = agent({ is_waiting: true });
  const { rust, person } = await open({ agents: [waits] }, { agent_page: changed });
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
  await configure(person);
  const mara = await page('Mara');
  expect(await mara.findByText('One idea per text.')).toBeTruthy();
  await person.click(mara.getByRole('button', { name: 'Spelling' }));
  expect(mara.getByText('Before it says that it finished')).toBeTruthy();
  await person.click(mara.getByRole('switch', { name: 'On' }));
  expect(rust.asked('turn_hook')).toEqual([{ agent: 'mara', hook: hook.hook, on: false }]);
  await person.click(mara.getByRole('button', { name: 'Edit it by hand' }));
  expect(rust.asked('open_agent_file')).toEqual([{ agent: 'mara', file: 'hooks/hooks.json' }]);
});

test('an agent opens in the box to ask it, with its model, what it can do and where it was', async () => {
  const mara = agent({ model: 'haiku', permissions: 'plan' });
  const own = { agent: 'mara', project: 'shop' };
  const tasks = [
    task('done', { ...own, created_at: 1, title: 'The first news' }),
    task('review', { ...own, created_at: 2, title: 'The last news' }),
    task('running'),
  ];
  const { rust, person } = await open({ agents: [mara], tasks }, { create_task: task('queued') });
  await goTo(person, /^Mara/);
  const its = await page('Mara');
  expect(its.getByRole('heading', { name: 'What do you ask of Mara?' })).toBeTruthy();
  expect(its.getByText('Texts, with Haiku 4.5')).toBeTruthy();
  const box = its.getByRole('textbox');
  expect(document.activeElement).toBe(box);
  // Under it, only what she did, and first what waits
  const did = within(its.getByRole('region', { name: 'What it has done' }));
  const names = did.getAllByRole('button').map((x) => x.querySelector('b')!.textContent);
  expect(names).toEqual(['The last news', 'The first news']);
  await person.type(box, 'The news{Enter}');
  const [asked] = rust.asked('create_task');
  expect(asked!.project).toBe('shop');
  expect(asked!.prompt).toMatchObject({
    agent: 'mara',
    ai: 'claude',
    model: 'haiku',
    permissions: 'plan',
  });
});

test('another model is only for that task, and the one of the agent is one press away', async () => {
  const mara = agent({ effort: 'high' });
  const { rust, person } = await open({ agents: [mara] });
  await goTo(person, /^Mara/);
  const its = await page('Mara');
  // Said before anything is chosen, for the model and for what it can do
  expect(its.getAllByText('Only for this chat.')).toHaveLength(2);
  const own = its.getByRole('menuitemradio', { name: /^Opus 5.5/ });
  expect(within(own).getByText("Mara's")).toBeTruthy();
  const effort = its.getByRole('slider', { name: 'Effort' });
  expect(its.getByText(/It is Mara's\.$/)).toBeTruthy();
  fireEvent.change(effort, { target: { value: '0' } });
  expect(its.getByText(/Mara uses High\.$/)).toBeTruthy();
  await person.click(its.getByRole('menuitemradio', { name: /^Haiku/ }));
  expect(its.getByRole('button', { name: 'Model: Haiku 4.5' })).toBeTruthy();
  // Back to hers, it tries as hard as she always does
  await person.click(own);
  expect(its.getByRole('button', { name: 'Model: Opus 5.5, High' })).toBeTruthy();
  expect(rust.asked('set_agent_options')).toEqual([]);
});

test('how it works from now on changes in its page, and only on saving it', async () => {
  const { rust, person } = await open();
  await configure(person);
  const its = await page('Mara');
  expect(its.getByText('You are changing how Mara is.')).toBeTruthy();
  await person.click(its.getByRole('menuitemradio', { name: /^Haiku/ }));
  await person.click(its.getByRole('menuitemradio', { name: /^Accept edits/ }));
  const told =
    'From Opus 5.5 High, Ask for permission to Haiku 4.5, Accept edits. The tasks that already started stay the same.';
  expect(its.getByText(told)).toBeTruthy();
  expect(rust.asked('set_agent_options')).toEqual([]);
  await person.click(its.getByRole('button', { name: 'Discard' }));
  expect(its.queryByText(told)).toBeNull();
  await person.click(its.getByRole('menuitemradio', { name: /^Haiku/ }));
  await person.click(its.getByRole('button', { name: 'Save in Mara' }));
  expect(rust.asked('set_agent_options')).toEqual([
    { agent: 'mara', ai: 'claude', model: 'haiku', effort: '', permissions: 'default' },
  ]);
});

test('what is written to ask her and to change her are two boxes', async () => {
  const { person } = await open();
  await goTo(person, /^Mara/);
  await person.type((await page('Mara')).getByRole('textbox'), 'The news');
  await person.click(screen.getByRole('button', { name: 'Configure' }));
  const setup = await page('Mara');
  expect(setup.getByRole<HTMLTextAreaElement>('textbox').value).toBe('');
  await person.type(setup.getByRole('textbox'), 'Shorter');
  await person.click(setup.getByRole('button', { name: 'Back to the chat' }));
  expect((await page('Mara')).getByRole<HTMLTextAreaElement>('textbox').value).toBe('The news');
});

test('without an agent it is the AI as it comes, and that is what is chosen', async () => {
  const mara = agent({ permissions: 'plan' });
  const { rust, person } = await open({ agents: [mara] }, { create_task: task('queued') });
  await goTo(person, /^New chat/);
  const create = start();
  expect(create.getByRole('menuitemradio', { name: /^Claude/, checked: true })).toBeTruthy();
  await choose(person, /^Mara/);
  await choose(person, /^Codex/);
  await person.type(create.getByRole('textbox'), 'Do it');
  await person.click(create.getByRole('button', { name: 'Send' }));
  expect(rust.asked('create_task')[0]!.prompt).toMatchObject({
    agent: '',
    ai: 'codex',
    model: 'gpt-6-luna',
    permissions: 'default',
  });
});

test('an agent works with the AI that there is, and without any none is offered', async () => {
  const off = claude({ signed_in: false });
  const { rust, person } = await open(
    { accounts: [off, codex()] },
    { create_task: task('queued') },
  );
  await goTo(person, /^New chat/);
  await choose(person, /^Mara/);
  await person.type(start().getByRole('textbox'), 'The news');
  await person.click(start().getByRole('button', { name: 'Send' }));
  // Its model is of Claude: with the other one, the first that it has
  const expected = { agent: 'mara', ai: 'codex', model: 'gpt-6-luna' };
  expect(rust.asked('create_task')[0]!.prompt).toMatchObject(expected);
  cleanup();
  const nobody = await open({ accounts: [off, codex({ signed_in: false })] });
  await goTo(nobody.person, /^New chat/);
  expect(start().queryByRole('menuitemradio', { name: /^Mara/ })).toBeNull();
  expect(start().getByRole('heading', { name: 'Sign in to Claude' })).toBeTruthy();
});

const helper = piece({ kind: 'helper', name: 'Editor', file: 'agents/editor.md' });
const whole = agentPage({ pieces: [piece(), helper, hook] });

test('what does not run with Codex is said where it is chosen, and on its page', async () => {
  const mara = agent({ ai: 'codex', model: 'gpt-6-luna' });
  const { person } = await open({ agents: [mara] }, { agent_page: whole });
  await configure(person);
  const its = await page('Mara');
  const said = 'With Codex, its hooks and its helpers do not run. Everything else, as with Claude.';
  expect(await its.findByText(said)).toBeTruthy();
  for (const name of [/^Editor/, /^Spelling/]) {
    const one = its.getByRole('button', { name });
    expect(within(one).getByText('Not with Codex')).toBeTruthy();
    await person.click(one);
    const again = 'Codex does not run it. It is back when Mara works with Claude.';
    expect(its.getByText(again)).toBeTruthy();
  }
  // Both are offered, and the one that leaves something out says so before it is chosen
  expect(await its.findByText('Codex: Without its hooks or its helpers')).toBeTruthy();
  await person.click(its.getByRole('button', { name: 'Claude' }));
  expect(its.getByRole('button', { name: 'Model: Opus 5.5, High' })).toBeTruthy();
});

test('a new task says what its agent leaves out, and only with the AI that does', async () => {
  const mara = agent({ ai: 'codex', model: 'gpt-6-luna' });
  const { person } = await open({ agents: [mara] }, { agent_page: whole });
  await goTo(person, /^New chat/);
  const create = start();
  await choose(person, /^Mara/);
  const said = /With Codex, its hooks and its helpers do not run\.$/;
  expect(await create.findByText(said)).toBeTruthy();
  // Without her, there is nothing to leave out.
  await choose(person, /^Claude/);
  expect(create.queryByText(said)).toBeNull();
  expect(create.getByRole('button', { name: 'Model: Opus 5.5, High' })).toBeTruthy();
});

test('one with nothing to leave out, or with its hook off, says nothing', async () => {
  const pieces = [piece(), { ...hook, is_on: false }];
  const mara = agent({ ai: 'codex', model: 'gpt-6-luna' });
  const { person } = await open({ agents: [mara] }, { agent_page: agentPage({ pieces }) });
  await configure(person);
  const its = await page('Mara');
  await its.findByRole('button', { name: /^Spelling/ });
  expect(its.queryByText(/Not with Codex|do not run/)).toBeNull();
});

test('who asks is said by its name, also when it was deleted', async () => {
  const tasks = [permission({ agent: 'mara' })];
  const { person } = await open({ tasks, agents: [agent({ is_gone: true })] });
  await goTo(person, /^A task in permission/);
  expect(screen.getByText('Mara wants to run a command')).toBeTruthy();
  expect(screen.getByText('Mara, your agent, with Opus 5.6 High, in shop')).toBeTruthy();
  expect(side().queryByRole('button', { name: /^Mara/ })).toBeNull();
});

test('a task is kept to repeat it, and brings back its words, its project and its agent', async () => {
  const projects = ['shop', 'blog'].map((id) => ({ id, name: id, path: `C:/${id}` }));
  const saved = { id: 's', name: 'The news', instruction: 'The news\nof today', project: 'blog' };
  const first = message({ kind: 'user', text: 'Another one' });
  const { rust, person } = await open(
    { projects, saved: [{ ...saved, ai: 'claude', agent: 'mara' }] },
    { create_task: task('queued'), conversation: [first, message({ text: 'Done' })] },
  );
  await goTo(person, /^A task in running/);
  await person.click(screen.getByRole('button', { name: 'Save it to repeat it' }));
  await waitFor(() => expect(rust.asked('save_task')).toHaveLength(1));
  expect(rust.asked('save_task')[0]).toMatchObject({
    project: 'shop',
    prompt: { text: 'Another one', agent: '' },
  });

  await goTo(person, /^New chat/);
  const again = start();
  await person.click(again.getByRole('button', { name: 'The news' }));
  expect(again.getByRole<HTMLTextAreaElement>('textbox').value).toBe('The news\nof today');
  expect(again.getByRole('button', { name: 'Who does it: Mara' })).toBeTruthy();
  await person.click(again.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')[0]).toMatchObject({
    project: 'blog',
    prompt: { agent: 'mara' },
  });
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
  const create = within(await screen.findByRole('main', { name: 'Start' }));
  expect(create.getByRole<HTMLTextAreaElement>('textbox').value).toBe('Write the news');
  await person.click(create.getByRole('button', { name: 'Stop saving it' }));
  expect(rust.asked('forget_saved')).toEqual([{ saved: 's' }]);
});

test('a project opens in its box, and what it brings is read next to it', async () => {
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
  const project_repos = [{ project: 'shop', repo: 'ana/shop' }];
  const { rust, person } = await open(
    {},
    { project_page, project_repos, create_task: task('queued') },
  );
  await goTo(person, /^shop/);
  const shop = await page('shop');
  expect(await shop.findByText('Branch main, ana/shop on GitHub')).toBeTruthy();
  expect(shop.queryByRole('complementary')).toBeNull();
  await person.click(shop.getByRole('button', { name: 'Details' }));
  const details = within(shop.getByRole('complementary', { name: 'Details' }));
  await person.click(details.getByRole('button', { name: 'Open the folder' }));
  expect(rust.asked('open_project_folder')).toEqual([{ project: 'shop' }]);
  await person.click(details.getByRole('button', { name: 'Styles' }));
  const styles = within(shop.getByRole('complementary', { name: 'Styles' }));
  await person.click(styles.getByRole('button', { name: 'Edit it by hand' }));
  expect(rust.asked('open_project_file')).toEqual([
    { project: 'shop', file: '.claude/rules/styles.md' },
  ]);
  // Escape goes back one step, and then leaves the keyboard where it was
  await person.keyboard('{Escape}');
  expect(shop.getByRole('complementary', { name: 'Details' })).toBeTruthy();
  await person.keyboard('{Escape}');
  expect(shop.queryByRole('complementary')).toBeNull();
  expect(document.activeElement).toBe(shop.getByRole('button', { name: 'Details' }));
  // What is asked for here is for this project, without saying it
  await person.type(shop.getByRole('textbox'), 'Fix the cart{Enter}');
  expect(rust.asked('create_task')[0]).toMatchObject({ project: 'shop' });
});

test('a project that tells nothing can be asked to write it', async () => {
  const { person } = await open();
  await goTo(person, /^shop/);
  const shop = await page('shop');
  await person.type(shop.getByRole('textbox'), 'Fix the cart');
  await person.click(shop.getByRole('button', { name: 'Details' }));
  await person.click(await shop.findByRole('button', { name: 'Ask for it' }));
  // What was already written stays
  const { value } = shop.getByRole<HTMLTextAreaElement>('textbox');
  expect(value).toMatch(/^Fix the cart\n\n.*AGENTS\.md/);
  expect(shop.queryByRole('complementary')).toBeNull();
});

test('its name, its job and its face are of the person, also before it is created', async () => {
  const draft = agent({ is_draft: true, is_waiting: true });
  const { rust, person } = await open({ agents: [draft] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  await person.click((await page('Mara')).getByRole('button', { name: 'Personalize' }));
  const look = dialog('Personalize Mara');
  await person.clear(look.getByRole('textbox', { name: 'Name' }));
  expect(look.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
  await person.type(look.getByRole('textbox', { name: 'Name' }), 'Vera');
  const faces = within(look.getByRole('group', { name: 'Faces' }));
  expect(faces.getByRole('button', { name: 'Face 1', pressed: true })).toBeTruthy();
  await person.click(faces.getByRole('button', { name: 'Face 3' }));
  // What is stepped goes on from the face that was chosen
  const glasses = look.getByRole('group', { name: 'Glasses' });
  await waitFor(() => expect(glasses.querySelector('output')!.textContent).not.toBe(''));
  for (let i = 0; i < 6 && !/^2 of 5$/.test(glasses.querySelector('output')!.textContent); i++) {
    const before = glasses.querySelector('output')!.textContent;
    await person.click(look.getByRole('button', { name: 'Glasses: the next one' }));
    await waitFor(() => expect(glasses.querySelector('output')!.textContent).not.toBe(before));
  }
  await person.click(look.getByRole('button', { name: 'Save' }));
  const [saved] = rust.asked('set_agent_look');
  expect(saved).toMatchObject({ agent: 'mara', name: 'Vera', job: 'Texts' });
  expect(saved!.face).toMatch(/^mara-2 hair=\d+ glasses=2 beard=0$/);
  expect(screen.queryByRole('dialog', { name: 'Personalize Mara' })).toBeNull();
});

test('choosing only its face leaves what its AI proposes meanwhile as it is', async () => {
  const coming = agent({ is_draft: true, name: '', job: '', builder: 'claude' });
  const { rust, person } = await open({ agents: [coming] });
  await goTo(person, /^New agent/);
  await person.click((await page('New agent')).getByRole('button', { name: 'Personalize' }));
  rust.answer('load_state', state([], { agents: [agent({ is_draft: true })] }));
  await rust.tell('tasks');
  const look = dialog('Personalize Mara');
  expect(look.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value).toBe('Mara');
  await person.click(look.getByRole('button', { name: 'Face 3' }));
  await person.click(look.getByRole('button', { name: 'Save' }));
  expect(rust.asked('set_agent_look')).toMatchObject([{ name: 'Mara', job: 'Texts' }]);
});

test('while it is read, nobody says that an agent or a project has nothing', async () => {
  let answer: (value: unknown) => void = () => {};
  const late = () => new Promise((done) => (answer = done));
  const { person } = await open({}, { agent_page: late, project_page: late });
  await configure(person);
  const its = await page('Mara');
  expect(its.getByRole('status').textContent).toBe('Loading…');
  expect(its.queryByText('There is nothing of it yet.')).toBeNull();
  await act(async () => answer(agentPage({ pieces: [] })));
  expect(await its.findByText('There is nothing of it yet.')).toBeTruthy();
  await goTo(person, /^shop/);
  const shop = await page('shop');
  await person.click(shop.getByRole('button', { name: 'Details' }));
  expect(shop.getByText('Loading…')).toBeTruthy();
  await act(async () => answer({ pieces: [], branch: 'develop' }));
  expect(await shop.findByText(/^Nothing yet\. With a file of instructions/)).toBeTruthy();
});

test('deleting an agent says what stays, and at first keeps it', async () => {
  const { rust, person } = await open();
  await goTo(person, /^Mara/);
  await person.click((await page('Mara')).getByRole('button', { name: 'Delete the agent…' }));
  const ask = dialog('Delete Mara');
  expect(ask.getByText(/The tasks it did stay in their projects/)).toBeTruthy();
  await person.click(ask.getByRole('button', { name: 'Keep it' }));
  expect(rust.asked('delete_agent')).toEqual([]);
  await person.click((await page('Mara')).getByRole('button', { name: 'Delete the agent…' }));
  await person.click(dialog('Delete Mara').getByRole('button', { name: 'Delete' }));
  expect(rust.asked('delete_agent')).toEqual([{ agent: 'mara' }]);
});

const forCodex = {
  id: 's',
  name: 'The news',
  instruction: 'Write the news',
  project: 'shop',
  ai: 'codex' as const,
  agent: '',
};
const mayEdit = agent({ permissions: 'acceptEdits' });
const asked = (rust: Awaited<ReturnType<typeof open>>['rust']) =>
  rust.asked('create_task').at(-1)!.prompt;

test('a saved task for an AI takes nothing of the agent that was chosen before', async () => {
  const { rust, person } = await open(
    { agents: [mayEdit], saved: [forCodex] },
    { create_task: task('queued') },
  );
  const expected = { ai: 'codex', model: 'gpt-6-luna', agent: '', permissions: 'default' };
  await goTo(person, /^New chat/);
  let create = start();
  await choose(person, /^Mara/);
  await person.click(create.getByRole('button', { name: 'The news' }));
  await person.click(create.getByRole('button', { name: 'Create task' }));
  expect(asked(rust)).toMatchObject(expected);
  // From the search it is the same one
  await person.keyboard('{Control>}k{/Control}');
  const search = screen.getByRole('combobox', { name: 'Search tasks or actions' });
  await person.type(search, 'the news{Enter}');
  create = within(await screen.findByRole('main', { name: 'Start' }));
  await person.click(create.getByRole('button', { name: 'Create task' }));
  expect(rust.asked('create_task')).toHaveLength(2);
  expect(asked(rust)).toMatchObject(expected);
});

test('what it can do on its own stays as it was chosen when the AI changes', async () => {
  const { rust, person } = await open({ agents: [] }, { create_task: task('queued') });
  await goTo(person, /^New chat/);
  const create = start();
  await choose(person, /^Plan only/);
  await choose(person, /^Codex/);
  await person.type(create.getByRole('textbox'), 'Do it');
  await person.click(create.getByRole('button', { name: 'Send' }));
  expect(asked(rust)).toMatchObject({ ai: 'codex', permissions: 'plan' });
});

test('what was written for an agent that is gone goes to the AI, with its own permissions', async () => {
  const only = { accounts: [claude()] };
  const { rust, person } = await open(
    { ...only, agents: [mayEdit] },
    { create_task: task('queued') },
  );
  await goTo(person, /^New chat/);
  await choose(person, /^Mara/);
  await person.type(start().getByRole('textbox'), 'The news');
  await goTo(person, /^shop/);
  const agents = [{ ...mayEdit, is_gone: true }];
  rust.answer('load_state', state([task('running')], { ...only, agents }));
  await rust.tell('tasks');
  await goTo(person, /^New chat/);
  await person.click(start().getByRole('button', { name: 'Send' }));
  expect(asked(rust)).toMatchObject({ text: 'The news', agent: '', permissions: 'default' });
});

test('after an update, a page stays open while the agents work', async () => {
  const { rust, person } = await open({ reopen: 'running' });
  await goTo(person, /^shop/);
  await page('shop');
  await rust.tell('tasks');
  expect(await page('shop')).toBeTruthy();
});

test('quitting while an agent is built says that somebody is at work', async () => {
  const { rust } = await open({ tasks: [], agents: [agent({ builder: 'claude' })] });
  await rust.tell('cue', 'leaving');
  expect(await screen.findByRole('dialog', { name: '1 agent is still active' })).toBeTruthy();
});

// With none yet. What is saved in the settings is there the next time they are read.
async function openEmpty(answers: Record<string, unknown> = {}) {
  const accounts = [claude(), codex()];
  const opened = await open({ agents: [], accounts }, answers);
  opened.rust.answer('save_settings', (saved: Pick<AppState, 'settings'>) => {
    opened.rust.answer('load_state', state([], { agents: [], accounts, ...saved }));
  });
  return opened;
}
const guide = () => within(screen.getByRole('dialog', { name: 'How agents work' }));
const press = (person: Person, { getByRole }: Pick<typeof screen, 'getByRole'>, name: string) =>
  person.click(getByRole('button', { name }));

test('the first time, an agent is explained in three steps, and later only if it is asked', async () => {
  const { rust, person } = await openEmpty();
  await goTo(person, /^See how/);
  expect(guide().getByRole('heading').textContent).toBe('An agent is your AI, working your way');
  await press(person, guide(), 'Next');
  // What moves is told in one sentence to who does not see it
  expect(guide().getByRole('img').getAttribute('aria-label')).toMatch(/^You write three things/);
  await press(person, guide(), 'Back');
  await press(person, guide(), 'Step 3 of 3');
  expect(guide().getByRole('heading').textContent).toBe('Nothing is applied without your yes');
  expect(guide().queryByRole('button', { name: 'Skip' })).toBeNull();
  await press(person, guide(), 'Create my agent');
  const ask = dialog('Create an agent');
  expect(document.activeElement).toBe(ask.getByRole('textbox'));
  expect(rust.asked('save_settings')[0]).toMatchObject({ settings: { seen: ['agents'] } });
  await press(person, ask, 'Close');
  await goTo(person, /^See how/);
  // What was written is still there after looking at it again
  await person.clear(dialog('Create an agent').getByRole('textbox'));
  await person.type(dialog('Create an agent').getByRole('textbox'), 'Writes');
  await press(person, dialog('Create an agent'), 'See how it works');
  await press(person, guide(), 'Skip');
  const box = dialog('Create an agent').getByRole<HTMLTextAreaElement>('textbox');
  expect(box.value).toBe('Writes');
  expect(rust.asked('save_settings')).toHaveLength(1);
});

test('the sidebar invites to build the first agent until it is put away', async () => {
  const { rust, person } = await openEmpty();
  expect(side().getByText('Create your first agent')).toBeTruthy();
  await press(person, side(), 'Remove this invitation');
  expect(side().getByText('No agents yet.')).toBeTruthy();
  const add = side().getByRole('button', { name: 'Create an agent' });
  expect(document.activeElement).toBe(add);
  expect(rust.asked('save_settings')[0]).toMatchObject({
    settings: { seen: ['agents-invitation'] },
  });
  await person.click(add);
  expect(guide().getByRole('img')).toBeTruthy();
});

test('the start offers to build an agent next to who can answer, and keeps what was written', async () => {
  const { person } = await open({ agents: [], accounts: [claude()] }, { program_info: programs() });
  await person.type(start().getByRole('textbox'), 'Write the news');
  await person.click(start().getByRole('menuitem', { name: 'Create an agent' }));
  await person.click(guide().getByRole('button', { name: 'Close' }));
  await goTo(person, /^New chat/);
  expect(start().getByRole<HTMLTextAreaElement>('textbox').value).toBe('Write the news');
});

test('nobody is invited to build what they could not use', async () => {
  const none = programs({ claude: missing('claude_missing'), codex: missing('codex_missing') });
  await open({ agents: [], accounts: [] }, { program_info: none });
  await waitFor(() => expect(side().getByText('No agents yet.')).toBeTruthy());
  cleanup();
  // Any of the two is enough
  const only = programs({ claude: missing('claude_missing'), codex: program('0.180.0') });
  await open({ agents: [], accounts: [codex()] }, { program_info: only });
  expect(await side().findByText('Create your first agent')).toBeTruthy();
  cleanup();
  // With one, also if it is not finished, there is nothing left to invite to
  await open({ agents: [agent({ is_draft: true })] });
  expect(side().queryByText('Create your first agent')).toBeNull();
});

test('without motion, the explanation stays on the moment that matters', async () => {
  const moves = vi.spyOn(Element.prototype, 'animate');
  const { person } = await openEmpty();
  await goTo(person, /^See how/);
  expect(moves).toHaveBeenCalled();
  await press(person, guide(), 'Close');
  moves.mockClear();
  const media = { matches: true, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal('matchMedia', () => media);
  await goTo(person, /^Create an agent/);
  await press(person, dialog('Create an agent'), 'See how it works');
  await press(person, guide(), 'Step 3 of 3');
  expect(moves).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
