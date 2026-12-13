# Relay technical spec

*First release and signature gallery · December 13, 2026 · Draft for review*

## Product goal

Use your phone as a signature pad for your computer. Capture a handwritten signature once, register it in the Relay extension, then paste it as a transparent image into Google Docs or another editor that accepts clipboard images. Relay handles the signature from capture through copy. The destination editor handles paste and placement.

The support target is current desktop Chrome and Edge on macOS and Windows, with Safari on iPhone and Chrome on Android for capture. The phone opens a temporary signing page from a QR code. The flow works across different internet connections and runs without an account or mobile app. Validate the first build with unpacked extensions and an HTTPS test deployment. Public store distribution and capacity planning can follow that validation.

## User flow

1. **Request capture.** Open Relay from the browser toolbar, identified by the Relay mark. Choose **Add signature** to display a QR code in the side panel. A browser tab with the document can stay open alongside it.
2. **Sign on the phone.** Scan the code, draw with a finger, and use **Undo** or **Clear** if needed. Tap **Send to computer** when the signature looks right. Enable sending after the first visible mark. The phone capture uses the Precision paper pad and the Scan/Draw/Send stepper. After sending, the phone stays on the session and waits for a possible desktop retake.
3. **Register on desktop.** Preview the signature on the paper card. Choose **Save signature** to open the saved-signature view, or **Retake** to clear the preview and reuse the same session: the phone canvas resets, the QR stays the same, and the five-minute window continues. The saved view offers **Copy signature**, **Download PNG**, **Replace**, and **Delete**, with **All signatures** returning to the gallery. The gallery shows saved signatures newest first in a two-column tile grid; selecting a tile opens its saved view.
4. **Paste where needed.** Choose **Copy signature** in the saved view or the gallery, then paste in the editor with **⌘V** or **Ctrl+V**. **Download PNG** in the saved view saves the same image for editors that accept uploads. The editor supplies sizing and placement controls after paste.
5. **Manage saved signatures.** Choose **New signature** in the gallery to capture another, **Replace** in the saved view to swap the current signature, or **Delete** in either view and confirm. A previous copy in the system clipboard or a document is managed by the OS or destination editor.

## Approaches considered

| Approach | Tradeoff |
| --- | --- |
| **Extension with clipboard paste** | One extension handles capture and storage. A normal paste works across compatible editors and gives the user control of placement. **Selected for the first release.** |
| **Google Docs Editor add-on** | Can insert an inline image at the active cursor. Adds Google authorization and an integration specific to Docs. A candidate for a later release. |

