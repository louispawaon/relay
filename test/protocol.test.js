import assert from 'node:assert/strict';
import test from 'node:test';
import { createKey, decrypt, encrypt, pngDimensions, readPairing, signingUrl } from '../shared/protocol.js';

const id = 'a'.repeat(22);
const token = 'b'.repeat(32);
const png = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });

test('pairing round-trips through the fragment and the image is authenticated', async () => {
  const key = await createKey();
  const url = await signingUrl('https://relay.example', { id, uploadToken: token }, key);
  const paired = await readPairing(new URL(url));
  assert.equal(paired.id, id);
  assert.equal(paired.uploadToken, token);
  assert.equal(new URL(url).search, '');
  const sealed = await encrypt(paired.key, id, png);
  assert.notDeepEqual(new Uint8Array(await png.arrayBuffer()), sealed);
  assert.deepEqual(await (await decrypt(key, id, sealed)).arrayBuffer(), await png.arrayBuffer());
  await assert.rejects(decrypt(key, 'x'.repeat(22), sealed));
  sealed[sealed.length - 1] ^= 1;
  await assert.rejects(decrypt(key, id, sealed));
});

test('PNG header and dimensions are bounded before decode', async () => {
  assert.deepEqual(await pngDimensions(png), { width: 1, height: 1 });
  const data = await png.arrayBuffer();
  new DataView(data).setUint32(16, 1601);
  await assert.rejects(pngDimensions(new Blob([data])));
  await assert.rejects(pngDimensions(new Blob(['other format'])));
  await assert.rejects(pngDimensions(new Blob([new Uint8Array(262145)])));
});
