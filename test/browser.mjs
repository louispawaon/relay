import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import jsQR from 'jsqr';
import { chromium, devices } from 'playwright';
import { buildExtension } from '../scripts/build.js';
import { createRelay } from '../server/relay.js';
import { MAX_DIMENSION, createKey, encrypt, readPairing, requestOptions, sessionPath, signingUrl } from '../shared/protocol.js';

const chromiumPath = process.env.RELAY_TEST_CHROMIUM;

async function desktopProfile(t, origin = 'http://127.0.0.1:8787') {
  const temp = await mkdtemp(join(tmpdir(), 'relay-browser-'));
  const extension = join(temp, 'extension');
  await buildExtension(origin, pathToFileURL(`${extension}/`));
  let context;
  t.after(async () => {
    await context?.close();
    await rm(temp, { recursive: true, force: true });
  });
  return async (path = '/panel.html') => {
    await context?.close();
    context = await chromium.launchPersistentContext(join(temp, 'profile'), {
      channel: 'chromium',
      executablePath: chromiumPath,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(new URL(path, worker.url()).href);
    return { context, page };
  };
}

async function fixturePng(page, color) {
  return page.evaluate(async (ink) => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    const context = canvas.getContext('2d');
    context.fillStyle = ink;
    context.fillRect(5, 5, 30, 10);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, color);
}

async function presentFixture(page, color) {
  const png = await fixturePng(page, color);
  await page.evaluate(async (bytes) => {
    const panel = await import('/panel.js');
    panel.showPreview({ blob: new Blob([new Uint8Array(bytes)], { type: 'image/png' }), width: 40, height: 20 });
  }, png);
  return Buffer.from(png);
}

const tiles = (page) => page.locator('#gallery .tile');

async function downloadSaved(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-one').click(),
  ]);
  return readFile(await download.path());
}

async function savePreview(page) {
  await page.locator('#save').click();
  await page.locator('#saved-view').waitFor();
}

async function openTile(page, index) {
  await tiles(page).nth(index).click();
  await page.locator('#saved-view').waitFor();
}

async function backToGallery(page) {
  await page.locator('#back-to-gallery').click();
  await page.locator('#gallery-view').waitFor();
}

async function pasteIntoEditor(editor, page, ink) {
  await page.bringToFront();
  await page.getByText('Signature copied.').waitFor();
  await editor.bringToFront();
  await editor.setContent('<div contenteditable style="background:#ffc;min-height:2rem" aria-label="Test editor"></div>');
  await editor.locator('[contenteditable]').focus();
  await editor.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
  await assertTransparentInk(editor, '[contenteditable] img', ink);
}

test('gallery keeps both approved captures in newest-first order', { timeout: 45000 }, async (t) => {
  const open = await desktopProfile(t);
  const { page } = await open();
  await page.locator('#empty').waitFor();
  const first = await presentFixture(page, '#16443e');
  await savePreview(page);
  assert.deepEqual(await downloadSaved(page), first);
  await backToGallery(page);
  assert.equal(await tiles(page).count(), 1);
  assert.equal(await page.locator('#saved-meta').textContent(), 'Saved');

  const second = await presentFixture(page, '#874712');
  await savePreview(page);
  assert.deepEqual(await downloadSaved(page), second);
  await backToGallery(page);
  assert.equal(await tiles(page).count(), 2);
  assert.equal(await page.locator('#saved-meta').textContent(), '2 saved');
  assert.equal(await tiles(page).first().getAttribute('aria-pressed'), 'true');

  await openTile(page, 0);
  assert.deepEqual(await downloadSaved(page), second);
  await backToGallery(page);
  await openTile(page, 1);
  assert.deepEqual(await downloadSaved(page), first);
  await backToGallery(page);
  await page.locator('#delete-selected').click();
  assert.match(await page.locator('#delete-detail').textContent(), /^Remove Signature · /);
  await page.getByRole('button', { name: 'Delete signature' }).click();
  await page.locator('#gallery-view').waitFor();
  await page.waitForFunction(() => document.querySelector('#gallery-status').textContent === 'Signature deleted.');
  assert.equal(await tiles(page).count(), 1);
});

