# Relay signature gallery scope

- **Stage** `verify`
- **Updated** 2026-12-13
- **Brief agreed** 2026-12-13 05:52 UTC. The founder selected “Build the gallery as scoped” in the Oneup scope decision. Approval covers G1–G6 for a local thumbnail-and-date gallery with Add, Copy, Download PNG, and Delete.
- **First product change** 2026-12-13 05:53 UTC. Added the unpacked-browser check for two independently approved captures. It reproduced the original overwrite behavior (`1 !== 2`).
- **Decision owner** Relay founder.
- **Review mode** Independent reviewer.

## Outcome

Open Relay’s side panel, scan the saved signatures by thumbnail, and copy the one you want in one click. Save another signature through the existing phone capture and desktop preview flow. Each approved capture adds an entry, so you can keep a full signature, initials, or other variations available in the same browser profile.

## Sources

- [Relay technical spec](../relay-technical-spec.md), **User flow**, **Pairing and delivery**, and **Local storage and copy**. The specification at `c3b261e` describes the original single-signature workflow. The gallery extends that workflow under the founder’s agreement above.
- [First-release handoff](relay-first-release.md), **Scope and dependencies** and **Acceptance and verification**. Carries the capture, clipboard, and local-storage boundaries into the gallery. Existing release checks retain their recorded status.
- `louispawaon/relay` at `c3b261e06f6e64ecee8f10f0c92675198658e382`, the local `origin/main` reference. [`extension/storage.js`](../../extension/storage.js) stores one PNG under a fixed key in IndexedDB. [`extension/panel.js`](../../extension/panel.js) owns the preview, saved-state updates, and per-signature actions. [`test/browser.mjs`](../../test/browser.mjs) exercises their current behavior.

## Scope and dependencies

- **Desktop side panel and saved library.** Use the gallery as the main view when there are saved signatures. Show previews in newest-first order and use the saved date to distinguish similar previews. Each entry offers Copy, Download PNG, and Delete. Keep Add signature available and use add and delete for managing the collection.
- **Existing captures and upgrades.** Reuse QR pairing, one image per session, and desktop approval. Keep the gallery available while another capture is pending. On an in-place extension update, show the existing single signature exactly once and preserve its PNG. It can use a plain label because the first build stores no capture date.
- **Privacy and persistence.** Gallery entries live in IndexedDB in the current browser profile. The relay’s role is the temporary transfer of each capture. Copy writes the selected PNG to the system clipboard. Delete removes the selected saved entry, and the OS and destination editors manage copies there.
- **Permitted product work after agreement.** Side-panel gallery, local storage upgrade, per-entry actions and disclosure, browser verification, and the affected spec and README wording. Sync or shared galleries would require a separate product decision about where signatures and their metadata live.
- **Founder decision.** Adopt the thumbnail-and-date gallery with Add and Delete for collection management. The founder approved this scope in chat on 2026-12-13.

## Acceptance and verification

| ID | Scenario | Expected result | Check |
| --- | --- | --- | --- |
| G1 | Open the side panel in a fresh browser profile, then save two different phone captures. | The empty gallery offers Add signature. Each capture appears only after desktop approval. Both saved previews are visible in newest-first order. | Complete two QR captures with distinct drawings and confirm both previews in the gallery. |
| G2 | Update an existing unpacked installation with a saved signature, then reopen Relay and restart the browser. | The earlier PNG appears once and can be copied and downloaded. Newly added entries also survive restart. | Seed the original storage format, upgrade the same extension installation, and compare downloaded PNG bytes before and after. |
| G3 | Copy and download from two distinct entries. | Each action uses the selected entry’s transparent PNG. Copy reports success after the system write. If it fails, the entry remains usable for retry or download. | Paste into a local editor, inspect transparency and entry identity, and compare downloads to the stored PNGs. |
| G4 | Start an additional capture, then cancel, retake, or encounter a failed save. | Previously saved signatures remain available and unchanged. Retake started a fresh pairing at the time of this record; the later [retake session](retake-session.md) change reuses the session. A failed save leaves the current preview available for retry. | Exercise each path with two saved entries and check gallery contents after the operation. |
| G5 | Delete one entry with two side panels open, then delete the final entry. | Only the chosen entry disappears from open panels and stays removed after restart. Deleting the last entry returns the gallery to its empty state. | Verify both panels and the persisted gallery. Confirm the disclosure explains the scope of deletion. |
| G6 | Save a new capture, then use the gallery without network access. | The phone uploads the one encrypted capture. Browsing, copying, downloading, and deleting saved entries work locally. | Inspect the capture request and repeat the gallery actions offline. |

## Completion evidence

- **Status** `ready for founder review`
- **Result** Working tree on `c3b261e`. The gallery is built in `dist/extension/`. Final SHA-256 fingerprints are `26bd46c189587f25a75c125eff35ad6a3ed8ebb80ddbc9db4e8edafacca4e2dc` for `extension/panel.js`, `cdbb54eef3165f772a613e70e18e0eec75d1bb6b6eaff0822186b8cb2139a0ac` for `extension/storage.js`, and `bc12473a24c549f2d95507f620cb226a27b3e0ea6a4f2a1952e9e79737c3d38c` for `test/browser.mjs`.
- **Checks** Baseline `c3b261e` passed 9/9 Node tests. The first gallery test failed against the original single-slot behavior. The final result passed 9/9 Node tests, 4/4 unpacked Chromium checks, build, and `git diff --check`. The HTTPS check used a temporary local TLS proxy. The migration check compared the extension ID and the PNG bytes across the profile reopen.
- **Acceptance evidence** G1 used two distinct QR captures. G2 seeded the original IndexedDB record and verified byte-identical download after migration and restart. G3 pasted each gallery image offline and verified its ink color and alpha, compared downloads byte-for-byte, and retried a failed clipboard write. G4 exercised Retake, Cancel, and an aborted transaction. G5 deleted only the chosen entry across two open panels and verified the last deletion after restart. G6 inspected the sealed retry payload and exercised the gallery offline.
- **Founder acceptance** Pending.
- **Review finding** `gallery_review` reproduced a lost keyboard focus target after deleting the final entry with a preview open. Verdict `fixes required` for panel build `ce430cf`.
- **Fix** Restore focus after the delete transaction releases the Save button. Restore focus to Save after an aborted save so the retry is reachable. Added both cases to the unpacked browser test.
- **Final review** Independent reviewer `gallery_review` passed the focused Chromium focus check against panel build `26bd46c` and reviewed G1–G6. The reviewer accepted the shared per-entry delete transaction, cross-panel deletion check, and restart-after-final-delete check as evidence that deleting one entry persists across restarts. The final browser rerun passed on the same build. Verdict `ready for founder review`.
- **Remaining verification** Physical-device and live Coolify testing were outside this gallery review.
- **Next action** Founder reviews and accepts the gallery build.
