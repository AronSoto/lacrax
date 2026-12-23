import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseNotes } from './release-notes.mjs';
import { keyProblem, planRelease, sourceProblem, tagsOf } from './release-plan.mjs';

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

test('only the merge of the release branch of that version publishes', () => {
  const source = { ref: 'refs/heads/develop', commit: 'a1', byHand: false, merges: ['a1'] };
  const plan = (change) =>
    planRelease({
      version: '0.2.0',
      tags: ['0.1.0'],
      wrongSource: sourceProblem('0.2.0', { ...source, ...change }),
    });
  assert.equal(plan().publish, true);
  assert.match(plan({ merges: [] }).problem, /no pull request from release\/0\.2\.0/);
  assert.match(plan({ commit: 'b2' }).problem, /not the merge of release\/0\.2\.0/);
  assert.match(plan({ ref: 'refs/heads/feat/tray' }).problem, /only goes out of develop/);
});

test('by hand, a release that failed goes again after its fix', () => {
  const source = { ref: 'refs/heads/develop', commit: 'b2', byHand: true, merges: ['a1'] };
  assert.equal(sourceProblem('0.2.0', source), undefined);
  assert.match(sourceProblem('0.2.0', { ...source, merges: [] }), /no pull request/);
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

test('tags are read from git ls-remote, without the ones that are not versions', () => {
  const output = 'a1\trefs/tags/v0.1.0\na2\trefs/tags/v0.1.0^{}\na3\trefs/tags/vnext\n';
  assert.deepEqual(tagsOf(output), ['0.1.0']);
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
