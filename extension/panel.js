import qrcode from './qrcode.mjs';
import { RELAY_ORIGIN } from './config.js';
import { createKey, decrypt, pngDimensions, requestOptions, sessionPath, signingUrl } from './shared/protocol.js';
import { addSignature, deleteSignature, readSignatures } from './storage.js';

const element = (id) => document.getElementById(id);
const message = (text) => { element('status').textContent = text; };
const pause = () => new Promise((resolve) => setTimeout(resolve, 1000));
const storageUpdates = new BroadcastChannel('signature-storage');
const savedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
const deleteDialog = element('confirm-delete');
const gallery = new Map();

let preview;
let capture;
let previewUrl;
let busy = false;
let deleteId;
let galleryRead = 0;

function render() {
  const pairing = Boolean(capture) && !preview;
  element('library').hidden = pairing;
  element('pairing').hidden = !pairing;
  element('pairing-footer').hidden = !pairing;
  element('countdown').hidden = !pairing;
  element('review').hidden = !preview;
  element('empty').hidden = gallery.size > 0 || Boolean(preview || capture);
  element('capture').hidden = Boolean(preview || capture);
  element('gallery').hidden = gallery.size === 0;
  for (const id of ['save', 'retake', 'discard', 'remove', 'keep']) element(id).disabled = busy;
  if (pairing) updateCountdown();
}

function updateCountdown() {
  if (!capture) return;
  const remaining = Math.max(0, (capture.ends ?? performance.now() + 300_000) - performance.now());
  const seconds = Math.ceil(remaining / 1000);
  element('countdown-value').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function focusGallery() {
  const copy = element('gallery').querySelector('.copy');
  (copy ?? element(preview ? 'save' : capture ? 'cancel' : 'capture')).focus();
}

function addGalleryEntry(signature) {
  const row = element('gallery-entry').content.firstElementChild.cloneNode(true);
  const url = URL.createObjectURL(signature.blob);
  row.querySelector('img').src = url;
  const caption = row.querySelector('.saved-date');
  caption.id = `signature-date-${signature.id}`;
  caption.textContent = signature.savedAt === undefined ? 'Saved signature' : savedDate.format(signature.savedAt);
  for (const button of row.querySelectorAll('button')) button.setAttribute('aria-describedby', caption.id);

  row.querySelector('.copy').addEventListener('click', async () => {
    const status = row.querySelector('.copy-status');
    status.textContent = '';
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': signature.blob })]);
      status.textContent = 'Signature copied.';
    } catch {
      status.textContent = 'Couldn’t copy. Try again or download the PNG.';
    }
  });
  row.querySelector('.download').addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = url;
    link.download = 'signature.png';
    link.click();
  });
  row.querySelector('.delete').addEventListener('click', () => {
    if (busy) return;
    deleteId = signature.id;
    element('delete-status').textContent = '';
    deleteDialog.showModal();
  });

  gallery.set(signature.id, { row, url });
  element('gallery').prepend(row);
}

async function loadGallery() {
  const read = ++galleryRead;
  try {
    const signatures = await readSignatures();
    if (read !== galleryRead) return false;
    const savedIds = new Set(signatures.map(({ id }) => id));
    let restoreFocus = false;
    for (const [id, { row, url }] of gallery) {
      if (savedIds.has(id)) continue;
      restoreFocus ||= row.contains(document.activeElement);
      URL.revokeObjectURL(url);
      row.remove();
      gallery.delete(id);
    }
    for (const signature of signatures) {
      if (!gallery.has(signature.id)) addGalleryEntry(signature);
    }
    if (deleteDialog.open && !savedIds.has(deleteId)) {
      deleteDialog.close();
      restoreFocus = true;
    }
    render();
    if (restoreFocus) focusGallery();
    return true;
  } catch {
    if (read === galleryRead) element('gallery-status').textContent = 'Couldn’t open local signature storage.';
    return false;
  }
}

export function showPreview(signature) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  preview = signature;
  previewUrl = preview ? URL.createObjectURL(preview.blob) : undefined;
  if (previewUrl) element('preview-image').src = previewUrl;
  else element('preview-image').removeAttribute('src');
  element('review-status').textContent = '';
  element('gallery-status').textContent = '';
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
  ctx.fillStyle = '#FFFCF5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#141817';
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
  element('review-status').textContent = '';
  message('');
}

function offerNewCode(attempt, text) {
  if (capture !== attempt) return;
  attempt.key = undefined;
  attempt.ends = performance.now();
  element('qr-frame').hidden = true;
  element('renew').hidden = false;
  element('spinner').hidden = true;
  message(text);
  updateCountdown();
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
        element('spinner').hidden = true;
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
  discardCapture();
  const attempt = {};
  capture = attempt;
  element('qr-frame').hidden = true;
  element('renew').hidden = true;
  element('spinner').hidden = false;
  element('review-status').textContent = '';
  message('Creating a pairing code…');
  render();
  element('cancel').focus();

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
    updateCountdown();
    element('qr-frame').hidden = false;
    message('Waiting for your phone…');
    void receive(attempt);
  } catch {
    cancelRelay(attempt);
    offerNewCode(attempt, 'Couldn’t connect to Relay. Try getting a new code.');
  }
}

for (const id of ['capture', 'retake', 'renew']) element(id).addEventListener('click', startCapture);
for (const id of ['cancel', 'discard']) element(id).addEventListener('click', () => {
  discardCapture();
  element('capture').focus();
});
addEventListener('pagehide', () => {
  if (capture) capture.cancelled = true;
  cancelRelay(capture);
});

element('save').addEventListener('click', async () => {
  if (!preview || busy) return;
  busy = true;
  element('review-status').textContent = '';
  render();
  try {
    const id = await addSignature(preview);
    capture = undefined;
    showPreview(undefined);
    message('');
    storageUpdates.postMessage('changed');
    if (await loadGallery()) element('gallery-status').textContent = 'Signature saved.';
    gallery.get(id)?.row.querySelector('.copy').focus();
  } catch {
    element('review-status').textContent = 'Couldn’t save the signature. Try again.';
  } finally {
    busy = false;
    render();
    if (preview && document.activeElement === document.body) element('save').focus();
  }
});

element('remove').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  render();
  try {
    await deleteSignature(deleteId);
    storageUpdates.postMessage('changed');
    if (await loadGallery()) element('gallery-status').textContent = 'Signature deleted.';
    if (deleteDialog.open) deleteDialog.close();
  } catch {
    element(deleteDialog.open ? 'delete-status' : 'gallery-status').textContent = 'Couldn’t delete the signature. Try again.';
  } finally {
    busy = false;
    render();
    if (deleteDialog.open) element('keep').focus();
    else if (document.activeElement === document.body) focusGallery();
  }
});

storageUpdates.addEventListener('message', loadGallery);
setInterval(updateCountdown, 1000);
await loadGallery();
element('capture').disabled = false;
