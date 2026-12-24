// Photographs the interface with sample data. Needs `pnpm dev`: node scripts/take-screenshots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openEdge, sleep } from './lib/browser.mjs';
import { sampleAnswers } from './lib/sample-data.mjs';

const folder = process.argv[2] ?? fileURLToPath(new URL('../assets/screenshots', import.meta.url));
mkdirSync(folder, { recursive: true });

// Stands in for Tauri: every command answers with the sample data, and the settings are kept
const backend = `const answers = ${JSON.stringify(sampleAnswers)};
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
await edge.send('Page.addScriptToEvaluateOnNewDocument', { source: backend });
const size = { width: 1360, height: 820, deviceScaleFactor: 2, mobile: false };
await edge.send('Emulation.setDeviceMetricsOverride', size);
await edge.send('Page.navigate', { url: 'http://localhost:5173/' });
for (let i = 0; i < 40; i++) {
  await sleep(150);
  const ready = `!!document.querySelector('.queue button') && !document.getElementById('cover')`;
  if (await edge.run(`return ${ready}`)) break;
}
await edge.run('await document.fonts.ready');

const save = async (name) => {
  await sleep(400);
  const image = await edge.screenshot({ format: 'webp', quality: 88 });
  writeFileSync(join(folder, name), image);
};
await save('inbox-dark.webp');
await edge.run(`document.querySelector('.title-bar .controls button').click()`);
await save('inbox-light.webp');
const theme = await edge.run('return document.documentElement.dataset.theme');
await edge.close();
if (theme !== 'light') throw new Error(`the light one came out ${theme}`);
console.log(`screenshots in ${folder}`);
