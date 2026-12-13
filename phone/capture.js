import { encrypt, MAX_DIMENSION, MAX_PNG_BYTES, readPairing, requestOptions, sessionPath } from '/shared/protocol.js';
import { createDrawing } from './drawing.js';

const pairingUrl = new URL(location.href);
history.replaceState(null, '', location.pathname);

const undo = document.querySelector('#undo');
const clear = document.querySelector('#clear');
const cancel = document.querySelector('#cancel');
const send = document.querySelector('#send');
const status = document.querySelector('#status');
const steps = document.querySelector('#steps');
const canvas = document.querySelector('#signature');
const drawing = createDrawing(canvas, syncControls);

let state = 'opening';
let pairing;
let payload;

function syncControls() {
  const ready = state === 'ready' && drawing.hasInk;
  undo.disabled = !ready;
  clear.disabled = !ready;
  send.disabled = !ready && state !== 'retry';
  cancel.disabled = ['opening', 'sending', 'sent', 'ended'].includes(state);
}

function setStep(active) {
  steps.dataset.active = String(active);
  for (const [index, step] of [...steps.children].entries()) {
    if (index + 1 === active) step.setAttribute('aria-current', 'step');
    else step.removeAttribute('aria-current');
  }
}

syncControls();

function update(next, label, message) {
  state = next;
  drawing.lock(next !== 'ready');
  send.textContent = label;
  status.textContent = message;
  syncControls();
}

function end(label, message) {
  pairing = null;
  payload = null;
  update('ended', label, message);
}

async function watchRetake() {
  while (state === 'sent' && pairing) {
    try {
      const response = await fetch(sessionPath(pairing.id, 'state'), {
        ...requestOptions(pairing.uploadToken),
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 410) {
        end('Session ended', 'Open Relay on your computer for a new QR code.');
        return;
      }
      if (response.status === 200) {
        const { open } = await response.json();
        if (open) {
          payload = undefined;
          drawing.clear();
          setStep(2);
          update('ready', 'Send to computer', 'Retake requested. Draw again.');
          return;
        }
      }
    } catch {
      // Keep polling while the session is live.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

undo.addEventListener('click', () => drawing.undo());
clear.addEventListener('click', () => drawing.clear());
cancel.addEventListener('click', () => {
  if (state === 'opening' || state === 'sending' || state === 'ended') return;
  end('Signature not sent', 'You can close this page.');
});
send.addEventListener('click', async () => {
  if (state !== 'retry' && (state !== 'ready' || !drawing.hasInk)) return;
  update('sending', 'Sending…', 'Preparing your signature for transfer.');

  if (!payload) {
    try {
      const png = await drawing.toPng(MAX_PNG_BYTES, MAX_DIMENSION);
      payload = await encrypt(pairing.key, pairing.id, png);
    } catch {
      update('ready', 'Send to computer', 'Couldn’t prepare the image. Your drawing is still here. Try again.');
      return;
    }
  }

  try {
    const options = requestOptions(pairing.uploadToken);
    const response = await fetch(sessionPath(pairing.id), {
      ...options,
      method: 'PUT',
      headers: { ...options.headers, 'Content-Type': 'application/octet-stream' },
      body: payload,
      signal: AbortSignal.timeout(10000),
    });
    switch (response.status) {
      case 204:
        setStep(3);
        payload = undefined;
        update('sent', 'Sent to computer', 'Go back to your computer to review and save.');
        void watchRetake();
        return;
      case 403:
        end('Session unavailable', 'Open Relay on your computer for a new QR code.');
        return;
      case 409:
        end('Already sent', 'This QR code has already been used. Review on your computer or get a new QR code.');
        return;
      case 410:
        end('Session ended', 'Open Relay on your computer for a new QR code.');
        return;
    }
  } catch {
    // Keep the sealed request unchanged in case the relay already accepted it.
  }
  update('retry', 'Try again', 'The transfer couldn’t be confirmed. Your drawing is still here.');
});

try {
  pairing = await readPairing(pairingUrl);
  update('ready', 'Send to computer', '');
} catch {
  end('Session unavailable', 'Open Relay on your computer and scan a new QR code.');
} finally {
  pairingUrl.hash = '';
}
