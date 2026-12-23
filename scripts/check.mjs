// Everything CI asks for: pnpm check. With --fast it skips what compiles Rust
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

const fast = process.argv.includes('--fast');
const PATH = [join(homedir(), '.cargo', 'bin'), process.env.PATH].join(delimiter);
const env = { ...process.env, PATH };

const run = ([name, command]) =>
  new Promise((done) => {
    const start = Date.now();
    let output = '';
    const child = spawn(command, { shell: true, env });
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) => {
      const seconds = ((Date.now() - start) / 1000).toFixed(1);
      console.log(`${code === 0 ? 'ok   ' : 'FAIL '} ${name} (${seconds} s)`);
      if (code !== 0) console.log(`\n$ ${command}\n${output.trimEnd()}\n`);
      done(code === 0);
    });
  });

// Independent checks at once. Tauri needs dist/ to compile, so Rust goes after the build
const together = await Promise.all(
  [
    ['versions', 'node scripts/version.mjs'],
    ['text', 'node scripts/check-text.mjs'],
    ['format', 'pnpm format:check'],
    ['lint', 'pnpm lint'],
    ['types and build', 'pnpm build'],
  ].map(run),
);
const results = [...together];
if (!fast && together.at(-1)) {
  results.push(await run(['clippy', 'pnpm lint:rust']));
  results.push(await run(['tests', 'pnpm test']));
}
process.exit(results.every(Boolean) ? 0 : 1);
