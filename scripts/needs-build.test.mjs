import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { needsBuild } from './needs-build.mjs';

const run = (...args) =>
  execFileSync('node', [fileURLToPath(new URL('needs-build.mjs', import.meta.url)), ...args], {
    encoding: 'utf8',
  }).trim();

test('a document builds nothing, and anything next to it does', () => {
  const documents = ['README.md', 'changelog/CHANGELOG.md', 'LICENSE'];
  const pictures = ['assets/screenshots/inbox-dark.webp', 'assets/wordmark-on-dark.png'];
  expect(needsBuild([...documents, ...pictures, '.github/ISSUE_TEMPLATE/config.yml'])).toBe(false);
  for (const file of [
    'src/app/App.tsx',
    'src-tauri/Cargo.lock',
    'locales/es.json',
    'assets/icon.svg',
    'pnpm-lock.yaml',
    '.github/workflows/ci.yml',
    'README.md.ts',
  ])
    expect(needsBuild(['README.md', file]), file).toBe(true);
});

test('with nothing to compare to, it builds', () => {
  expect(run()).toBe('build=true');
  expect(run('')).toBe('build=true');
  expect(run('0000000000000000000000000000000000000000')).toBe('build=true');
  expect(run('HEAD')).toBe('build=false');
});
