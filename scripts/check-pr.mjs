// What CI asks of a pull request: a clear title, and that it brings neither a version nor its entry
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const KINDS = ['Feat', 'Fix', 'Doc', 'Test', 'Chore'];
const LONGEST = 72;

// Its title is the commit that stays in develop
export function titleProblem(title, branch = '') {
  const [, kind, text] = /^\[(\w+)\]: (\S.*)$/.exec(title) ?? [];
  if (!KINDS.includes(kind)) {
    return `"${title}" does not start with ${KINDS.map((x) => `[${x}]`).join(', ')} and a colon`;
  }
  // Dependabot writes its own, with the whole name of what it updates
  if (title.length > LONGEST && !branch.startsWith('dependabot/')) {
    return `it has ${title.length} characters: ${LONGEST} at most, the detail goes in the description`;
  }
  return text.endsWith('.') ? 'it ends with a period' : undefined;
}

// before and after: the version and the changelog, in develop and with the change
export function pullRequestProblems({ title, branch, before, after }) {
  const wrongTitle = titleProblem(title, branch);
  const problems = wrongTitle ? [`the title: ${wrongTitle}`] : [];
  if (after.version !== before.version) {
    problems.push(`the version goes to ${after.version}: only the release commit changes it`);
  }
  if (after.changelog !== before.changelog) {
    problems.push('the changelog changes: only the release commit writes in it');
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { TITLE = '', BRANCH = '' } = process.env;
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  // GitHub tests the merge of both, and its first parent is develop
  const inDevelop = (path) => execFileSync('git', ['show', `HEAD^1:${path}`], { encoding: 'utf8' });
  const state = (from) => ({
    version: JSON.parse(from('package.json')).version,
    changelog: from('changelog/CHANGELOG.md').replaceAll('\r\n', '\n'),
  });
  const problems = pullRequestProblems({
    title: TITLE,
    branch: BRANCH,
    before: state(inDevelop),
    after: state(read),
  });
  console.log(problems.map((problem) => `::error::${problem}`).join('\n') || 'pull request: ok');
  process.exit(problems.length ? 1 : 0);
}
