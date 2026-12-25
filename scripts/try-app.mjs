// Opens Lacrax where tests/app cannot: node scripts/try-app.mjs <program> <folder for its picture>
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from './lib/browser.mjs';

const [program, pictures] = process.argv.slice(2);
const isMac = process.platform === 'darwin';
const home = mkdtempSync(join(tmpdir(), 'lacrax-try-'));
const read = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' });

// What the system says is on the screen, without asking Lacrax
const WINDOWS = `ObjC.import('CoreGraphics');
  const all = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0));
  JSON.stringify(ObjC.deepUnwrap(all).map((w) => [w.kCGWindowOwnerPID, w.kCGWindowBounds.Width]))`;
const isShown = (pid) =>
  isMac
    ? JSON.parse(read('osascript', '-l', 'JavaScript', '-e', WINDOWS)).some(
        ([owner, width]) => owner === pid && width > 700,
      )
    : /"Lacrax".* \d{3,}x\d{3,}/.test(read('xwininfo', '-root', '-tree'));

const app = spawn(program, { env: { ...process.env, LACRAX_HOME: home }, stdio: 'inherit' });
const closed = new Promise((done) => app.on('exit', done));

const until = async (what, check) => {
  for (const start = Date.now(); Date.now() - start < 60000; await sleep(250)) {
    if (app.exitCode !== null || app.signalCode) throw new Error(`it closed on its own: ${what}`);
    if (check()) return console.log(`ok    ${what}`);
  }
  throw new Error(`never happened: ${what}`);
};

try {
  await until('it opens its history', () => existsSync(join(home, 'lacrax.db')));
  await until('its window is on the screen', () => isShown(app.pid));

  // An agent opens this copy to ask for a permission, also with Lacrax closed
  const [helper] = readdirSync(join(home, 'bin'));
  mkdirSync(join(home, 'run', 'permissions'), { recursive: true });
  const asked = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } });
  const answer = execFileSync(join(home, 'bin', helper), ['permission', join(home, 'run'), '1'], {
    input: asked,
    encoding: 'utf8',
  });
  const { decision } = JSON.parse(answer).hookSpecificOutput;
  if (decision.behavior !== 'deny') throw new Error(`nobody answered, and it said: ${answer}`);
  console.log('ok    its copy asks for permissions, and with no answer it denies');

  // Its page is painted a moment after its window
  await sleep(5000);
  await until('it goes on open', () => true);
} catch (error) {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
}

mkdirSync(pictures, { recursive: true });
const picture = join(pictures, 'lacrax.png');
try {
  if (isMac) read('screencapture', '-x', picture);
  else read('import', '-window', 'root', picture);
} catch (error) {
  console.error(`no picture: ${error.message}`);
}
app.kill();
await Promise.race([closed, sleep(5000)]);
app.kill('SIGKILL');
await closed;
rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
