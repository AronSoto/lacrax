import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, onTestFailed, test } from 'vitest';
import { clean, onGithub, open, prepare, processesOf, workplace } from './lacrax.mjs';

let place;
let before;
let app;

// In order, and all in the same window: each one leaves nothing waiting for the next
const walk = (name, steps) =>
  test(name, async () => {
    onTestFailed(async () => {
      const image = await app.screenshot().catch(() => null);
      if (!image) return;
      const folder = new URL('./failures/', import.meta.url);
      mkdirSync(folder, { recursive: true });
      const file = expect.getState().currentTestName.replace(/\W+/g, '-');
      writeFileSync(new URL(`${file}.png`, folder), image);
    });
    await steps();
  });

// The first word tells the fake Claude what to do: src-tauri/tests/support/fake_claude.rs
async function create(text, ai, from = 'New chat') {
  const [project] = (await app.ask('load_state')).projects;
  await app.press(from);
  if (ai) {
    await app.press('Who does it: ');
    await app.press(ai);
  }
  await app.press('Where: ');
  await app.press(`${project.name} ${project.path}`);
  await app.write('Your message', text);
  await app.press('Create task');
}
// Narrow, the sidebar has no room for the tasks: from the page of the project they are always there
async function goTo(title) {
  await app.press('shop');
  await app.press(title);
  await app.opened(title);
}
// How an agent is. Where it would cover the conversation, it waits to be asked for
async function openSheet() {
  await app.see('You are changing how');
  if (!(await app.shows('What it does its tasks with'))) await app.press('How it is');
  await app.see('What it does its tasks with');
}
const ran = (task) => {
  const file = join(task.folder, 'executed.txt');
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
};

// What it says when it has ended, and waits for the yes of the person
const ENDED = 'It finished. Do you take it as good?';

