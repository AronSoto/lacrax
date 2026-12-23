// What CI asks of a pull request: a clear title, and that only a release branch brings a version
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { releaseNotes } from './release-notes.mjs';

const KINDS = ['Feat', 'Fix', 'Docs', 'Test', 'Chore', 'Release'];
const LONGEST = 72;

// Its title is the commit that stays in develop
export function titleProblem(title, branch = '') {
  const [, kind, text] = /^\[(\w+)\]: (\S.*)$/.exec(title) ?? [];
  if (!KINDS.includes(kind)) {
    return `"${title}" does not start with ${KINDS.map((k) => `[${k}]`).join(', ')} and a colon`;
  }
  // Dependabot writes its own, with the whole name of what it updates
  if (title.length > LONGEST && !branch.startsWith('dependabot/')) {
    return `it has ${title.length} characters: ${LONGEST} at most, the detail goes in the description`;
  }
  return text.endsWith('.') ? 'it ends with a period' : undefined;
}

export const versionOf = (branch) => /^release\/(\d+\.\d+\.\d+)$/.exec(branch)?.[1];

// before and after: the version and the changelog, in develop and with the change
export function pullRequestProblems({ title, branch, fromFork = false, before, after }) {
  const wrongTitle = titleProblem(title, branch);
  const problems = wrongTitle ? [`the title: ${wrongTitle}`] : [];
  if (branch !== 'release' && !branch.startsWith('release/')) {
    if (title.startsWith('[Release]')) problems.push('only a release/X.Y.Z branch is a [Release]');
    if (after.version !== before.version) {
      problems.push(`the version goes to ${after.version}: only a release/X.Y.Z branch changes it`);
    }
    if (after.changelog !== before.changelog) {
      problems.push('the changelog changes: only a release/X.Y.Z branch writes in it');
    }
    return problems;
  }
  const version = versionOf(branch);
  if (!version) return [...problems, `"${branch}" is not release/X.Y.Z`];
  if (fromFork) problems.push('a release does not come from a fork');
  if (title !== `[Release]: v${version}`) problems.push(`its title is "[Release]: v${version}"`);
  if (after.version !== version) {
    problems.push(`the branch says ${version} and the code ${after.version}`);
  }
  const missing = releaseNotes(version, after.changelog).problem;
  return missing ? [...problems, missing] : problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { TITLE = '', BRANCH = '', FROM_FORK } = process.env;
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
    fromFork: FROM_FORK === 'true',
    before: state(inDevelop),
    after: state(read),
  });
  console.log(problems.map((problem) => `::error::${problem}`).join('\n') || 'pull request: ok');
  process.exit(problems.length ? 1 : 0);
}
