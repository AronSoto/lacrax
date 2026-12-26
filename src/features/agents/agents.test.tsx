import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from '@lacrax/app/App';
import type { AppState } from '@lacrax/lib/api';
import {
  agent,
  agentPage,
  talk,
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
  talk: [talk({ by: 'codex' })],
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
// The first one: what is next to a page has its own name
const side = () => within(screen.getAllByRole('complementary')[0]!);
const goTo = (person: Person, name: RegExp) => person.click(side().getByRole('button', { name }));
const page = async (name: string) => within(await screen.findByRole('main', { name }));
// How she is, and not what is asked of her
const configure = async (person: Person) => {
  await goTo(person, /^Mara/);
  await person.click(await screen.findByRole('button', { name: 'Configure' }));
};
const card = async () => within(await screen.findByRole('region', { name: 'Pending decision' }));
const dialog = (name: string) => within(screen.getByRole('dialog', { name }));
// How the agent is, next to the conversation
const sheet = async (person: Person, name = 'How it is') => {
  if (!screen.queryByRole('complementary', { name }))
    await person.click(await screen.findByRole('button', { name: 'How it is' }));
  return within(await screen.findByRole('complementary', { name }));
};

test('an agent starts from what the person wants it for, and is seen while it is built', async () => {
  const known = { ...settings, seen: ['agents', 'agents-invitation'] };
  const { rust, person } = await open({ agents: [], settings: known }, { build_agent: 'lia' });
  expect(side().getByText('No agents yet.')).toBeTruthy();
  await goTo(person, /^Create an agent/);
  const create = await page('Create an agent');
  const box = create.getByRole('textbox', { name: 'What you want it for' });
  expect(document.activeElement).toBe(box);
  await person.type(box, 'Answers customers');
  // Who builds it is one thing, and with what it will do its tasks, another
  const how = await sheet(person);
  const builder = create.getAllByRole('button', { name: 'Codex' })[0]!;
  expect(how.queryAllByRole('button', { name: 'Codex' })).not.toContain(builder);
  await person.click(builder);
  await person.click(how.getByRole('menuitemradio', { name: /^Haiku/ }));
  await person.click(how.getByRole('menuitemradio', { name: /^Accept edits/ }));
  await person.type(how.getByRole('textbox', { name: 'Name' }), 'Lia');
  const lia = agent({ id: 'lia', name: '', job: '', about: '', is_draft: true, builder: 'codex' });
  rust.answer('load_state', state([], { agents: [lia], accounts: [claude(), codex()] }));
  const working = talk({
    asked: 'Answers customers',
    answer: '',
    by: 'codex',
    stage: { writing: 'skill' },
    made: [
      { kind: null, name: 'Lia', is_gone: false },
      { kind: 'instructions', name: '', is_gone: false },
    ],
  });
  const half = {
    name: 'Lia',
    job: 'Support',
    pieces: [piece({ text: '# Lia\n\n- Short answers.' })],
  };
  rust.answer('agent_page', agentPage({ ...half, talk: [working] }));
  await person.click(create.getByRole('button', { name: 'Build the agent' }));
  const [asked] = rust.asked('build_agent');
  expect(asked!.prompt).toMatchObject({
    ai: 'codex',
    model: 'gpt-6-luna',
    text: 'Answers customers',
  });
  const works = { ai: 'claude', model: 'haiku', effort: '', permissions: 'acceptEdits' };
  expect(asked!.own).toMatchObject({ name: 'Lia', job: '', ...works });
  const draft = await page('Lia');
  expect(draft.getByText('Preparing what it knows how to do')).toBeTruthy();
  const did = within(draft.getByRole('list', { name: 'What it did' }));
  expect(did.getAllByRole('listitem').map((x) => x.textContent)).toEqual([
    'Named it Lia',
    'Wrote how it works',
  ]);
  // What is already whole is in its sheet, and there is nothing to say yes to
  expect((await sheet(person)).getByText('Short answers.')).toBeTruthy();
  expect(draft.queryByRole('region', { name: 'Pending decision' })).toBeNull();
  await person.click(draft.getByRole('button', { name: 'Stop' }));
  expect(rust.asked('stop_agent')).toEqual([{ agent: 'lia' }]);
});

test('each thing its AI writes is there without waiting for the rest', async () => {
  const coming = agent({ is_draft: true, builder: 'claude' });
  const stage = 'thinking' as const;
  const { rust, person } = await open(
    { agents: [coming] },
    { agent_page: agentPage({ pieces: [], talk: [talk({ answer: '', stage })] }) },
  );
  await goTo(person, /^Mara/);
  const mara = await page('Mara');
  expect(await mara.findByText('Thinking how it should work')).toBeTruthy();
  const checking = talk({ answer: '', stage: 'checking' });
  rust.answer('agent_page', agentPage({ talk: [checking] }));
  await rust.tell('conversation', 'another');
  expect(mara.getByText('Thinking how it should work')).toBeTruthy();
  await rust.tell('conversation', 'mara');
  expect(await mara.findByText('Checking that nothing acts without asking you')).toBeTruthy();
});

test('what helps to build it goes with what is asked, and of a folder only what it says', async () => {
  const attached = [{ name: 'guide.md', path: 'C:/guide.md', is_folder: false }];
  const looked = { images: [], attached };
  const { rust, person } = await open({}, { look_at: looked, build_agent: 'mara' });
  await goTo(person, /^Create an agent/);
  const create = await page('Create an agent');
  expect(create.getByText(/^Only its README, its instructions/)).toBeTruthy();
  await rust.tell('tauri://drag-drop', { paths: ['C:/guide.md'] });
  expect(await create.findByText('guide.md')).toBeTruthy();
  await person.type(create.getByRole('textbox', { name: 'What you want it for' }), 'Like this');
  await person.click(create.getByRole('button', { name: 'Build the agent' }));
  expect(rust.asked('build_agent')[0]!.prompt).toMatchObject({ attached });
});

test('what got no answer can be asked for again as it was', async () => {
  const stopped = agentPage({
    pieces: [],
    problem: { reason: 'stopped_by_person', detail: '' },
    talk: [talk({ asked: 'Answers customers', answer: '', by: 'codex' })],
  });
  const waits = agent({ is_draft: true, is_waiting: true });
  const { rust, person } = await open({ agents: [waits] }, { agent_page: stopped });
  await goTo(person, /^Mara/);
  const why = await card();
  expect(why.getByRole('alert').textContent).toBe('You stopped it. Nothing of this was kept.');
  await person.dblClick(why.getByRole('button', { name: 'Ask for it again' }));
  // Once, and by whoever built it. What went with it is brought back from what was kept
  expect(rust.asked('ask_agent_again')).toMatchObject([{ agent: 'mara', prompt: { ai: 'codex' } }]);
});

test('what cannot start is said there, and what was written stays', async () => {
  const { person } = await open({}, { build_agent: failure('claude_missing') });
  await goTo(person, /^Create an agent/);
  const create = await page('Create an agent');
  await person.click(create.getByRole('button', { name: 'Support' }));
  await person.click(create.getByRole('button', { name: 'Build the agent' }));
  expect((await create.findByRole('alert')).textContent).toContain('Claude Code is not on this PC');
  const written = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'What you want it for' }).value;
  expect(written()).toContain('Answers the questions');
  // Also after leaving to look at something else
  await goTo(person, /^New chat/);
  await goTo(person, /^Create an agent/);
  expect(written()).toContain('Answers the questions');
});

