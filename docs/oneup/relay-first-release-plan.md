# Relay first-release delivery plan

Prepared 2026-12-13 from the [first-release brief](relay-first-release.md) and the [December 12 technical spec](../relay-technical-spec.md). The brief holds the agreement and first product change records. The [README](../../README.md) describes the build, unpacked install, verification, and VPS setup.

## Order and prerequisites

| Slice | Deliverable | Prerequisites | Status |
| --- | --- | --- | --- |
| 1 | Desktop save and reuse | An unpacked extension and a supported desktop browser. | `ready for founder review` |
| 2 | Temporary encrypted handoff | A local relay test environment. | `ready for founder review` |
| 3 | Phone-to-desktop capture | The desktop approval path, pairing contract, and a reachable HTTPS relay. | `ready for founder review` |
| 4 | First-build validation | Supported devices and networks, editable Docs and Slides files, and the A8 store-listing decision. | `decision required` |

Start with slice 1 once the founder records agreement and authorizes execution. Its explicit clipboard action can be exercised early in an unpacked browser. Slice 2 can proceed independently at the same point. Slice 3 can start client integration against slice 2’s settled contract before the relay is complete. Its end-to-end check needs both working components. Each finished slice goes to `verify-deliverable` with its own evidence.

The founder authorized batch execution on 2026-12-13 by directing Oneup to execute all slices. Start with slice 1 and verify each slice against the evidence table below. Use independent review. The founder owns the proposed store-listing artifact for A8. That decision affects only the store-listing check in slice 4.

## Batch evidence

| Slice | Result | Criteria | Checks |
| --- | --- | --- | --- |
| 1 | `extension/` and `dist/extension` | A2 desktop approval, A3 local copy and download, A4 storage | Unpacked Chromium fixture passed approval, restart, copy, paste into local editable HTML, copy failure and retry, byte-identical download, replacement, and deletion across open panels and restart. |
| 2 | `server/relay.js` SHA-256 `9bec2bcf582124f2ec553c6fee49f6374758da983f72713a5212f501133219cf` and [contract](../relay-protocol.md) | A5–A7 relay behavior and boundaries | Final Node suite 8/8. Independently rechecked credential isolation, replay, expiry, concurrent upload, and the proxy-framing fix. |
| 3 | `extension/panel.js` SHA-256 `c9302ed6a704c8f5c23c513d6c36397ea8b8e6e748ec9a9a93df0777ac1bd673`, `phone/`, `shared/` | A1–A2 capture, A4 replacement, A5–A7 client behavior, A8 in-product disclosure | QR decoded and used with mobile Chromium. Loopback passed retry, image rejection, expiry, cancellation, and page-close cleanup. Public HTTPS passed QR capture, exact encrypted retry, preview, and Save. WebKit iPhone emulation passed the phone-side checks on loopback. |
| 4 | Initial validation of workspace build and temporary HTTPS deployment | A1–A8 release verification | Partial. Real device and network matrix, editor paste, and the A8 listing artifact are pending. |

Final automated run on 2026-12-13 used `node --test test/*.test.js` and `node --test test/browser.mjs` with `RELAY_TEST_CHROMIUM` pointing to local Chrome for Testing and `RELAY_TEST_ORIGIN` pointing to the temporary Cloudflare HTTPS deployment. The browser suite passed 3/3 at test SHA-256 `98258d6a156209f78fe9f80340dfcbae4bf86d171339201927a82be72707cb64`. The temporary HTTPS origin was used only for validation. The distributed source remains local to the workspace.

## Slice 1 – Desktop save and reuse

**Outcome** In an unpacked extension, approve a sample PNG, reuse it after restarting the browser, and manage the saved copy.

**Sources** Spec **User flow**, **Components**, and **Local storage and copy**. Brief A2 (desktop approval), A3 (copy and download), and A4.

