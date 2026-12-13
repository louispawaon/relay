# Relay precision saved, phone, gallery, and icon scope

- **Stage** `ready for review`
- **Updated** 2026-12-13
- **Brief agreed** 2026-12-13 09:43 UTC. The founder asked to “implement the rest of the A* frames” and “include the icon as well in this run.” Scope covers Doop A2 (Saved), A3 (Phone), A4 (Gallery), the Precision view model that connects them, and the extension icon. Marketing and A1 pairing remain as delivered.
- **First product change** 2026-12-13 09:47 UTC. The shared font and phone/panel views were rebuilt after this record was created at 09:43 UTC.
- **Decision owner** Relay founder.
- **Review mode** Independent reviewer.

## Outcome

The side panel opens to the saved-signature gallery when signatures exist, shows the A2 saved detail after a capture, and lets the user copy, download, replace, or delete signatures. The phone signing page uses the A3 composition. The Chrome toolbar and extension install use the Relay mark.

## Sources

- Doop canvas `YWUib0bJum`, frames **A2 — Precision / Saved** (`AUlYlWV3R-`), **A3 — Precision / Phone** (`wC9e6Pd3UH`), **A4 — Precision / Gallery** (`jJdlhopZsu`), and their `SignatureCard`, `SignatureTile`, `StatusBar`, `Steps`, `Logo`, and `Button` components.
- `extension/panel.html`, `panel.css`, `panel.js`, `storage.js`; `phone/index.html`, `capture.css`, `capture.js`, `drawing.js`; `server/relay.js`; `scripts/build.js`.
- `test/browser.mjs`, `test/build.test.js`, and the A1 scope record.
- Allo Variable, SIL Open Font License 1.1.

## Product model

- **Gallery (A4) is the home** whenever at least one signature is saved, including one. The header reads `Saved` for one and `N saved` for more.
- **Saved detail (A2) is the post-save confirmation and signature detail.** Saving a capture opens it. Selecting a gallery tile opens it too. A quiet **All signatures** link returns to A4; the frame has no back control, so this addition is required.
- **A2 actions:** Copy, Download PNG, Replace, Delete. Replace captures a new signature and swaps it for the current one on save.
- **A4 actions:** Copy the selected signature, New signature, Delete the selected signature. Tiles select and open A2.
- **Preview** stays a distinct full-screen state with the A2 card and Save/Retake/Cancel.
- **Phone (A3)** keeps the real browser status bar; the mockup’s iOS status bar is not reproduced. The stepper starts on Draw and moves to Send after a successful upload.
- **Allo Variable** moves to a shared top-level `fonts/` directory so the extension build and the phone page use one copy.

## Scope and dependencies

- Restyle the side panel views to A2/A4 and add the saved-detail and gallery interactions.
- Restyle the phone page to A3, including the shared font, pad, stepper, Undo/Clear, Cancel, Send, and status.
- Generate 16/32/48/128 Relay icons and wire them into the manifest and toolbar action.
- Update the browser and build tests for the new views; preserve pairing, preview, storage migration, copy, download, replace, delete, expiry, and cancellation.
- Do not change the marketing page, A1 pairing composition, or the relay protocol.

## Acceptance and verification

| ID | Criterion | Check | Result |
|---|---|---|---|
| P1 | A2 saved detail matches the frame: Saved meta, Your signature, paper card with date, Copy/Download/Replace/Delete, and a working return to A4. | 420×900 render and interaction test. | Pass. The saved detail renders with the paper card, `Saved` meta, all four actions, and the **All signatures** return. Replace was exercised through a real QR capture and kept the gallery at two entries. |
| P2 | A4 gallery matches the frame: Saved meta count, two-column tiles with selected state, Copy/New/Delete, tile-to-A2 navigation. | Render with one and multiple signatures. | Pass. A six-tile 420×900 render shows `6 saved`, the selected tile, and the action bar. One-, two-, and six-entry states were exercised. |
| P3 | A3 phone matches the frame: logo, Draw your signature, stepper on Draw, pad, Undo/Clear, Cancel/Send, status. | Pixel 7 browser render and capture test. | Pass. The Pixel 7 render shows the A3 layout; the capture test covers write/undo/clear/send/retry and the stepper moving to Send. The new Cancel action stops the capture locally. |
| P4 | Icon is present at 16/32/48/128, used by the manifest and toolbar, and copied by the build. | Build output inspection and manifest test. | Pass. All four PNGs are generated from the Relay mark SVG; the 128 px icon was inspected and the 16/32 px marks remain legible. The build test checks every manifest icon and the shared font. |
| P5 | Existing behavior passes: pairing, preview, save, migration, copy, download, replace, delete, cross-panel sync, expiry, cancellation. | `npm test`, `npm run test:browser`, live HTTPS test. | Pass. 9/9 Node; 5 Chromium tests with 4 pass and the live test skipped locally; 5/5 with `RELAY_TEST_ORIGIN=https://relay.project1of1.com`. |
| P6 | A1 pairing and marketing remain unchanged. | Diff inspection and pairing assertions. | Pass. The A1 pairing assertions still pass; no marketing files changed. |

## Completion evidence

- **Artifact** `8211353` (saved, phone, and gallery views) and `18b0a77` (extension icons), plus this record.
- **Visual evidence** Playwright at 420×900 rendered A4 with six seeded signatures and A2 from the selected tile; a Pixel 7 render showed the A3 phone page with a drawn stroke. The 128 px icon was inspected; the 16 and 32 px marks are legible.
- **Final tests** `npm test` → 9 tests, 9 pass. `npm run test:browser` → 5 tests, 4 pass, 1 skipped (`QR capture against the temporary HTTPS deployment`). `RELAY_TEST_ORIGIN=https://relay.project1of1.com npm run test:browser` → 5 tests, 5 pass. The QR test covers capture, retry, replace, expiry at `00:00`, renewal, cancellation, save, and the Allo assertion. The phone-cancel test covers the local stop.
- **Build** `npm run build:live` produced `dist/extension` with `RELAY_ORIGIN=https://relay.project1of1.com`, the four icons, the shared Allo font and OFL, and the copied phone assets.
- **Live deployment note** The live server still serves the older phone page until the new relay is deployed; the panel and phone API remain compatible, and the live test passes. The live test’s stepper assertion is conditional on the newer phone page.
- **Review** Self-review against the frames and acceptance table; independent review requested and pending.
- **Gaps** Physical iPhone/Android checks were not rerun. The new phone page and A3 styling require a relay redeploy. Marketing remains out of scope. Founder visual sign-off on A2/A3/A4 and the A2 back link is pending.
- **Next action** Independent review, then founder visual sign-off. If approved, redeploy the relay for the A3 phone page and load the rebuilt `dist/extension`. Owner: Relay founder.
