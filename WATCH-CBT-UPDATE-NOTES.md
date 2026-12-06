# Watch + CBT timing additions (based on the local v1.5.7 project)

- Watch: vertical Shorts-style feed for web and mobile, lazy player loading, progressive batches, a 500-item local cache, and a source-only RSS Worker. The feed accepts only YouTube RSS clips but shows no per-video source/platform label.
- Watch Like/Comments/Open shortcuts route through the app browser helper to the original video page; actions happen on that page, not directly inside the Watch feed.
- Mobile ads: Watch keeps the bottom banner, while interstitials are skipped on entry/exit and during Watch; native in-feed/detail ads are paused or omitted, and App Open ads are skipped while Watch is active.
- CBT timing: new starts are accepted from the scheduled opening until three hours later. Each candidate's full `duration_min` is measured from the server-confirmed start; an in-window candidate may submit through their individual deadline even after the shared start window closes.
- Apply the CBT migration only after `schema.sql`, `cbt_complete_upgrade.sql`, and `school_password_and_teacher_portal.sql`; apply `supabase/cbt_individual_start_window.sql` last. It has not been applied, and live Supabase migration state is unknown.
- Existing scholarship/news sharing remains unchanged. No `SHARE_URL`, item share links, share routes, existing Workers, or card bucket setup was changed.
- No GitHub push, Cloudflare deployment, Supabase migration, APK build, or phone test was performed.
