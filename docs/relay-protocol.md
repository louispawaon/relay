# Relay pairing contract

The desktop extension creates the session and generates a fresh AES-256-GCM key. Its QR points to `/sign/<id>#upload=<uploadToken>&key=<key>` at the relay origin. The key is the 32-byte raw AES key encoded as unpadded base64url. The phone reads the fragment into memory and removes it from the address. The receive token remains on desktop. All calls use HTTPS during cross-device testing.

## Endpoints

Use `Authorization: Bearer <token>` wherever a token is required. Session IDs are 22 base64url characters, and each independently generated token is 32 base64url characters. Responses use `Cache-Control: no-store`.

| Method and path | Credential | Result |
| --- | --- | --- |
| `POST /api/sessions` | None | `201` with JSON `{id, uploadToken, receiveToken, expiresAt}`. Expiry is Unix time in milliseconds. |
| `GET /sign/<id>` | None | `200` with the signing page for a current session, or `410` with instructions to request a fresh QR code. |
| `PUT /api/sessions/<id>` | Upload | `204` for the first valid upload and any byte-identical retry within that session. `409` for a different upload after acceptance, until a receive-authorized retake. |
| `GET /api/sessions/<id>` | Receive | `200` with the sealed body as `application/octet-stream` while queued. `204` while waiting for upload or after acknowledgment. |
| `GET /api/sessions/<id>/state` | Upload | `200` with JSON `{open}`. `open` is true before the first upload and after a retake; false while a signature is accepted or acknowledged. |
| `POST /api/sessions/<id>/retake` | Receive | `204` clears the accepted payload and digest but keeps the session, QR, key, and expiry so the phone can send a new signature. |
| `POST /api/sessions/<id>/ack` | Receive | `204` clears the payload after upload, including when acknowledgment is repeated. `409` while waiting for upload. |
| `DELETE /api/sessions/<id>` | Receive | `204` clears the active session and any payload. |

The sealed upload uses `Content-Type: application/octet-stream` and contains the 12-byte IV followed by the AES-GCM ciphertext and 16-byte authentication tag. Encrypt the PNG bytes with the UTF-8 session ID as additional authenticated data. Clients use at most 262,144 PNG bytes and 1,600 pixels per dimension. The relay bounds the opaque body to 262,172 bytes and the desktop validates the decrypted PNG before acknowledging.

An active session with a missing or incorrect credential returns `403`. Expired, cleared, and unknown sessions return `410`. Oversized uploads return `413`, and a different content type returns `415`. A body is allowed on upload only. Session creation allows 12 requests and upload allows 30 requests per minute per socket address. The relay returns `429` above these limits or when its 256-session capacity is full. Devices behind a reverse proxy share the proxy's rate limit bucket. `state` is a read-only upload-token request; `retake` requires the receive token.

An upload consumes the session's only accepted payload. The phone retries with exactly the same sealed bytes after an uncertain result. Receipt clears the ciphertext and leaves only the accepted body digest and session credentials until five-minute expiry, allowing a lost-response retry without creating another preview. A desktop retake clears the accepted digest and payload without changing the session, QR, key, or expiry; the phone can then send a new sealed image on the same pairing. The phone learns about the retake by polling `state` with its upload token. Cancellation removes the whole session. The relay stores temporary state in the running process and keeps request data out of its logs. Restarting clears all active sessions.

## Local start and service checks

Run `node server/relay.js` with Node 24. The service binds to `127.0.0.1:8787` by default. `PORT` selects a different local port. Connect a TLS reverse proxy for cross-device testing. The loopback listener is suitable for local verification. The application serves only the signing page and the client files listed in the relay. Keep deployed capture script access restricted to trusted publishers and proxy access logging free of credentials and request bodies.

The container sets `RELAY_HOST=0.0.0.0` so its reverse proxy can reach it. `GET /healthz` returns `200` and `ok` without creating a session.

Run `node --test test/relay.test.js` to exercise credential isolation, retries, acknowledgment, expiry, cancellation, request limits, and the capture response headers with temporary loopback listeners.
