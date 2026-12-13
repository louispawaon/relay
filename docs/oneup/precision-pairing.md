# Relay precision pairing scope

- **Stage** `ready for founder review`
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
| A1 | The pairing state matches the A1 composition at 420 px: logo and clock header, Create signature, Scan/Draw/Send stepper, QR card, waiting row, Cancel footer. | Playwright render at 420×900, DOM measurements, and a committed browser font assertion. | Pass. Header 64 px; steps 372×46; QR card 372×270; waiting 372×56; footer 420×87; countdown `05:00`; waiting text `Waiting for your phone…`; Allo Variable loaded. |
| A2 | The QR remains readable and the desktop–phone–save flow is unchanged. | Existing QR pairing browser test. | Pass. Real QR decode, phone capture, retry, expiry, cancel, and save all passed. |
| A3 | The header shows the remaining five-minute window and returns to its hidden state after cancellation. | Browser assertions on `#countdown` and `#countdown-value`; Scan step has `aria-current`. | Pass. Countdown matched `^0[0-5]:\d\d$`; reached `00:00` when the relay reported expiry; hidden after cancel; Scan was the current step. |
| A4 | Gallery, migration, copy, download, delete, and review behavior still pass. | `npm test` and `npm run test:browser`. | Pass. 9/9 Node tests; 4 Chromium tests: 3 pass, 1 skip (live HTTPS). |
| A5 | The marketing page and relay routes are untouched. | Diff inspection. | Pass. Only the extension, its font assets, the browser test, and this record changed. |

## Independent review

- **Verdict** `Fixes required` on `e4dd809` / `1d58b94`, 2026-12-13. Reviewer: DeepSeek V4.1 Flash 1017 (opencode-go, `deepseek-v4.1-flash`), session `ses_d91815b51ffeOqx0XCKd3lpFDk`; independent of the executor.
- **Passed** A1–A5 composition and behavior. The reviewer remeasured 420×900 and DPR-2, compared against the A1 reference (title ink 2,250,625 vs 2,249,634), observed the countdown tick, expiry at `00:00`, cancel hiding, focus paths, font licensing, and an untouched marketing/relay diff.
- **Findings** F1 destructive labels used `#d9482e` at 3.74:1 on ground, 4.02:1 on surface, and 3.21:1 on the hover fill; F2 the preview and dialog action stacks exceeded the recorded “layouts keep their structure” scope; F3 the pairing composition stretched to 600 px while the library capped at 440 px; F4 the A4 row said 3/3 Chromium tests when the suite has 4 tests (3 pass, 1 skip); F5 the A1 layout/font evidence came from a removed scratch script; F6 a previous “Signature saved.” message persisted into a new preview.
- **Not reviewed** A2–A4 layouts, physical iPhone/Android devices, and the live HTTPS deployment.

## Fix evidence

- **F1** `.danger`/`.delete` now use `--accent-strong` `#B93620`: 5.09:1 on `--ground` and 5.48:1 on `--surface`; hover uses `--ink` on `--accent-soft` at 13.48:1.
- **F2** `#review .actions` and `dialog .actions` return to the shared wrapping row; only the preview top margin remains. At 420 px the preview and dialog groups wrap to two rows; founder sign-off covers that rendering.
- **F3** `.pairing` caps at 420 px and the footer Cancel at 372 px, both centered; the 420 px composition is unchanged.
- **F4** the A4 row now states 4 Chromium tests: 3 pass, 1 skip.
- **F5** the pairing browser test asserts `document.fonts.check('16px "Allo Variable"')`; the full 420×900 measurements remain screenshot evidence.
- **F6** `showPreview` clears `#gallery-status`; the save confirmation is still set after a successful save.

## Deployment note

The unpacked extension must be built for the relay it talks to. `npm run build` defaults to `http://127.0.0.1:8787`; `npm run build:live` targets `https://relay.project1of1.com`. A loopback build in a browser with no local relay produces “Couldn’t connect to Relay. Try getting a new code.”; the renew button retries the same dead origin, so it looks like a no-op. Rebuild and reload `dist/extension` after changing the origin.

## Completion evidence

- **Artifact** `12977de` (fixes on top of `e4dd809` feature and `1d58b94` record), plus this record. Code: `extension/panel.html`, `extension/panel.css`, `extension/panel.js`, `extension/fonts/`, `test/browser.mjs`.
- **A1 inspection** Playwright against a built unpacked extension in Chromium at 420×900. Measured `header [0,0,420,64]`, `.steps [24,236,372,46]`, `.qr-card [24,352,372,270]`, `.waiting [24,634,372,56]`, `#pairing-footer [0,813,420,87]`; `document.fonts.check('16px "Allo Variable"')` returned `true`; countdown `05:00`; status `Waiting for your phone…`. The independent reviewer corroborated the composition at 420×900 and DPR-2.
- **Final tests after fixes** `npm test` → 9 tests, 9 pass. `npm run test:browser` → 4 tests, 3 pass, 1 skipped (`QR capture against the temporary HTTPS deployment`). `RELAY_TEST_ORIGIN=https://relay.project1of1.com npm run test:browser` → 4 tests, 4 pass. The pairing test covered QR decode, phone capture, retry, expiry at `00:00`, renewal, cancellation, save, and the font assertion.
- **Live artifact** `npm run build:live` produced `dist/extension/config.js` with `https://relay.project1of1.com`; a fresh Chromium load of that exact build reached `Waiting for your phone…` with the QR visible and no connection failure. The only aborted request was the panel’s long-poll GET when the page closed.
- **Contrast check** `#B93620` on `#F1F0EA` = 5.09:1; on `#FAF8F2` = 5.48:1; `#141817` on `#F4DAD2` = 13.48:1.
- **A5 diff** `git diff --stat e4dd809^ 12977de` lists only extension panel files, fonts, browser test, and docs.
- **Re-review** `Ready for founder review` on `12977de` / `f2f4049`, 2026-12-13, by the same independent reviewer. F1–F6 pass: contrast 5.09/5.48/13.48; action rows restored; 600 px pairing `[90,64,420,749]` with no horizontal overflow; 4 Chromium tests (3 pass, 1 skip); font assertion passes; stale status clears. The only render note is the F2 two-row wrap at 420 px.
- **Gaps** Physical iPhone/Android checks were not rerun. A2–A4 layouts and marketing remain out of scope. Founder visual sign-off on A1 and the two-row action wrap is pending.
- **Next action** Founder visual sign-off. If approved, implement A2 (saved), A3 (phone), and A4 (gallery). Owner: Relay founder.
