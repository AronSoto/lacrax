import { act, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { failure, fromHeader, pullCheck, state, task } from '@lacrax/test/backend';
import { moveClock } from '@lacrax/test/clock';
import { done, inMain, open } from '@lacrax/test/window';

moveClock();

const onGithub = { pull_offer: { repo: 'ana/shop', is_behind: false } };
const PULL = 'https://github.com/ana/shop/pull/12';
const pullDialog = (name = 'Create a PR') => within(screen.getByRole('dialog', { name }));

test('a PR has its shape while GitHub answers', async () => {
  const check_pull = () => new Promise(() => {});
  const { person } = await open({ load_state: state([done()]), ...onGithub, check_pull });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  expect(pullDialog().getByText('Asking GitHub…').closest('[aria-busy]')).toBeTruthy();
});

test('what is on its way has its shape, and its place, from the start', async () => {
  const never = () => new Promise(() => {});
  const load_state = state([done({ title: 'Fix the cart', added: 3 })]);
  const { rust, person } = await open({ load_state, ...onGithub, check_merge: never });
  const shape = (root: ReturnType<typeof within>, words: string) =>
    expect(root.getByText(words).closest('[aria-busy]'), words).toBeTruthy();
  // Whether it can be merged
  shape(inMain(), 'Loading…');
  rust.answer('discard_loss', never);
  await fromHeader(person, 'Discard the work…');
  const discard = within(screen.getByRole('dialog', { name: /^Discard the work of/ }));
  shape(discard, 'Looking at what would be lost…');
  await person.click(discard.getByRole('button', { name: 'Keep it' }));
  rust.answer('diagnosis', never);
  await person.keyboard('{Control>},{/Control}');
  await person.click(screen.getByRole('button', { name: 'See and copy' }));
  shape(within(await screen.findByRole('dialog', { name: 'Copy a diagnosis' })), 'Gathering it…');
});

test('a PR is published as the person read it, and only when they press', async () => {
  const check_pull = pullCheck({}, { base: 'main' });
  const { rust, person } = await open({
    load_state: state([done({ title: 'Fix the cart' })]),
    ...onGithub,
    check_pull,
  });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  const title = await pullDialog().findByRole<HTMLInputElement>('textbox', { name: 'Title' });
  const text = pullDialog().getByRole<HTMLTextAreaElement>('textbox', { name: /^Text/ });
  expect([title.value, text.value]).toEqual(['Fix the cart', 'The cart keeps its prices.']);
  expect(document.activeElement).toBe(title);
  // Where it goes, who can read it and with whose account
  for (const words of ['ana/shop', 'Private', 'lacrax/done', 'main'])
    expect(pullDialog().getByText(words), words).toBeTruthy();
  expect(pullDialog().getByText(/published with your account ana/)).toBeTruthy();
  await person.clear(title);
  expect(pullDialog().getByRole<HTMLButtonElement>('button', { name: 'Create PR' }).disabled).toBe(
    true,
  );
  await person.type(title, 'Keep the prices');
  expect(rust.asked('publish_task')).toEqual([]);
  rust.answer('publish_task', () => {
    rust.answer('load_state', state([done({ pull_request: PULL })]));
  });
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect(rust.asked('publish_task')).toEqual([
    { task: 'done', seen: check_pull.target, title: 'Keep the prices', text: text.value },
  ]);
  expect(await screen.findByText('PR created.')).toBeTruthy();
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
  expect(screen.queryByRole('dialog', { name: 'Create a PR' })).toBeNull();
  await person.click(inMain().getByRole('button', { name: 'See it on GitHub' }));
  expect(rust.asked('open_link')).toEqual([{ url: PULL }]);
  // It can still go to the folder of the person
  expect(inMain().getByRole('button', { name: 'Merge into develop' })).toBeTruthy();
});

test('before publishing it says all that the person may not expect', async () => {
  const surprises = [
    /repository is public: anyone can read/,
    /2 commits of yours go with it/,
    /pre-push.* Lacrax does not run it/,
  ];
  const load_state = state([done()]);
  const check_pull = pullCheck({ own_commits: 2, skips_hook: true }, { is_public: true });
  const { rust, person } = await open({ load_state, ...onGithub, check_pull });
  const start = async () =>
    person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  await start();
  for (const words of surprises) expect(await pullDialog().findByText(words)).toBeTruthy();
  await person.click(pullDialog().getByRole('button', { name: 'Cancel' }));
  rust.answer('check_pull', pullCheck());
  await start();
  await pullDialog().findByRole('textbox', { name: 'Title' });
  for (const words of surprises) expect(pullDialog().queryByText(words)).toBeNull();
});

test('what was written for a PR is not lost when it fails or is closed', async () => {
  const { rust, person } = await open({
    load_state: state([done({ id: 'kept' })]),
    ...onGithub,
    publish_task: failure('pull_changed'),
  });
  const start = async () =>
    person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  const title = () => pullDialog().findByRole<HTMLInputElement>('textbox', { name: 'Title' });
  await start();
  await person.type(await title(), ', at last');
  rust.answer('check_pull', pullCheck({}, { is_public: true }));
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect((await pullDialog().findByRole('alert')).textContent).toMatch(/something changed/);
  // What is on screen is what changed, and pressing again sends that
  expect(await pullDialog().findByText('Public')).toBeTruthy();
  await person.click(pullDialog().getByRole('button', { name: 'Cancel' }));
  await start();
  expect((await title()).value).toBe('A task in done, at last');
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect(rust.asked('publish_task').at(-1)).toMatchObject({ seen: { is_public: true } });
});

test('a failure after closing the dialog is said too', async () => {
  let fail: (e: unknown) => void = () => {};
  const { person } = await open({
    load_state: state([done()]),
    ...onGithub,
    publish_task: () => new Promise((_, no) => (fail = no)),
  });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  await person.click(await pullDialog().findByRole('button', { name: 'Create PR' }));
  expect(pullDialog().getByRole('button', { name: 'Uploading…' })).toBeTruthy();
  // Nothing that looks like it could still be stopped
  expect(pullDialog().queryByRole('button', { name: 'Cancel' })).toBeNull();
  await person.click(pullDialog().getByRole('button', { name: 'Close' }));
  await act(async () => fail({ reason: 'push_failed', detail: 'GH013: it holds a secret' }));
  expect((await screen.findByRole('alert')).textContent).toContain('GH013');
});

test('without GitHub CLI or its session, it is connected from here', async () => {
  const { rust, person } = await open({
    load_state: state([done()]),
    ...onGithub,
    github_info: { state: 'missing', login: '' },
    project_repos: [{ project: 'shop', repo: 'ana/shop' }],
  });
  await person.click(await inMain().findByRole('button', { name: 'Connect GitHub' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Settings' }));
  expect(dialog.getByRole('heading', { name: 'Connections' })).toBeTruthy();
  expect(await dialog.findByText('Connect GitHub first')).toBeTruthy();
  await person.click(dialog.getByRole('button', { name: 'How to install it' }));
  expect(rust.asked('open_link')).toEqual([{ url: 'https://cli.github.com' }]);
  // Installed, the person comes back
  rust.answer('github_info', { state: 'signed_out', login: '' });
  dispatchEvent(new Event('focus'));
  await person.click(await dialog.findByRole('button', { name: 'Sign in' }));
  expect(rust.asked('sign_in_github')).toHaveLength(1);
  // The code is copied by GitHub CLI, and this is where it goes
  await waitFor(() =>
    expect(rust.asked('open_link').at(-1)).toEqual({ url: 'https://github.com/login/device' }),
  );
  rust.answer('github_info', { state: 'ready', login: 'ana' });
  dispatchEvent(new Event('focus'));
  expect(await dialog.findByText('Connected as ana, with GitHub CLI.')).toBeTruthy();
  expect(dialog.getByText('Ready for a PR')).toBeTruthy();
  await person.click(dialog.getByRole('button', { name: 'Close settings' }));
  expect(await inMain().findByRole('button', { name: 'Create a PR' })).toBeTruthy();
});

test('a session that ended in the meantime is connected from the dialog', async () => {
  const { person } = await open({
    load_state: state([done()]),
    ...onGithub,
    check_pull: failure('github_signed_out'),
  });
  await person.click(await inMain().findByRole('button', { name: 'Create a PR' }));
  await person.click(await pullDialog().findByRole('button', { name: 'Connect GitHub' }));
  expect(screen.queryByRole('dialog', { name: 'Create a PR' })).toBeNull();
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
});

test('the projects are in Connections before it is known where each one is', async () => {
  let arrived: (repos: unknown) => void = () => {};
  const project_repos = () => new Promise((done) => (arrived = done));
  const { person } = await open({ load_state: state([task('running')]), project_repos }, false);
  await person.keyboard('{Control>},{/Control}');
  await person.click(screen.getByRole('button', { name: 'Connections' }));
  const dialog = () => within(screen.getByRole('dialog', { name: 'Settings' }));
  const isTold = () => !!dialog().queryByText('It is not on GitHub.');
  expect(dialog().getByRole('heading', { name: 'Projects' })).toBeTruthy();
  expect(dialog().getByText('shop')).toBeTruthy();
  expect(isTold()).toBe(false);
  // What was seen before comes back at once, and it may not have one that was just added
  await act(async () => arrived([]));
  expect(isTold()).toBe(false);
  await person.click(dialog().getByRole('button', { name: 'General' }));
  await person.click(dialog().getByRole('button', { name: 'Connections' }));
  await act(async () => arrived([{ project: 'shop', repo: '' }]));
  expect(isTold()).toBe(true);
});

test('GitHub is asked for nothing when the project is not there or its work is in', async () => {
  const { rust } = await open({ load_state: state([done()]) });
  await inMain().findByRole('button', { name: 'Merge into develop' });
  expect(inMain().queryByRole('button', { name: 'Create a PR' })).toBeNull();
  expect(rust.asked('github_info')).toEqual([]);
  rust.answer('pull_offer', { repo: 'ana/shop', is_behind: false });
  rust.answer('check_merge', { fit: 'merged', into: 'develop', files: [] });
  dispatchEvent(new Event('focus'));
  expect(await inMain().findByText(/already in develop/)).toBeTruthy();
  expect(inMain().queryByRole('button', { name: 'Create a PR' })).toBeNull();
});

const OFFERS = [
  'Merge into develop',
  'Create a PR',
  'Create another PR',
  'Upload the new work',
  'See it on GitHub',
  'Ask the agent to solve it',
];
test.each([
  ['open', false, /^Its PR is ana\/shop#12\.$/, ['Merge into develop']],
  ['open', true, /without what was done since/, ['Merge into develop', 'Upload the new work']],
  ['closed', false, /was closed without merging/, ['Merge into develop', 'Create another PR']],
  ['closed', true, /was closed without merging/, ['Merge into develop', 'Create another PR']],
  // Merged there and not here: doing it again would only clash with it later
  ['merged', false, /is already merged on GitHub/, []],
  ['merged', true, /was merged without what/, ['Merge into develop', 'Create another PR']],
] as const)('a PR that is %s (behind: %s) says it, and offers what is left', async (...given) => {
  const [pull_state, is_behind, words, offers] = given;
  await open({
    load_state: state([done({ pull_request: PULL })]),
    pull_offer: { repo: 'ana/shop', is_behind },
    pull_state,
  });
  expect(await inMain().findByText(words)).toBeTruthy();
  for (const name of OFFERS) {
    const isThere = name === 'See it on GitHub' || offers.some((offer) => offer === name);
    expect(!!inMain().queryByRole('button', { name }), name).toBe(isThere);
  }
});

test('what stops a merge is said with a PR too', async () => {
  await open({
    load_state: state([done({ pull_request: PULL })]),
    ...onGithub,
    check_merge: { fit: 'clash', into: 'develop', files: ['src/cart.ts'] },
  });
  const line = await inMain().findByText(/^Its PR is ana\/shop#12\. It clashes .*src\/cart\.ts/);
  expect(line).toBeTruthy();
  expect(inMain().getByRole('button', { name: 'Ask the agent to solve it' })).toBeTruthy();
});

test('a PR closed on GitHub is noticed on coming back, and another one can be made', async () => {
  const { rust, person } = await open({
    load_state: state([done({ pull_request: PULL })]),
    ...onGithub,
  });
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
  rust.answer('pull_state', 'closed');
  dispatchEvent(new Event('focus'));
  await person.click(await inMain().findByRole('button', { name: 'Create another PR' }));
  await pullDialog().findByRole('textbox', { name: 'Title' });
  rust.answer('publish_task', () => {
    rust.answer('pull_state', 'open');
    rust.answer('load_state', state([done({ pull_request: PULL.replace('12', '13') })]));
  });
  await person.click(pullDialog().getByRole('button', { name: 'Create PR' }));
  expect(await inMain().findByText('Its PR is ana/shop#13.')).toBeTruthy();
});

test('without an answer of GitHub, the PR is still there and nobody is alarmed', async () => {
  await open({
    load_state: state([done({ pull_request: PULL })]),
    ...onGithub,
    pull_state: failure('github_silent'),
  });
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
  expect(inMain().getByRole('button', { name: 'Merge into develop' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('what is done after a PR is uploaded to it, with no words to write', async () => {
  const load_state = state([done({ pull_request: PULL })]);
  const check_pull = pullCheck({}, { url: PULL });
  const { rust, person } = await open({
    load_state,
    pull_offer: { repo: 'ana/shop', is_behind: true },
    check_pull,
  });
  expect(await inMain().findByText(/without what was done since/)).toBeTruthy();
  await person.click(inMain().getByRole('button', { name: 'Upload the new work' }));
  const dialog = pullDialog('Upload the new work');
  expect(await dialog.findByText(/It goes to ana\/shop#12, which is already open/)).toBeTruthy();
  expect(dialog.queryByRole('textbox')).toBeNull();
  rust.answer('pull_offer', { repo: 'ana/shop', is_behind: false });
  await person.click(dialog.getByRole('button', { name: 'Upload' }));
  expect(rust.asked('publish_task')).toMatchObject([{ task: 'done', seen: check_pull.target }]);
  expect(await inMain().findByText('Its PR is ana/shop#12.')).toBeTruthy();
});

test('discarding what has a PR says that it stays on GitHub', async () => {
  const { person } = await open({ load_state: state([done({ pull_request: PULL })]) });
  await fromHeader(person, 'Discard the work…');
  expect(
    await screen.findByText(/What you uploaded stays on GitHub.* done after that is lost/),
  ).toBeTruthy();
  expect(screen.queryByText(/nowhere else/)).toBeNull();
});
