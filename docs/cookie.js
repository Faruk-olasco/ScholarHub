// ScholarHub — Site-Wide Cookie Notice & Ad Network Loader (Infolinks / AdSense Ready)
(function () {
  "use strict";

  // Paste your Infolinks Publisher ID & Website ID here once you sign up at infolinks.com:
  var INFOLINKS_PID = 0;   // e.g. 3412345
  var INFOLINKS_WSID = 0;  // e.g. 0 or your specific website ID

  function loadAdScripts() {
    var mode = "";
    try { mode = localStorage.getItem("sh_cookie_mode") || ""; } catch (e) {}
    if (mode === "essential") return;
    if (INFOLINKS_PID && !window.__shInfolinksLoaded) {
      window.__shInfolinksLoaded = true;
      window.infolinks_pid = INFOLINKS_PID;
      window.infolinks_wsid = INFOLINKS_WSID || 0;
      var s = document.createElement("script");
      s.type = "text/javascript";
      s.async = true;
      s.src = "https://resources.infolinks.com/js/infolinks_main.js";
      document.body.appendChild(s);
    }
  }

  var alreadyAck = false;
  try { alreadyAck = localStorage.getItem("sh_cookie_ok") === "1"; } catch (e) {}

  document.addEventListener("DOMContentLoaded", function () {
    loadAdScripts();
    if (alreadyAck) return;

    var rootPrefix = /\/(app|guides)\//.test(location.pathname) ? "../" : "";
    var bar = document.createElement("div");
    bar.id = "shCookieBar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Cookie notice");
    bar.style.cssText = [
      "position:fixed;left:16px;right:16px;bottom:16px;z-index:9990",
      "max-width:920px;margin:0 auto;background:#0b1a3a;color:#e2e8f0",
      "border:1px solid rgba(56,189,248,.38);border-radius:14px",
      "padding:14px 18px;box-shadow:0 16px 38px rgba(2,6,23,.45)",
      "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px",
      "font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:13.5px;line-height:1.5"
    ].join(";");

    bar.innerHTML =
      '<div style="flex:1 1 480px">' +
        'We use essential browser storage (for your saved scholarships &amp; study plan) and cookies from advertising partners (such as Infolinks &amp; Google) to keep ScholarHub free. ' +
        'See our <a href="' + rootPrefix + 'privacy.html" style="color:#38bdf8;font-weight:700;text-decoration:underline">Privacy &amp; Cookie Policy</a>.' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-shrink:0">' +
        '<button type="button" id="shCookieEssential" style="background:rgba(255,255,255,.1);color:#e2e8f0;border:1px solid rgba(255,255,255,.22);padding:8px 13px;border-radius:9px;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit">Essential Only</button>' +
        '<button type="button" id="shCookieAccept" style="background:#0284c7;color:#fff;border:0;padding:8px 15px;border-radius:9px;font-weight:800;font-size:13px;cursor:pointer;font-family:inherit">Accept All</button>' +
      '</div>';

    function dismiss(mode) {
      try {
        localStorage.setItem("sh_cookie_ok", "1");
        localStorage.setItem("sh_cookie_mode", mode);
      } catch (e) {}
      bar.remove();
      if (mode === "all") loadAdScripts();
    }

    document.body.appendChild(bar);
    var acc = document.getElementById("shCookieAccept");
    var ess = document.getElementById("shCookieEssential");
    if (acc) acc.onclick = function () { dismiss("all"); };
    if (ess) ess.onclick = function () { dismiss("essential"); };
  });
})();