test('gallery migrates an existing profile and copies, downloads, and deletes individual entries offline', { timeout: 45000 }, async (t) => {
  const open = await desktopProfile(t);
  const legacy = await open('/manifest.json');
  const original = await fixturePng(legacy.page, '#16443e');
  await legacy.page.evaluate(async (bytes) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('relay', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('signatures');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('signatures', 'readwrite');
      const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
      transaction.objectStore('signatures').put({ blob, width: 40, height: 20, version: 1 }, 'saved');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }, original);

  let { page } = await open();
  await page.locator('#gallery-view').waitFor();
  await page.getByText('Saved signature', { exact: true }).waitFor();
  assert.equal(await tiles(page).count(), 1);
  assert.equal(await page.locator('#saved-meta').textContent(), 'Saved');
  await openTile(page, 0);
  assert.deepEqual(await downloadSaved(page), Buffer.from(original));

  const second = await presentFixture(page, '#874712');
  await savePreview(page);
  assert.deepEqual(await downloadSaved(page), second);
  await backToGallery(page);
  assert.equal(await tiles(page).count(), 2);

  const reopened = await open();
  page = reopened.page;
  await page.locator('#gallery-view').waitFor();
  await tiles(page).nth(1).waitFor();
  assert.equal(await tiles(page).count(), 2);
  const secondPanel = await reopened.context.newPage();
  await secondPanel.goto(page.url());
  await tiles(secondPanel).nth(1).waitFor();
  await reopened.context.setOffline(true);

  const editor = await reopened.context.newPage();
  editor.setDefaultTimeout(5000);
  await page.locator('#copy-selected').click();
  await pasteIntoEditor(editor, page, [135, 71, 18, 255]);

  await openTile(page, 1);
  await page.locator('#copy-one').click();
  await pasteIntoEditor(editor, page, [22, 68, 62, 255]);
  await backToGallery(page);
  await editor.close();

  await openTile(page, 0);
  assert.deepEqual(await downloadSaved(page), second);
  await backToGallery(page);
  await openTile(page, 1);
  assert.deepEqual(await downloadSaved(page), Buffer.from(original));
  await backToGallery(page);

  const clipboard = await page.evaluateHandle(() => navigator.clipboard.write);
  await page.evaluate(() => { navigator.clipboard.write = () => Promise.reject(new Error('Test failure')); });
  await page.locator('#copy-selected').click();
  await page.getByText('Couldn’t copy. Try again or download the PNG.').waitFor();
  await page.evaluate((write) => { navigator.clipboard.write = write; }, clipboard);
  await clipboard.dispose();
  await page.locator('#copy-selected').click();
  await page.getByText('Signature copied.').waitFor();

  await presentFixture(page, '#483398');
  const add = await page.evaluateHandle(() => IDBObjectStore.prototype.add);
  await page.evaluate(() => {
    const originalAdd = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (value) {
      const request = originalAdd.call(this, value);
      this.transaction.abort();
      return request;
    };
  });
  await page.locator('#save').click();
  await page.getByText('Couldn’t save the signature. Try again.').waitFor();
  assert.equal(await page.locator('#preview-image').isVisible(), true);
  assert.equal(await page.locator('#save').isEnabled(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'save');
  assert.equal(await tiles(page).count(), 2);
  await page.evaluate((originalAdd) => { IDBObjectStore.prototype.add = originalAdd; }, add);
  await add.dispose();
  await page.locator('#discard').click();
  await page.locator('#gallery-view').waitFor();
  assert.equal(await tiles(page).count(), 2);

  await openTile(page, 0);
  await page.locator('#delete-one').click();
  await page.getByRole('button', { name: 'Keep signature' }).click();
  assert.equal(await page.locator('#saved-view').isVisible(), true);
  await page.locator('#delete-one').click();
  assert.match(await page.locator('#delete-detail').textContent(), /^Remove Signature · /);
  await page.getByRole('button', { name: 'Delete signature' }).click();
  await page.locator('#gallery-view').waitFor();
  await page.waitForFunction(() => document.querySelector('#gallery-status').textContent === 'Signature deleted.');
  assert.equal(await tiles(page).count(), 1);
  await secondPanel.waitForFunction(() => document.querySelectorAll('#gallery .tile').length === 1);
  await openTile(page, 0);
  assert.deepEqual(await downloadSaved(page), Buffer.from(original));
  await backToGallery(page);

  await openTile(page, 0);
  await page.locator('#delete-one').click();
  await page.getByRole('button', { name: 'Delete signature' }).click();
  await page.locator('#empty').waitFor();
  await secondPanel.locator('#empty').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'capture');
  ({ page } = await open());
  await page.locator('#empty').waitFor();
  assert.equal(await tiles(page).count(), 0);
});

