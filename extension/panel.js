import qrcode from './qrcode.mjs';
import { RELAY_ORIGIN } from './config.js';
import { createKey, decrypt, pngDimensions, requestOptions, sessionPath, signingUrl } from './shared/protocol.js';
import { addSignature, deleteSignature, readSignatures } from './storage.js';

const element = (id) => document.getElementById(id);
const message = (text) => { element('status').textContent = text; };
const pause = () => new Promise((resolve) => setTimeout(resolve, 1000));
const storageUpdates = new BroadcastChannel('signature-storage');
const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const deleteDialog = element('confirm-delete');
const gallery = new Map();

let preview;
let capture;
let previewUrl;
let busy = false;
let deleteId;
let galleryRead = 0;
let selectedId;
let detail = false;
let replaceId;

const caption = (signature) => signature.savedAt === undefined ? 'Saved signature' : dateOnly.format(signature.savedAt);
const label = (signature) => signature.savedAt === undefined ? 'Saved signature' : `Signature · ${caption(signature)}`;

function viewStatus(text) {
  element('saved-status').textContent = text;
  element('gallery-status').textContent = text;
  element('empty-status').textContent = '';
}

function render() {
  const pairing = Boolean(capture) && !preview;
  const hasSignatures = gallery.size > 0;
  const saved = !pairing && !preview && hasSignatures && detail;
  const many = !pairing && !preview && hasSignatures && !detail;
  const empty = !pairing && !preview && !hasSignatures;

  element('pairing').hidden = !pairing;
  element('pairing-footer').hidden = !pairing;
  element('countdown').hidden = !pairing;
  element('saved-meta').hidden = pairing || (!preview && !hasSignatures);
  if (preview) element('saved-meta').textContent = 'Preview';
  else if (saved) element('saved-meta').textContent = 'Saved';
  else if (many) element('saved-meta').textContent = gallery.size === 1 ? 'Saved' : `${gallery.size} saved`;

  element('empty').hidden = !empty;
  element('review').hidden = !preview;
  element('saved-view').hidden = !saved;
  element('gallery-view').hidden = !many;

  for (const [id, { tile }] of gallery) {
    tile.setAttribute('aria-pressed', String(id === selectedId));
    tile.disabled = busy;
  }

  if (saved) {
    const entry = gallery.get(selectedId);
    if (entry) {
      element('saved-image').src = entry.url;
      element('saved-date').textContent = label(entry.signature);
    }
  }

  for (const id of ['save', 'retake', 'discard', 'remove', 'keep', 'copy-one', 'download-one', 'replace',
    'delete-one', 'copy-selected', 'new-signature', 'delete-selected', 'back-to-gallery']) {
    element(id).disabled = busy;
  }
  if (pairing) updateCountdown();
}

