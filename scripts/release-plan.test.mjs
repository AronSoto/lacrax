import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import { releaseNotes } from './release-notes.mjs';
import {
  incompleteRelease,
  keyProblem,
  planRelease,
  sourceProblem,
  startProblem,
  STARTS,
  tagsOf,
} from './release-plan.mjs';

const MISSING = 'the changelog has no entry for it';

test('a new version with its entry is released', () => {
  assert.equal(planRelease({ version: '0.1.0', tags: [] }).publish, true);
  assert.equal(planRelease({ version: '0.10.0', tags: ['0.9.0', '0.2.0'] }).publish, true);
});

test('without its two signing keys, nothing is released', () => {
  const plan = (...keys) =>
    planRelease({ version: '0.1.0', tags: [], missingKey: keyProblem(...keys) });
  assert.match(plan('', true).problem, /no public key/);
  assert.match(plan('key', false).problem, /TAURI_SIGNING_PRIVATE_KEY/);
  assert.equal(plan('key', true).publish, true);
  const missingKey = keyProblem('', false);
  assert.equal(planRelease({ version: '0.1.0', tags: ['0.1.0'], missingKey }).problem, undefined);
});

test('only the release commit of that version publishes', () => {
  const plan = (titles, ref = 'refs/heads/develop') =>
    planRelease({
      version: '0.2.0',
      tags: ['0.1.0'],
      wrongSource: sourceProblem('0.2.0', { ref, byHand: false, titles }),
    });
  const release = 'release: Implement v0.2.0';
  assert.equal(plan([release, 'fix: The tray']).publish, true);
  for (const title of ['feat: The tray', 'release: Implement v0.1.0', `${release} (#12)`, '']) {
    assert.match(plan([title]).problem, /no commit is titled "release: Implement v0\.2\.0"/, title);
  }
  assert.match(plan(['fix: The tray', release]).problem, /run Release by hand/);
  assert.match(plan([release], 'refs/heads/feat/tray').problem, /only goes out of develop/);
});

test('a release commit without its version or its entry fails, and does not pass as nothing to do', () => {
  const plan = (title, version, tags, notesProblem) =>
    planRelease({
      version,
      tags,
      notesProblem,
      incomplete: incompleteRelease(title, version, notesProblem),
    });
  const forgotten = plan('release: Implement v0.2.0', '0.1.0', ['0.1.0']);
  assert.match(forgotten.problem, /"release: Implement v0\.2\.0", but the version is 0\.1\.0/);
  assert.match(plan('release: v0.1.0', '0.1.0', []).problem, /but the version is/);
  assert.match(plan('release: Implement v0.1.0', '0.1.0', [], MISSING).problem, /no entry/);
  assert.equal(plan('release: Implement v0.1.0', '0.1.0', []).publish, true);
  // The same one again, already out, or any other commit
  assert.equal(plan('release: Implement v0.1.0', '0.1.0', ['0.1.0']).problem, undefined);
  assert.equal(plan('feat: The tray', '0.1.0', ['0.1.0']).problem, undefined);
});

test('a push that does not start Release says so, and only those files start it', () => {
  assert.equal(startProblem(['README.md', 'changelog/CHANGELOG.md']), undefined);
  assert.equal(startProblem(['package.json']), undefined);
  assert.match(startProblem(['src/app/App.tsx']), /run it by hand/);
  assert.match(startProblem([]), /run it by hand/);
  assert.equal(startProblem(null), undefined);
  const workflow = new URL('../.github/workflows/release.yml', import.meta.url);
  const [, paths] = readFileSync(workflow, 'utf8').match(/^ {4}paths: \[(.+)\]$/m);
  assert.deepEqual(paths.split(', '), STARTS);
});

test('by hand, a release that failed goes again after its fix', () => {
  const source = {
    ref: 'refs/heads/develop',
    byHand: true,
    titles: ['fix: The installer', 'release: Implement v0.2.0'],
  };
  assert.equal(sourceProblem('0.2.0', source), undefined);
  assert.match(sourceProblem('0.2.0', { ...source, titles: ['fix: a'] }), /no commit is titled/);
  assert.match(sourceProblem('0.2.0', { ...source, ref: 'refs/heads/fix/a' }), /develop/);
});

