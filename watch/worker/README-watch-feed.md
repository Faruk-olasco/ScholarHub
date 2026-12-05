# ScholarHub Watch feed backend (source only)

## Included

- A dedicated Worker that collects public channel RSS entries into a rolling archive of up to 500 video records.
- Forty configured channel sources are polled every six hours using the Cron Trigger in `wrangler-watch.toml`; no YouTube Data API key is required. Channel posting volume varies, so there is no guarantee of 500 new videos per day.
- Public route: `GET /api/watch/feed`. Protected refresh route: `POST /api/watch/admin/sync-youtube`, using `Authorization: Bearer <WATCH_ADMIN_TOKEN>`.
- A KV binding with a placeholder namespace ID. Replace it with a real ID before any deployment.

## External setup still required (not performed)

The Watch Worker, KV namespace, `WATCH_ADMIN_TOKEN` secret, and Cloudflare route scoped only to `scholarhub.smartaiintel.com/api/watch/*` require separate review and authorization. Check the account's existing routes before changing anything. These source files do not deploy or alter Workers, create KV, set secrets, publish the website, or change existing item-sharing links, routes, storage, or the card bucket.

The app shows its built-in clips without the Worker; the rolling archive requires the external setup above. The Watch feed intentionally displays no per-video source/platform badge. The official embedded player may still show its own branding and controls.

The scheduled poll is every six hours at 00:00, 06:00, 12:00 and 18:00 UTC (01:00, 07:00, 13:00 and 19:00 in Lagos). No database migration is required for Watch.
