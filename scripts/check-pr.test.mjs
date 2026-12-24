import assert from 'node:assert/strict';
import { test } from 'vitest';
import { pullRequestProblems, titleProblem } from './check-pr.mjs';

const develop = { version: '0.1.0', changelog: '# Changelog\n' };
const problems = (change) =>
  pullRequestProblems({
    title: '[Feat]: Close to the tray',
    before: develop,
    after: develop,
    ...change,
  });

test('a title says its kind and one short idea', () => {
  for (const kind of ['Feat', 'Fix', 'Doc', 'Test', 'Chore']) {
    assert.equal(titleProblem(`[${kind}]: See all for assets past 100`), undefined);
  }
  const bad = ['', 'Update', 'feat: close', 'Feat: close', '[feat]: close', '[Feat] close'];
  for (const title of [...bad, '[Feat]: ', '[Docs]: close', 'So [Feat]: close']) {
    assert.match(titleProblem(title), /does not start with/, title);
  }
  assert.match(titleProblem(`[Feat]: ${'long '.repeat(14)}end`), /72 at most/);
  assert.match(titleProblem('[Fix]: One thing.'), /period/);
});

test('Dependabot may need a longer title', () => {
  const title = `[Chore]: bump the small group with 9 updates in ${'folder/'.repeat(5)}`;
  assert.match(titleProblem(title), /at most/);
  assert.equal(titleProblem(title, 'dependabot/npm_and_yarn/small-1'), undefined);
});

test('a change that keeps the version and the changelog goes in', () => {
  assert.deepEqual(problems(), []);
});

test('a pull request never brings a version: merged, it would be one step from publishing', () => {
  assert.match(problems({ after: { ...develop, version: '0.2.0' } })[0], /version goes to 0\.2\.0/);
  assert.match(
    problems({ after: { ...develop, changelog: '# Changelog\n\nMore' } })[0],
    /changelog/,
  );
  assert.match(problems({ title: 'release: Implement v0.2.0' })[0], /does not start with/);
  assert.equal(problems({ after: { version: '0.2.0', changelog: '' } }).length, 2);
});
