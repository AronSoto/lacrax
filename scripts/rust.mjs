// The commands of Rust, by a short name: node scripts/rust.mjs <task> [anything else for cargo]
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The same packages as Cargo.lock, and the fake Claude the tests run against
const TESTS = '--locked --features test-support';

const TASKS = {
  format: 'fmt',
  'format:check': 'fmt --check',
  lint: `clippy ${TESTS} --all-targets -- -D warnings`,
  test: `test ${TESTS}`,
  // Writes src/lib/backend.ts: src-tauri/src/desktop/contract.rs
  types: `test ${TESTS} --lib -- --ignored write_the_types`,
  // With the features of the installer, so its packages are not compiled again
  'fake-claude': `build ${TESTS},tauri/custom-protocol --release --bin fake-claude`,
};

const [task, ...more] = process.argv.slice(2);
if (!Object.hasOwn(TASKS, task ?? '')) {
  console.error(`"${task ?? ''}" is not a task: ${Object.keys(TASKS).join(', ')}`);
  process.exit(1);
}
const { status, error } = spawnSync('cargo', [...TASKS[task].split(' '), ...more], {
  cwd: fileURLToPath(new URL('../src-tauri/', import.meta.url)),
  // A terminal opened before installing Rust does not know where cargo is
  env: {
    ...process.env,
    PATH: [join(homedir(), '.cargo', 'bin'), process.env.PATH].join(delimiter),
    // Each test copies the program, and out of Windows what a debugger reads goes inside: 300 MB
    ...(process.platform === 'win32' ? {} : { CARGO_PROFILE_DEV_STRIP: 'debuginfo' }),
  },
  stdio: 'inherit',
});
if (error) console.error(`cargo could not be opened: ${error.message}`);
process.exit(status ?? 1);