test('a push that keeps the version releases nothing', () => {
  const plan = planRelease({ version: '0.2.0', tags: ['0.1.0', '0.2.0'], wrongSource: 'other' });
  assert.equal(plan.publish, false);
  assert.equal(plan.problem, undefined);
});

test('before the first release, a missing entry only waits', () => {
  const plan = planRelease({
    version: '0.1.0',
    tags: [],
    notesProblem: MISSING,
    wrongSource: 'other',
  });
  assert.equal(plan.publish, false);
  assert.equal(plan.problem, undefined);
});

test('after it, a bump without its entry fails', () => {
  const plan = planRelease({ version: '0.2.0', tags: ['0.1.0'], notesProblem: MISSING });
  assert.match(plan.problem, /changed to 0\.2\.0/);
});

test('a version older than the released one fails', () => {
  assert.match(planRelease({ version: '0.9.0', tags: ['0.10.0'] }).problem, /older/);
});

test('only the tags that are versions count', () => {
  assert.deepEqual(tagsOf('old-v0.0.9\nv0.1.0\nv0.2.0-beta\nvnext\n'), ['0.1.0']);
});

test('the notes are the theme and the Highlights, and nothing below', () => {
  const changelog = `# Changelog

## [0.2.0] · 2027-01-02

**Second.** More.

### Highlights

- **One.** Yes.

### Fixed

- Inner detail.

## [0.1.0] · 2027-01-01

**First.**
`;
  const { text } = releaseNotes('0.2.0', changelog);
  assert.equal(text, '**Second.** More.\n\n### Highlights\n\n- **One.** Yes.');
  assert.match(releaseNotes('0.1.0', changelog).problem, /lacks/);
  assert.match(releaseNotes('0.3.0', changelog).problem, /no entry/);
});

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Runs the script in a repository of its own, where each commit is a title and the files it brings
function inRepository(use) {
  const folder = mkdtempSync(join(tmpdir(), 'lacrax-plan-'));
  const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
  const script = fileURLToPath(new URL('./release-plan.mjs', import.meta.url));
  const plan = (args = [], more = {}) => {
    const env = { ...process.env, GITHUB_REF: 'refs/heads/develop', GITHUB_OUTPUT: '', ...more };
    return spawnSync('node', [script, ...args], { cwd: folder, env, encoding: 'utf8' });
  };
  const commit = (title, ...files) => {
    for (const file of files) {
      mkdirSync(join(folder, file, '..'), { recursive: true });
      writeFileSync(join(folder, file), title);
    }
    git('add', '.');
    const who = [
      '-c',
      'user.name=a',
      '-c',
      'user.email=a@example.com',
      '-c',
      'commit.gpgsign=false',
    ];
    git(...who, 'commit', '--quiet', '--allow-empty', '-m', title);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '--quiet');
    use({ git, plan, commit });
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

test('CI fails when a release commit comes without what it takes, and only then', () => {
  inRepository(({ plan, commit }) => {
    const before = commit('[Feat]: The tray', 'a.txt');
    const ci = (since = before) => plan(['--commit'], { BEFORE: since });
    assert.equal(ci().status, 0);
    assert.match(ci().stdout, /not a release/);
    commit('release: Implement v99.0.0', 'changelog/CHANGELOG.md');
    assert.equal(ci().status, 1);
    assert.match(ci().stdout, new RegExp(`but the version is ${version.replaceAll('.', '\\.')}`));
    // The fix that goes on top of a release that failed does not fail with it
    commit('[Fix]: The installer', 'b.txt');
    assert.equal(ci().status, 0);
  });
});

// Its origin answers nobody, like that of a private repository to a job without credentials
test('it knows what is already out from the copy it has, without asking GitHub', () => {
  inRepository(({ git, plan, commit }) => {
    git('remote', 'add', 'origin', 'https://nobody.invalid/private');
    commit('feat: The tray');
    assert.equal(plan().status, 0);
    assert.doesNotMatch(plan().stdout, /already released/);
    git('-c', 'tag.gpgsign=false', 'tag', `v${version}`);
    assert.match(plan().stdout, new RegExp(`v${version} is already released`));
    assert.equal(plan().status, 0);
  });
});
