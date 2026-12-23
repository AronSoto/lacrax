// The text of a release, taken from the changelog: node scripts/release-notes.mjs 0.1.0
import { readFileSync } from 'node:fs';

const version = process.argv[2];
const changelog = readFileSync(new URL('../changelog/CHANGELOG.md', import.meta.url), 'utf8');
const entry = changelog
  .replaceAll('\r\n', '\n')
  .split(/^(?=## \[)/m)
  .find((part) => part.startsWith(`## [${version}]`));
if (!entry) {
  console.error(`The changelog has no entry for ${version}`);
  process.exit(1);
}

const [heading, ...sections] = entry.split(/^(?=### )/m);
const theme = heading.split('\n').slice(1).join('\n').trim();
const highlights = sections.find((part) => part.startsWith('### Highlights'))?.trim();
if (!theme || !highlights) {
  console.error(`The entry for ${version} lacks its theme or its Highlights`);
  process.exit(1);
}
console.log(`${theme}\n\n${highlights}`);
