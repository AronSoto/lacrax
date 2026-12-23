import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseNotes } from './release-notes.mjs';
import { keyProblem, planRelease, tagsOf } from './release-plan.mjs';

const MISSING = 'the changelog has no entry for it';

test('a new version with its entry is released', () => {
  assert.equal(planRelease('0.1.0', [], undefined).publish, true);
  assert.equal(planRelease('0.10.0', ['0.9.0', '0.2.0'], undefined).publish, true);
});

test('without its two signing keys, nothing is released', () => {
  const plan = (...keys) => planRelease('0.1.0', [], undefined, keyProblem(...keys));
  assert.match(plan('', true).problem, /no public key/);
  assert.match(plan('key', false).problem, /TAURI_SIGNING_PRIVATE_KEY/);
  assert.equal(plan('key', true).publish, true);
  assert.equal(
    planRelease('0.1.0', ['0.1.0'], undefined, keyProblem('', false)).problem,
    undefined,
  );
});

test('a push that keeps the version releases nothing', () => {
  assert.equal(planRelease('0.2.0', ['0.1.0', '0.2.0'], undefined).publish, false);
});

test('before the first release, a missing entry only waits', () => {
  const plan = planRelease('0.1.0', [], MISSING);
  assert.equal(plan.publish, false);
  assert.equal(plan.problem, undefined);
});

test('after it, a bump without its entry fails', () => {
  assert.match(planRelease('0.2.0', ['0.1.0'], MISSING).problem, /changed to 0\.2\.0/);
});

test('a version older than the released one fails', () => {
  assert.match(planRelease('0.9.0', ['0.10.0'], undefined).problem, /older/);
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
