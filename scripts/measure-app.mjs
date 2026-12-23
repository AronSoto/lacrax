// Start time and memory of a built app: node scripts/measure-app.mjs [path to lacrax.exe]
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, sleep } from './lib/browser.mjs';

const PORT = 9447;
const built = new URL('../src-tauri/target/release/lacrax.exe', import.meta.url);
const program = process.argv[2] ?? fileURLToPath(built);
const home = mkdtempSync(join(tmpdir(), 'lacrax-measure-'));
const env = {
  ...process.env,
  LACRAX_HOME: home,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
};

// Private memory of the program and of the web view processes it opens
const memory = (pid) =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `$all = Get-CimInstance Win32_Process; $ids = @(${pid})
      do { $n = $ids.Count
        $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId }).ProcessId |
          Select-Object -Unique) } while ($ids.Count -gt $n)
      (Get-CimInstance Win32_PerfRawData_PerfProc_Process |
        Where-Object { $ids -contains $_.IDProcess } |
        Measure-Object WorkingSetPrivate -Sum).Sum / 1MB`,
    ],
    { encoding: 'utf8' },
  );

for (let round = 0; round < 4; round++) {
  const start = Date.now();
  const app = spawn(program, { env });
  const closed = new Promise((done) => app.on('exit', done));
  for (let ready = false; !ready;) {
    if (app.exitCode !== null) throw new Error('it closed on its own: is Lacrax already open?');
    if (Date.now() - start > 20000) throw new Error('the window never got ready');
    const page = await connect(PORT).catch(() => null);
    ready = await page
      ?.run(`return !!document.querySelector('.sidebar') && !document.getElementById('cover')`)
      .catch(() => false);
    page?.close();
    if (!ready) await sleep(15);
  }
  const ms = Date.now() - start;
  await sleep(3000);
  console.log(`ready in ${ms} ms, ${Math.round(memory(app.pid).replace(',', '.'))} MB`);
  app.kill();
  await closed;
  await sleep(1000);
}
rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
