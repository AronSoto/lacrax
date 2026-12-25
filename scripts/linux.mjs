// Lacrax compiled and tested on Linux, in Docker: pnpm test:linux [anything else for cargo test]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const IMAGE = 'lacrax-linux';
const root = fileURLToPath(new URL('..', import.meta.url));

const run = (command, args) => {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (error) console.error(`${command} could not be opened: ${error.message}`);
  if (status !== 0) process.exit(status ?? 1);
};

// The same Rust as CI
const setup = readFileSync(new URL('../.github/actions/setup/action.yml', import.meta.url), 'utf8');
const [, rust] = setup.match(/rustup default (\S+)/);
run('docker', ['build', '--quiet', '--build-arg', `RUST=${rust}`, '-t', IMAGE, 'scripts/linux']);

// Tauri takes the window from dist/, which is the same everywhere
run('node', ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']);

// What it compiles stays in volumes of Docker: over a folder of Windows it takes several times more
const volumes = [
  `${root}:/lacrax`,
  'lacrax-linux-target:/home/lacrax/target',
  'lacrax-linux-cargo:/home/lacrax/.cargo/registry',
];
const tests = process.argv.slice(2);
const work = tests.length
  ? 'node scripts/rust.mjs test "$@"'
  : 'node scripts/rust.mjs lint && node scripts/rust.mjs test';
// With two names, as on macOS: what compares a folder by the wrong one fails here too
const inside = `mkdir /tmp/real && ln -s /tmp/real /tmp/link && export TMPDIR=/tmp/link && ${work}`;
run('docker', [
  ...['run', '--rm', '--init', '--workdir', '/lacrax'],
  ...volumes.flatMap((volume) => ['--volume', volume]),
  // Tauri writes there on each system: what Windows left has another owner, and it would fail
  ...['--tmpfs', '/lacrax/src-tauri/gen/schemas'],
  ...[IMAGE, 'sh', '-c', inside, 'sh', ...tests],
]);
