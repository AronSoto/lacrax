import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Talks to a page by the debugging port of Edge, or of Lacrax: `isMenu`, to its menu by the clock
export async function connect(port, attempts = 1, isMenu = false) {
  const wanted = (p) => p.type === 'page' && p.url.endsWith('/menu.html') === isMenu;
  let page;
  for (let i = 0; i < attempts && !page; i++) {
    if (i > 0) await sleep(200);
    page = await fetch(`http://127.0.0.1:${port}/json`)
      .then((answer) => answer.json())
      .then((pages) => pages.find(wanted))
      .catch(() => null);
  }
  if (!page) throw new Error(`nothing answers on port ${port}`);
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = () => fail(new Error(`the page on port ${port} is closing`));
  });
  const waiting = new Map();
  const listeners = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const listener = listeners.get(message.method);
    if (typeof listener === 'function') listener(message.params);
    const answer = waiting.get(message.id);
    waiting.delete(message.id);
    if (typeof answer === 'function') answer(message.result ?? {});
  };
  const send = (method, params = {}) =>
    new Promise((done) => {
      waiting.set(++id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const run = async (code) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(async () => { ${code} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
    return result?.value;
  };
  const screenshot = async (options = {}) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', ...options });
    return Buffer.from(data, 'base64');
  };
  const on = (event, listener) => listeners.set(event, listener);
  return { send, run, on, screenshot, close: () => socket.close() };
}

// A headless Edge with a throwaway profile, removed on close
export async function openEdge(port) {
  const profile = mkdtempSync(join(tmpdir(), 'lacrax-edge-'));
  const flags = ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`];
  const edge = spawn(EDGE, [...flags, `--user-data-dir=${profile}`, 'about:blank'], {
    stdio: 'ignore',
  });
  const page = await connect(port, 50);
  const close = async () => {
    page.close();
    edge.kill();
    await sleep(400);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  return { ...page, close };
}
