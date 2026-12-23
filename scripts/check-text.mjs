// Text rules nobody sees break: node scripts/check-text.mjs [file ...]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX = 100;
const CODE = new Set(['.rs', '.ts', '.tsx', '.js', '.mjs']);
const TEXT = new Set([
  ...CODE,
  ...['.css', '.html', '.json', '.md', '.svg', '.toml', '.txt', '.yaml', '.yml'],
]);
const DASHES = [0x2013, 0x2014].map((code) => String.fromCharCode(code));
const BOM = 0xfeff;
const isControl = (n) => (n < 0x20 && n !== 0x09 && n !== 0x0a && n !== 0x0d) || n === 0x7f;

// Each reason of the backend needs its text in the window, or the person would read nothing
export function missingReasons(rust, window) {
  const body = /pub enum Reason \{([^}]*)\}/.exec(rust)?.[1] ?? '';
  const snake = (name) => name.replace(/(?<=.)[A-Z]/g, '_$&').toLowerCase();
  const reasons = [...body.matchAll(/^\s+([A-Z]\w+),$/gm)].map((m) => snake(m[1]));
  const texts = new Set([...window.matchAll(/^ {2}(\w+): /gm)].map((m) => m[1]));
  if (!reasons.length) return ['problem.rs has no reasons where they were expected'];
  return reasons
    .filter((r) => !texts.has(r))
    .map((r) => `src/lib/problems.ts has no text for ${r}`);
}

export const isText = (path) => TEXT.has(extname(path).toLowerCase());

export function checkText(path, content) {
  const problems = [];
  const isCode = CODE.has(extname(path).toLowerCase());
  let run = 0;
  content.split('\n').forEach((line, i) => {
    const report = (reason) => problems.push(`${path}:${i + 1}: ${reason}`);
    if (DASHES.some((dash) => line.includes(dash))) {
      report('has a dash: use a comma, a colon, parentheses or a new sentence');
    }
    const hidden = [...line].map((c) => c.codePointAt(0)).find((n) => n === BOM || isControl(n));
    if (hidden !== undefined) {
      report(`raw character U+${hidden.toString(16).padStart(4, '0')}: write it as an escape`);
    }
    if (!isCode) return;
    const trimmed = line.trim();
    const isComment = trimmed.startsWith('//');
    run = isComment ? run + 1 : 0;
    if (run === 2) report('comment of several lines: keep one, the why goes to the changelog');
    if (isComment && line.trimEnd().length > MAX) report(`comment over ${MAX} characters`);
    if (/^\{?\/\*/.test(trimmed)) report('block comment: use //');
  });
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const list = ['ls-files', '--cached', '--others', '--exclude-standard'];
  const all = () => execFileSync('git', list, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const paths = process.argv.length > 2 ? process.argv.slice(2) : all();
  const problems = [];
  for (const path of new Set(paths.filter(isText))) {
    let content;
    try {
      content = readFileSync(path, 'utf8');
    } catch {
      continue; // deleted, but still in the index
    }
    problems.push(...checkText(path, content));
  }
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  problems.push(...missingReasons(read('src-tauri/src/problem.rs'), read('src/lib/problems.ts')));
  console.log(problems.join('\n') || 'text: ok');
  process.exit(problems.length ? 1 : 0);
}
