// Drives the open app: node scripts/drive-app.mjs "<js>" [screenshot.png] [--menu]
import { writeFileSync } from 'node:fs';
import { connect, sleep } from './lib/browser.mjs';

const HELPERS = `
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (check, ms = 60000) => {
  for (const start = Date.now(); Date.now() - start < ms; await sleep(150)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error('never happened: ' + check);
};
const label = (e) => (e.getAttribute('aria-label') || e.textContent).trim();
const find = (text) =>
  [...document.querySelectorAll('button, [role=option], summary, label')]
    .filter((e) => e.getClientRects().length > 0)
    .find((e) => label(e).startsWith(text) || e.textContent.trim().startsWith(text));
const press = async (text) => { (await until(() => find(text), 8000)).click(); await sleep(120); };
const type = (selector, text) => {
  const field = document.querySelector(selector);
  const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value');
  set.call(field, text);
  const event = field.tagName === 'SELECT' ? 'change' : 'input';
  field.dispatchEvent(new Event(event, { bubbles: true }));
};
const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
`;

// With --menu, the one it has next to the clock
const args = process.argv.slice(2);
const [code, image] = args.filter((arg) => arg !== '--menu');
const app = await connect(9333, 1, args.includes('--menu'));
try {
  if (code) console.log(JSON.stringify(await app.run(`${HELPERS}\n${code}`), null, 1) ?? 'ok');
  if (image) {
    await sleep(250);
    writeFileSync(image, await app.screenshot());
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
app.close();