// Narrow, the sidebar is only its icons, and a panel goes over the page
describe.for([
  ['wide', { width: 1360, height: 860 }],
  ['narrow', { width: 900, height: 640 }],
])('in a %s window', ([, size]) => {
  beforeAll(async () => {
    place = workplace();
    before = place.picture();
    app = await open(place, size);
    await prepare(app);
  });
  afterAll(async () => {
    await app?.quit().catch(() => {});
    await clean(place);
  });

  walk('it opens ready to write, and a chat needs no project', async () => {
    await app.write('Your message', 'hello there');
    await app.press('Send');
    await app.see('Got: hello there');
    // Its AI gave it a title, and with its answer it waits for nobody
    await app.see('About hello there');
    await app.see('Chat');
    expect(await app.shows('Need you')).toBe(false);
    // The dialog that chooses the folder is of Windows, and cannot be pressed from here
    await app.ask('add_project', { path: place.repo });
    await app.reload();
    await app.see('What can I help you with?');
  });

  walk(
    'allowing runs the command in the copy, and the folder of the person stays the same',
    async () => {
      await create('permission npm test');
      await app.see('wants to run a command');
      await app.decide('Allow');
      await app.see(ENDED);
      expect(ran(await app.task('permission npm test', 'review'))).toBe('npm test');
      expect(place.picture()).toEqual(before);
      await app.decide('Mark as done');
      await app.task('permission npm test', 'done');
    },
  );

  walk('denying runs nothing, and the conversation tells it', async () => {
    await create('permission rm all');
    await app.see('wants to run a command');
    await app.write('Your message', 'leave it as it is');
    await app.see('On sending it you deny this permission');
    await app.decide('Deny and send');
    await app.see(ENDED);
    expect(ran(await app.task('permission rm all', 'review'))).toBeNull();
    await app.see('You denied');
    await app.see('leave it as it is');
    await app.decide('Mark as done');
  });

  walk('after a decision nobody is taken away, and the next one is one press away', async () => {
    await create('permission one');
    await app.task('permission one', 'permission');
    await create('permission two');
    await app.task('permission two', 'permission');
    await goTo('permission one');
    await app.decide('Allow', 2);
    await app.task('permission one', 'review');
    await app.opened('permission one');
    // The second click of a hurry answered nothing
    expect(ran(await app.task('permission two', 'permission'))).toBeNull();
    await app.press('Also waiting for you: permission two');
    await app.opened('permission two');
    await app.decide('Allow');
    expect(ran(await app.task('permission two', 'review'))).toBe('two');
    for (const title of ['permission one', 'permission two']) {
      await goTo(title);
      await app.decide('Mark as done');
    }
  });

  walk('a command as long as it wants leaves its buttons at hand', async () => {
    const long = `permission ${'echo one more && '.repeat(90)}echo done`;
    await create(long);
    await app.see('wants to run a command');
    await app.decide('Allow');
    await app.see(ENDED);
    const { tasks } = await app.ask('load_state');
    const { folder } = tasks.find((x) => x.title.startsWith('permission echo'));
    expect(ran({ folder })).toBe(long.replace('permission ', ''));
    await app.decide('Mark as done');
  });

  walk('a long answer scrolls inside, with its end and its buttons in sight', async () => {
    await create(`tell ${'one more line, '.repeat(40)}\n${'- and another\n'.repeat(60)}`);
    await app.see(ENDED);
    await expect.poll(app.fits, { timeout: 5000 }).toBe(true);
    await app.decide('Mark as done');
  });

  walk('a question is answered, and the agent goes on with it', async () => {
    await create('question color');
    await app.see('Blue or green?');
    await app.decide('Green');
    await app.see('Got: Green');
    await app.see(ENDED);
    await app.decide('Mark as done');
  });

  walk('an agent is written to while it works, and reads it between two steps', async () => {
    await create('steps');
    const { folder } = await app.task('steps', 'running');
    await app.see('README.md');
    await app.write('Your message', 'In blue');
    await app.press('Send');
    await app.see('It reads it when this step ends');
    writeFileSync(join(folder, 'go'), '');
    await app.see('It read your message');
    await app.see('Heard: In blue');
    await app.see(ENDED);
    await app.decide('Mark as done');
    await app.see('You marked it as done');
  });

  walk('the review shows what changed, line by line', async () => {
    await create('change the title');
    await app.see(ENDED);
    await app.press('Changes');
    await app.see('# Shop');
    await app.see('# Changed');
    await app.press('new.txt');
    await app.see('two');
    await app.press('Files');
    await app.press('README.md');
    await app.see('# Changed');
    expect(place.picture()).toEqual(before);
    // What is decided is in the chat, and from the code it is one press away
    await app.press('It finished. Say if it is good');
    await app.decide('Mark as done');
  });

  walk(
    'a closed task gives its copy back, and picks it up again when somebody writes',
    async () => {
      const { folder } = await app.task('change the title', 'done');
      await expect.poll(() => existsSync(folder), { timeout: 20000 }).toBe(false);
      expect(place.picture()).toEqual(before);
      // What it did is still there to read, from its branch.
      await goTo('change the title');
      await app.press('Changes');
      await app.see('# Changed');
      await app.write('Your message', 'permission npm run again');
      await app.decide('Send');
      await app.task('change the title', 'permission');
      expect(existsSync(join(folder, 'new.txt'))).toBe(true);
      await app.press('An answer waits for you');
      await app.see('wants to run a command');
      await app.decide('Allow');
      expect(ran(await app.task('change the title', 'review'))).toBe('npm run again');
      await app.decide('Mark as done');
    },
  );

  walk('merging leaves the changes in the folder, and the commit to the person', async () => {
    const [, , branch] = before;
    await create('change the greeting');
    await app.see(ENDED);
    await app.decide('Mark as done');
    // Something of theirs in the middle: it is not mixed, and it says why
    writeFileSync(join(place.repo, 'README.md'), 'half written');
    await app.reload();
    await goTo('change the greeting');
    await app.see('To merge it, first commit or put away');
    expect(readFileSync(join(place.repo, 'README.md'), 'utf8')).toBe('half written');
    place.own('checkout', '-q', '--', '.');
    await app.reload();
    await goTo('change the greeting');
    await app.press(`Merge into ${branch}`);
    await app.see('ready and with no commit');
    await app.press('shop');
    await app.see(`Already in ${branch}`);
    expect(place.own('status', '--porcelain')).toBe('M  README.md\nA  new.txt');
    expect(place.own('rev-parse', 'HEAD')).toBe(before[1]);
    place.own('reset', '-q', '--hard');
    expect(place.picture()).toEqual(before);
  });

  walk('a PR takes the branch to GitHub, once it is connected from here', async () => {
    const github = onGithub(place);
    await create('change the menu');
    await app.see(ENDED);
    await app.decide('Mark as done');
    const { branch } = await app.task('change the menu', 'done');
    await app.press('Connect GitHub');
    await app.see('without a session');
    // Not with its button, which also opens a page of GitHub in the browser
    await app.ask('sign_in_github');
    await expect
      .poll(async () => (await app.ask('github_info')).state, { timeout: 20000 })
      .toBe('ready');
    await app.press('Check now');
    await app.see('Connected as ana, with GitHub CLI.');
    await app.press('Close settings');
    await app.press('Create a PR');
    await app.see('published with your account ana');
    expect(github.uploaded()).toBe('');
    await app.press('Create PR');
    await app.see('Its PR is ana/shop#1.');
    expect(github.uploaded()).toBe(branch);
    github.leave();
    expect(place.picture()).toEqual(before);
  });

  walk('discarding takes the copy and the branch away, and nothing of the person', async () => {
    await create('change the footer');
    await app.see(ENDED);
    const { folder, branch } = await app.task('change the footer', 'review');
    await app.press('More about this task');
    await app.press('Discard the work…');
    await app.press('Discard');
    await app.see('Discarded.');
    // What was said is still there
    await app.see('You discarded the work of this task');
    await expect.poll(() => existsSync(folder), { timeout: 20000 }).toBe(false);
    expect(place.own('branch', '--list', branch)).toBe('');
    expect(place.picture()).toEqual(before);
  });

  walk('closing the window leaves Lacrax and its agents there, and it comes back', async () => {
    await create('permission npm run build');
    await app.see('wants to run a command');
    const { id } = (await app.task('permission npm run build', 'permission')).decision;
    const left = await app.move({ x: 140, y: 90, width: 1010, height: 690 });
    await app.hide();
    // It stops drawing and asking what nobody sees
    expect(await app.hiddenPage()).toBe(true);
    // Somebody is still there to see what the agents ask for
    expect((await app.task('permission npm run build', 'permission')).decision.id).toBe(id);
    await app.openAgain();
    expect(await app.hiddenPage()).toBe(false);
    expect(await app.place()).toEqual(left);
    await app.opened('permission npm run build');
  });

  walk('with its window closed, the menu next to the clock brings what is asked for', async () => {
    const { waiting, plans } = await app.ask('tray_words');
    expect(waiting).toBe('1 waiting');
    expect(plans.map((plan) => plan.name)).toContain('Claude');
    await app.hide();
    await app.ask('press_tray', { line: 'ais' });
    await app.see('Compare models');
    expect(await app.isOpen()).toBe(true);
    await app.ask('press_tray', { line: 'open' });
    await app.opened('permission npm run build');
  });

  walk('if Lacrax dies, its agents go on, and their requests wait for you', async () => {
    const left = await app.place();
    const { id } = (await app.task('permission npm run build', 'permission')).decision;
    await app.crash();
    expect(processesOf(place.folder).join()).toContain('fake-claude');
    app = await open(place, size);
    // The window comes back where it was closed, and what waits is there at the start
    expect(await app.place()).toEqual(left);
    await app.press('permission npm run build');
    await app.opened('permission npm run build');
    const after = (await app.task('permission npm run build', 'permission')).decision;
    expect(after.id).toBe(id);
    await app.decide('Allow');
    expect(ran(await app.task('permission npm run build', 'review'))).toBe('npm run build');
    await app.decide('Mark as done');
  });

  walk('Codex works next to Claude, and it too goes on if Lacrax dies', async () => {
    await create('permission npm run lint', 'Codex');
    await app.see('wants to run a command');
    const { decision, folder } = await app.task('permission npm run lint', 'permission');
    await app.crash();
    // The program that stays with it is a copy: Lacrax itself is closed
    expect(processesOf(place.folder).join()).toContain('permission-');
    app = await open(place, size);
    await app.press('permission npm run lint');
    await app.opened('permission npm run lint');
    const after = (await app.task('permission npm run lint', 'permission')).decision;
    expect(after.id).toBe(decision.id);
    expect(ran({ folder })).toBeNull();
    await app.write('Your message', 'only this folder');
    await app.decide('Deny and send');
    await app.see('I did not allow that action. Do this instead: only this folder');
    expect(ran({ folder })).toBeNull();
    await app.write('Your message', 'edit notes.txt');
    await app.decide('Send');
    await app.see('wants to write a file');
    await app.see('+ two');
    await app.decide('Allow');
    await app.task('permission npm run lint', 'review');
    expect(readFileSync(join(folder, 'notes.txt'), 'utf8')).toBe('one\ntwo\n');
    await app.decide('Mark as done');
  });

  walk('an agent is built by talking, and does its tasks once the person says yes', async () => {
    await app.press('Search tasks or actions');
    await app.write('Search tasks or actions', 'Create an agent');
    await app.key('Enter');
    // The first time it is explained, over the box where it is asked for
    await app.see('An agent is your AI, working your way');
    await app.press('Close the explanation');
    await app.write('What you want it for', 'Writes for the shop');
    await app.press('Build the agent');
    await app.see('Do we create Mara?');
    // What would run on its own is there to read, and nothing is on disk until it is approved
    await app.see('npx cspell .');
    expect(existsSync(join(place.home, 'agents'))).toBe(false);
    await app.decide('Create Mara');
    // Created, it is there to ask it for something. How it is, is one step away
    await app.see('What do you ask of Mara?');
    expect(readdirSync(join(place.home, 'agents'))).toHaveLength(1);
    await app.press('Configure');
    await openSheet();
    await app.press('See its files');
    await app.see('Follows the guide');
    await app.press('Back to the chat');
    // From its page, it is already the one who does it
    await create('permission npm run post', '', 'Mara');
    await app.see('Mara wants to run a command');
    await app.decide('Allow');
    const { agent } = await app.task('permission npm run post', 'review');
    expect(agent).not.toBe('');
    await app.decide('Mark as done');
  });

  walk('its name and its face are changed from its page', async () => {
    await app.press('Mara');
    await app.press('Configure');
    await openSheet();
    await app.press('Change its face');
    await app.press('Face 4');
    await app.press('Beard: the next one');
    await app.see('1 of 2');
    await app.press('Save');
    await app.see('Saved.');
    await app.press('Name', 3);
    await app.write('Name', 'Vera');
    await app.key('Enter');
    await expect
      .poll(async () => (await app.ask('load_state')).agents[0].name, { timeout: 20000 })
      .toMatch(/Vera/);
    const [agent] = (await app.ask('load_state')).agents;
    expect(agent.name).toMatch(/Vera/);
    expect(agent.face).toMatch(/^\S+-3 hair=\d+ glasses=\d beard=1$/);
  });

  walk('a copy of an agent does its tasks at once, and goes without taking the first', async () => {
    const [{ name }] = (await app.ask('load_state')).agents;
    const copy = `${name} 2`;
    await app.menu(name);
    await app.press('Duplicate');
    await app.see(`You are changing how ${copy} is.`);
    expect(readdirSync(join(place.home, 'agents'))).toHaveLength(2);
    // What runs on its own was approved in the first one, and it is the same
    await app.menu(copy);
    await app.press('Ask it for something');
    await app.see(`What do you ask of ${copy}?`);
    await create('permission npm run copy', '', copy);
    await app.see(`${copy} wants to run a command`);
    await app.decide('Allow');
    await app.see(ENDED);
    await app.decide('Mark as done');
    await app.menu(copy);
    await app.press('Delete the agent…');
    await app.press('Delete');
    await expect
      .poll(() => readdirSync(join(place.home, 'agents')), { timeout: 20000 })
      .toHaveLength(1);
  });

  walk(
    'what is dropped on the window goes with the message, and a folder is only read',
    async () => {
      const [brand, notes] = [join(place.folder, 'brand'), join(place.folder, 'notes.txt')];
      mkdirSync(brand);
      writeFileSync(notes, 'of mine');
      await app.press('New chat');
      const payload = { paths: [brand, notes], position: { x: 0, y: 0 } };
      await app.ask('plugin:event|emit', { event: 'tauri://drag-drop', payload });
      await app.see('read only');
      await app.see('notes.txt');
      await app.write('Your message', 'given');
      await app.press('Send');
      // What it was told: it reads there without asking, and to change something it asks
      await app.see('"allow":["Read(//');
      await app.see('"ask":["Edit(//');
      expect(readFileSync(notes, 'utf8')).toBe('of mine');
    },
  );

  walk('without plan left it waits for it, and stops waiting when asked', async () => {
    const inAnHour = Math.round(Date.now() / 1000) + 3600;
    await create(`limit ${inAnHour}`, 'Codex');
    await app.see('Codex reached its 30-day limit');
    await app.decide('Wait until');
    await app.see('Codex has no plan left until');
    await app.decide('Stop waiting');
    await app.see('You stopped it.');
    await app.decide('Cancel task');
    // The other one goes on as if nothing had happened
    await create('something for Claude', 'Claude');
    await app.see(ENDED);
    await app.decide('Mark as done');
  });

  walk('quitting asks first, stops the agents, and they go on another day', async () => {
    const stayOpen = async (stay_open) => {
      const { settings } = await app.ask('load_state');
      await app.ask('save_settings', { settings: { ...settings, stay_open } });
      await app.reload();
    };
    await stayOpen(false);
    await create('permission npm run deploy');
    await app.see('wants to run a command');
    app.pressX();
    await app.see('1 agent is still active');
    expect(processesOf(place.folder).join()).toContain('fake-claude');
    await app.press('Stop and quit');
    await app.ended();
    expect(processesOf(place.folder)).toEqual([]);

    app = await open(place, size);
    await app.press('permission npm run deploy');
    await app.opened('permission npm run deploy');
    await app.see('You stopped it.');
    await app.write('Your message', 'permission npm run again');
    await app.decide('Resume');
    await app.see('wants to run a command');
    await app.decide('Allow');
    const task = await app.task('permission npm run deploy', 'review');
    expect(ran(task)).toBe('npm run again');
    await app.decide('Mark as done');
    // With nobody at work there is nothing to ask
    app.pressX();
    await app.ended();
    app = await open(place, size);
    await stayOpen(true);
  });

  walk('stopping an agent leaves nothing running', async () => {
    await create('slow work');
    await app.see('Half wa');
    await app.press('Stop');
    await app.see('You stopped it.');
    await app.see('Half wa');
    expect(processesOf(place.folder)).toEqual([]);
    await app.decide('Cancel task');
  });

  walk('when Claude cannot start, it says why', async () => {
    await create('silent failure');
    await app.see('The task stopped');
    await app.see('Invalid API key');
    await app.decide('Cancel task');
    await app.press('shop');
    await app.see('Cancelled in shop');
  });

  walk('what was closed is in its project, also after opening it again', async () => {
    await app.quit();
    app = await open(place, size);
    await app.press('shop');
    await app.see('permission rm all');
    await app.press('Search tasks or actions');
    await app.write('Search tasks or actions', 'npm test');
    await app.key('Enter');
    await app.see('You allowed');
  });

  walk('a project goes only with nothing open in it, and comes back as it was', async () => {
    const shop = async () => (await app.ask('load_state')).projects[0];
    const { id } = await shop();
    await app.menu('shop');
    await app.press('Change its name');
    await app.insert('My shop');
    await app.key('Enter');
    await expect.poll(async () => (await shop()).name, { timeout: 20000 }).toBe('My shop');
    expect(existsSync(place.repo)).toBe(true);
    await create('permission npm run last');
    await app.see('wants to run a command');
    await app.menu('My shop');
    await app.press('Remove from Lacrax…');
    await app.see('My shop cannot be removed yet');
    await app.press('See its tasks');
    await app.press('permission npm run last');
    await app.decide('Allow');
    await app.see(ENDED);
    await app.decide('Mark as done');
    const { tasks } = await app.ask('load_state');
    await app.menu('My shop');
    await app.press('Remove from Lacrax…');
    await app.see('Your folder and its branches stay as they are.');
    await app.press('Remove');
    await app.see('Removed. Its folder is still on your PC.');
    await app.see('What can I help you with?');
    expect((await app.ask('load_state')).projects).toEqual([]);
    expect(place.picture()).toEqual(before);
    // The same folder brings the same project, with its name and all its tasks
    await app.ask('add_project', { path: place.repo });
    expect(await shop()).toMatchObject({ id, name: 'My shop' });
    expect((await app.ask('load_state')).tasks).toHaveLength(tasks.length);
    await app.ask('rename_project', { project: id, name: 'shop' });
    await app.reload();
    await app.see('What can I help you with?');
  });

  walk('it changes to Spanish without closing', async () => {
    await app.ctrl(',');
    await app.choose('Language', 'es');
    await app.see('Configuración');
    await app.press('Cerrar configuración');
    await app.press('shop');
    await app.see('¿Qué hacemos en shop?');
  });

  walk('no page complained on its own', () => {
    expect(place.complaints).toEqual([]);
  });
});
