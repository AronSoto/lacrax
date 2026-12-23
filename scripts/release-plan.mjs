// Is this commit a release? git ls-remote --tags origin | node scripts/release-plan.mjs
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { releaseNotes } from './release-notes.mjs';
import { publicKey } from './update-manifest.mjs';

const numbers = (version) => version.split('.').map(Number);
const compare = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

export const tagsOf = (lsRemote) =>
  [...lsRemote.matchAll(/refs\/tags\/v(\d+\.\d+\.\d+)$/gm)].map((match) => match[1]);

// Without both keys the installed ones could never update: better to stop before compiling
export const keyProblem = (pubkey, hasPrivateKey) =>
  !pubkey
    ? 'tauri.conf.json has no public key for the updates'
    : hasPrivateKey
      ? undefined
      : 'the repository lacks the TAURI_SIGNING_PRIVATE_KEY secret';

// Only the release commit publishes. By hand, also what came after it: to try again
export function sourceProblem(version, { ref, byHand, titles }) {
  const release = `release: Implement v${version}`;
  if (ref !== 'refs/heads/develop') return `it only goes out of develop, not of ${ref}`;
  if (!titles.includes(release)) return `no commit is titled "${release}"`;
  if (byHand || titles[0] === release) return undefined;
  return `there are commits after "${release}". To try again, run Release by hand`;
}

// Without this, a release that forgot its version would look like any other commit
export function incompleteRelease(title, version, notesProblem) {
  if (!title.startsWith('release:')) return undefined;
  if (title === `release: Implement v${version}`) return notesProblem;
  return `the commit is titled "${title}", but the version is ${version}`;
}

export function planRelease({ version, tags, notesProblem, incomplete, wrongSource, missingKey }) {
  if (incomplete) return { problem: incomplete };
  if (tags.includes(version)) return { publish: false, says: `v${version} is already released` };
  const latest = [...tags].sort(compare).at(-1);
  if (latest && compare(version, latest) < 0) {
    return { problem: `the version is ${version}, older than the released ${latest}` };
  }
  if (!notesProblem) {
    const problem = wrongSource ?? missingKey;
    return problem ? { problem } : { publish: true, says: `releasing v${version}` };
  }
  // Before the first release the code waits for its entry; after it, a bump without one is a slip
  if (latest) return { problem: `the version changed to ${version}, but ${notesProblem}` };
  return { publish: false, says: `v${version} is not released yet: ${notesProblem}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const { GITHUB_REF, GITHUB_EVENT_NAME, HAS_SIGNING_KEY } = process.env;
  const source = {
    ref: GITHUB_REF,
    byHand: GITHUB_EVENT_NAME === 'workflow_dispatch',
    // The newest first
    titles: execFileSync('git', ['log', '--format=%s'], { encoding: 'utf8' }).split('\n'),
  };
  const notesProblem = releaseNotes(version).problem;
  const {
    publish = false,
    says,
    problem,
  } = planRelease({
    version,
    tags: tagsOf(readFileSync(0, 'utf8')),
    notesProblem,
    incomplete: incompleteRelease(source.titles[0], version, notesProblem),
    wrongSource: sourceProblem(version, source),
    missingKey: keyProblem(publicKey(), HAS_SIGNING_KEY === 'true'),
  });
  console.log(problem ? `::error::nothing was released: ${problem}` : `::notice::${says}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nnew=${publish}\n`);
  }
  process.exit(problem ? 1 : 0);
}
