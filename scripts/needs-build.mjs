// Whether what changed can reach the installer: node scripts/needs-build.mjs <last commit in green>
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Read by people or by GitHub: none of it is inside the program
const OUTSIDE = [
  /\.md$/,
  /^LICENSE$/,
  /^assets\/(screenshots\/|wordmark)/,
  /^\.github\/(ISSUE_TEMPLATE\/|dependabot\.yml$)/,
];

export const needsBuild = (files) => files.some((file) => !OUTSIDE.some((x) => x.test(file)));

// A file that moves counts in both places. In doubt, as with no commit to compare to, it builds
export function changedSince(commit) {
  const diff = ['diff', '--name-only', '--no-renames', '-z', commit, 'HEAD', '--'];
  try {
    return execFileSync('git', diff, { encoding: 'utf8', stdio: 'pipe' }).split('\0').slice(0, -1);
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = changedSince(process.argv[2] ?? '');
  console.log(`build=${!files || needsBuild(files)}`);
}
