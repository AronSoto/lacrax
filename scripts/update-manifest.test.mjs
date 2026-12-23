import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'vitest';
import { manifest, signatureProblem } from './update-manifest.mjs';

const base64 = (data) => Buffer.from(data).toString('base64');

// Keys and signatures as the Tauri CLI writes them
function signer(id = 'lacrax01') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const x = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  return {
    pubkey: base64(
      `untrusted comment: key\n${base64(Buffer.concat([Buffer.from(`Ed${id}`), x]))}\n`,
    ),
    sign(file, version) {
      const one = sign(null, createHash('blake2b512').update(file).digest(), privateKey);
      const comment = `timestamp:1\tfile:a.exe\tversion:${version}`;
      const two = sign(null, Buffer.concat([one, Buffer.from(comment)]), privateKey);
      const first = base64(Buffer.concat([Buffer.from(`ED${id}`), one]));
      return `untrusted comment: s\n${first}\ntrusted comment: ${comment}\n${base64(two)}\n`;
    },
  };
}

const key = signer();
const file = Buffer.from('the installer');
const problem = (change) =>
  signatureProblem({
    file,
    signature: base64(key.sign(file, '0.2.0')),
    pubkey: key.pubkey,
    version: '0.2.0',
    ...change,
  });

test('a file signed with our key, for its version, is good', () => {
  assert.equal(problem(), undefined);
});

test('what the installed app would refuse is not published', () => {
  assert.match(problem({ file: Buffer.from('another') }), /not the signed one/);
  assert.match(problem({ version: '0.3.0' }), /not for 0\.3\.0/);
  assert.match(problem({ pubkey: signer('another1').pubkey }), /not the one of tauri/);
  assert.match(problem({ pubkey: signer().pubkey }), /not the signed one/);
  assert.match(problem({ pubkey: '' }), /missing or broken/);
  assert.match(problem({ signature: '' }), /not a signature/);
});

test('the version of a signature cannot be changed afterwards', () => {
  const old = key.sign(file, '0.1.0').replace('version:0.1.0', 'version:0.2.0');
  assert.match(problem({ signature: base64(old) }), /changed afterwards/);
});

test('the manifest points to the installer of that release, and says what it brings', () => {
  const name = 'Lacrax_0.2.0_x64-setup.exe';
  const { platforms, notes } = manifest('0.2.0', name, 's', new Date(0), '### Highlights');
  assert.equal(notes, '### Highlights');
  assert.deepEqual(platforms['windows-x86_64'], {
    signature: 's',
    url: 'https://github.com/AronSoto/lacrax/releases/download/v0.2.0/Lacrax_0.2.0_x64-setup.exe',
  });
});
