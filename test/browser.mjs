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
import { encrypt, readPairing, requestOptions, sessionPath } from '../shared/protocol.js';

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
  return async () => {
    await context?.close();
    context = await chromium.launchPersistentContext(join(temp, 'profile'), {
      channel: 'chromium',
      executablePath: chromiumPath,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(new URL('/panel.html', worker.url()).href);
    return { context, page };
  };
}

async function presentFixture(page, color) {
  return page.evaluate(async (ink) => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    const context = canvas.getContext('2d');
    context.fillStyle = ink;
    context.fillRect(5, 5, 30, 10);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve));
    const panel = await import('/panel.js');
    panel.showPreview({ blob, width: canvas.width, height: canvas.height });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, color);
}

test('unpacked extension approves, copies, downloads, replaces, and deletes a signature', { timeout: 45000 }, async (t) => {
  const open = await desktopProfile(t);
  let { page } = await open();
  await page.getByRole('button', { name: 'Capture signature' }).waitFor();
  const original = await presentFixture(page, '#16443e');
  assert.equal(await page.locator('#saved').isVisible(), false);
  await page.getByRole('button', { name: 'Save signature' }).click();
  await page.locator('#saved').waitFor();

  const reopened = await open();
  page = reopened.page;
  await page.getByRole('button', { name: 'Copy signature' }).click();
  await page.getByText('Signature copied.').waitFor();
  const editor = await reopened.context.newPage();
  editor.setDefaultTimeout(5000);
  await editor.setContent('<div contenteditable style="background:#ffc;min-height:2rem" aria-label="Test editor"></div>');
  await editor.locator('[contenteditable]').focus();
  await editor.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
  await assertTransparentInk(editor, '[contenteditable] img');
  await editor.close();
  await page.bringToFront();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  assert.deepEqual(await readFile(await download.path()), Buffer.from(original));

  const clipboard = await page.evaluateHandle(() => navigator.clipboard.write);
  await page.evaluate(() => { navigator.clipboard.write = () => Promise.reject(new Error('Test failure')); });
  await page.getByRole('button', { name: 'Copy signature' }).click();
  await page.getByText('Couldn’t copy. Try again or download the PNG.').waitFor();
  await page.evaluate((write) => { navigator.clipboard.write = write; }, clipboard);
  await clipboard.dispose();
  await page.getByRole('button', { name: 'Copy signature' }).click();
  await page.getByText('Signature copied.').waitFor();

  await presentFixture(page, '#874712');
  await page.getByRole('button', { name: 'Cancel capture' }).click();
  const [unchanged] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  assert.deepEqual(await readFile(await unchanged.path()), Buffer.from(original));

  const replacement = await presentFixture(page, '#874712');
  await page.getByRole('button', { name: 'Save signature' }).click();
  await page.locator('#preview-image').waitFor({ state: 'hidden' });
  const [changed] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  assert.deepEqual(await readFile(await changed.path()), Buffer.from(replacement));

  const secondPanel = await reopened.context.newPage();
  await secondPanel.goto(page.url());
  await secondPanel.locator('#saved').waitFor();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete signature' }).click();
  await page.locator('#saved').waitFor({ state: 'hidden' });
  await secondPanel.locator('#saved').waitFor({ state: 'hidden' });
  ({ page } = await open());
  await page.getByRole('button', { name: 'Capture signature' }).waitFor();
  assert.equal(await page.locator('#saved').isVisible(), false);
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

async function touch(page) {
  const canvas = await page.locator('#signature').boundingBox();
  await page.touchscreen.tap(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
}

async function assertTransparentInk(page, selector) {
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
      center: context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3],
    };
  });
  assert.ok(pixels.width < 960 && pixels.height < 600);
  assert.equal(pixels.corner, 0);
  assert.equal(pixels.center, 255);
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
  await page.locator('#capture').click();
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
  assert.equal(uploads.length, 2);
  assert.deepEqual(uploads[1], uploads[0]);
  assert.notDeepEqual(uploads[0].subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await phone.unroute('**/api/sessions/*');
  assert.equal(await page.locator('#saved').isVisible(), false);
  await page.locator('#save').click();
  await page.locator('#saved-image').waitFor();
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

  await page.locator('#replace').click();
  const retaken = await readQr(page);
  await phone.goto(retaken.href);
  await phone.locator('#signature[aria-disabled="false"]').waitFor();
  await touch(phone);
  await phone.locator('#send').click();
  await page.locator('#preview-image').waitFor();
  await page.locator('#retake').click();
  const expired = await readQr(page);
  assert.notEqual(expired.pathname, retaken.pathname);
  assert.equal(await page.locator('#preview-image').isVisible(), false);
  await assertTransparentInk(page, '#saved-image');
  now += 300_000;
  const expiredResponse = await phone.goto(expired.href);
  assert.equal(expiredResponse.status(), 410);
  await phone.getByText('This QR code has expired').waitFor();
  await phone.waitForFunction(() => !location.hash);
  await page.locator('#renew').click();
  const replacement = await readQr(page);
  assert.notEqual(replacement.pathname, expired.pathname);
  const [cancelResponse] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'DELETE'),
    page.locator('#cancel').click(),
  ]);
  assert.equal(cancelResponse.status(), 204);
  await page.waitForFunction(() => document.querySelector('#pairing').hidden);
  const cancelled = await phone.goto(replacement.href);
  assert.equal(cancelled.status(), 410);
  await assertTransparentInk(page, '#saved-image');

  await page.locator('#replace').click();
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

test('QR capture against the temporary HTTPS deployment', {
  timeout: 45000, skip: !process.env.RELAY_TEST_ORIGIN,
}, async (t) => {
  const origin = new URL(process.env.RELAY_TEST_ORIGIN);
  assert.equal(origin.protocol, 'https:');
  await sendFromQr(t, origin.origin);
});