**Scope and dependencies** Desktop extension manifest, side panel, approval and saved-signature states, IndexedDB blob storage, clipboard copy, and download. Use a synthetic transparent PNG through the same internal preview entry point that pairing will use. Keep the fixture in the verification setup. The preview is held in memory. Save and Replace each write the PNG, schema version, and dimensions in one transaction. Use a direct user click for clipboard writes. The browser matrix in slice 4 confirms whether `clipboardWrite` is needed.

**Acceptance and verification** Load the unpacked extension in an available supported desktop browser. Confirm approval is required, check the checkerboard preview, and save, restart, copy, and download. Compare the download with the saved PNG. Exercise a clipboard failure and retry. Present a replacement, discard it, and check that the original is still available. Save a replacement and verify deletion after restart. Inspect the transaction boundary and in-memory preview. Slice 3 checks the QR-backed Retake and Replace paths.

**Completion evidence** Status `ready for founder review`. Independent reviewer `release_review` reproduced stale deletion in a second open panel and confirmed the BroadcastChannel fix. The final Chromium fixture passed the checks in the batch table. The production manifest omits `clipboardWrite` based on the available Chrome for Testing result. **Next** Founder reviews the result. Validation owner confirms clipboard behavior on the full desktop matrix.

## Slice 2 – Temporary encrypted handoff

**Outcome** Two test clients can use separate credentials to hand off a single encrypted payload and clear it after receipt.

**Sources** Spec **Components** and **Pairing and delivery**. Brief A5–A7 (relay behavior and boundaries).

**Scope and dependencies** Relay session API, TTL store, request and rate limits, capture-page hosting boundary, and safe logging. The relay executor documents the client contract for session creation, QR fields, credentials, the opaque payload envelope, polling, acknowledgment, cancellation, and retry outcomes before integration. Coordinate the shared payload limits with the extension and mobile work. Client-side encryption and PNG validation belong to slice 3. Provider selection remains with the implementation owner. Local verification can use a test store with controllable time, while slice 4 checks the deployed store.

**Acceptance and verification** Use test clients with synthetic ciphertext to verify the five-minute expiry, distinct credential roles, session isolation, one accepted upload, and safe replay of the same submission after a lost response. Confirm a different submission is rejected. Check that acknowledgment or cancellation clears the payload and expiry clears abandoned data. Exercise size and rate limits. Inspect logs for credential, body, and image exclusion.

**Completion evidence** Status `ready for founder review`. Independent reviewer `release_review` reviewed the final server hash in the batch table. The first public proxy run reproduced HTTP 400 on an empty chunked POST. The focused regression failed before the fix, then passed for an empty body and for rejected nonempty bodies. Bounded uploads and end-to-end HTTPS were rechecked afterward. **Next** Founder reviews the result.

## Slice 3 – Phone-to-desktop capture

**Outcome** A user can pair a phone, draw and send a signature, then save or retake it from the desktop preview.

**Sources** Spec **User flow**, **Components**, **Pairing and delivery**, and **Local storage and copy**. Brief A1–A2 (capture), A4 (replacement), A5–A7 (client behavior), and A8 (in-product disclosure).

**Scope and dependencies** Add the Relay-hosted signing page and connect the side panel’s QR, polling, decryption, validation, and Retake and Replace paths to the relay contract. Reuse slice 1’s approval and storage path and slice 2’s API. The phone reads and removes the upload token and encryption key fragment. The extension generates a fresh key per QR and holds the receive token. The hosted page uses first-party scripts and a restrictive CSP. Include in-product disclosure for transfer, local storage, clipboard copy, and deletion. Full device coverage belongs to slice 4.

**Acceptance and verification** Exercise an actual QR from a reachable HTTPS test instance with a phone browser and an unpacked desktop build. Check local ink, Undo, Clear, Send gating, and a transparent crop with padding and preserved proportions. Confirm the uploaded image is encrypted, the extension validates it before acknowledgment and preview, and invalid PNGs never reach preview or storage. Retry an interrupted upload, repeat Send, and check expiry, Retake, cancellation, and closing the panel. Confirm at most one preview and that a cancelled replacement preserves the saved signature. Inspect the manifest, request contents, and disclosure.

