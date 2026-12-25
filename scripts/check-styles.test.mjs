import assert from 'node:assert/strict';
import { test } from 'vitest';
import { checkStyles, classesOf } from './check-styles.mjs';

const piece = (code, css) =>
  checkStyles(
    new Map([
      ['a/Card.tsx', `import { x } from 'x';\nimport styles from './Card.module.css';\n${code}`],
      ['a/Card.module.css', css],
    ]),
  );

test('a name with a typo, or one nobody wears, is told', () => {
  assert.deepEqual(piece('styles.card', '.card { top: 1.5px }'), []);
  assert.deepEqual(piece('styles.crad', '.card {}'), [
    'a/Card.module.css: nobody wears .card',
    'a/Card.module.css: there is no .crad',
  ]);
});

test('names inside a query count, and those of others do not', () => {
  const css = '@media (width < 9px) { .a:hover > .b { top: 0.5px } }\n.a :global(.grow) {}';
  assert.deepEqual([...classesOf(css)], ['a', 'b']);
});

test('a primitive never wins over the piece that uses it', () => {
  const primitive = (css) =>
    checkStyles(
      new Map([
        ['src/components/ui/Box.tsx', "import styles from './Box.module.css';\nstyles.box"],
        ['src/components/ui/Box.module.css', css],
      ]),
    );
  assert.deepEqual(primitive('@layer ui {\n  .box {}\n}\n'), []);
  assert.match(primitive('.box {}')[0], /goes inside @layer ui/);
});

test('a style without its piece, or in another one, is told', () => {
  assert.match(checkStyles(new Map([['a/Old.module.css', '.old {}']]))[0], /nobody uses it/);
  const borrowed = [
    ['a/Row.tsx', "import styles from './Card.module.css';"],
    ['a/Card.module.css', ''],
  ];
  assert.match(checkStyles(new Map(borrowed))[0], /takes the styles of another piece/);
});

test('its styles are the last thing it brings, so they win', () => {
  const files = new Map([
    ['Card.tsx', "import styles from './Card.module.css';\nimport { B } from './B';\nstyles.card"],
    ['Card.module.css', '.card {}'],
  ]);
  assert.match(checkStyles(files)[0], /its styles go last/);
});

test('what it composes has to exist', () => {
  assert.match(piece('styles.a', ".a { composes: b from './B.module.css'; }")[0], /there is no/);
});