For delivery, Relay sends one finished PNG over HTTPS. This gives the phone immediate local ink feedback and supports networks that let both devices make ordinary HTTPS requests. Streaming strokes would add a live desktop preview and require managing an ongoing connection. The first release uses the finished image and a short-lived relay. [Google Docs Editor add-ons](https://developers.google.com/workspace/add-ons/editors/docs) · [Apps Script cursor image insertion](https://developers.google.com/apps-script/reference/document/position#insertinlineimageimage)

## Components

| Component | Responsibility |
| --- | --- |
| **Manifest V3 desktop extension** | Owns the capture session, generates and displays its QR code, retrieves and decrypts the result, previews and stores the signature, and copies the PNG to the system clipboard on click. Runs in a browser side panel. |
| **Mobile web page** | Draws touch or pen input on a canvas. Keeps stroke history in page memory for undo, exports a tightly cropped PNG with padding and alpha transparency, and encrypts and submits it on **Send to computer**. |
| **HTTPS relay** | Creates short-lived sessions, authorizes upload and retrieval independently, and hands off the encrypted payload. Serves the phone page and keeps temporary session state in a TTL-backed store. |

The extension talks only to the Relay service. The first release has no content scripts or host permissions for document websites. Use the browser’s Clipboard API from the side panel. Verify whether `clipboardWrite` is needed to make the explicit copy action consistent across Chrome and Edge, and request it only if needed. [Chrome side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) · [Edge sidebar](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/sidebar) · [Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events) · [Clipboard image writes](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/write)

## Pairing and delivery

```mermaid
sequenceDiagram
    participant D as Relay extension
    participant R as HTTPS relay
    participant P as Phone browser
    D->>R: Create capture session
    R-->>D: Session ID and separate upload and receive tokens
    D-->>P: QR link with session ID, upload token, and encryption key
    P->>P: Draw, crop, and encrypt PNG
    P->>R: Submit encrypted PNG using upload token
    D->>R: Poll using receive token
    R-->>D: Return encrypted PNG
    D->>D: Decrypt, validate, and show preview
    D->>R: Acknowledge receipt and clear relay payload
    D->>D: Save locally after user approval
```

- The relay generates separate, cryptographically random upload and receive tokens. The extension generates a fresh encryption key for each QR code. The phone reads the key and upload token from the URL fragment and removes the fragment from its visible URL after reading it. The page sends the upload token with its HTTPS request. The decryption key stays on the two clients. The desktop receive token stays in the extension. The QR code grants upload access to anyone who can scan it while it is valid, so registration requires desktop confirmation. [URL fragments](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) · [Web Crypto authenticated encryption](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt)
- Treat the Relay-hosted phone page as trusted capture code. Serve it with first-party scripts and a restrictive content security policy. Client-side encryption protects the image in the upload API and temporary payload store. Access to publish the phone page is security-sensitive because its code handles the original drawing and the session key.
- A session expires after **five minutes**, with one accepted signature. Repeating the same submission after a network failure returns the original acceptance. A different submission to an already-used session is rejected. The extension acknowledges receipt after decryption and validation. Acknowledgment clears the relay payload, while expiry handles interrupted delivery. An expired capture offers a new QR code.
- Pairing runs while the side panel is open. Closing the panel, cancelling, or starting over discards the pending session on desktop. The extension cancels it at the relay when reachable, with expiry as the fallback. The phone keeps the current drawing in memory after a transient upload error so the user can retry while the session is valid.
- The relay bounds request sizes, rate-limits session creation and upload, and keeps credentials, request bodies, and signature images out of logs. The extension validates the decoded PNG size and dimensions before previewing or saving it. The signed document, its URL, and the clipboard contents stay outside this transfer.

## Local storage and copy

The extension stores each gallery PNG as a blob in its origin’s IndexedDB, along with the schema version, pixel dimensions, and saved date. Each save or delete uses one transaction, and pending previews stay in memory. Gallery entries persist across browser restarts and stay within the browser profile. On an in-place upgrade, the first build’s saved signature becomes one gallery entry with its original PNG and a plain label. Open Relay panels in the same profile reflect adds and deletes. Release copy should describe that boundary plainly, including the scope of **Delete** and the fact that **Copy signature** places the selected image on the system clipboard. [Extension storage](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)

Copy `image/png` in response to the desktop click. Confirm success only after the clipboard write resolves. On failure, keep the signature available and offer retry and download. Use PNG alpha for transparency and keep the original aspect ratio when cropping or downscaling. The capture and output dimensions, ink rendering, polling cadence, and hosting provider can be selected during implementation.

## Release acceptance

- **Device coverage.** Test iPhone Safari and Android Chrome against desktop Chrome and Edge on both macOS and Windows. Complete a capture with phone and desktop on different networks.
- **Paste and transparency.** Paste the stored signature into an editable Google Doc and a Google Slides presentation. Over a colored background, the image shows ink and a transparent surround. The result is an editable image object the user can resize. Download yields the same transparent image when clipboard writing or image paste is unavailable. [Google Docs and Slides paste help](https://support.google.com/docs/answer/161768) · [Image upload help](https://support.google.com/docs/answer/97447)
- **Reuse.** Save two signatures, restart the browser, and copy either one without pairing again. Cancelling another capture leaves the gallery intact. Deleting an entry removes only that copy across open panels. Deleting the last entry returns Relay to its empty state after restart. Verify the first build’s stored PNG survives an in-place upgrade and appears once. [Gallery acceptance](oneup/signature-gallery.md#acceptance-and-verification)
- **Failure recovery.** A mistimed scan of an expired QR points the user back to a fresh QR. An interrupted upload can retry with the drawing still present. A lost response or repeated phone tap creates at most one desktop preview. Cancellation clears the pending capture without changing the registered signature.
- **Transfer boundaries.** The phone token cannot retrieve stored bytes, a session cannot retrieve another session’s payload, and the service receives only an encrypted image. Relay payloads clear on acknowledgment or expiry. The release’s store listing and in-product disclosure explain the transfer, local registration, and deletion. [Chrome Web Store user data policy](https://developer.chrome.com/docs/webstore/program-policies/policies)

Future versions can consider direct Docs insertion and live stroke preview. This release covers placing handwritten images for personal use. An identity-verified signing workflow with audit records would have distinct requirements.
