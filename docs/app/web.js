/* ScholarHub Web Portal Controller: natural desktop nav sync, deep-links & Android -> Play Store redirect */
(function () {
  const PLAY_URL = "https://play.google.com/store/apps/details?id=com.scholarhub.app";

  function detectAndroid() {
    const ua = navigator.userAgent || "";
    if (/mediapartners|adsbot|google-inspectiontool|googleother|googlebot|bingbot|crawler|spider|lighthouse|headlesschrome/i.test(ua)) return false;
    if (/Android/i.test(ua)) return true;
    if (navigator.userAgentData && /Android/i.test(navigator.userAgentData.platform || "")) return true;
    if (/Linux (armv|aarch64)/i.test(navigator.platform || "") && navigator.maxTouchPoints > 0) return true;
    return false;
  }
  const qp = new URLSearchParams(location.search);
  const directCbtExam = (qp.get("cbt") || "").toUpperCase();
  const isDirectSchoolCbt = directCbtExam === "SCHOOL" || directCbtExam === "UNIV";
  const isAndroidWeb = !isNative && detectAndroid() && !isDirectSchoolCbt;

  function redirectToPlay(ev) {
    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    }
    window.location.href = PLAY_URL;
  }

  // Android visitors: let the whole portal & live cards render naturally, and redirect to Google Play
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
      ".fm-tcard",
      "#fmNewBtn",
      "[data-tab='saved']",
      "[data-tab='plan']",
      "[data-dnav='saved']",
      "[data-dnav='plan']",
      "#alertsBtn",
      "#deskAlertsBtn"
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
  function syncNavUI() {
    if (typeof state === "undefined") return;
    if (listEl) {
      const multiCol = state.tab !== "cbt" && state.tab !== "plan" && state.tab !== "forum" && state.tab !== "watch";
      listEl.classList.toggle("grid-ok", multiCol);
    }
    document.querySelectorAll("[data-dnav]").forEach((btn) => {
      btn.classList.toggle("on", btn.dataset.dnav === state.tab);
    });
  }

  function switchWebSection(target, extra) {
    if (typeof state === "undefined") return;
    extra = extra || {};
    if (isAndroidWeb && (target === "saved" || target === "plan")) {
      redirectToPlay();
      return;
    }
    if (target === "jobs") {
      const jb = document.getElementById("jobsBtn");
      if (jb) jb.click();
    } else if (target === "forum") {
      if (!isAndroidWeb && extra.topicId && window.FORUM && FORUM.openTopic) {
        FORUM.openTopic(extra.topicId);
        state.tab = "forum";
        document.querySelectorAll(".tabs [data-tab]").forEach((x) => x.classList.remove("on"));
        if (typeof setMode === "function") setMode();
        if (typeof load === "function") load();
      } else {
        const fb = document.getElementById("forumBtn");
        if (fb) fb.click();
      }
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
    } else {
      const tb = document.querySelector(`.tabs [data-tab="${target}"]`);
      if (tb) tb.click();
    }
    syncNavUI();
  }

  // Wire Desktop Top Navigation Buttons
  document.querySelectorAll("[data-dnav]").forEach((btn) => {
    btn.onclick = (e) => {
      const t = btn.dataset.dnav;
      if (isAndroidWeb && (t === "saved" || t === "plan")) return redirectToPlay(e);
      switchWebSection(t);
    };
  });

  const deskBell = document.getElementById("deskAlertsBtn");
  if (deskBell) {
    deskBell.onclick = (e) => {
      if (isAndroidWeb) return redirectToPlay(e);
      const ab = document.getElementById("alertsBtn");
      if (ab) ab.click();
    };
  }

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

  document.addEventListener("click", () => setTimeout(syncNavUI, 30));
  syncNavUI();

  // Apply URL parameters (?tab=..., ?n=..., ?cbt=..., ?s=...)
  if (isAndroidWeb && (qp.get("s") || qp.get("n"))) {
    redirectToPlay();
    return;
  }
  const initTab = qp.get("tab");
  const initCbt = qp.get("cbt");
  const initForum = qp.get("forum");
  const initN = qp.get("n");
  if (initForum) {
    setTimeout(() => switchWebSection("forum", { topicId: +initForum }), 120);
  } else if (initCbt) {
    setTimeout(() => switchWebSection("cbt", { exam: initCbt.toUpperCase(), school: qp.get("school") || "" }), 120);
  } else if (initTab) {
    setTimeout(() => switchWebSection(initTab), 80);
  }
  if (initN && !isAndroidWeb) {
    setTimeout(() => openSharedNewsOnWeb(initN), 250);
  }
})();
