export const MAX_PNG_BYTES = 262144;
export const MAX_DIMENSION = 1600;
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const SEALED_OVERHEAD = IV_BYTES + TAG_BYTES;

export function sessionPath(id, operation = '') {
  return `/api/sessions/${id}${operation ? `/${operation}` : ''}`;
}

export function requestOptions(token) {
  return { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error' };
}

export function createKey() {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function signingUrl(origin, { id, uploadToken }, key) {
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  const encoded = btoa(String.fromCharCode(...raw)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const url = new URL(`/sign/${id}`, origin);
  url.hash = new URLSearchParams({ upload: uploadToken, key: encoded }).toString();
  return url.href;
}

export async function readPairing(url) {
  const id = /^\/sign\/([\w-]{22})$/.exec(url.pathname)?.[1];
  const fragment = new URLSearchParams(url.hash.slice(1));
  const uploadToken = fragment.get('upload');
  const encoded = fragment.get('key');
  if (!id || !/^[\w-]{32}$/.test(uploadToken ?? '') || !/^[\w-]{43}$/.test(encoded ?? '')) {
    throw new Error('Invalid pairing');
  }
  const raw = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  return { id, uploadToken, key };
}

function cipher(id, iv) {
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) };
}

export async function encrypt(key, id, png) {
  if (!png.size || png.size > MAX_PNG_BYTES) throw new Error('Invalid PNG size');
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(cipher(id, iv), key, await png.arrayBuffer()));
  const sealed = new Uint8Array(iv.length + ciphertext.length);
  sealed.set(iv);
  sealed.set(ciphertext, iv.length);
  return sealed;
}

export async function decrypt(key, id, sealed) {
  if (sealed.length <= SEALED_OVERHEAD || sealed.length > MAX_PNG_BYTES + SEALED_OVERHEAD) {
    throw new Error('Invalid encrypted payload size');
  }
  const decrypted = await crypto.subtle.decrypt(cipher(id, sealed.subarray(0, IV_BYTES)), key, sealed.subarray(IV_BYTES));
  return new Blob([decrypted], { type: 'image/png' });
}

export async function pngDimensions(png) {
  if (png.size < 45 || png.size > MAX_PNG_BYTES) throw new Error('Invalid PNG size');
  const header = new DataView(await png.slice(0, 24).arrayBuffer());
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
      header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) {
    throw new Error('Invalid PNG header');
  }
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new Error('Invalid PNG dimensions');
  }
  return { width, height };
}
