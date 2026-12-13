# Relay retake session scope

- **Stage** `ready for founder review`
- **Updated** 2026-12-13
- **Brief agreed** 2026-12-13 10:30 UTC. The founder asked to reuse the pairing session on Retake: “QR scanned → perform signature → somehow u dont like it → retake → canvas should reset on the same session without scanning another QR.” The phone page stays on the session; the desktop Retake clears the preview and waits for a new signature on the same QR. The original five-minute window continues.
- **First product change** 2026-12-13 10:35 UTC. The relay and client session reuse was added after the record was created at 10:30 UTC.
- **Decision owner** Relay founder.
- **Review mode** Independent reviewer.

## Outcome

After the desktop previews a signature, **Retake** clears that preview and returns to the same QR and countdown. The phone page, which is still open, notices the desktop retake, clears its canvas, returns to the Draw step, and can send another signature without another scan. If the phone page was closed, the same QR can be scanned again while the session is live.

## Sources

- Doop A1 pairing screen (`wRoDBjGM4f`) and A3 phone screen (`wC9e6Pd3UH`).
- `extension/panel.js`, `phone/capture.js`, `shared/protocol.js`, `server/relay.js`.
- `docs/relay-protocol.md` and the saved/phone/gallery scope record.

## Behavior

- The relay adds a receive-token `retake` operation that clears the accepted payload and digest but keeps the session, QR, key, and expiry.
- The relay adds an upload-token `state` read that reports whether the session is open for a new signature.
- The desktop Retake calls `retake`, shows the same QR, and resumes receiving on the same session and key. The same AES key decrypts the replacement image.
- The phone page after a successful send stays on the session and polls `state` once per second. When the desktop retakes, the phone clears the canvas, returns to the Draw step, and enables **Send to computer** once there is new ink.
- The five-minute expiry is not extended. An expired session uses the existing new-code flow.
- Retake is desktop-triggered; the phone page does not need a new button. The phone's `Cancel` remains local.
- The phone poll stops on `410` with the existing session-ended message.
- The desktop's acknowledgment loop is generation-scoped so a retake stops a retrying acknowledgment from the previous signature.

## Acceptance and verification

| ID | Criterion | Check | Result |
|---|---|---|---|
| R1 | Retake keeps the same session/QR path and the same countdown. | Browser test asserts the QR after Retake matches the original; countdown remains live. | Pass. The dedicated browser test decodes the same QR path and sees the countdown. |
| R2 | The phone canvas resets and can send again without a scan. | Browser test waits for the phone's retake state, draws, sends, and gets a second desktop preview. | Pass. The phone returns to the Draw step, clears to no ink, re-enables sending after drawing, and the desktop receives the replacement. |
| R3 | Repeated retakes and expiry still work. | Browser test covers the retake flow; relay test repeats retake; existing QR test covers expiry, renewal, and cancellation. | Pass. Relay test performs two retakes with a new accepted upload after each; browser expiry/renewal/cancel pass. |
| R4 | Credential boundaries and one-accepted-signature semantics hold. | Relay tests cover `state`/`retake` credential roles, re-upload after retake, acknowledgment, and `410` after expiry. | Pass. `state` requires the upload token; `retake` requires the receive token; a different upload is accepted only after retake; expiry returns `410`. |
| R5 | Existing gallery, phone, pairing, and live behavior still pass. | `npm test`, `npm run test:browser`, live HTTPS suite. | Pass. 10/10 Node; 7 Chromium tests with 6 pass and the live test skipped locally; 7/7 with `RELAY_TEST_ORIGIN=https://relay.project1of1.com`. |

## Review

- **Independent review** `Ready for founder review` on `94b0421` / `1af3137`, 2026-12-13. Reviewer: DeepSeek V4.1 Flash 1017 (`opencode-go`, `deepseek-v4.1-flash`), session `ses_d90ebcfbdffeSs3dLh6SXC6fbE`; independent of the executor.
- **R1–R5 pass.** Retake kept the exact QR href, session, key, and countdown (`04:58 → 04:57`), and a second preview decrypted with the same key. The phone cleared to no ink, returned to Draw, sent fresh ciphertext, and produced a second preview. Two relay retakes, credential isolation, byte-identical retry, acknowledgment, cancel, and `410` expiry passed. 10/10 Node; 7 browser tests (6 pass, 1 skip); 7/7 live. The live old server returned `404` for `/state` and `/retake`; the extension showed the fallback new-code message.
- **Non-blocking observations** A stale in-flight acknowledgment can still clear a replacement within its 8-second timeout; the loop is generation-stopped but the ack is not digest-bound. A lost `204` leaves the phone in retry; a desktop Retake in that state does not clear the phone, and **Try again** can resend the old drawing. A failed desktop retake leaves the phone sent until expiry or a new code because the session is not canceled. A phone `403` keeps polling instead of ending. The committed browser test checks countdown visibility, not that its value continues. These are optional hardening items, not blockers. The older gallery and release records now point here for the superseded fresh-session wording.

## Completion evidence

- **Artifact** `94b0421` plus this record and the protocol documentation updates.
- **R1/R2 browser evidence** `retake reuses the session and resets the phone canvas` passes: same QR path, live countdown, phone stepper `3 → 2`, send disabled after reset, second draw/send, second desktop preview, save.
- **R3/R4 relay evidence** `reuses a session after a desktop retake` passes: `state` open/closed transitions, receive/upload credential isolation, two retakes, re-upload, acknowledgment, and `410` after five-minute expiry.
- **R5 final tests** `npm test` → 10 tests, 10 pass. `npm run test:browser` → 7 tests, 6 pass, 1 skipped (`QR capture against the temporary HTTPS deployment`). `RELAY_TEST_ORIGIN=https://relay.project1of1.com npm run test:browser` → 7 tests, 7 pass.
- **Build** `npm run build:live` produced `dist/extension` for `https://relay.project1of1.com`.
- **Live deployment note** The live relay still runs the previous server and phone page. Until it is redeployed, the new extension's Retake calls `/retake` against the old server and falls back to “Couldn’t reuse this session. Get a new code.” The local relay and browser test exercise the new endpoints; the live suite passes the rest of the flow.
- **Gaps** The relay redeploy is required for retake and the A3 phone page on the live domain. Physical iPhone/Android checks were not rerun. The non-blocking saved/gallery polish notes remain from the previous record. The retake hardening observations above await founder acceptance or a later polish pass.
- **Review** Independent review `Ready for founder review`; no blocking corrections.
- **Next action** Founder acceptance. If approved, redeploy the relay and reload `dist/extension`. Owner: Relay founder.