test('a change is read before it is applied, with all that would run on its own', async () => {
  const waits = agent({ is_waiting: true });
  const { rust, person } = await open({ agents: [waits] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  const change = await card();
  expect(change.getByText('1 change for Mara. Are they right?')).toBeTruthy();
  // By the name that the person knows, and not by the one of its file
  expect(change.getByText('How it works')).toBeTruthy();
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
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Say how it should be' });
  await person.type(box, 'Only in the titles{Enter}');
  // By the same AI that proposed it
  expect(rust.asked('tell_agent')[0]).toMatchObject({
    agent: 'mara',
    prompt: { ai: 'codex', text: 'Only in the titles' },
  });
  await waitFor(() => expect(box.value).toBe(''));
  await person.click(change.getByRole('button', { name: 'Discard' }));
  expect(rust.asked('discard_proposal')).toEqual([{ agent: 'mara' }]);
});

test('a proposal that is discarded leaves its page', async () => {
  const draft = agent({ is_draft: true, is_waiting: true });
  const { rust, person } = await open({ agents: [draft] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  const ask = await card();
  expect(ask.getByText('Do we create Mara?')).toBeTruthy();
  rust.answer('load_state', state([task('running')]));
  await person.click(ask.getByRole('button', { name: 'Discard' }));
  await rust.tell('tasks');
  expect(await screen.findByRole('main', { name: 'Start' })).toBeTruthy();
});

test('once created, it is ready to be asked for something', async () => {
  const draft = agent({ is_draft: true, is_waiting: true });
  const { rust, person } = await open({ agents: [draft] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  const create = await (await card()).findByRole('button', { name: 'Create Mara' });
  rust.answer('load_state', state([], { agents: [agent()] }));
  await person.click(create);
  await rust.tell('tasks');
  expect(await screen.findByRole('heading', { name: 'What do you ask of Mara?' })).toBeTruthy();
  expect(screen.getByText('Mara can take tasks now.')).toBeTruthy();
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

test('how it is, is read in its sheet, and file by file one step away', async () => {
  const skill = piece({
    kind: 'skill',
    name: 'A post',
    file: 'skills/post/SKILL.md',
    when: 'To write',
  });
  const how = piece({
    text: '# Mara\n\nWrites.\n\n- One idea\n  per text.\n- No exclamation marks.',
  });
  const { rust, person } = await open(
    {},
    { agent_page: agentPage({ pieces: [how, skill, hook] }) },
  );
  await configure(person);
  const own = await sheet(person);
  const works = within(own.getByRole('region', { name: 'How it works' }));
  const lines = works.getAllByRole('listitem').map((x) => x.textContent!.trim());
  // All that it says: a line that is not in the list is an order too
  expect(lines).toEqual(['Writes.', 'One idea per text.', 'No exclamation marks.']);
  expect(works.queryByRole('button', { name: 'Read it whole' })).toBeNull();
  expect(own.getByText('To write')).toBeTruthy();
  await person.click(own.getByRole('switch', { name: 'Spelling' }));
  expect(rust.asked('turn_hook')).toEqual([{ agent: 'mara', hook: hook.hook, on: false }]);
  await person.click(own.getByRole('button', { name: 'See its files' }));
  await person.click((await sheet(person, 'Its files')).getByRole('button', { name: 'Spelling' }));
  const spelling = await sheet(person, 'Spelling');
  expect(spelling.getByText('Before it says that it finished')).toBeTruthy();
  await person.click(spelling.getByRole('button', { name: 'Edit it by hand' }));
  expect(rust.asked('open_agent_file')).toEqual([{ agent: 'mara', file: 'hooks/hooks.json' }]);
  // One step back each time, and then the keyboard is where it was
  await person.keyboard('{Escape}{Escape}');
  expect(screen.getByRole('complementary', { name: 'How it is' })).toBeTruthy();
  await person.keyboard('{Escape}');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'How it is' }));
});

test('what is not created yet is read whole, and there is no file to change', async () => {
  const draft = agent({ is_draft: true, is_waiting: true });
  const { person } = await open({ agents: [draft] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  await person.click((await sheet(person)).getByRole('button', { name: 'See its files' }));
  const files = await sheet(person, 'Its files');
  await person.click(files.getByRole('button', { name: 'How it works' }));
  const how = await sheet(person, 'How it works');
  expect(how.getByText('One idea per text.')).toBeTruthy();
  expect(how.queryByRole('button', { name: 'Edit it by hand' })).toBeNull();
});

test('what is left out of its sheet is said, and it is read whole from there', async () => {
  const lines = Array.from({ length: 10 }, (_, i) => `- Line ${i + 1}.`).join('\n');
  const { rust, person } = await open(
    {},
    { agent_page: agentPage({ pieces: [piece({ text: `${lines}\n\nAnd one more.` })] }) },
  );
  await configure(person);
  const own = await sheet(person);
  expect(own.queryByText('Line 9.')).toBeNull();
  expect(own.getByRole('button', { name: '3 lines more' })).toBeTruthy();
  // An example is only in its file, and it is not left out in silence
  const short = piece({ text: '- Short.\n\n```\nnpm run all\n```' });
  rust.answer('agent_page', agentPage({ pieces: [short] }));
  await rust.tell('tasks');
  await person.click(await own.findByRole('button', { name: 'Read it whole' }));
  expect((await sheet(person, 'How it works')).getByText('npm run all')).toBeTruthy();
});

test('stopping and sending are two buttons, and none takes the place of the other', async () => {
  const waits = agent({ is_waiting: true });
  const { rust, person } = await open({ agents: [waits] }, { agent_page: proposal });
  await goTo(person, /^Mara/);
  await card();
  const send = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
  await person.type(screen.getByRole('textbox', { name: 'Say how it should be' }), 'Shorter');
  expect(send().disabled).toBe(false);
  rust.answer('load_state', state([], { agents: [agent({ builder: 'claude' })] }));
  await rust.tell('tasks');
  expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
  expect(send().disabled).toBe(true);
  await person.clear(screen.getByRole('textbox', { name: 'Say how it should be' }));
});

test('what changes in the panel by itself does not take the keyboard from who writes', async () => {
  const post = piece({ kind: 'skill', name: 'A post', file: 'skills/post/SKILL.md' });
  const { rust, person } = await open({}, { agent_page: agentPage({ pieces: [piece(), post] }) });
  await configure(person);
  await person.click((await sheet(person)).getByRole('button', { name: 'See its files' }));
  await person.click((await sheet(person, 'Its files')).getByRole('button', { name: 'A post' }));
  const reads = await sheet(person, 'A post');
  expect(reads).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('complementary', { name: 'A post' }));
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Say how it should be' });
  await person.type(box, 'Without ');
  // Its AI calls it something else meanwhile
  rust.answer('agent_page', agentPage({ pieces: [piece(), { ...post, name: 'An article' }] }));
  await rust.tell('tasks');
  expect(await screen.findByRole('complementary', { name: 'Its files' })).toBeTruthy();
  await person.keyboard('posts');
  expect(box.value).toBe('Without posts');
  await person.clear(box);
});

test('the panel is as wide as it was left, on any page, and never too narrow', async () => {
  const { rust, person } = await open();
  await configure(person);
  await sheet(person);
  const edge = () => screen.getByRole('separator', { name: 'Width of the panel' });
  expect(edge().getAttribute('aria-valuenow')).toBe('324');
  // Its edge is on its left: that is where it grows to
  fireEvent.keyDown(edge(), { key: 'ArrowRight' });
  expect(rust.asked('save_settings')).toEqual([]);
  fireEvent.keyDown(edge(), { key: 'ArrowLeft' });
  const wider = { ...settings, panel_width: 340 };
  expect(rust.asked('save_settings')[0]).toMatchObject({ settings: wider });
  rust.answer('load_state', state([], { settings: wider }));
  await rust.tell('tasks');
  await goTo(person, /^shop/);
  await person.click((await page('shop')).getByRole('button', { name: 'Details' }));
  expect(screen.getByRole('complementary', { name: 'Details' }).style.width).toBe('340px');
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
  expect(screen.getByText('You are changing how Mara is.')).toBeTruthy();
  const its = await sheet(person);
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
  const how = setup.getByRole<HTMLTextAreaElement>('textbox', { name: 'Say how it should be' });
  expect(how.value).toBe('');
  await person.type(how, 'Shorter');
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

test('what does not run with Codex is said where it is chosen, and in its files', async () => {
  const mara = agent({ ai: 'codex', model: 'gpt-6-luna' });
  const { person } = await open({ agents: [mara] }, { agent_page: whole });
  await configure(person);
  const its = await sheet(person);
  const said = 'With Codex, its hooks and its helpers do not run. Everything else, as with Claude.';
  expect(its.getByText(said)).toBeTruthy();
  // Both are offered, and the one that leaves something out says so before it is chosen
  expect(its.getByText('Codex: Without its hooks or its helpers')).toBeTruthy();
  await person.click(its.getByRole('button', { name: 'Claude' }));
  expect(its.getByRole('button', { name: 'Model: Opus 5.5, High' })).toBeTruthy();
  expect(its.queryByText(said)).toBeNull();
  await person.click(its.getByRole('button', { name: 'See its files' }));
  for (const name of [/^Editor/, /^Spelling/]) {
    const one = (await sheet(person, 'Its files')).getByRole('button', { name });
    expect(within(one).getByText('Not with Codex')).toBeTruthy();
    await person.click(one);
    const again = 'Codex does not run it. It is back when Mara works with Claude.';
    expect(screen.getByText(again)).toBeTruthy();
    await person.click(screen.getByRole('button', { name: 'Back' }));
  }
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
  const its = await sheet(person);
  expect(its.getByRole<HTMLInputElement>('switch', { name: 'Spelling' }).checked).toBe(false);
  expect(its.queryByText(/do not run/)).toBeNull();
  await person.click(its.getByRole('button', { name: 'See its files' }));
  expect(screen.queryByText('Not with Codex')).toBeNull();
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
  const its = await sheet(person);
  const name = its.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
  // Left blank it is as it was, and Escape is only for what is being written
  await person.clear(name);
  await person.keyboard('{Enter}');
  expect([name.value, rust.asked('set_agent_look')]).toEqual(['Mara', []]);
  await person.type(name, 'x{Escape}');
  expect(name.value).toBe('Mara');
  await person.clear(name);
  await person.type(name, 'Vera{Enter}');
  const kept = { agent: 'mara', job: 'Texts', face: 'mara' };
  await waitFor(() => expect(rust.asked('set_agent_look')).toEqual([{ ...kept, name: 'Vera' }]));
  await person.click(its.getByRole('button', { name: 'Change its face' }));
  const look = dialog('Change its face');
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
  await waitFor(() => expect(rust.asked('set_agent_look')).toHaveLength(2));
  const saved = rust.asked('set_agent_look')[1]!;
  expect(saved).toMatchObject({ name: 'Mara', job: 'Texts' });
  expect(saved.face).toMatch(/^mara-2 hair=\d+ glasses=2 beard=0$/);
  expect(screen.queryByRole('dialog', { name: 'Change its face' })).toBeNull();
});

test('what is being written stays while its AI gives it a name', async () => {
  const coming = agent({ is_draft: true, name: '', job: '', builder: 'claude' });
  const nameless = agentPage({ name: '', job: '', pieces: [] });
  const { rust, person } = await open({ agents: [coming] }, { agent_page: nameless });
  await goTo(person, /^New agent/);
  const its = await sheet(person);
  const field = (name: string) => its.getByRole<HTMLInputElement>('textbox', { name });
  await person.type(field('What it does'), 'News');
  rust.answer('agent_page', agentPage({ pieces: [] }));
  await rust.tell('conversation', 'mara');
  await waitFor(() => expect(field('Name').value).toBe('Mara'));
  expect(field('What it does').value).toBe('News');
  await person.keyboard('{Enter}');
  await waitFor(() =>
    // The name is still of its AI: nobody chose it
    expect(rust.asked('set_agent_look')).toMatchObject([{ name: '', job: 'News' }]),
  );
});

test('while it is read, nobody says that an agent or a project has nothing', async () => {
  let answer: (value: unknown) => void = () => {};
  const late = () => new Promise((done) => (answer = done));
  const { person } = await open({}, { agent_page: late, project_page: late });
  await configure(person);
  const its = await sheet(person);
  const nothing = 'You have not asked anything of it yet.';
  expect(screen.getByText('Loading the conversation…')).toBeTruthy();
  expect([its.getByText('Loading…'), screen.queryByText(nothing)]).toEqual([
    expect.anything(),
    null,
  ]);
  await act(async () => answer(agentPage({ pieces: [] })));
  expect(await screen.findByText(nothing)).toBeTruthy();
  expect(its.getByText('It says nothing yet.')).toBeTruthy();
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
const guide = () => screen.queryByRole('region', { name: 'How an agent works' });
const press = (person: Person, { getByRole }: Pick<typeof screen, 'getByRole'>, name: string) =>
  person.click(getByRole('button', { name }));

test('the first time, an agent is explained over its box, and later only if it is asked', async () => {
  const { rust, person } = await openEmpty();
  await goTo(person, /^See how/);
  const steps = within(guide()!).getAllByRole('listitem');
  expect(steps.map((x) => x.querySelector(':scope > b')!.textContent)).toEqual([
    'You say what you want it for',
    'Your AI builds it',
    'You say yes',
  ]);
  // It is in nobody's way: one can write from the start
  const box = () => screen.getByRole('textbox', { name: 'What you want it for' });
  expect(document.activeElement).toBe(box());
  await person.type(box(), 'Writes');
  await press(person, screen, 'Close the explanation');
  expect([guide(), document.activeElement]).toEqual([null, box()]);
  expect(rust.asked('save_settings')[0]).toMatchObject({ settings: { seen: ['agents'] } });
  await goTo(person, /^New chat/);
  await goTo(person, /^See how/);
  expect(guide()).toBeNull();
  await press(person, screen, 'How agents work');
  expect(guide()).toBeTruthy();
  await press(person, screen, 'Close the explanation');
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
  expect(guide()).toBeTruthy();
});

test('the start offers to build an agent next to who can answer, and keeps what was written', async () => {
  const { person } = await open({ agents: [], accounts: [claude()] }, { program_info: programs() });
  await person.type(start().getByRole('textbox'), 'Write the news');
  await person.click(start().getByRole('menuitem', { name: 'Create an agent' }));
  expect(await page('Create an agent')).toBeTruthy();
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
