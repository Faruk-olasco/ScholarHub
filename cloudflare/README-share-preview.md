# ScholarHub single-link share previews

The web and mobile Share actions render the app's own card artwork, upload it to the existing public `cards` Storage bucket, then share **one ScholarHub URL**. The card is not sent as a separate photo attachment.

The Worker returns the opportunity title and description plus the validated app-generated PNG as Open Graph/Twitter metadata to social crawlers. The PNG is proxied from the same ScholarHub host at `/share/image/card/...` with explicit image type/dimensions and public cache headers, rather than linking crawlers directly to Supabase Storage. A normal visitor following that same URL is redirected to the matching ScholarHub item.

Supported routes:

- Scholarships: `/share/s/{id}`
- Jobs, School News, Tech: `/share/n/{jobs|school_news|tech_news}/{id}`
- Forum discussions: `/share/forum/{id}`
- Scheduled CBT sessions: `/share/cbt/{id}`

A share adds a short `?v=` version to the preview URL. The Worker carries that version to both Storage validation reads and `og:image`, avoiding stale CDN copies after the app replaces a card.

## Deploy in Cloudflare

The Worker must be deployed and its route active for `/share/...` links to return preview metadata:

1. In **Cloudflare Dashboard → Workers & Pages**, create a Worker named `scholarhub-share-preview`.
2. Paste the contents of `share-preview-worker.js` into the Worker editor and deploy it.
3. Under **Settings → Variables and Secrets**, add:
   - `SUPABASE_URL` = `https://bmoicxrcyxbssgkfzahu.supabase.co`
   - `SUPABASE_ANON_KEY` = the public/publishable key from `docs/app/config.js` (`window.SUPABASE_ANON_KEY`). Do **not** use a Supabase `service_role` key.
4. Under **Settings → Domains & Routes**, add the route `scholarhub.smartaiintel.com/share/*` in the `smartaiintel.com` zone.
5. Save and deploy. The domain must be proxied through Cloudflare for the route to run.

### Wrangler option

From the repository root, authenticate with Cloudflare, then set the public Supabase key as a Worker secret and deploy:

```sh
npx wrangler login
npx wrangler secret put SUPABASE_ANON_KEY --config cloudflare/wrangler.toml
# Paste the publishable/anon key from docs/app/config.js when prompted.
npx wrangler deploy --config cloudflare/wrangler.toml
```

`SUPABASE_URL` and the route are already set in `wrangler.toml`. The Worker uses only the public Supabase key and read-only public listing/session/forum rows; it never uses the `service_role` key or reads CBT passwords, PINs, answers, or private score sheets.

## Verify after deploying

Try a real item URL, for example:

- `https://scholarhub.smartaiintel.com/share/s/REAL_SCHOLARSHIP_ID`
- `https://scholarhub.smartaiintel.com/share/n/jobs/REAL_JOB_ID`

Use WhatsApp's link preview or request the URL with a crawler User-Agent such as `WhatsApp/2.24` and confirm `og:title`, `og:description`, and `og:image`. A normal browser should be redirected to the matching item route. Scholarship/job/news images are taken from the app-generated PNG in the public `cards` bucket only; a broken or missing generated card is not replaced with the source website's image.

Social platforms cache previews independently. The versioned share URL is intended to request a fresh preview after a new card upload; use a platform's preview debugger/refresh feature where available if it still shows an old cached card.
