import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createRelay } from '../server/relay.js';

async function start(t) {
  let clock = Date.now();
  const server = createRelay({ now: () => clock });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(path, method = 'GET', token, body, contentType) {
    return fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': contentType ?? 'application/octet-stream' } : {}),
      },
      body,
    });
  }

  async function create() {
    const response = await call('/api/sessions', 'POST');
    assert.equal(response.status, 201);
    const session = await response.json();
    assert.match(session.id, /^[\w-]{22}$/);
    assert.match(session.uploadToken, /^[\w-]{32}$/);
    assert.match(session.receiveToken, /^[\w-]{32}$/);
    assert.notEqual(session.uploadToken, session.receiveToken);
    assert.equal(session.expiresAt, clock + 300_000);
    return { ...session, path: `/api/sessions/${session.id}` };
  }

  return { call, create, base, advance: (interval) => { clock += interval; } };
}

test('isolates credential roles, acknowledges once and safely accepts a lost-response retry', async (t) => {
  const { call, create } = await start(t);
  const { path, uploadToken, receiveToken } = await create();
  const other = await create();
  const payload = Buffer.alloc(40, 3);

  assert.equal((await call(path, 'GET', uploadToken)).status, 403);
  assert.equal((await call(path, 'GET', other.receiveToken)).status, 403);
  assert.equal((await call(path, 'PUT', receiveToken, payload)).status, 403);
  assert.equal((await call(path, 'DELETE', uploadToken)).status, 403);
  assert.equal((await call(`${path}/ack`, 'POST', receiveToken)).status, 409);
  assert.equal((await call(path, 'GET', receiveToken)).status, 204);
  assert.equal((await call(path, 'PUT', uploadToken, payload)).status, 204);

  const download = await call(path, 'GET', receiveToken);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/octet-stream');
  assert.equal(download.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), payload);
  assert.equal((await call(`${path}/ack`, 'POST', uploadToken)).status, 403);
  assert.equal((await call(`${path}/ack`, 'POST', receiveToken)).status, 204);
  assert.equal((await call(`${path}/ack`, 'POST', receiveToken)).status, 204);
  assert.equal((await call(path, 'PUT', uploadToken, payload)).status, 204);
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40, 4))).status, 409);
  assert.equal((await call(path, 'GET', receiveToken)).status, 204);
});

test('reuses a session after a desktop retake', async (t) => {
  const { call, create, advance } = await start(t);
  const { path, uploadToken, receiveToken } = await create();
  const state = async () => (await call(`${path}/state`, 'GET', uploadToken)).json();

  assert.equal((await call(`${path}/state`, 'GET', receiveToken)).status, 403);
  assert.equal((await call(`${path}/state`, 'GET')).status, 403);
  assert.deepEqual(await state(), { open: true });
  assert.equal((await call(`${path}/retake`, 'POST', uploadToken)).status, 403);
  assert.equal((await call(`${path}/retake`, 'POST')).status, 403);
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40, 1))).status, 204);
  assert.deepEqual(await state(), { open: false });
  assert.equal((await call(`${path}/retake`, 'POST', receiveToken)).status, 204);
  assert.deepEqual(await state(), { open: true });
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40, 2))).status, 204);
  const download = await call(path, 'GET', receiveToken);
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), Buffer.alloc(40, 2));
  assert.equal((await call(`${path}/ack`, 'POST', receiveToken)).status, 204);
  assert.deepEqual(await state(), { open: false });
  assert.equal((await call(`${path}/retake`, 'POST', receiveToken)).status, 204);
  assert.deepEqual(await state(), { open: true });
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40, 3))).status, 204);
  const third = await call(path, 'GET', receiveToken);
  assert.equal(third.status, 200);
  assert.deepEqual(Buffer.from(await third.arrayBuffer()), Buffer.alloc(40, 3));
  assert.equal((await call(`${path}/ack`, 'POST', receiveToken)).status, 204);
  assert.deepEqual(await state(), { open: false });
  advance(300_000);
  assert.equal((await call(`${path}/state`, 'GET', uploadToken)).status, 410);
  assert.equal((await call(`${path}/retake`, 'POST', receiveToken)).status, 410);
});