function updateCountdown() {
  if (!capture) return;
  const remaining = Math.max(0, (capture.ends ?? performance.now() + 300_000) - performance.now());
  const seconds = Math.ceil(remaining / 1000);
  element('countdown-value').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function focusCurrent() {
  if (capture && !preview) element('cancel').focus();
  else if (preview) element('save').focus();
  else if (detail) element('copy-one').focus();
  else if (gallery.size) (gallery.get(selectedId)?.tile ?? element('copy-selected')).focus();
  else element('capture').focus();
}

function addTile(signature) {
  const tile = element('gallery-tile').content.firstElementChild.cloneNode(true);
  const url = URL.createObjectURL(signature.blob);
  tile.querySelector('img').src = url;
  tile.querySelector('.tile-date').textContent = caption(signature);
  tile.addEventListener('click', () => {
    if (busy) return;
    selectedId = signature.id;
    detail = true;
    viewStatus('');
    render();
    element('copy-one').focus();
  });
  gallery.set(signature.id, { signature, url, tile });
  element('gallery').prepend(tile);
}

async function loadGallery() {
  const read = ++galleryRead;
  try {
    const signatures = await readSignatures();
    if (read !== galleryRead) return false;
    let hadGalleryFocus = element('gallery').contains(document.activeElement);
    for (const { url, tile } of gallery.values()) {
      URL.revokeObjectURL(url);
      tile.remove();
    }
    gallery.clear();
    for (const signature of signatures) addTile(signature);
    const ids = new Set(signatures.map(({ id }) => id));
    if (!ids.has(selectedId)) {
      selectedId = signatures.at(-1)?.id;
      detail = false;
    }
    if (deleteDialog.open && !ids.has(deleteId)) {
      deleteDialog.close();
      hadGalleryFocus = true;
    }
    element('retry-storage').hidden = true;
    viewStatus('');
    render();
    if (hadGalleryFocus) (gallery.get(selectedId)?.tile ?? element('capture')).focus();
    return true;
  } catch {
    if (read === galleryRead) {
      const text = 'Couldn’t open local signature storage.';
      viewStatus(text);
      element('empty-status').textContent = text;
      element('retry-storage').hidden = false;
      render();
    }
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
  viewStatus('');
  render();
}

async function copySignature(entry, status) {
  status.textContent = '';
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': entry.signature.blob })]);
    status.textContent = 'Signature copied.';
  } catch {
    status.textContent = 'Couldn’t copy. Try again or download the PNG.';
  }
}

function downloadSelected() {
  const entry = gallery.get(selectedId);
  if (!entry || busy) return;
  const link = document.createElement('a');
  link.href = entry.url;
  link.download = 'signature.png';
  link.click();
}

function askDelete() {
  const entry = gallery.get(selectedId);
  if (busy || !entry) return;
  deleteId = selectedId;
  element('delete-detail').textContent = `Remove ${label(entry.signature)} from your gallery.`;
  element('delete-status').textContent = '';
  deleteDialog.showModal();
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
  const generation = attempt.generation ?? 0;
  while (!attempt.cancelled && attempt.generation === generation && performance.now() < attempt.ends) {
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
      else if (response.status === 204 && capture === attempt) {
        message(attempt.retaken ? 'Draw again on your phone…' : 'Waiting for your phone…');
      } else if (capture === attempt) message('Trying to reconnect to Relay…');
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

function beginNewCapture() {
  replaceId = undefined;
  detail = false;
  void startCapture();
}

function beginReplace() {
  if (!selectedId) return;
  replaceId = selectedId;
  detail = false;
  void startCapture();
}

async function retakeCapture() {
  const attempt = capture;
  if (!attempt?.session || attempt.ends <= performance.now()) {
    void startCapture();
    return;
  }
  if (busy) return;
  busy = true;
  attempt.generation = (attempt.generation ?? 0) + 1;
  attempt.retaken = true;
  render();
  let reused = false;
  try {
    const response = await sessionRequest(attempt.session, 'POST', 'retake');
    if (!response.ok) throw new Error('Could not reuse the session');
    if (capture === attempt) {
      showPreview(undefined);
      element('qr-frame').hidden = false;
      element('renew').hidden = true;
      element('spinner').hidden = false;
      message('Draw again on your phone…');
      reused = true;
    }
  } catch {
    if (capture === attempt) {
      showPreview(undefined);
      offerNewCode(attempt, 'Couldn’t reuse this session. Get a new code.');
    }
  } finally {
    busy = false;
    render();
  }
  if (reused && capture === attempt) {
    element('cancel').focus();
    void receive(attempt);
  }
}

element('capture').addEventListener('click', beginNewCapture);
element('new-signature').addEventListener('click', beginNewCapture);
element('replace').addEventListener('click', beginReplace);
element('renew').addEventListener('click', () => void startCapture());
element('retake').addEventListener('click', () => void retakeCapture());
for (const id of ['cancel', 'discard']) element(id).addEventListener('click', () => {
  discardCapture();
  replaceId = undefined;
  detail = false;
  render();
  focusCurrent();
});

element('copy-one').addEventListener('click', () => {
  const entry = gallery.get(selectedId);
  if (entry) void copySignature(entry, element('saved-status'));
});
element('copy-selected').addEventListener('click', () => {
  const entry = gallery.get(selectedId);
  if (entry) void copySignature(entry, element('gallery-status'));
});
element('download-one').addEventListener('click', downloadSelected);
element('delete-one').addEventListener('click', askDelete);
element('delete-selected').addEventListener('click', askDelete);
element('retry-storage').addEventListener('click', () => void loadGallery());
element('back-to-gallery').addEventListener('click', () => {
  detail = false;
  viewStatus('');
  render();
  (gallery.get(selectedId)?.tile ?? element('capture')).focus();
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
    let replaced = false;
    if (replaceId) {
      try {
        await deleteSignature(replaceId);
        replaced = true;
      } catch {
        // The new signature is already saved; keep both rather than losing either.
      }
      replaceId = undefined;
    }
    capture = undefined;
    showPreview(undefined);
    message('');
    storageUpdates.postMessage('changed');
    selectedId = id;
    detail = true;
    if (await loadGallery()) {
      viewStatus(replaced ? 'Signature replaced.' : 'Signature saved.');
      element('copy-one').focus();
    }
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
    if (await loadGallery()) viewStatus('Signature deleted.');
    if (deleteDialog.open) deleteDialog.close();
  } catch {
    if (deleteDialog.open) element('delete-status').textContent = 'Couldn’t delete the signature. Try again.';
    else viewStatus('Couldn’t delete the signature. Try again.');
  } finally {
    busy = false;
    render();
    if (deleteDialog.open) element('keep').focus();
    else focusCurrent();
  }
});

storageUpdates.addEventListener('message', loadGallery);
setInterval(updateCountdown, 1000);
await loadGallery();
element('capture').disabled = false;