test('storage failure is visible and retryable', { timeout: 45000 }, async (t) => {
  const open = await desktopProfile(t);
  const { context, page } = await open('/manifest.json');
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.getAll;
    window.__restoreStorage = () => { IDBObjectStore.prototype.getAll = original; };
    IDBObjectStore.prototype.getAll = function () { throw new Error('Test storage failure'); };
  });
  const worker = context.serviceWorkers()[0];
  await page.goto(new URL('/panel.html', worker.url()).href);
  await page.locator('#empty-status').getByText('Couldn’t open local signature storage.').waitFor();
  assert.equal(await page.locator('#empty').isVisible(), true);
  assert.equal(await page.locator('#retry-storage').isVisible(), true);
  await page.evaluate(() => window.__restoreStorage());
  await page.locator('#retry-storage').click();
  await page.waitForFunction(() => document.querySelector('#empty-status').textContent === '');
  assert.equal(await page.locator('#retry-storage').isVisible(), false);
});

async function readQr(page) {
  await page.locator('#qr').waitFor();
  const image = await page.locator('#qr').evaluate((canvas) => ({
    width: canvas.width,
    height: canvas.height,
    bytes: [...canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data],
  }));
  const decoded = jsQR(Uint8ClampedArray.from(image.bytes), image.width, image.height);
  assert.ok(decoded, 'Relay displays a readable QR');
  return new URL(decoded.data);
}

async function phonePage(t) {
  const browser = await chromium.launch({ executablePath: chromiumPath });
  t.after(() => browser.close());
  const page = await browser.newPage(devices['Pixel 7']);
  page.setDefaultTimeout(10000);
  return page;
}

async function touch(page, x = 0.5) {
  const canvas = await page.locator('#signature').boundingBox();
  await page.touchscreen.tap(canvas.x + canvas.width * x, canvas.y + canvas.height / 2);
}

async function assertTransparentInk(page, selector, color) {
  const pixels = await page.locator(selector).evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0);
    return {
      width: canvas.width, height: canvas.height,
      corner: context.getImageData(0, 0, 1, 1).data[3],
      center: Array.from(context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data),
    };
  });
  assert.ok(pixels.width <= MAX_DIMENSION && pixels.height <= MAX_DIMENSION);
  assert.equal(pixels.corner, 0);
  assert.equal(pixels.center[3], 255);
  if (color) assert.deepEqual(pixels.center, color);
}

