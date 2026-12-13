import qrcode from './qrcode.mjs';
import { RELAY_ORIGIN } from './config.js';
import { createKey, decrypt, pngDimensions, requestOptions, sessionPath, signingUrl } from './shared/protocol.js';
import { deleteSignature, readSignature, writeSignature } from './storage.js';

const element = (id) => document.getElementById(id);
const message = (text) => { element('status').textContent = text; };
const pause = () => new Promise((resolve) => setTimeout(resolve, 1000));
const storageUpdates = new BroadcastChannel('signature-storage');

let saved;
let preview;
let capture;
let previewUrl;
let savedUrl;
let busy = false;

function render() {
  element('empty').hidden = Boolean(saved || preview || capture);
  element('pairing').hidden = !capture || Boolean(preview);
  element('review').hidden = !preview;
  element('saved').hidden = !saved;
  element('manage').hidden = Boolean(preview || capture);
  for (const id of ['save', 'retake', 'discard', 'remove', 'keep']) element(id).disabled = busy;
}

function setSaved(signature) {
  if (savedUrl) URL.revokeObjectURL(savedUrl);
  saved = signature;
  savedUrl = saved ? URL.createObjectURL(saved.blob) : undefined;
  if (savedUrl) element('saved-image').src = savedUrl;
  else element('saved-image').removeAttribute('src');
  element('copy-status').textContent = '';
}

export function showPreview(signature) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  preview = signature;
  previewUrl = preview ? URL.createObjectURL(preview.blob) : undefined;
  if (previewUrl) element('preview-image').src = previewUrl;
  else element('preview-image').removeAttribute('src');
  render();
}

function drawQr(text) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const canvas = element('qr');
  const count = code.getModuleCount();
  const scale = 6;
  canvas.width = canvas.height = (count + 8) * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#15242b';
  for (let row = 0; row < count; row++) {
    for (let column = 0; column < count; column++) {
      if (code.isDark(row, column)) ctx.fillRect((column + 4) * scale, (row + 4) * scale, scale, scale);
    }
  }
}

function sessionRequest(session, method, operation, keepalive = false) {
  return fetch(`${RELAY_ORIGIN}${sessionPath(session.id, operation)}`, {
    ...requestOptions(session.receiveToken), method, keepalive, signal: AbortSignal.timeout(8000),
  });
}

function cancelRelay(attempt) {
  if (attempt?.session) void sessionRequest(attempt.session, 'DELETE', '', true).catch(() => {});
}

function discardCapture() {
  if (capture) capture.cancelled = true;
  cancelRelay(capture);
  capture = undefined;
  showPreview(undefined);
  message('');
}

function offerNewCode(attempt, text) {
  if (capture !== attempt) return;
  attempt.key = undefined;
  element('qr-frame').hidden = true;
  element('renew').hidden = false;
  message(text);
  element('renew').focus();
}

async function acknowledge(attempt) {
  while (!attempt.cancelled && performance.now() < attempt.ends) {
    try {
      const response = await sessionRequest(attempt.session, 'POST', 'ack', true);
      if (response.status === 204 || response.status === 410) return;
    } catch {
      // Expiry also clears the relay payload if the acknowledgment cannot get through.
    }
    await pause();
  }
}

async function receive(attempt) {
  while (capture === attempt && performance.now() < attempt.ends) {
    let sealed;
    try {
      const response = await sessionRequest(attempt.session, 'GET');
      if (response.status === 410) break;
      if (response.status === 200) sealed = new Uint8Array(await response.arrayBuffer());
      else if (response.status === 204 && capture === attempt) message('Waiting for your phone…');
      else if (capture === attempt) message('Trying to reconnect to Relay…');
    } catch {
      if (capture === attempt) message('Trying to reconnect to Relay…');
    }

    if (sealed && capture === attempt) {
      try {
        const blob = await decrypt(attempt.key, attempt.session.id, sealed);
        const dimensions = await pngDimensions(blob);
        const bitmap = await createImageBitmap(blob);
        bitmap.close();
        if (capture !== attempt) return;
        attempt.key = undefined;
        element('qr-frame').hidden = true;
        message('');
        showPreview({ blob, ...dimensions });
        element('save').focus();
        void acknowledge(attempt);
      } catch {
        cancelRelay(attempt);
        offerNewCode(attempt, 'The image couldn’t be verified. Capture a new signature.');
      }
      return;
    }
    await pause();
  }
  offerNewCode(attempt, 'This code has expired. Get a new code to try again.');
}

async function startCapture() {
  element('confirm-delete').hidden = true;
  discardCapture();
  const attempt = {};
  capture = attempt;
  element('qr-frame').hidden = true;
  element('renew').hidden = true;
  render();
  element('cancel').focus();
  message('Creating a pairing code…');

  try {
    attempt.key = await createKey();
    if (capture !== attempt) return;
    const response = await fetch(`${RELAY_ORIGIN}/api/sessions`, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Could not open session');
    attempt.session = await response.json();
    if (capture !== attempt) {
      cancelRelay(attempt);
      return;
    }
    const url = await signingUrl(RELAY_ORIGIN, attempt.session, attempt.key);
    if (capture !== attempt) return;
    drawQr(url);
    attempt.ends = performance.now() + 300_000;
    element('qr-frame').hidden = false;
    message('Waiting for your phone…');
    void receive(attempt);
  } catch {
    cancelRelay(attempt);
    offerNewCode(attempt, 'Couldn’t connect to Relay. Try getting a new code.');
  }
}

for (const id of ['capture', 'replace', 'retake', 'renew']) element(id).addEventListener('click', startCapture);
for (const id of ['cancel', 'discard']) element(id).addEventListener('click', () => {
  discardCapture();
  element(saved ? 'replace' : 'capture').focus();
});
addEventListener('pagehide', () => {
  if (capture) capture.cancelled = true;
  cancelRelay(capture);
});

element('save').addEventListener('click', async () => {
  if (!preview || busy) return;
  busy = true;
  render();
  try {
    await writeSignature(preview);
    setSaved(preview);
    storageUpdates.postMessage('changed');
    capture = undefined;
    showPreview(undefined);
    message('Signature saved.');
    element('copy').focus();
  } catch {
    message('Couldn’t save the signature. Try again.');
  } finally {
    busy = false;
    render();
  }
});

element('copy').addEventListener('click', async () => {
  const status = element('copy-status');
  status.textContent = '';
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': saved.blob })]);
    status.textContent = 'Signature copied.';
  } catch {
    status.textContent = 'Couldn’t copy. Try again or download the PNG.';
  }
});

element('download').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = savedUrl;
  link.download = 'signature.png';
  link.click();
});

element('delete').addEventListener('click', () => {
  element('confirm-delete').hidden = false;
  element('keep').focus();
});
element('keep').addEventListener('click', () => {
  element('confirm-delete').hidden = true;
  element('delete').focus();
});
element('remove').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  render();
  try {
    await deleteSignature();
    setSaved(undefined);
    storageUpdates.postMessage('changed');
    element('confirm-delete').hidden = true;
    message('Signature deleted.');
  } catch {
    message('Couldn’t delete the signature. Try again.');
  } finally {
    busy = false;
    render();
    element(saved ? 'keep' : 'capture').focus();
  }
});

async function loadSaved() {
  try {
    setSaved(await readSignature());
    element('confirm-delete').hidden = true;
  } catch {
    message('Couldn’t open local signature storage.');
  } finally {
    element('capture').disabled = false;
    render();
  }
}

storageUpdates.addEventListener('message', loadSaved);
await loadSaved();
