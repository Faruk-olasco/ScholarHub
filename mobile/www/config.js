// ====== ScholarHub mobile configuration ======

// 1) SUPABASE. From your Supabase project: Settings → API.
//    Use the "anon public" key here (it is safe to ship in the app; Row Level Security limits it to read-only).
//    NEVER put the service_role key in the app.
window.SUPABASE_URL = "https://bmoicxrcyxbssgkfzahu.supabase.co";
window.SUPABASE_ANON_KEY = "sb_publishable_qI60qVcNwEW6DUN4Bdztjw_lJaeuijY";

// 2) ADMOB. These are the configured unit IDs; verify each one in the owner's AdMob account before release.
//    The AdMob App ID goes in setup-android.sh / the ADMOB_APP_ID GitHub secret, not here.
window.ADMOB = {
  bannerId: "ca-app-pub-5520099370989885/9429046228",
  bannerEnabled: true,             // bottom banner on ordinary screens and Watch
  bannerInWatch: true,             // reserve room below the immersive feed so the banner never covers video actions/details
  interstitialId: "ca-app-pub-5520099370989885/3405643484",
  interstitialEnabled: true,       // keep the existing interstitial on the original non-Watch placements; Watch is always excluded
  interstitialMinGapMin: 10,       // shared in-session minimum gap across existing interstitial triggers
  nativeId: "ca-app-pub-5520099370989885/2573475753",
  nativeEnabled: false,            // paused pending review of clear ad attribution and slot presentation
  appOpenId: "ca-app-pub-5520099370989885/7829582579",
  appOpenEnabled: true,             // consent-gated; delayed until repeat use; never shown while Watch is active
  testing: false,
};

// The public Worker route already used by the website. CapacitorHttp is enabled in capacitor.config.json
// so native requests use Android's HTTP stack rather than failing WebView CORS checks.
window.WATCH_API_BASE = "https://scholarhub.smartaiintel.com";

// 3) Links shown in the app
window.SHARE_URL = "https://scholarhub.smartaiintel.com";
window.PRIVACY_URL = "https://scholarhub.smartaiintel.com/privacy.html";

// 4) ADMIN. Tap the ScholarHub logo 7 times and enter this PIN to open the admin screen
//    (pull scholarships from a link, see crawl status). Change it!
window.ADMIN_PIN = "2468";