async function sendFromQr(t, origin) {
  const open = await desktopProfile(t, origin);
  const { page, context } = await open();
  const worker = context.serviceWorkers()[0];
  assert.equal((await worker.evaluate(() => chrome.sidePanel.getPanelBehavior())).openPanelOnActionClick, true);
  const createResult = [];
  const createUrl = `${origin}/api/sessions`;
  page.on('response', (response) => {
    if (response.url() === createUrl) createResult.push(`HTTP ${response.status()}`);
  });
  page.on('requestfailed', (request) => {
    if (request.url() === createUrl) createResult.push(request.failure().errorText);
  });
  await page.locator('#empty').waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.fonts.check('16px "Allo Variable"')), true);
  await page.getByRole('button', { name: 'Add signature' }).click();
  await page.locator('#pairing').waitFor();
  assert.match(await page.locator('#countdown-value').textContent(), /^0[0-5]:\d\d$/);
  assert.equal(await page.locator('.seg[aria-current="step"]').textContent(), 'Scan');
  let url;
  try {
    url = await readQr(page);
  } catch (error) {
    const status = await page.locator('#status').textContent();
    throw new Error(`Pairing could not start. ${status} ${createResult.join(', ')}`, { cause: error });
  }
  assert.equal(url.origin, origin);

  const phone = await phonePage(t);
  const uploads = [];
  await phone.route('**/api/sessions/*', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    uploads.push(route.request().postDataBuffer());
    if (uploads.length === 1) {
      assert.equal((await route.fetch()).status(), 204);
      return route.abort('failed');
    }
    return route.continue();
  });
  await phone.goto(url.href);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  assert.equal(new URL(phone.url()).hash, '');
  assert.equal(await phone.locator('#send').isDisabled(), true);
  await touch(phone);
  await phone.locator('#undo').click();
  assert.equal(await phone.locator('#send').isDisabled(), true);
  await touch(phone);
  await phone.locator('#clear').click();
  assert.equal(await phone.locator('#send').isDisabled(), true);
  await touch(phone);
  await phone.locator('#send').click();
  await phone.getByRole('button', { name: 'Try again' }).waitFor();
  await page.locator('#preview-image').waitFor();
  await assertTransparentInk(page, '#preview-image');
  await phone.getByRole('button', { name: 'Try again' }).click();
  await phone.getByText('Go back to your computer to review and save.').waitFor();
  // A live deployment may still serve the older phone page without the A3 stepper.
  if (await phone.locator('#steps').count()) {
    assert.equal(await phone.locator('#steps').getAttribute('data-active'), '3');
  }
  assert.equal(uploads.length, 2);
  assert.deepEqual(uploads[1], uploads[0]);
  assert.notDeepEqual(uploads[0].subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await phone.unroute('**/api/sessions/*');
  assert.equal(await tiles(page).count(), 0);
  await page.locator('#save').click();
  await page.locator('#saved-view').waitFor();
  return { page, phone };
}

test('QR pairing integrates the desktop extension, phone capture, retry, expiry, and cancellation', { timeout: 45000 }, async (t) => {
  let now = Date.now();
  const server = createRelay({ now: () => now });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { page, phone } = await sendFromQr(t, origin);

  const first = await downloadSaved(page);
  await backToGallery(page);
  assert.equal(await tiles(page).count(), 1);
  await page.locator('#new-signature').click();
  const next = await readQr(page);
  await phone.goto(next.href);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  await touch(phone, 0.25);
  await touch(phone, 0.75);
  await phone.locator('#send').click();
  await page.locator('#preview-image').waitFor();
  assert.equal(await tiles(page).count(), 1);
  await page.locator('#save').click();
  await page.locator('#saved-view').waitFor();
  const second = await downloadSaved(page);
  assert.notDeepEqual(second, first);
  await backToGallery(page);
  assert.equal(await tiles(page).count(), 2);
  await openTile(page, 0);
  assert.deepEqual(await downloadSaved(page), second);
  await backToGallery(page);
  await openTile(page, 1);
  assert.deepEqual(await downloadSaved(page), first);
  await backToGallery(page);

  await openTile(page, 0);
  await page.locator('#replace').click();
  const replacementQr = await readQr(page);
  await phone.goto(replacementQr.href);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  await touch(phone);
  await phone.locator('#send').click();
  await page.locator('#preview-image').waitFor();
  await page.locator('#save').click();
  await page.locator('#saved-view').waitFor();
  assert.equal(await page.locator('#saved-status').textContent(), 'Signature replaced.');
  const replaced = await downloadSaved(page);
  assert.notDeepEqual(replaced, second);
  await backToGallery(page);
  assert.equal(await tiles(page).count(), 2);
  await openTile(page, 0);
  assert.deepEqual(await downloadSaved(page), replaced);
  await backToGallery(page);
  await openTile(page, 1);
  assert.deepEqual(await downloadSaved(page), first);
  await backToGallery(page);

  await page.locator('#new-signature').click();
  const expired = await readQr(page);
  assert.equal(await tiles(page).count(), 2);
  now += 300_000;
  const expiredResponse = await phone.goto(expired.href);
  assert.equal(expiredResponse.status(), 410);
  await phone.getByText('This QR code has expired').waitFor();
  await phone.waitForFunction(() => !location.hash);
  await page.locator('#renew').waitFor();
  assert.equal(await page.locator('#countdown-value').textContent(), '00:00');
  await page.locator('#renew').click();
  const replacement = await readQr(page);
  assert.notEqual(replacement.pathname, expired.pathname);
  const [cancelResponse] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'DELETE'),
    page.locator('#cancel').click(),
  ]);
  assert.equal(cancelResponse.status(), 204);
  await page.waitForFunction(() => document.querySelector('#pairing').hidden);
  assert.equal(await page.locator('#countdown').isVisible(), false);
  await page.locator('#gallery-view').waitFor();
  const cancelled = await phone.goto(replacement.href);
  assert.equal(cancelled.status(), 410);
  assert.deepEqual(await downloadSavedAfterOpen(page, 0), replaced);
  await backToGallery(page);
  assert.deepEqual(await downloadSavedAfterOpen(page, 1), first);
  await backToGallery(page);

  await page.locator('#new-signature').click();
  const invalid = await readQr(page);
  const { id, uploadToken, key } = await readPairing(invalid);
  const options = requestOptions(uploadToken);
  const rejected = await fetch(`${origin}${sessionPath(id)}`, {
    ...options, method: 'PUT', headers: { ...options.headers, 'Content-Type': 'application/octet-stream' },
    body: await encrypt(key, id, new Blob(['This is not a PNG.'])),
  });
  assert.equal(rejected.status, 204);
  await page.getByText('The image couldn’t be verified. Capture a new signature.').waitFor();
  assert.equal(await page.locator('#preview-image').isVisible(), false);

  await page.locator('#renew').click();
  const closed = await readQr(page);
  await page.close();
  await phone.waitForFunction(async (path) => (await fetch(path)).status === 410, closed.pathname);
});

