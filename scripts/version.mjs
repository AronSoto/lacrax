// Checks that every file has the version of package.json. With one (0.2.0), sets it
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const places = [
  ['package.json', /^(\s*"version": ")([^"]+)/m],
  ['src-tauri/Cargo.toml', /^(version = ")([^"]+)/m],
  ['src-tauri/Cargo.lock', /^(name = "lacrax"\nversion = ")([^"]+)/m],
];

const next = process.argv[2];
if (next !== undefined && !/^\d+\.\d+\.\d+$/.test(next)) {
  console.error(`"${next}" is not a version: use three numbers, like 0.2.0`);
  process.exit(1);
}

const found = places.map(([file, pattern]) => {
  const text = readFileSync(path(file), 'utf8').replaceAll('\r\n', '\n');
  const current = pattern.exec(text)?.[2];
  if (!current) throw new Error(`${file} has no version where one was expected`);
  if (next) writeFileSync(path(file), text.replace(pattern, `$1${next}`));
  return [file, next ?? current];
});

const [[, version]] = found;
if (found.some(([, v]) => v !== version)) {
  console.error(found.map(([file, v]) => `${v}  ${file}`).join('\n'));
  console.error(`The versions disagree: node scripts/version.mjs ${version}`);
  process.exit(1);
}
console.log(version);
