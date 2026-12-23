import assert from 'node:assert/strict';
import { test } from 'vitest';
import { checkText, isText } from './check-text.mjs';

const dash = String.fromCharCode(0x2014);
const mark = String.fromCharCode(0xfeff);

test('a dash is refused in any text, code or not', () => {
  assert.match(checkText('a.md', `one ${dash} two\n`)[0], /a\.md:1: has a dash/);
  assert.match(checkText('a.ts', `const a = 'b ${dash} c';\n`)[0], /has a dash/);
  assert.deepEqual(checkText('a.md', 'one, two - three\n'), []);
});

test('a character nobody sees is named', () => {
  assert.match(checkText('a.json', `{}\n${mark}\n`)[0], /a\.json:2: raw character U\+feff/);
});

test('a comment is one short line, only in code', () => {
  assert.deepEqual(checkText('a.ts', '// one\nconst a = 1;\n// two\n'), []);
  assert.match(checkText('a.ts', '// one\n// two\n')[0], /several lines/);
  assert.match(checkText('a.rs', `// ${'a'.repeat(100)}\n`)[0], /over 100/);
  assert.match(checkText('a.tsx', '/* one */\n')[0], /block comment/);
  assert.deepEqual(checkText('a.md', '// one\n// two\n'), []);
});

test('images and lock files are not text to read', () => {
  assert.equal(isText('src/App.tsx'), true);
  assert.equal(isText('assets/logo.png'), false);
});