test('accepts one concurrent upload and expires at five minutes', async (t) => {
  const { call, create, advance } = await start(t);
  const { path, id, uploadToken, receiveToken } = await create();
  const uploads = await Promise.all([
    call(path, 'PUT', uploadToken, Buffer.alloc(40, 5)),
    call(path, 'PUT', uploadToken, Buffer.alloc(40, 6)),
  ]);
  assert.deepEqual(uploads.map(({ status }) => status).sort(), [204, 409]);
  advance(299_999);
  const download = await call(path, 'GET', receiveToken);
  assert.equal(download.status, 200);
  await download.arrayBuffer();
  advance(1);
  assert.equal((await call(path, 'GET', receiveToken)).status, 410);
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40))).status, 410);
  const signingPage = await call(`/sign/${id}`);
  assert.equal(signingPage.status, 410);
  const expiredHtml = await signingPage.text();
  assert.match(expiredHtml, /fresh QR code/);
  const scrub = /<script>(.+)<\/script>/.exec(expiredHtml)?.[1];
  assert.ok(scrub, 'expired page strips pairing credentials');
  const hash = createHash('sha256').update(scrub).digest('base64');
  assert.ok(signingPage.headers.get('content-security-policy').includes(`script-src 'sha256-${hash}';`));
  const replacements = [];
  runInNewContext(scrub, {
    history: { replaceState: (...args) => replacements.push(args) },
    location: { pathname: `/sign/${id}`, hash: '#upload=credential&key=secret' },
  });
  assert.deepEqual(replacements, [[null, '', `/sign/${id}`]]);

  const cancelled = await create();
  assert.equal((await call(cancelled.path, 'PUT', cancelled.uploadToken, Buffer.alloc(40))).status, 204);
  assert.equal((await call(cancelled.path, 'DELETE', cancelled.receiveToken)).status, 204);
  assert.equal((await call(cancelled.path, 'GET', cancelled.receiveToken)).status, 410);
});

test('accepts empty proxy-framed bodies and rejects unexpected data outside upload', async (t) => {
  const { base } = await start(t);
  async function proxyPost(body) {
    return new Promise((resolve, reject) => {
      request(`${base}/api/sessions`, {
        method: 'POST', headers: { 'Transfer-Encoding': 'chunked' },
      }, (response) => {
        response.resume();
        resolve(response.statusCode);
      }).on('error', reject).end(body);
    });
  }
  assert.equal(await proxyPost(), 201);
  assert.equal(await proxyPost('unexpected'), 400);
});

test('rejects oversized and malformed uploads and limits upload attempts', async (t) => {
  const { call, create, base } = await start(t);
  const { path, uploadToken, receiveToken } = await create();
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(262_173))).status, 413);
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(28))).status, 400);
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40), 'text/plain')).status, 415);

  const response = await new Promise((resolve, reject) => {
    const upload = request(`${base}${path}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${uploadToken}`,
        'Content-Type': 'application/octet-stream',
        'Transfer-Encoding': 'chunked',
      },
    }, resolve).on('error', reject);
    for (let index = 0; index < 16; index += 1) upload.write(Buffer.alloc(16_384));
    upload.end(Buffer.alloc(29));
  });
  assert.equal(response.statusCode, 413);
  response.resume();
  assert.equal((await call(path, 'GET', receiveToken)).status, 204);

  for (let index = 0; index < 26; index += 1) {
    assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40))).status, 204);
  }
  assert.equal((await call(path, 'PUT', uploadToken, Buffer.alloc(40))).status, 429);
});

test('limits session creation and serves only allowlisted capture assets with strict headers', async (t) => {
  const { call, create, advance } = await start(t);
  const health = await call('/healthz');
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok\n');
  const { id } = await create();
  const missing = await call('/docs/relay-technical-spec.md');
  assert.equal(missing.status, 404);
  const page = await call(`/sign/${id}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'; script-src 'self'/);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.match(await page.text(), /src="\/phone\/capture\.js"/);
  for (const asset of ['/phone/capture.js', '/phone/drawing.js', '/phone/capture.css', '/shared/protocol.js']) {
    const response = await call(asset);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/(javascript|css)/);
    assert.ok((await response.arrayBuffer()).byteLength > 0);
  }
  for (let index = 0; index < 11; index += 1) await create();
  assert.equal((await call('/api/sessions', 'POST')).status, 429);
  advance(60_000);
  await create();
});
