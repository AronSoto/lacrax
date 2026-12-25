// What nobody sees break in the styles of the components: node scripts/check-styles.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';

// The names it declares, without the ones it only mentions, like :global(.grow)
export const classesOf = (css) => {
  const own = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/:global\([^)]*\)/g, '')
    .replace(/\{[^{}]*\}/g, '{}');
  return new Set([...own.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
};

const IMPORT = /^import (?:[\s\S]*? from )?'([^']+)';/gm;

// A name with a typo is no error of TypeScript: the piece just loses its style
export function checkStyles(files) {
  const problems = [];
  const users = new Map([...files.keys()].filter(isModule).map((path) => [path, []]));
  for (const [path, code] of files) {
    if (isModule(path)) {
      for (const [, from] of code.matchAll(/composes: [\w ]+ from '([^']+)'/g)) {
        if (!files.has(posix.join(posix.dirname(path), from)))
          problems.push(`${path}: there is no ${from}`);
      }
      continue;
    }
    const imports = [...code.matchAll(IMPORT)].map((m) => m[1]);
    const mine = imports.find(isModule);
    if (!mine) continue;
    const styles = posix.join(posix.dirname(path), mine);
    if (styles !== path.replace(/\.tsx$/, '.module.css')) {
      problems.push(`${path}: takes the styles of another piece, ${mine}`);
      continue;
    }
    if (imports.at(-1) !== mine)
      problems.push(`${path}: its styles go last, or those of what it uses win`);
    users.get(styles)?.push(new Set([...code.matchAll(/\bstyles\.(\w+)/g)].map((m) => m[1])));
  }
  for (const [path, css] of files) {
    // Two windows share them, and the order they load in would decide who wins
    if (
      path.includes('components/ui/') &&
      isModule(path) &&
      !/^@layer ui \{[\s\S]*\}\s*$/.test(css)
    )
      problems.push(`${path}: goes inside @layer ui, or it can win over who uses it`);
  }
  for (const [path, [used]] of users) {
    if (!used) {
      problems.push(`${path}: nobody uses it`);
      continue;
    }
    const declared = classesOf(files.get(path));
    for (const name of declared) {
      if (!used.has(name)) problems.push(`${path}: nobody wears .${name}`);
    }
    for (const name of used) {
      if (!declared.has(name)) problems.push(`${path}: there is no .${name}`);
    }
  }
  return problems;
}

const isModule = (path) => path.endsWith('.module.css');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const list = ['ls-files', '--cached', '--others', '--exclude-standard', 'src'];
  const paths = execFileSync('git', list, { encoding: 'utf8' }).split('\n');
  const mine = paths.filter((path) => isModule(path) || /(?<!\.test)\.tsx$/.test(path));
  const files = mine.filter((path) => existsSync(path));
  const problems = checkStyles(new Map(files.map((path) => [path, readFileSync(path, 'utf8')])));
  console.log(problems.join('\n') || 'styles: ok');
  process.exit(problems.length ? 1 : 0);
}
