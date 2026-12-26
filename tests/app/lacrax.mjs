// Opens the built Lacrax with a folder of its own, and uses its window as a person does
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, sleep } from '../../scripts/lib/browser.mjs';

const RELEASE = fileURLToPath(new URL('../../src-tauri/target/release/', import.meta.url));
const PROGRAM = process.env.LACRAX_APP ?? join(RELEASE, 'lacrax.exe');
const FAKE_CLAUDE = join(RELEASE, 'fake-claude.exe');
const PATIENCE = Number(process.env.LACRAX_PATIENCE ?? 20000);
// As administrator WebView2 ignores its variables: there, a policy of the machine opens this port
const PORT = Number(process.env.LACRAX_PORT ?? 0);

const git = (folder, ...args) => {
  const who = ['-c', 'user.name=p', '-c', 'user.email=p@example.invalid'];
  const all = [...who, '-c', 'commit.gpgsign=false', ...args];
  return execFileSync('git', all, { cwd: folder, encoding: 'utf8', stdio: 'pipe' }).trim();
};

const freePort = () =>
  new Promise((done) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

const answers = async (port) => {
  const page = await connect(port).catch(() => null);
  page?.close();
  return page !== null;
};

// A folder for its data and a repository to work on, both thrown away at the end
export function workplace() {
  const folder = mkdtempSync(join(tmpdir(), 'lacrax-app-'));
  const repo = join(folder, 'shop');
  mkdirSync(repo);
  git(repo, 'init', '-q');
  writeFileSync(join(repo, 'README.md'), '# Shop\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'start');
  // Everything that would show if an agent had touched the folder of the person
  const picture = () =>
    ['status --porcelain', 'rev-parse HEAD', 'branch --show-current'].map((command) =>
      git(repo, ...command.split(' ')),
    );
  // What the person does in their own folder, in another window
  const own = (...args) => git(repo, ...args);
  const home = join(folder, 'home');
  return { folder, repo, home, picture, own, complaints: [] };
}

// Gives the repository a GitHub that is a folder, and tells the fake GitHub CLI how it is
export function onGithub({ folder, home, own }) {
  const github = join(folder, 'github');
  mkdirSync(github);
  git(github, 'init', '-q', '--bare');
  own('remote', 'add', 'origin', 'https://github.com/ana/shop.git');
  own('config', `url.${github}.pushInsteadOf`, 'https://github.com/ana/shop.git');
  const [main] = own('branch', '--show-current').split('\n');
  const state = { permission: 'WRITE', visibility: 'PRIVATE', branches: [main] };
  writeFileSync(join(home, 'gh.json'), JSON.stringify(state));
  return {
    uploaded: () => git(github, 'for-each-ref', '--format=%(refname:short)'),
    leave: () => own('remote', 'remove', 'origin'),
  };
}

const processes = (which, show) => {
  const query = `Get-CimInstance Win32_Process | Where-Object { ${which} } | ForEach-Object { ${show} }`;
  const list = execFileSync('powershell', ['-NoProfile', '-Command', query], { encoding: 'utf8' });
  return list.split(/\r?\n/).filter(Boolean);
};

// The processes that carry this folder in their command line: agents and pending permissions
export const processesOf = (folder) =>
  processes(
    `$_.CommandLine -like '*${folder.split(/[\\/]/).at(-1)}*' -and $_.ProcessId -ne $PID`,
    '"$($_.ProcessId) $($_.Name)"',
  );

export async function clean({ folder }) {
  for (const line of processesOf(folder)) {
    const [pid] = line.split(' ');
    // It may be gone already, with the one that opened it
    spawnSync('taskkill', ['/PID', pid, '/T', '/F']);
  }
  await sleep(300);
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}

// Runs in the page. What a control is called is what a screen reader says, or what is written on it
const FIND = `
const nameOf = (e) => (e.getAttribute('aria-label') ?? e.labels?.[0]?.innerText ?? e.innerText ?? '').trim().replace(/\\s+/g, ' ');
// The title of a task is a button too, which changes it: by that name, a person means its row
const isSeen = (e) => e.getClientRects().length > 0 && !e.closest('h1');
const controls = () => [...document.querySelectorAll('button, [role=option], [role=tab], summary, select, input, textarea')].filter(isSeen);
const top = [...document.querySelectorAll('dialog[open]')].at(-1);
// An open menu is what a person is looking at, whatever else has the same name behind it
const over = document.querySelector('[popover]:popover-open');
const isBehind = (e) => (over && !over.contains(e) ? 1 : 0);
const reachable = () => controls().filter((e) => !top || top.contains(e)).sort((a, b) => isBehind(a) - isBehind(b));
const find = (name) => reachable().find((e) => nameOf(e) === name) ?? reachable().find((e) => nameOf(e).startsWith(name));
`;

export async function open({ home, complaints }, size) {
  for (const program of [PROGRAM, FAKE_CLAUDE]) {
    if (!existsSync(program)) throw new Error(`${program} is missing: run pnpm test:app`);
  }
  const port = PORT || (await freePort());
  // With a port that is always the same, the window closed before may still be answering
  while (await answers(port)) await sleep(100);
  const started = Date.now();
  const program = spawn(PROGRAM, {
    env: {
      ...process.env,
      LACRAX_HOME: home,
      ...(PORT ? {} : { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }),
    },
    stdio: 'ignore',
  });
  const closed = new Promise((done) => program.on('exit', done));
  const ended = async () => {
    const how = await Promise.race([closed, sleep(PATIENCE).then(() => 'late')]);
    page.close();
    if (how !== 'late') return;
    program.kill();
    throw new Error('Lacrax did not close');
  };
  let page;
  while (!page) {
    if (program.exitCode !== null) throw new Error('it closed on its own: is Lacrax already open?');
    // The first window of a machine that was never used takes much longer
    if (Date.now() - started > 3 * PATIENCE) {
      const [web = 'none'] = processes(`$_.ParentProcessId -eq ${program.pid}`, '$_.CommandLine');
      program.kill();
      await closed;
      throw new Error(`the window never answered on port ${port}. Its web view: ${web}`);
    }
    page = await connect(port).catch(() => null);
    if (!page) await sleep(100);
  }

  // What the page complains about on its own, like something its security policy refuses
  page.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) =>
    complaints.push(e.exception?.description ?? e.text),
  );
  page.on('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') complaints.push(`${entry.text} ${entry.url ?? ''}`.trim());
  });
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Page.enable');
  // The window opens over whatever the person is doing: a click of theirs is told apart
  const count = `window.presses = { all: 0, ours: 0 };
    addEventListener('pointerdown', () => window.presses.all++, true);`;
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: count });
  await page.run(count);
  // The same size everywhere: the screens of GitHub are small
  await page.send('Emulation.setDeviceMetricsOverride', {
    ...size,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const until = async (what, check) => {
    for (const start = Date.now(); Date.now() - start < PATIENCE; await sleep(100)) {
      const value = await check().catch(() => null); // while it reloads there is no page
      if (value) return value;
    }
    const shown = await page.run('return document.body.innerText').catch(() => 'nothing');
    const { all, ours } = await page.run('return window.presses').catch(() => ({}));
    const stranger = all > ours ? ' Somebody else pressed in the window meanwhile.' : '';
    throw new Error(`${what} never happened.${stranger} On screen:\n${shown}`);
  };
  const point = (name) =>
    until(`a control called "${name}"`, () =>
      page.run(`${FIND}
        const middle = () => {
          const e = find(${JSON.stringify(name)});
          if (!e || e.disabled) return null;
          e.scrollIntoView({ block: 'nearest' });
          const { x, y, width, height } = e.getBoundingClientRect();
          const at = { x: x + width / 2, y: y + height / 2 };
          // Covered by something else, a person could not press it either
          return e.contains(document.elementFromPoint(at.x, at.y)) ? at : null;
        };
        // Still for a moment: what loads above can push it away from under the click
        const before = middle();
        await new Promise((done) => setTimeout(done, 80));
        const after = middle();
        return before && after && before.x === after.x && before.y === after.y ? after : null;`),
    );
  const key = async (name, modifiers = 0) => {
    const code = { Enter: 13, ',': 188 }[name] ?? name.toUpperCase().charCodeAt(0);
    const event = { key: name, windowsVirtualKeyCode: code, modifiers };
    const text = name === 'Enter' ? { text: '\r' } : {};
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...text });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const press = async (name, times = 1, button = 'left') => {
    const at = { ...(await point(name)), button };
    await page.run(`window.presses.ours += ${times}`);
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, clickCount });
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, clickCount });
    }
  };
  const app = {
    key,
    press,
    ctrl: (letter) => key(letter, 2),
    // What can be done with something, with the right button
    menu: async (name) => {
      await press(name, 1, 'right');
      await until(`the menu of "${name}"`, () =>
        page.run(`return !!document.querySelector('[popover]:popover-open [role=menuitem]')`),
      );
    },
    // Over what is selected, as somebody who writes
    insert: (text) => page.send('Input.insertText', { text }),
    // The app ignores a click on what has just come or moved: no person reads it that fast
    decide: async (name, times) => {
      await point(name);
      await sleep(600);
      await press(name, times);
      await until(`"${name}" settled`, () =>
        page.run(`return !document.querySelector('[aria-busy=true]')`),
      );
      await sleep(750);
    },
    screenshot: page.screenshot,
    write: async (field, text) => {
      await press(field);
      await page.send('Input.insertText', { text });
    },
    see: (text) =>
      until(`"${text}"`, () =>
        page.run(`return document.body.innerText.includes(${JSON.stringify(text)})`),
      ),
    opened: (title) =>
      until(`"${title}" open`, () =>
        page.run(
          `return document.querySelector('main h1')?.innerText === ${JSON.stringify(title)}`,
        ),
      ),
    // In pixels of the screen, as Windows counts them
    place: async () => {
      const [at, size] = await Promise.all(
        ['outer_position', 'inner_size'].map((what) =>
          app.ask(`plugin:window|${what}`, { label: 'main' }),
        ),
      );
      return { ...at, ...size };
    },
    // What dragging the window and its corner does, without taking the mouse of the person
    move: async ({ x, y, width, height }) => {
      const code = `Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool r);'
        [W.U]::MoveWindow((Get-Process -Id ${program.pid}).MainWindowHandle, ${x}, ${y}, ${width}, ${height}, $true)`;
      const done = execFileSync('powershell', ['-NoProfile', '-Command', code], {
        encoding: 'utf8',
      });
      if (!done.includes('True')) throw new Error('the window could not be moved');
      await sleep(300);
      return app.place();
    },
    // Whole, from its header to its dock, and with its end in sight if it is a conversation
    fits: () =>
      page.run(`
        const talk = document.querySelector('main div[tabindex="-1"]');
        const isAtEnd = !talk || talk.scrollHeight - talk.scrollTop - talk.clientHeight < 60;
        return isAtEnd && document.querySelector('main').getBoundingClientRect().bottom <= innerHeight;`),
    shows: (text) => page.run(`return document.body.innerText.includes(${JSON.stringify(text)})`),
    ask: (command, args = {}) =>
      page.run(
        `return window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`,
      ),
    reload: async () => {
      await page.send('Page.reload');
      await sleep(300);
    },
    task: async (title, status) =>
      until(`"${title}" in ${status}`, async () => {
        const { tasks } = await app.ask('load_state');
        return tasks.find((x) => x.title === title && x.status === status);
      }),
    // The list of a select is of Windows: from here only its value can change
    choose: async (field, value) => {
      await point(field);
      await page.run(`${FIND}
        const field = find(${JSON.stringify(field)});
        field.value = ${JSON.stringify(value)};
        field.dispatchEvent(new Event('change', { bubbles: true }));`);
    },
    // The X of the window. Whether Lacrax goes on is up to its settings: if not, nobody answers
    pressX: () => {
      page
        .run(`[...document.querySelector('header').querySelectorAll('button')].at(-1).click()`)
        .catch(() => {});
    },
    isOpen: () => app.ask('plugin:window|is_visible', { label: 'main' }),
    // What the page believes: its clocks and its drawings stop only if it knows
    hiddenPage: () => page.run('return document.hidden'),
    hide: async () => {
      app.pressX();
      await until('the window closed', async () => !(await app.isOpen()));
    },
    // Opening Lacrax again, with the one that is next to the clock still there
    openAgain: async () => {
      spawn(PROGRAM, { env: { ...process.env, LACRAX_HOME: home }, stdio: 'ignore' });
      await until('the window back', app.isOpen);
    },
    // What its menu next to the clock ends up doing
    quit: async () => {
      app.ask('quit').catch(() => {});
      await ended();
    },
    ended,
    // As if Windows had closed it: nobody gets to stop the agents
    crash: async () => {
      program.kill();
      await ended();
    },
  };
  await until('the app behind its cover', () =>
    page.run(`return !document.getElementById('cover') && !!document.querySelector('header')`),
  );
  return app;
}

// Once per folder: English whatever the machine speaks, AIs that cost nothing, and no notices
export async function prepare(app) {
  const { settings } = await app.ask('load_state');
  const quiet = { notify_decision: false, notify_done: false, notify_error: false };
  const programs = { claude: FAKE_CLAUDE, codex: FAKE_CLAUDE, gh: FAKE_CLAUDE };
  const change = { language: 'en', check_updates: false, ...programs, ...quiet };
  await app.ask('save_settings', { settings: { ...settings, ...change } });
  await app.reload();
  await app.see('What can I help you with?');
}
