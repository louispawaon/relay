import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildExtension } from '../scripts/build.js';

test('extension builds for one specific relay hostname', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'relay-build-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const output = pathToFileURL(`${temp}/`);
  await buildExtension('https://relay.example.com', output);
  const manifest = JSON.parse(await readFile(new URL('manifest.json', output), 'utf8'));
  assert.deepEqual(manifest.host_permissions, ['https://relay.example.com/*']);
  assert.match(manifest.content_security_policy.extension_pages, /connect-src https:\/\/relay\.example\.com;/);
  for (const icon of [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]) {
    assert.ok((await readFile(new URL(icon, output))).length > 0, `${icon} is built`);
  }
  assert.ok((await readFile(new URL('fonts/allo-variable.woff2', output))).length > 0);
  await assert.rejects(buildExtension('https://*.example.com', output), /specific hostname/);
});
