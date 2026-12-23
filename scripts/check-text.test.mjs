import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingReasons } from './check-text.mjs';

const rust = 'pub enum Reason {\n    GitFailed,\n    NotARepo,\n}\n';

test('every reason of the backend has its text in the window', () => {
  assert.deepEqual(missingReasons(rust, '  git_failed: detail,\n  not_a_repo: t`No`,\n'), []);
});

test('a reason with no text, or a list that is not found, is a problem', () => {
  assert.match(missingReasons(rust, '  git_failed: detail,\n')[0], /not_a_repo/);
  assert.equal(missingReasons('', '').length, 1);
});
