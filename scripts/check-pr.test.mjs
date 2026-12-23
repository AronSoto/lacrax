import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pullRequestProblems, titleProblem } from './check-pr.mjs';

const entry = (version) =>
  `## [${version}] · 2027-01-01\n\n**Theme.**\n\n### Highlights\n\n- **One.**\n`;
const develop = { version: '0.1.0', changelog: `# Changelog\n\n${entry('0.1.0')}` };
const released = {
  version: '0.2.0',
  changelog: `# Changelog\n\n${entry('0.2.0')}\n${entry('0.1.0')}`,
};
const problems = (change) =>
  pullRequestProblems({
    title: '[Feat]: Close to the tray',
    branch: 'feat/close-to-tray',
    before: develop,
    after: develop,
    ...change,
  });
const release = (change) =>
  problems({ title: '[Release]: v0.2.0', branch: 'release/0.2.0', after: released, ...change });

test('a title says its kind and one short idea', () => {
  for (const kind of ['Feat', 'Fix', 'Docs', 'Test', 'Chore', 'Release']) {
    assert.equal(titleProblem(`[${kind}]: See all for assets past 100`), undefined);
  }
  for (const bad of ['', 'Update', 'feat: close', '[feat]: close', '[Feat] close', '[Feat]: ']) {
    assert.match(titleProblem(bad), /does not start with/, bad);
  }
  assert.match(titleProblem(`[Feat]: ${'long '.repeat(14)}end`), /72 at most/);
  assert.match(titleProblem('[Fix]: One thing.'), /period/);
});

test('Dependabot may need a longer title', () => {
  const title = `[Chore]: Bump the small group with 9 updates in ${'folder/'.repeat(5)}`;
  assert.match(titleProblem(title), /at most/);
  assert.equal(titleProblem(title, 'dependabot/npm_and_yarn/small-1'), undefined);
});

test('a change that keeps the version and the changelog goes in', () => {
  assert.deepEqual(problems(), []);
});

test('outside a release branch, neither the version nor the changelog changes', () => {
  assert.match(problems({ after: { ...develop, version: '0.2.0' } })[0], /only a release/);
  assert.match(
    problems({ after: { ...develop, changelog: released.changelog } })[0],
    /only a release/,
  );
  assert.match(problems({ title: '[Release]: v0.2.0' })[0], /only a release/);
  assert.equal(problems({ branch: 'realese/0.2.0', after: released }).length, 2);
});

test('a release branch brings its own version, with its entry', () => {
  assert.deepEqual(release(), []);
  assert.match(release({ after: { ...released, version: '0.3.0' } })[0], /says 0\.2\.0/);
  assert.match(release({ after: { ...develop, version: '0.2.0' } })[0], /no entry/);
  assert.match(release({ title: '[Release]: v0.3.0' })[0], /v0\.2\.0/);
  assert.match(release({ title: '[Feat]: New things' })[0], /\[Release\]/);
  assert.match(release({ fromFork: true })[0], /fork/);
  for (const branch of ['release', 'release/0.2', 'release/v0.2.0', 'release/next']) {
    assert.match(release({ branch })[0], /is not release/, branch);
  }
});

test('the first release already has its number in the code', () => {
  const before = { version: '0.1.0', changelog: '# Changelog\n' };
  const first = { title: '[Release]: v0.1.0', branch: 'release/0.1.0', before, after: develop };
  assert.deepEqual(problems(first), []);
});
