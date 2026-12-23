// The text of a release, taken from the changelog: node scripts/release-notes.mjs 0.1.0
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CHANGELOG = new URL('../changelog/CHANGELOG.md', import.meta.url);

// The theme and the Highlights, or why there are none
export function releaseNotes(version, changelog = readFileSync(CHANGELOG, 'utf8')) {
  const entry = changelog
    .replaceAll('\r\n', '\n')
    .split(/^(?=## \[)/m)
    .find((part) => part.startsWith(`## [${version}]`));
  if (!entry) return { problem: `the changelog has no entry for ${version}` };
  const [heading, ...sections] = entry.split(/^(?=### )/m);
  const theme = heading.split('\n').slice(1).join('\n').trim();
  const highlights = sections.find((part) => part.startsWith('### Highlights'))?.trim();
  if (!theme || !highlights) {
    return { problem: `the changelog entry for ${version} lacks its theme or its Highlights` };
  }
  return { text: `${theme}\n\n${highlights}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { text, problem } = releaseNotes(process.argv[2]);
  if (problem) console.error(problem);
  else console.log(text);
  process.exit(problem ? 1 : 0);
}