**Completion evidence** Status `ready for founder review`. Independent reviewer `release_review` reproduced fragment retention on expired pages and verified the fix in Chromium. The reviewer accepted the exercised shared fresh-QR handler as evidence for Retake. The earlier verification finding required a successful HTTPS run. The final 3/3 browser suite closed it against the hashes in the batch table. **Next** Founder reviews the result. Validation owner runs the real device matrix in slice 4.

## Slice 4 – First-build validation

**Outcome** Produce a reviewable release-validation record for the integrated unpacked extension and HTTPS test deployment.

**Sources** Spec **Product goal** and **Release acceptance**. Brief A1–A8, including the founder’s pending A8 store-listing decision.

**Scope and dependencies** Deploy or use the agreed HTTPS test environment and verify the integrated build. The implementation owner arranges an iPhone, an Android phone, macOS and Windows systems, separate network connections, and editable Docs and Slides fixtures. Check the draft store-listing copy if the founder agrees to that artifact. Send any proposed reduction in device coverage or change to the acceptance criteria to the founder.

**Acceptance and verification** Run all eight phone and desktop pairings and record one cross-network capture. Verify explicit copy across the four desktop browser and OS combinations and record the `clipboardWrite` decision. Paste and resize in Docs and Slides against a colored background and compare the download to the saved PNG. Exercise persistence, replacement, deletion, recovery, session isolation, cleanup and configured limits against the integrated test build. Inspect the manifest, transfer, logs, and disclosures. Map the evidence to A1–A8. Record any unavailable device or check and its effect on the result.

**Completion evidence** Status `decision required` after coordinator self-review. A2 and A4–A7 have passing local or deployed automated evidence. A1 has QR pairing through public HTTPS with both automated clients on one Mac. All eight physical phone and desktop combinations and the separate-network run are pending. A3 has a local Chromium clipboard and editable HTML paste pass. Chrome and Edge on the full OS matrix, pasted image sizing and transparency in Docs and Slides, and the final `clipboardWrite` decision are pending. A8 has an in-product disclosure. The proposed store-listing artifact still requires a founder decision. **Next** Validation owner uses the founder’s chosen test origin, devices, networks, and editable test files to finish A1 and A3. Founder decides the listing artifact, and the reviewer checks the final evidence before founder acceptance.

## Implementation revalidation

2026-12-13. Reviewed the extension, phone signing page, pairing protocol, relay, and Coolify packaging. The build now rejects wildcard relay hosts. A regression test failed before the fix and passed afterward. The browser suite also checks transparency after paste and exercises Retake through a fresh QR while preserving the saved signature.

- **Current result** `scripts/build.js` SHA-256 `b0be682c3788153e1cbbc90d11d4b21e3ae404b40e8de4c181d2970de8a7381a`, `server/relay.js` SHA-256 `642b0f0ed6b998c6e798d9de4d38a4362bb56b06ae16bc8bf70a42ed93302ced`, `test/browser.mjs` SHA-256 `b690d9a4d577274443212ef7b8e510b15b2a32bf5cf7d1e1843a3434dcbfec44`.
- **Checks** Node suite 9/9 plus one passing container-runtime smoke check. Unpacked Chromium 3/3, including capture through a local TLS proxy with a temporary test certificate. Chromium Pixel 7 and WebKit iPhone 15 emulation checks 2/2. Build succeeded and `npm audit` reported zero known vulnerabilities.
- **Remaining** Cloudflare declined a new public tunnel with HTTP 429. The earlier public HTTPS pass is recorded above. Current public-host testing, the live Coolify deploy and Docker image build, physical devices on separate networks, and Docs and Slides paste remain pending. The founder’s A8 artifact decision is unchanged.
