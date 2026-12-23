// Is this commit a release? git ls-remote --tags origin | node scripts/release-plan.mjs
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

// Only the merge of release/X.Y.Z publishes. By hand, also what came after it: to try again
export function sourceProblem(version, { ref, commit, byHand, merges }) {
  const branch = `release/${version}`;
  if (ref !== 'refs/heads/develop') return `it only goes out of develop, not of ${ref}`;
  if (!merges.length) return `no pull request from ${branch} has been merged`;
  if (byHand || merges.includes(commit)) return undefined;
  return `this commit is not the merge of ${branch}. To try again, run Release by hand`;
}

export function planRelease({ version, tags, notesProblem, wrongSource, missingKey }) {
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
  const { GITHUB_REF, GITHUB_SHA, GITHUB_EVENT_NAME, HAS_SIGNING_KEY, MERGES = '' } = process.env;
  const source = {
    ref: GITHUB_REF,
    commit: GITHUB_SHA,
    byHand: GITHUB_EVENT_NAME === 'workflow_dispatch',
    merges: MERGES.split(/\s+/).filter(Boolean),
  };
  const {
    publish = false,
    says,
    problem,
  } = planRelease({
    version,
    tags: tagsOf(readFileSync(0, 'utf8')),
    notesProblem: releaseNotes(version).problem,
    wrongSource: sourceProblem(version, source),
    missingKey: keyProblem(publicKey(), HAS_SIGNING_KEY === 'true'),
  });
  console.log(problem ? `::error::nothing was released: ${problem}` : `::notice::${says}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nnew=${publish}\n`);
  }
  process.exit(problem ? 1 : 0);
}
