import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const defaultOutput = new URL('dist/extension/', root);

export async function buildExtension(rawOrigin, output = defaultOutput) {
  const source = new URL(rawOrigin);
  if (source.hostname.includes('*')) throw new Error('Use a specific hostname for Relay.');
  const local = ['localhost', '127.0.0.1'].includes(source.hostname);
  if (source.protocol !== 'https:' && !(local && source.protocol === 'http:')) {
    throw new Error('Use HTTPS for Relay, or an HTTP loopback URL for local tests.');
  }
  if (source.href !== `${source.origin}/`) throw new Error('Use an origin without a path, query, or credentials.');

  await mkdir(output, { recursive: true });
  await cp(new URL('extension/', root), output, { recursive: true });
  await cp(new URL('fonts/', root), new URL('fonts/', output), { recursive: true });
  await mkdir(new URL('shared/', output), { recursive: true });
  await cp(new URL('shared/protocol.js', root), new URL('shared/protocol.js', output));
  await cp(new URL('node_modules/qrcode-generator/dist/qrcode.mjs', root), new URL('qrcode.mjs', output));

  const manifest = JSON.parse(await readFile(new URL('manifest.json', output), 'utf8'));
  manifest.host_permissions = [`${source.protocol}//${source.hostname}/*`];
  manifest.content_security_policy = {
    extension_pages: `script-src 'self'; object-src 'none'; connect-src ${source.origin}; img-src 'self' blob:; style-src 'self'`,
  };
  await writeFile(new URL('manifest.json', output), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(new URL('config.js', output), `export const RELAY_ORIGIN = ${JSON.stringify(source.origin)};\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildExtension(process.argv[2] ?? 'http://127.0.0.1:8787');
  console.log(`Unpacked extension ready at ${fileURLToPath(defaultOutput)}`);
}
