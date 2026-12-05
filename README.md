# ScholarHub share-preview upload repair

This package contains a targeted app-side repair. It is **not deployed automatically**. It does not change the existing `scholarhub-preview` Worker or Cloudflare route, and it does not attach a PNG to WhatsApp.

## What changed

- Both app uploaders check the real PNG signature before sending a card to Supabase. A two-byte `{}` object is rejected and is not uploaded.
- The Android share flow waits for the card upload (up to 8 seconds) before sharing the text and query link, matching the first-day GitHub flow. If upload fails, it still shares the link; no standalone image is attached.
- The web portal preserves the browser share gesture, but its background upload now also rejects invalid PNG data.
- Script cache versions were increased so the updated app files are loaded.

## Files in the ZIP

- `docs/app/app.js`
- `docs/app/index.html`
- `mobile/www/app.js`
- `mobile/www/index.html`

## Deployment order

1. In the GitHub `main` branch, update **only** the four files above. Do not replace unrelated files or change the Cloudflare Worker.
2. Wait for the website/Pages deployment to complete so the web portal uses the validated uploader.
3. Build and install a new Android APK containing the updated `mobile/www/` files if you share from the installed Android app. An older installed APK still has its old share code.
4. After the updated sharing code is live/installed, remove the single corrupted Storage object `cards/s/5aad61387cf45d93.png` from Supabase. Do not delete the bucket or the `s` folder. The existing Worker should then fall back to the scholarship's original image unless a valid card is uploaded.
5. Recheck `https://scholarhub.smartaiintel.com/?s=5aad61387cf45d93` and test it in a new WhatsApp chat. The link remains clickable and no image is sent as an attachment.

## Checks already run

- `node --check` passed for both updated JavaScript files.
- The source image URL and the current link metadata were checked separately. This package has not been deployed or tested inside WhatsApp yet.
