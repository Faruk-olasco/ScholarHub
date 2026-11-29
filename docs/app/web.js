/* ScholarHub Web Bridge: deep-links, parent-page tab switching, desktop grid & Android -> Play Store card redirect */
(function () {
  const PLAY_URL = "https://play.google.com/store/apps/details?id=com.scholarhub.app";

  function detectAndroid() {
    const ua = navigator.userAgent || "";
    if (/googlebot|bingbot|crawler|spider|lighthouse/i.test(ua)) return false;
    if (/Android/i.test(ua)) return true;
    if (navigator.userAgentData && /Android/i.test(navigator.userAgentData.platform || "")) return true;
    if (/Linux (armv|aarch64)/i.test(navigator.platform || "") && navigator.maxTouchPoints > 0) return true;
    return false;
  }
  const isAndroidWeb = !isNative && detectAndroid();

  function redirectToPlay(ev) {
    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    }
    try {
      window.top.location.href = PLAY_URL;
    } catch (e) {
      window.location.href = PLAY_URL;
    }
  }

  if (window.self !== window.top) document.body.classList.add("is-embedded");

  // Android web visitors: let the live feed & CBT cards load visibly, and redirect to Google Play
  // the moment they tap ANY card, filter, bookmark, CBT category, or test action!
  if (isAndroidWeb) {
    const ANDROID_BLOCK_SEL = [
      ".card",
      ".ncard",
      ".star",
      "#more",
      "#filtersBtn",
      ".ann button",
      ".cb-ex",
      ".cb-next",
      ".cb-card",
      "[data-start]",
      "[data-review]",
      ".cb-act",
      ".cb-cand",
      ".cb-btn",
      ".cb-test",
      "[data-tab='saved']",
      "[data-tab='plan']",
      "#alertsBtn"
    ].join(", ");

    document.addEventListener("click", (ev) => {
      const hit = ev.target && ev.target.closest && ev.target.closest(ANDROID_BLOCK_SEL);
      if (hit) redirectToPlay(ev);
    }, true);

    // Guard against 00:00 countdown auto-start launching a test on Android web
    const obs = new MutationObserver(() => {
      if (document.body.classList.contains("cbt-test") || document.getElementById("cbChkGo")) {
        redirectToPlay();
      }
    });
    obs.observe(document.body, { attributes: true, childList: true, subtree: true });
  }

  const listEl = document.getElementById("list");
  function syncGridClass() {
    if (!listEl || typeof state === "undefined") return;
    const twoCol = state.tab !== "cbt" && state.tab !== "plan";
    listEl.classList.toggle("grid-ok", twoCol);
  }

  function switchWebSection(target, extra) {
    if (typeof state === "undefined") return;
    extra = extra || {};
    if (target === "jobs") {
      const jb = document.getElementById("jobsBtn");
      if (jb) jb.click();
    } else if (target === "cbt") {
      if (!isAndroidWeb && extra.exam && window.CBT && CBT.open) {
        CBT.open(extra.exam, extra.school || "");
        state.tab = "cbt";
        document.querySelectorAll(".tabs [data-tab]").forEach((x) => x.classList.remove("on"));
        if (typeof setMode === "function") setMode();
        if (typeof load === "function") load();
      } else {
        const cb = document.getElementById("cbtBtn");
        if (cb) cb.click();
      }
    } else if (isAndroidWeb && (target === "saved" || target === "plan")) {
      redirectToPlay();
      return;
    } else {
      const tb = document.querySelector(`.tabs [data-tab="${target}"]`);
      if (tb) tb.click();
    }
    syncGridClass();
  }

  // Listen for instant tab-switch commands from the parent ScholarHub homepage
  window.addEventListener("message", (ev) => {
    const d = ev && ev.data;
    if (!d || d.type !== "scholarhub:tab") return;
    if (!isAndroidWeb && d.sId && typeof openById === "function") {
      switchWebSection("all");
      setTimeout(() => openById(d.sId), 150);
      return;
    }
    if (!isAndroidWeb && d.nRef) {
      openSharedNewsOnWeb(d.nRef);
      return;
    }
    switchWebSection(d.tab || "all", d);
  });

  // Open shared ?n=<table:id> items on non-Android web
  async function openSharedNewsOnWeb(ref) {
    if (isAndroidWeb) return;
    const parts = String(ref || "").split(":");
    const table = parts[0], id = parts[1];
    const tab = table === "tech_news" ? "tech" : table === "jobs" ? "jobs" : "news";
    if (!id || typeof NEWS_TABS === "undefined" || !NEWS_TABS[tab]) return;
    try {
      const r = await api("/" + table + "?select=" + NEWS_TABS[tab].cols + "&id=eq." + encodeURIComponent(id));
      const it = r.items && r.items[0];
      if (!it) return;
      switchWebSection(tab);
      setTimeout(() => { if (typeof openNewsDetail === "function") openNewsDetail(it); }, 200);
    } catch (e) {}
  }

  // Enhance Notifications sheet on iPhone / iPad / Desktop browsers
  const alertsHint = document.getElementById("nHint");
  if (alertsHint && !isNative) {
    const box = document.createElement("div");
    box.className = "web-install-box";
    box.innerHTML = `
      <b>📱 Using iPhone, iPad, or PC?</b>
      On iPhone/iPad Safari, tap <b>Share</b> → <b>Add to Home Screen</b> to save ScholarHub as a full-screen app icon. You can also join our WhatsApp channel for instant alerts, or install the Android app on Google Play.
      <div class="web-install-links">
        <a class="wa" href="https://chat.whatsapp.com/DhVUXvIO8GZBoWsCw4IR0t" target="_blank" rel="noopener">Join WhatsApp Alerts ↗</a>
        <a href="https://play.google.com/store/apps/details?id=com.scholarhub.app" target="_blank" rel="noopener">Google Play (Android) ↗</a>
      </div>`;
    alertsHint.insertAdjacentElement("afterend", box);
  }

  document.addEventListener("click", () => setTimeout(syncGridClass, 30));
  syncGridClass();

  // Apply URL parameters (?tab=..., ?n=..., ?cbt=...)
  const qp = new URLSearchParams(location.search);
  if (isAndroidWeb && (qp.get("s") || qp.get("n"))) {
    redirectToPlay();
    return;
  }
  const initTab = qp.get("tab");
  const initCbt = qp.get("cbt");
  const initN = qp.get("n");
  if (initCbt) {
    setTimeout(() => switchWebSection("cbt", { exam: initCbt.toUpperCase(), school: qp.get("school") || "" }), 120);
  } else if (initTab) {
    setTimeout(() => switchWebSection(initTab), 80);
  }
  if (initN && !isAndroidWeb) {
    setTimeout(() => openSharedNewsOnWeb(initN), 250);
  }
})();