async function downloadSavedAfterOpen(page, index) {
  await openTile(page, index);
  const bytes = await downloadSaved(page);
  return bytes;
}

test('retake reuses the session and resets the phone canvas', { timeout: 45000 }, async (t) => {
  const server = createRelay();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const open = await desktopProfile(t, origin);
  const { page } = await open();
  await page.locator('#empty').waitFor();
  await page.getByRole('button', { name: 'Add signature' }).click();
  const qr = await readQr(page);
  const phone = await phonePage(t);
  await phone.goto(qr.href);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  await touch(phone);
  await phone.locator('#send').click();
  await page.locator('#preview-image').waitFor();
  assert.equal(await phone.locator('#steps').getAttribute('data-active'), '3');
  await page.locator('#retake').click();
  const reused = await readQr(page);
  assert.equal(reused.pathname, qr.pathname);
  assert.equal(await page.locator('#countdown').isVisible(), true);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  await phone.getByText('Retake requested. Draw again.').waitFor();
  assert.equal(await phone.locator('#steps').getAttribute('data-active'), '2');
  assert.equal(await phone.locator('#send').isDisabled(), true);
  await touch(phone, 0.25);
  await touch(phone, 0.75);
  await phone.locator('#send').click();
  await page.locator('#preview-image').waitFor();
  await page.locator('#save').click();
  await page.locator('#saved-view').waitFor();
});

test('phone cancel stops the capture locally', { timeout: 45000 }, async (t) => {
  const server = createRelay();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const session = await (await fetch(`${origin}/api/sessions`, { method: 'POST' })).json();
  const url = await signingUrl(origin, session, await createKey());
  const phone = await phonePage(t);
  await phone.goto(url);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  assert.equal(await phone.locator('#cancel').isEnabled(), true);
  await phone.locator('#cancel').click();
  await phone.getByText('You can close this page.').waitFor();
  assert.equal(await phone.locator('#send').textContent(), 'Signature not sent');
  assert.equal(await phone.locator('#send').isDisabled(), true);
  assert.equal(await phone.locator('#cancel').isDisabled(), true);
  assert.equal(await phone.locator('#signature').getAttribute('aria-disabled'), 'true');
});

test('QR capture against the temporary HTTPS deployment', {
  timeout: 45000, skip: !process.env.RELAY_TEST_ORIGIN,
}, async (t) => {
  const origin = new URL(process.env.RELAY_TEST_ORIGIN);
  assert.equal(origin.protocol, 'https:');
  await sendFromQr(t, origin.origin);
});
