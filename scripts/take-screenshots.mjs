// Photographs the interface with sample data. Needs `pnpm dev`: node scripts/take-screenshots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openEdge, sleep } from './lib/browser.mjs';
import { sampleAnswers } from './lib/sample-data.mjs';

const folder = process.argv[2] ?? fileURLToPath(new URL('../assets/screenshots', import.meta.url));
mkdirSync(folder, { recursive: true });
// The one that is open in the picture: it waits for a permission
const TASK = 'Save the shipping status of each order';

// Stands in for Tauri: every command answers with the sample data, and the settings are kept
const backend = (theme) => `const answers = ${JSON.stringify(sampleAnswers)};
answers.load_state.settings.theme = '${theme}';
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
window.__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
  transformCallback: () => 1,
  invoke: async (command, args) => {
    if (command === 'save_settings') answers.load_state.settings = args.settings;
    return structuredClone(answers[command] ?? null);
  },
};`;

const edge = await openEdge(9446);
await edge.send('Page.enable');
const size = { width: 1360, height: 820, deviceScaleFactor: 2, mobile: false };
await edge.send('Emulation.setDeviceMetricsOverride', size);

for (const theme of ['dark', 'light']) {
  const source = backend(theme);
  const { identifier } = await edge.send('Page.addScriptToEvaluateOnNewDocument', { source });
  await edge.send('Page.navigate', { url: 'http://localhost:5173/' });
  const look = `document.documentElement.dataset.theme === '${theme}'`;
  const ready = `${look} && !!document.querySelector('[data-id]') && !document.getElementById('cover')`;
  let isReady = false;
  for (let i = 0; i < 40 && !isReady; i++) {
    await sleep(150);
    isReady = await edge.run(`return ${ready}`).catch(() => false);
  }
  if (!isReady) throw new Error(`the ${theme} one never got ready`);
  await edge.run(`const rows = [...document.querySelectorAll('aside button')];
    rows.find((row) => row.textContent.startsWith('${TASK}')).click();`);
  await edge.run('await document.fonts.ready');
  await sleep(600);
  // Nobody is at the keyboard
  await edge.run('document.activeElement.blur()');
  await sleep(200);
  const image = await edge.screenshot({ format: 'webp', quality: 88 });
  writeFileSync(join(folder, `task-${theme}.webp`), image);
  await edge.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
}
await edge.close();
console.log(`screenshots in ${folder}`);
