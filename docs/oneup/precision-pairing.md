# Relay precision pairing scope

- **Stage** `ready for review`
- **Updated** 2026-12-13
- **Brief agreed** 2026-12-13 08:13 UTC. The founder asked to “implement right away A1 for this project, leave marketing out for now.” Scope is the side-panel pairing state from Doop A1 (`wRoDBjGM4f`) on the Precision tokens and Allo Variable. Marketing, A2–A4 layouts, the relay service, and gallery storage are out of scope.
- **First product change** 2026-12-13 08:15 UTC. The pairing markup and styles were rebuilt after this record was created at 08:13 UTC.
- **Decision owner** Relay founder.
- **Review mode** Independent reviewer.

## Outcome

Choosing **Add signature** opens the A1 pairing screen in the side panel: the Relay lockup, a five-minute clock, **Create signature**, the Scan/Draw/Send stepper, the QR card, a waiting row, and a full-width **Cancel** footer. The existing QR session, preview, save, and gallery behavior stay intact.

## Sources

- Doop canvas `YWUib0bJum`, frame **A1 — Precision / Pairing** (`wRoDBjGM4f`), its `Steps`, `Logo`, `Button`, and `QrCode` components, and the canvas tokens.
- `extension/panel.html`, `extension/panel.css`, `extension/panel.js`, and `extension/storage.js`.
- `test/browser.mjs` and `test/relay.test.js` for existing behavior coverage.
- Allo Variable, SIL Open Font License 1.1, `extension/fonts/OFL.txt`.

## Scope and dependencies

- Restyle the pairing state and shared panel chrome to A1: logo, countdown, stepper, QR card, waiting row, footer Cancel.
- Self-host Allo Variable in the extension and update the shared panel tokens.
- Add a live remaining-time readout for the existing five-minute session.
- Keep the existing element IDs and behavior used by the browser suite.
- The library help disclosure was removed to follow the standing no-footer-essay direction.
- The gallery and preview layouts keep their structure; only the shared tokens, type, and button treatment changed.
- Do not change the marketing page or the relay routes.

## Acceptance and verification

| ID | Criterion | Check | Result |
|---|---|---|---|
| A1 | The pairing state matches the A1 composition at 420 px: logo and clock header, Create signature, Scan/Draw/Send stepper, QR card, waiting row, Cancel footer. | Playwright render at 420×900 and DOM measurements. | Pass. Header 64 px; steps 372×46; QR card 372×270; waiting 372×56; footer 420×87; countdown `05:00`; waiting text `Waiting for your phone…`; Allo Variable loaded. |
| A2 | The QR remains readable and the desktop–phone–save flow is unchanged. | Existing QR pairing browser test. | Pass. Real QR decode, phone capture, retry, expiry, cancel, and save all passed. |
| A3 | The header shows the remaining five-minute window and returns to its hidden state after cancellation. | Browser assertions on `#countdown` and `#countdown-value`; Scan step has `aria-current`. | Pass. Countdown matched `^0[0-5]:\d\d$`; reached `00:00` when the relay reported expiry; hidden after cancel; Scan was the current step. |
| A4 | Gallery, migration, copy, download, delete, and review behavior still pass. | `npm test` and `npm run test:browser`. | Pass. 9/9 Node tests and 3/3 Chromium tests; the live HTTPS test was skipped because `RELAY_TEST_ORIGIN` was not set. |
| A5 | The marketing page and relay routes are untouched. | Diff inspection. | Pass. Only the extension, its font assets, the browser test, and this record changed. |

## Completion evidence

- **Artifact** `extension/panel.html`, `extension/panel.css`, `extension/panel.js`, `extension/fonts/`, and `test/browser.mjs` at the working-tree revision recorded above.
- **A1 inspection** `node .tmp-shot.mjs` against a built unpacked extension in Chromium at 420×900. Measured `header [0,0,420,64]`, `.steps [24,236,372,46]`, `.qr-card [24,352,372,270]`, `.waiting [24,634,372,56]`, `#pairing-footer [0,813,420,87]`; `document.fonts.check('16px "Allo Variable"')` returned `true`; countdown `05:00`; status `Waiting for your phone…`. The scratch script and temporary extension copy were removed after the check.
- **A2/A3/A4 final state** `npm test` → 9 tests, 9 pass. `npm run test:browser` → 4 tests, 3 pass, 1 skipped (`QR capture against the temporary HTTPS deployment`). The pairing test covered QR decode, phone capture, retry, expiry at `00:00`, renewal, cancellation, and save. The skipped test is the live deployment check; it is optional unless `RELAY_TEST_ORIGIN` is set.
- **A5 diff** `git diff --stat` shows `extension/panel.css`, `extension/panel.html`, `extension/panel.js`, and `test/browser.mjs`; untracked additions are this record and `extension/fonts/`. No marketing or server files changed.
- **Review** Self-review against the A1 render and acceptance table; no independent reviewer was assigned in this session.
- **Gaps** The live HTTPS deployment test and physical iPhone/Android checks were not rerun. A2–A4 layouts and marketing remain out of scope.
- **Next action** Founder review of the A1 pairing screen. If approved, implement A2 (saved), A3 (phone), and A4 (gallery). Owner: Relay founder.
