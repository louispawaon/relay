import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { MAX_PNG_BYTES, SEALED_OVERHEAD } from '../shared/protocol.js';

const SESSION_TTL = 300_000;
const MAX_SESSIONS = 256;
const MAX_PAYLOAD_BYTES = MAX_PNG_BYTES + SEALED_OVERHEAD;
const API = /^\/api\/sessions\/([A-Za-z0-9_-]{22})(?:\/(ack|retake|state))?$/;
const SIGN = /^\/sign\/([A-Za-z0-9_-]{22})$/;
const STATIC = new Map([
  ['/phone/capture.css', 'text/css; charset=utf-8'],
  ['/phone/capture.js', 'text/javascript; charset=utf-8'],
  ['/phone/drawing.js', 'text/javascript; charset=utf-8'],
  ['/shared/protocol.js', 'text/javascript; charset=utf-8'],
  ['/fonts/allo-variable.woff2', 'font/woff2'],
]);
const HTML = 'text/html; charset=utf-8';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const SCRUB_FRAGMENT = "history.replaceState(null, '', location.pathname);";
const SCRUB_HASH = createHash('sha256').update(SCRUB_FRAGMENT).digest('base64');
const EXPIRED_CSP = CSP.replace("script-src 'self'", `script-src 'sha256-${SCRUB_HASH}'`);
const EXPIRED_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>${SCRUB_FRAGMENT}</script>
<title>Pairing expired · Relay</title><link rel="stylesheet" href="/phone/capture.css"></head>
<body><main><h1>This QR code has expired</h1><p>Open Relay on your computer and request a fresh QR code.</p></main></body></html>`;

function reply(response, status, body, type) {
  if (type) response.setHeader('Content-Type', type);
  response.writeHead(status);
  response.end(body);
}

function hasBody(request) {
  return Number(request.headers['content-length'] ?? 0) > 0 || 'transfer-encoding' in request.headers;
}

async function hasUnexpectedBody(request) {
  if (Number(request.headers['content-length']) > 0) return true;
  if (!('transfer-encoding' in request.headers)) return false;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    if (chunk.length) return true;
  }
  return false;
}

function reject(request, response, status) {
  if (hasBody(request) && !request.readableEnded) response.setHeader('Connection', 'close');
  reply(response, status);
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest();
}

function authorized(request, token) {
  const match = /^Bearer ([A-Za-z0-9_-]{32})$/i.exec(request.headers.authorization ?? '');
  return match !== null && timingSafeEqual(Buffer.from(match[1], 'base64url'), token);
}

async function sendFile(response, path, type) {
  try {
    const bytes = await readFile(new URL(`..${path}`, import.meta.url));
    reply(response, 200, bytes, type);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    reply(response, 404);
  }
}

async function readPayload(request, response) {
  if (request.headers['content-type'] !== 'application/octet-stream') {
    reject(request, response, 415);
    return;
  }
  if (Number(request.headers['content-length']) > MAX_PAYLOAD_BYTES) {
    reject(request, response, 413);
    return;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_PAYLOAD_BYTES) {
      reject(request, response, 413);
      return;
    }
    chunks.push(chunk);
  }
  if (length <= SEALED_OVERHEAD) {
    reply(response, 400);
    return;
  }
  return Buffer.concat(chunks, length);
}

export function createRelay({ now = Date.now } = {}) {
  // shortcut: process-local TTL storage, use a shared store before adding replicas.
  const sessions = new Map();
  const limits = new Map();
  let rateWindow;

  function takeAttempt(address, action, maximum) {
    const minute = Math.floor(now() / 60_000);
    if (rateWindow !== minute) {
      limits.clear();
      rateWindow = minute;
    }
    const key = `${address}/${action}`;
    const count = limits.get(key) ?? 0;
    if (count >= maximum || (!limits.has(key) && limits.size >= 512)) return false;
    limits.set(key, count + 1);
    return true;
  }

  function remove(id) {
    const session = sessions.get(id);
    clearTimeout(session?.timer);
    sessions.delete(id);
  }

  function activeSession(id) {
    const session = sessions.get(id);
    if (session && now() >= session.expiresAt) {
      remove(id);
      return;
    }
    return session;
  }

  async function route(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', CSP);
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');

    const { url, method } = request;
    if (method !== 'PUT' && await hasUnexpectedBody(request)) return reject(request, response, 400);

    if (method === 'GET' && url === '/healthz') return reply(response, 200, 'ok\n', 'text/plain; charset=utf-8');

    if (method === 'POST' && url === '/api/sessions') {
      if (!takeAttempt(request.socket.remoteAddress, 'create', 12) || sessions.size >= MAX_SESSIONS) {
        return reply(response, 429);
      }
      const id = randomBytes(16).toString('base64url');
      const uploadToken = randomBytes(24);
      const receiveToken = randomBytes(24);
      const expiresAt = now() + SESSION_TTL;
      const timer = setTimeout(() => remove(id), SESSION_TTL).unref();
      sessions.set(id, { uploadToken, receiveToken, expiresAt, timer });
      return reply(response, 201, JSON.stringify({
        id,
        uploadToken: uploadToken.toString('base64url'),
        receiveToken: receiveToken.toString('base64url'),
        expiresAt,
      }), 'application/json');
    }

    const signing = SIGN.exec(url);
    if (method === 'GET' && signing) {
      if (!activeSession(signing[1])) {
        response.setHeader('Content-Security-Policy', EXPIRED_CSP);
        return reply(response, 410, EXPIRED_PAGE, HTML);
      }
      return sendFile(response, '/phone/index.html', HTML);
    }
    if (method === 'GET' && STATIC.has(url)) return sendFile(response, url, STATIC.get(url));

    const routeMatch = API.exec(url);
    if (!routeMatch) return reject(request, response, 404);
    const [, id, operation] = routeMatch;
    const allowed = operation === 'ack' || operation === 'retake'
      ? method === 'POST'
      : operation === 'state'
        ? method === 'GET'
        : ['GET', 'PUT', 'DELETE'].includes(method);
    if (!allowed) return reject(request, response, 405);
    if (method === 'PUT' && !takeAttempt(request.socket.remoteAddress, 'upload', 30)) {
      return reject(request, response, 429);
    }
    const session = activeSession(id);
    if (!session) return reject(request, response, 410);
    const token = method === 'PUT' || operation === 'state' ? session.uploadToken : session.receiveToken;
    if (!authorized(request, token)) return reject(request, response, 403);

    if (operation === 'state') {
      return reply(response, 200, JSON.stringify({ open: !session.acceptedDigest }), 'application/json');
    }
    if (method === 'GET') {
      return session.payload
        ? reply(response, 200, session.payload, 'application/octet-stream')
        : reply(response, 204);
    }
    if (method === 'DELETE') {
      remove(id);
      return reply(response, 204);
    }
    if (operation === 'retake') {
      delete session.acceptedDigest;
      delete session.payload;
      return reply(response, 204);
    }
    if (operation === 'ack') {
      if (!session.acceptedDigest) return reply(response, 409);
      delete session.payload;
      return reply(response, 204);
    }

    const payload = await readPayload(request, response);
    if (!payload) return;
    if (activeSession(id) !== session) return reply(response, 410);
    const acceptedDigest = digest(payload);
    if (session.acceptedDigest) {
      return reply(response, timingSafeEqual(acceptedDigest, session.acceptedDigest) ? 204 : 409);
    }
    session.acceptedDigest = acceptedDigest;
    session.payload = payload;
    return reply(response, 204);
  }

  const server = createServer({
    requestTimeout: 15_000,
    headersTimeout: 10_000,
    connectionsCheckingInterval: 1_000,
  }, (request, response) => {
    route(request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else if (!response.destroyed) reject(request, response, 500);
    });
  });
  server.on('close', () => {
    for (const id of sessions.keys()) remove(id);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.RELAY_HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 8787);
  const server = createRelay();
  server.listen(port, host, () => {
    console.log(`Relay listening on ${host}, port ${server.address().port}`);
  });
}
