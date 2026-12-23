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

export function planRelease(version, tags, notesProblem, missingKey) {
  if (tags.includes(version)) return { publish: false, says: `v${version} is already released` };
  const latest = [...tags].sort(compare).at(-1);
  if (latest && compare(version, latest) < 0) {
    return { problem: `the version is ${version}, older than the released ${latest}` };
  }
  if (!notesProblem) {
    return missingKey ? { problem: missingKey } : { publish: true, says: `releasing v${version}` };
  }
  // Before the first release the code waits for its entry; after it, a bump without one is a slip
  if (latest) return { problem: `the version changed to ${version}, but ${notesProblem}` };
  return { publish: false, says: `v${version} is not released yet: ${notesProblem}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const tags = tagsOf(readFileSync(0, 'utf8'));
  const {
    publish = false,
    says,
    problem,
  } = planRelease(
    version,
    tags,
    releaseNotes(version).problem,
    keyProblem(publicKey(), process.env.HAS_SIGNING_KEY === 'true'),
  );
  console.log(problem ? `::error::nothing was released: ${problem}` : `::notice::${says}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nnew=${publish}\n`);
  }
  process.exit(problem ? 1 : 0);
}
