# Relay

Use your phone as a signature pad for your computer. Scan a QR code in the Relay side panel, draw a signature, and approve it on desktop. Copy the transparent image into an editor or download it as a PNG.

## Run the unpacked extension

Install Node.js 24 or later. Run `npm ci`, then start the relay in its own terminal.

```sh
npm start
```

For a separate phone, expose the local relay through an HTTPS test origin. One option is a [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

```sh
cloudflared tunnel --url http://127.0.0.1:8787
npm run build -- https://your-test-origin.example
```

Use the origin your proxy prints. With `npm run build` alone, the extension targets loopback for tests on one computer. Enable developer mode in the browser’s extensions page, choose **Load unpacked**, and select `dist/extension`. Open Relay from the toolbar; the Relay mark identifies it. Reload the extension after rebuilding for a different origin.

Choose **Add signature**, scan the QR with your phone, draw, and choose **Send to computer**. On desktop, choose **Save signature** to open the saved-signature view: **Copy signature**, **Download PNG**, **Replace**, or **Delete**. **Retake** clears the preview and reuses the same QR; the phone canvas resets, so the next signature needs no second scan. **All signatures** returns to the gallery, where you can select a tile, copy it, capture a new signature, or delete the selected one. The gallery stays in your browser profile. Reloading an existing unpacked installation at the same path brings its saved signatures into the gallery. Copies in the clipboard and in documents are managed by the system and editor.

The relay keeps temporary sessions in memory. Run one instance for this test build. Restarting it ends captures in progress. The [pairing contract](docs/relay-protocol.md) describes the endpoint behavior and the deployment boundary.

## Deploy the relay on Coolify

Connect a Git repository containing this project to Coolify and select the **Dockerfile** build pack. Keep the base directory at the repository root and use `/Dockerfile`. Set **Ports Exposes** to `8787`. Run one replica and leave host port mappings empty. Leave the dashboard Healthcheck disabled to use the image’s built-in check at `/healthz`. [Coolify Dockerfile deployments](https://coolify.io/docs/applications/builds/dockerfile) · [Coolify health checks](https://coolify.io/docs/applications/configuration/health-checks)

Point a hostname such as `relay.example.com` at your Coolify server. Add it as an HTTPS domain targeting container port `8787`, deploy, and confirm `https://relay.example.com/healthz` returns `ok`. [Coolify custom domains](https://coolify.io/docs/core/networking/domains)

On your computer, run `npm ci` and `npm run build -- https://relay.example.com` using your real domain. For the current Relay deployment, `npm run build:live` targets `https://relay.project1of1.com`. Load or reload `dist/extension` in Chrome or Edge. The phone and the extension connect directly to Coolify’s HTTPS origin.

## Host the relay on a VPS directly

Copy this project to the VPS and run `npm start` with Node.js 24 or later. Keep the relay running with your VPS’s service manager. It listens on `127.0.0.1:8787` and uses Node’s built-in modules.

Point a hostname such as `relay.example.com` at the VPS. If you use Caddy, allow inbound HTTP and HTTPS and add this site to its configuration. Caddy obtains the certificate and forwards API and signing-page requests to the local relay. Leave port 8787 on loopback. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) · [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

```caddyfile
relay.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

On your desktop, run `npm ci` and `npm run build -- https://relay.example.com` using your actual HTTPS origin. Load or reload `dist/extension`. Your desktop and phone connect to the VPS, so this setup needs no tunnel on your Mac.

## Run the checks

```sh
npm test
npx playwright install chromium
npm run test:browser
```

The browser suite uses a temporary unpacked extension profile and a mobile Chromium context. Set `RELAY_TEST_CHROMIUM` to a local Chrome for Testing executable to use that installation. To also exercise a live HTTPS deployment, set `RELAY_TEST_ORIGIN` to its origin before running the browser suite. All automated captures use synthetic ink.

See the [delivery plan and evidence](docs/oneup/relay-first-release-plan.md) for release verification, including the physical device matrix and Google Docs and Slides paste checks.
