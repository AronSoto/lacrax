// latest.json, what an installed Lacrax reads: node scripts/update-manifest.mjs 0.2.0 <installer>
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseNotes } from './release-notes.mjs';

const CONFIG = new URL('../src-tauri/tauri.conf.json', import.meta.url);
export const publicKey = () =>
  JSON.parse(readFileSync(CONFIG, 'utf8')).plugins.updater.pubkey.trim();

const lines = (base64) => Buffer.from(base64, 'base64').toString('utf8').split('\n');
const bytes = (base64) => Buffer.from(base64 ?? '', 'base64');

// Why the installed app would refuse this file, or nothing. The format is the one of minisign
export function signatureProblem({ file, signature, pubkey, version }) {
  const key = bytes(lines(pubkey)[1]);
  const [, first, comment = '', second] = lines(signature);
  const sign = bytes(first);
  if (key.length !== 42) return 'the public key of tauri.conf.json is missing or broken';
  if (sign.length !== 74 || sign.toString('latin1', 0, 2) !== 'ED') return 'it is not a signature';
  if (!sign.subarray(2, 10).equals(key.subarray(2, 10))) {
    return 'it was signed with a key that is not the one of tauri.conf.json';
  }
  const x = key.subarray(10).toString('base64url');
  const ed25519 = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
  const hash = createHash('blake2b512').update(file).digest();
  if (!verify(null, hash, ed25519, sign.subarray(10))) return 'the file is not the signed one';
  const trusted = comment.replace(/^trusted comment: /, '').trimEnd();
  const whole = Buffer.concat([sign.subarray(10), Buffer.from(trusted)]);
  if (!verify(null, whole, ed25519, bytes(second))) return 'its version was changed afterwards';
  if (!trusted.split('\t').includes(`version:${version}`)) return `it is not for ${version}`;
}

// The notes are what the window shows the first time the new version opens
export const manifest = (version, name, signature, date, notes) => ({
  version,
  notes,
  pub_date: date.toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/AronSoto/lacrax/releases/download/v${version}/${name}`,
    },
  },
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [version, installer] = process.argv.slice(2);
  const signature = readFileSync(`${installer}.sig`, 'utf8').trim();
  const file = readFileSync(installer);
  const problem = signatureProblem({ file, signature, pubkey: publicKey(), version });
  if (problem) {
    console.error(`::error::the signature of the installer is no good: ${problem}`);
    process.exit(1);
  }
  const { text } = releaseNotes(version);
  console.log(JSON.stringify(manifest(version, basename(installer), signature, new Date(), text)));
}
