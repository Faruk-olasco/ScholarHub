// ScholarHub — Nairaland-Style Student & Youth Forum (Zero-Bloat + Local Thread Cache + Google Play UGC Compliant)
// Loaded after app.js; renders inside #list when state.tab === "forum".
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const FSB_BASE = () => ((window.FORUM_SUPABASE_URL || window.SUPABASE_URL || "").replace(/\/$/, ""));
  const FSB_KEY = () => (window.FORUM_SUPABASE_ANON_KEY || window.SUPABASE_ANON_KEY || "");
  const fmNativeSlot = (key) => (typeof nativeFeed !== "undefined" && nativeFeed ? `<div class="fm-card ad-slot"><capacitor-admob-native feed-id="list" slot-key="fm-${esc(key)}" style="display:block;height:300px"></capacitor-admob-native></div>` : "");

  const BOARDS = [
    { id: "all",          name: "Front Page",            icon: "\ud83d\udd25", color: "#6d28d9" },
    { id: "scholarships", name: "Scholarships",          icon: "\ud83c\udf93", color: "#0284c7" },
    { id: "exams",        name: "JAMB / WAEC / Post-UTME", icon: "\ud83d\udcdd", color: "#166534" },
    { id: "campus",       name: "Campus Gist",           icon: "\ud83c\udfeb", color: "#0f766e" },
    { id: "jobs_tech",    name: "Jobs, NYSC & Tech",     icon: "\ud83d\udcbc", color: "#be185d" },
    { id: "lifestyle",    name: "Lifestyle & Wellness",  icon: "\ud83c\udf3f", color: "#059669" },
    { id: "sports",       name: "Sports",                icon: "\u26bd",       color: "#b45309" },
    { id: "general",      name: "General Lounge",        icon: "\ud83d\udcac", color: "#4f46e5" },
  ];
  const boardMeta = (id) => BOARDS.find((b) => b.id === id) || BOARDS[BOARDS.length - 1];

  const LS = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };

  function devId() {
    let d = LS.get("cbt:dev", "");
    if (!d) { d = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); LS.set("cbt:dev", d); }
    return d;
  }

  function myNick() {
    const fn = LS.get("forum:nick", "");
    if (fn) return fn;
    const cp = LS.get("cbt:profile", null);
    return (cp && cp.name ? String(cp.name).split(/\s+/)[0] : "").slice(0, 32);
  }
  function saveNick(v) {
    const clean = String(v || "").replace(/\s+/g, " ").trim().slice(0, 32);
    if (clean) LS.set("forum:nick", clean);
    return clean;
  }

  const rulesAccepted = () => !!LS.get("forum:rules_ok", false);
  const acceptRules = () => LS.set("forum:rules_ok", true);
  const likedSet = () => new Set(LS.get("forum:likes", []));
  function toggleLocalLike(key) {
    const arr = LS.get("forum:likes", []);
    const idx = arr.indexOf(key);
    let delta = 1;
    if (idx >= 0) { arr.splice(idx, 1); delta = -1; }
    else { arr.unshift(key); if (arr.length > 400) arr.length = 400; }
    LS.set("forum:likes", arr);
    return delta;
  }
  const blockedMap = () => LS.get("forum:blocked", {}); // { [author_tag]: author_name }
  function blockAuthor(tag, name) {
    if (!tag) return;
    const m = blockedMap(); m[tag] = name || "User"; LS.set("forum:blocked", m);
  }
  function clearBlocked() { LS.set("forum:blocked", {}); }

  function timeAgo(iso) {
    if (!iso) return "just now";
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return "just now";
    const m = Math.floor(s / 60);
    if (m < 60) return m + "m ago";
    const h = Math.floor(m / 60);
    if (h < 24) return h + "h ago";
    const d = Math.floor(h / 24);
    if (d < 14) return d + "d ago";
    return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" });
  }

  function formatBodyHtml(raw) {
    // Safe escaped text with paragraph breaks and @handle highlighting
    return esc(raw || "")
      .replace(/(@[A-Za-z0-9_.-]{2,32}(?:\s*\(#\d+\))?:?)/g, '<b class="fm-mention">$1</b>')
      .replace(/\n{2,}/g, "</p><p>")
      .replace(/\n/g, "<br>");
  }

  // Keep a small offline phone cache of topics & up to 25 recently read threads (never grows large on phone either)
  function saveThreadCache(tid, topic, replies) {
    const map = LS.get("forum:tcache", {});
    map[tid] = { topic, replies, t: Date.now() };
    const keys = Object.keys(map).sort((a, b) => (map[b].t || 0) - (map[a].t || 0));
    keys.slice(25).forEach((k) => delete map[k]);
    LS.set("forum:tcache", map);
  }
  function getThreadCache(tid) {
    const map = LS.get("forum:tcache", {});
    return map[tid] || null;
  }

  async function fGet(path) {
    const r = await fetch(FSB_BASE() + "/rest/v1" + path, {
      headers: { apikey: FSB_KEY(), Authorization: "Bearer " + FSB_KEY(), Accept: "application/json" },
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function fRpc(fn, payload) {
    const r = await fetch(FSB_BASE() + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        apikey: FSB_KEY(),
        Authorization: "Bearer " + FSB_KEY(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload || {}),
    });
    if (r.status === 404) return { ok: false, _notInstalled: true, error: "Forum database table is not installed yet. Run supabase/forum_zero_bloat_setup.sql in Supabase SQL Editor." };
    const data = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, error: (data && (data.message || data.error)) || ("Error " + r.status) };
    return data || { ok: false };
  }

  const FALLBACK_TOPICS = [
    { id: -1, board: "general", title: "Welcome to ScholarHub Forum! Introduce Yourself, Your School or Dream Goal", body: "Welcome to the ScholarHub Community Lounge! Whether you are preparing for JAMB/WAEC, studying at a Nigerian university/polytechnic, hunting for fully funded scholarships abroad, or serving in NYSC \u2014 drop a quick hello below!", author_name: "ScholarHub_Mod", author_tag: "u_official", pinned: true, likes_count: 12, replies_count: 2, last_author: "Chidinma_UNILAG", created_at: new Date(Date.now() - 3600000).toISOString(), last_post_at: new Date(Date.now() - 900000).toISOString() },
    { id: -2, board: "exams", title: "JAMB 2026 Novel \"The Lekki Headmaster\" \u2014 Key Characters & Questions Thread", body: "Let's share the trickiest questions and memorable scenes from Kabir Alabi Garba's \"The Lekki Headmaster\" (Mr. Bepo Adewale, Stardom Schools, Mrs. Ibidun Gloss, Seri, Badagry Slave Museum, and the airport ending).", author_name: "UTME_300Plus", author_tag: "u_seed0003", pinned: false, likes_count: 9, replies_count: 1, last_author: "Musa_ABU", created_at: new Date(Date.now() - 7200000).toISOString(), last_post_at: new Date(Date.now() - 1800000).toISOString() },
    { id: -3, board: "scholarships", title: "Documents You Should Have Scanned & Ready Before Any Fully Funded Scholarship Opens", body: "Having your academic CV, unofficial transcript, international passport data page, and 2 academic referees ready ahead of time saves weeks of panic. Ask any SOP or cold-email question here!", author_name: "GradScholar_NG", author_tag: "u_seed0005", pinned: false, likes_count: 15, replies_count: 1, last_author: "Zainab_OAU", created_at: new Date(Date.now() - 10800000).toISOString(), last_post_at: new Date(Date.now() - 2400000).toISOString() },
    { id: -4, board: "lifestyle", title: "Student Lifestyle & Daily Balance: Rest, Budget Meals, Fitness & Staying Productive", body: "Juggling lectures, night study, and daily routines takes smart habits. Share your favorite quick student meals, workout routines, sleep schedules, and productivity tips!", author_name: "Tolu_Lifestyle", author_tag: "u_seed0010", pinned: false, likes_count: 8, replies_count: 1, last_author: "Ada_Fitness", created_at: new Date(Date.now() - 14400000).toISOString(), last_post_at: new Date(Date.now() - 3000000).toISOString() },
  ];

  const S = {
    board: "all",
    q: "",
    view: "list",          // 'list' | 'new' | 'thread'
    topics: [],
    loaded: false,
    usingFallback: false,
    curTid: null,
    curTopic: null,
    curReplies: [],
    draftReply: "",
    newImg: "",
    newImgKb: 0,
    replyImg: "",
    replyImgKb: 0,
    err: "",
  };

  // Bounded in-memory media cache (keeps localStorage lean & fast)
  const memMedia = new Map();
  function cacheMedia(id, dataUrl) {
    if (!id || !dataUrl) return;
    memMedia.delete(id);
    memMedia.set(id, dataUrl);
    if (memMedia.size > 40) {
      const oldest = memMedia.keys().next().value;
      memMedia.delete(oldest);
    }
  }

  async function fetchMissingMedia(ids) {
    const need = [...new Set((ids || []).filter((x) => x && !memMedia.has(x)))];
    if (!need.length) return;
    try {
      const rows = await fGet(`/forum_media?id=in.(${need.join(",")})&select=id,data_url`);
      (rows || []).forEach((m) => cacheMedia(m.id, m.data_url));
    } catch (e) {}
  }

  // Client-side smart compressor: turns any raw phone photo (even 8-12 MB) into a crisp ~30-45 KB image for questions/workings
  function compressForumImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//i.test(file.type || "")) return reject(new Error("Please select an image file (JPG, PNG, or WebP)."));
      if (file.size > 18 * 1024 * 1024) return reject(new Error("Image is too large (max 18 MB)."));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image file."));
      reader.onload = () => {
        const im = new Image();
        im.onerror = () => reject(new Error("Unsupported image format. Try a standard screenshot or JPG/PNG photo."));
        im.onload = () => {
          const encodeAt = (maxDim, q, mime) => {
            let w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
            if (!w || !h) throw new Error("Invalid image dimensions.");
            if (w > maxDim || h > maxDim) {
              if (w >= h) { h = Math.max(1, Math.round((h * maxDim) / w)); w = maxDim; }
              else { w = Math.max(1, Math.round((w * maxDim) / h)); h = maxDim; }
            }
            const c = document.createElement("canvas");
            c.width = w; c.height = h;
            const ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(im, 0, 0, w, h);
            return c.toDataURL(mime, q);
          };
          try {
            const attempts = [
              [960, 0.72, "image/webp"],
              [960, 0.68, "image/jpeg"],
              [900, 0.56, "image/webp"],
              [900, 0.54, "image/jpeg"],
              [780, 0.46, "image/jpeg"],
              [660, 0.40, "image/jpeg"],
            ];
            for (const [dim, q, mime] of attempts) {
              const out = encodeAt(dim, q, mime);
              if (/^data:image\/(webp|jpeg);base64,/.test(out) && out.length <= 64000) {
                const kb = Math.max(1, Math.round((out.length * 0.75) / 1024));
                return resolve({ dataUrl: out, kb });
              }
            }
            reject(new Error("Photo is too detailed to compress cleanly. Try cropping closer to the question."));
          } catch (err) {
            reject(new Error("Could not process image on this device."));
          }
        };
        im.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function openLightbox(src) {
    if (!src) return;
    let lb = document.getElementById("fmLightbox");
    if (lb) lb.remove();
    lb = document.createElement("div");
    lb.id = "fmLightbox";
    lb.className = "fm-lb";
    lb.innerHTML = `<button type="button" class="fm-lb-close" aria-label="Close image">\u2715 Close</button><div class="fm-lb-in"><img src="${esc(src)}" alt="Full size forum attachment"></div>`;
    lb.onclick = (ev) => { if (ev.target === lb || ev.target.classList.contains("fm-lb-close") || ev.target.classList.contains("fm-lb-in")) lb.remove(); };
    document.body.appendChild(lb);
  }

  function postImgHtml(mediaId) {
    if (!mediaId) return "";
    const src = memMedia.get(mediaId);
    if (!src) return "";
    return `<div class="fm-img-wrap"><img class="fm-img" src="${esc(src)}" data-zoom-img="1" alt="Attached question or diagram" loading="lazy"><span class="fm-zoom-hint">\ud83d\udd0d Tap image to zoom</span></div>`;
  }

  const root = () => $("#list");
  const getAdminPin = () => (typeof adminPin !== "undefined" && adminPin ? adminPin : "");

  async function loadTopics(force) {
    if (S.loaded && !force) return;
    try {
      let rows;
      try {
        rows = await fGet("/forum_topics?select=id,board,title,body,author_name,author_tag,pinned,likes_count,replies_count,last_author,media_id,created_at,last_post_at&order=pinned.desc,last_post_at.desc&limit=120");
      } catch (e1) {
        rows = await fGet("/forum_topics?select=id,board,title,body,author_name,author_tag,pinned,likes_count,replies_count,last_author,created_at,last_post_at&order=pinned.desc,last_post_at.desc&limit=120");
      }
      S.topics = rows || [];
      S.usingFallback = false;
      LS.set("forum:list_cache", S.topics);
    } catch (e) {
      const cached = LS.get("forum:list_cache", null);
      if (cached && cached.length) { S.topics = cached; S.usingFallback = false; }
      else { S.topics = FALLBACK_TOPICS; S.usingFallback = true; }
    }
    S.loaded = true;
  }

  async function show(force) {
    document.body.classList.add("mode-forum");
    if ($("#more")) $("#more").classList.add("hidden");
    if (!S.loaded || force) root().innerHTML = '<div class="loading">Loading forum topics\u2026</div>';
    await loadTopics(!!force);
    if (S.view === "thread" && S.curTid) return openThread(S.curTid, !!force);
    render();
  }

  function render() {
    if (typeof state !== "undefined" && state.tab !== "forum") return;
    if (S.view === "new") return renderNewTopic();
    if (S.view === "thread" && S.curTopic) return renderThread();
    S.view = "list";
    renderList();
  }

  function rulesBoxHtml() {
    if (rulesAccepted()) return "";
    return `<div class="fm-rules">
      <b>\ud83d\udee1 ScholarHub Community Rules (Required once)</b>
      <p>Keep discussions helpful and respectful. No scam links, WhatsApp/Telegram spam, exam malpractice ("expo/runz"), hate speech, harassment, or adult content. Posts reported by 3 members are automatically hidden.</p>
      <label class="fm-rules-chk"><input type="checkbox" id="fmAgreeChk"> <span>I agree to abide by the ScholarHub Community Guidelines</span></label>
    </div>`;
  }

  function renderList() {
    const blocked = blockedMap();
    const blockedCnt = Object.keys(blocked).length;
    const q = S.q.trim().toLowerCase();
    let list = S.topics.filter((t) => !blocked[t.author_tag]);
    if (S.board !== "all") list = list.filter((t) => t.board === S.board);
    if (q) list = list.filter((t) => String(t.title || "").toLowerCase().includes(q) || String(t.body || "").toLowerCase().includes(q) || String(t.author_name || "").toLowerCase().includes(q));

    const bm = boardMeta(S.board);
    root().innerHTML = `<div class="fm-wrap">
      <div class="fm-hero">
        <div>
          <div class="fm-eyebrow">\ud83d\udd25 SCHOLARHUB STUDENT &amp; YOUTH FORUM</div>
          <h2>${S.board === "all" ? "Front Page \u00b7 Hot Topics" : esc(bm.icon + " " + bm.name)}</h2>
          <p>Create topics, ask questions, share admission/scholarship updates, and contribute like Nairaland.</p>
        </div>
        <button type="button" class="fm-create-btn" id="fmNewBtn">+ Create Topic</button>
      </div>

      <div class="fm-boards" role="tablist">
        ${BOARDS.map((b) => `<button type="button" class="fm-bchip${S.board === b.id ? " on" : ""}" data-board="${b.id}" style="${S.board === b.id ? `background:${b.color};border-color:${b.color};color:#fff` : ""}">${b.icon} ${esc(b.name)}</button>`).join("")}
      </div>

      <div class="fm-bar">
        <input id="fmSearch" type="search" placeholder="Search topics or @author\u2026" value="${esc(S.q)}">
        <button type="button" class="fm-ref-btn" id="fmRefList" title="Refresh topics">\u21bb</button>
        ${blockedCnt ? `<button type="button" class="fm-unblk-btn" id="fmUnblockBtn" title="Unmute blocked users">\ud83d\udeab ${blockedCnt} muted</button>` : ""}
      </div>

      <div class="fm-list">
        ${list.length ? list.map((t, idx) => {
          const b = boardMeta(t.board);
          const hot = (t.replies_count || 0) >= 5;
          const preview = String(t.body || "").replace(/\s+/g, " ").trim().slice(0, 125);
          const ad = idx > 0 && idx % 4 === 0 ? fmNativeSlot("list-" + S.board + "-" + t.id) : "";
          return `${ad}<article class="fm-tcard${t.pinned ? " pinned" : ""}" data-tid="${t.id}">
            <div class="fm-tmeta-top">
              ${t.pinned ? '<span class="fm-pill pin">\ud83d\udccc Pinned</span>' : ""}
              ${hot ? '<span class="fm-pill hot">\ud83d\udd25 Hot</span>' : ""}
              ${t.media_id ? '<span class="fm-pill img">\ud83d\udcf7 Photo</span>' : ""}
              <span class="fm-pill brd" style="color:${b.color};border-color:${b.color}33;background:${b.color}12">${b.icon} ${esc(b.name)}</span>
              <span class="fm-time">${timeAgo(t.last_post_at || t.created_at)}</span>
            </div>
            <h3 class="fm-ttitle">${esc(t.title)}</h3>
            <p class="fm-tsnip">${esc(preview)}${String(t.body || "").length > 125 ? "\u2026" : ""}</p>
            <div class="fm-tfoot">
              <span>by <b>@${esc(t.author_name)}</b>${t.replies_count && t.last_author ? ` \u00b7 last by <b>@${esc(t.last_author)}</b>` : ""}</span>
              <span class="fm-counts"><span>\ud83d\udcac ${t.replies_count || 0}</span><span>\u2764\ufe0f ${t.likes_count || 0}</span></span>
            </div>
          </article>`;
        }).join("") : `<div class="fm-empty">No topics in this board match yet. Tap <b>+ Create Topic</b> above to start the conversation!</div>`}
      </div>

      <div class="fm-foot-note">
        \u2139\ufe0f Community-contributed posts \u00b7 Active discussions keep all past comments intact; inactive threads auto-archive after 14 days to keep ScholarHub fast. Use \ud83d\udea9 Report on any inappropriate post.
      </div>
    </div>`;

    $("#fmNewBtn").onclick = () => { S.err = ""; S.view = "new"; render(); window.scrollTo(0, 0); };
    $("#fmRefList").onclick = async () => {
      $("#fmRefList").textContent = "\u2026";
      await loadTopics(true);
      renderList();
    };
    const ub = $("#fmUnblockBtn");
    if (ub) ub.onclick = () => { if (confirm("Unmute all muted forum users on this device?")) { clearBlocked(); renderList(); } };
    const srch = $("#fmSearch");
    if (srch) {
      srch.oninput = () => {
        S.q = srch.value;
        const pos = srch.selectionStart;
        renderList();
        const s2 = $("#fmSearch"); if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch (e) {} }
      };
    }
    root().querySelectorAll("[data-board]").forEach((btn) => {
      btn.onclick = () => { S.board = btn.dataset.board; renderList(); };
    });
    root().querySelectorAll("[data-tid]").forEach((card) => {
      card.onclick = () => {
        try { if (typeof maybeInterstitial === "function") maybeInterstitial(); } catch (e) {}
        openThread(+card.dataset.tid, false);
      };
    });
  }

  function renderNewTopic() {
    const defBoard = S.board === "all" ? "general" : S.board;
    root().innerHTML = `<div class="fm-wrap">
      <div class="fm-crumb">
        <button type="button" class="fm-back" id="fmBackList">\u2039 Back</button>
        <span>Start a New Forum Topic</span>
      </div>
      <div class="fm-card">
        ${rulesBoxHtml()}
        <div class="fm-err" id="fmNewErr" style="${S.err ? "display:block" : "display:none"}">${esc(S.err)}</div>

        <label class="fm-lbl" for="fmNick">Your Display Name / Nickname</label>
        <input id="fmNick" class="fm-inp" type="text" maxlength="32" placeholder="e.g. Pelumi_UI or Chidinma" value="${esc(myNick())}">

        <label class="fm-lbl" for="fmBoardSel">Select Section / Board</label>
        <select id="fmBoardSel" class="fm-inp">
          ${BOARDS.filter((b) => b.id !== "all").map((b) => `<option value="${b.id}" ${b.id === defBoard ? "selected" : ""}>${b.icon} ${esc(b.name)}</option>`).join("")}
        </select>

        <label class="fm-lbl" for="fmTitle">Topic Headline <small id="fmTitleCnt">(0 / 120)</small></label>
        <input id="fmTitle" class="fm-inp" type="text" maxlength="120" placeholder="Write a clear, catchy headline so people join in\u2026">

        <label class="fm-lbl" for="fmBody">Opening Message <small id="fmBodyCnt">(0 / 1200)</small></label>
        <textarea id="fmBody" class="fm-ta" rows="5" maxlength="1200" placeholder="Share your question, gist, tip, or discussion starter\u2026"></textarea>

        <div class="fm-attach-row">
          <input type="file" id="fmNewFile" accept="image/*" hidden>
          <button type="button" class="fm-attach-btn" id="fmNewPickBtn">\ud83d\udcf7 Attach Question / Photo (Optional)</button>
          <div class="fm-attach-prev" id="fmNewPrev" style="${S.newImg ? "display:flex" : "display:none"}">
            <img id="fmNewPrevImg" src="${esc(S.newImg)}" alt="Preview">
            <span>\ud83d\udcf7 Photo ready (${S.newImgKb} KB)</span>
            <button type="button" id="fmNewClrImg">\u2715 Remove</button>
          </div>
        </div>

        <div class="fm-actions">
          <button type="button" class="fm-btn-ghost" id="fmCancelNew">Cancel</button>
          <button type="button" class="fm-btn-pri" id="fmSubmitNew">Publish Topic \u2192</button>
        </div>
      </div>
    </div>`;

    const showErr = (m) => { const b = $("#fmNewErr"); b.textContent = m || ""; b.style.display = m ? "block" : "none"; };
    $("#fmBackList").onclick = () => { S.newImg = ""; S.newImgKb = 0; S.view = "list"; render(); };
    $("#fmCancelNew").onclick = () => { S.newImg = ""; S.newImgKb = 0; S.view = "list"; render(); };
    const tInp = $("#fmTitle"), bInp = $("#fmBody");
    tInp.oninput = () => { $("#fmTitleCnt").textContent = `(${tInp.value.length} / 120)`; };
    bInp.oninput = () => { $("#fmBodyCnt").textContent = `(${bInp.value.length} / 1200)`; };

    const newFile = $("#fmNewFile"), pickBtn = $("#fmNewPickBtn"), prevBox = $("#fmNewPrev"), prevImg = $("#fmNewPrevImg");
    pickBtn.onclick = () => newFile.click();
    newFile.onchange = async () => {
      const f = newFile.files && newFile.files[0];
      if (!f) return;
      pickBtn.disabled = true; pickBtn.textContent = "\u23f3 Compressing photo\u2026";
      showErr("");
      try {
        const res = await compressForumImage(f);
        S.newImg = res.dataUrl; S.newImgKb = res.kb;
        prevImg.src = res.dataUrl;
        prevBox.querySelector("span").textContent = `\ud83d\udcf7 Photo ready (${res.kb} KB)`;
        prevBox.style.display = "flex";
      } catch (err) {
        showErr(err.message || "Could not attach image.");
      } finally {
        pickBtn.disabled = false; pickBtn.textContent = "\ud83d\udcf7 Attach Question / Photo (Optional)";
        newFile.value = "";
      }
    };
    $("#fmNewClrImg").onclick = () => { S.newImg = ""; S.newImgKb = 0; prevBox.style.display = "none"; prevImg.src = ""; };

    $("#fmSubmitNew").onclick = async () => {
      if (!rulesAccepted()) {
        const chk = $("#fmAgreeChk");
        if (!chk || !chk.checked) { showErr("Please tick the Community Guidelines box above to post."); return; }
        acceptRules();
      }
      const nick = saveNick($("#fmNick").value);
      const board = $("#fmBoardSel").value;
      const title = tInp.value.trim();
      const body = bInp.value.trim();
      if (nick.length < 2) { showErr("Please enter a display name (at least 2 characters)."); $("#fmNick").focus(); return; }
      if (title.length < 6) { showErr("Please enter a clear topic headline (at least 6 characters)."); tInp.focus(); return; }
      if (body.length < (S.newImg ? 2 : 8)) { showErr("Please write at least a short note with your topic."); bInp.focus(); return; }

      showErr("");
      const btn = $("#fmSubmitNew");
      btn.disabled = true; btn.textContent = "Publishing\u2026";
      try {
        const payload = {
          p_board: board,
          p_title: title,
          p_body: body,
          p_author_name: nick,
          p_device_id: devId(),
        };
        if (S.newImg) payload.p_image = S.newImg;
        const out = await fRpc("forum_create_topic", payload);
        if (!out || !out.ok) {
          showErr((out && out.error) || "Could not publish topic. Please try again.");
          btn.disabled = false; btn.textContent = "Publish Topic \u2192";
          return;
        }
        if (out.media_id && S.newImg) cacheMedia(out.media_id, S.newImg);
        S.newImg = ""; S.newImgKb = 0;
        await loadTopics(true);
        openThread(out.id, true);
      } catch (e) {
        showErr("Network error. Check your connection and try again.");
        btn.disabled = false; btn.textContent = "Publish Topic \u2192";
      }
    };
  }

  async function openThread(tid, forceNet) {
    S.curTid = tid;
    S.view = "thread";
    S.err = "";
    const cached = getThreadCache(tid);
    const listMatch = S.topics.find((x) => x.id === tid) || (cached && cached.topic) || null;
    if (listMatch) {
      S.curTopic = listMatch;
      S.curReplies = (cached && cached.replies) || [];
      renderThread();
      window.scrollTo(0, 0);
    } else {
      root().innerHTML = '<div class="loading">Opening discussion\u2026</div>';
    }

    if (tid < 0) {
      // Built-in fallback preview thread before SQL runs
      S.curTopic = FALLBACK_TOPICS.find((x) => x.id === tid) || FALLBACK_TOPICS[0];
      S.curReplies = [
        { id: -101, topic_id: tid, body: "Repping University of Ibadan! Glad we now have a dedicated student discussion space right inside ScholarHub.", author_name: "Pelumi_UI", author_tag: "u_seed0001", likes_count: 4, created_at: new Date(Date.now() - 1800000).toISOString() },
      ];
      renderThread();
      return;
    }

    try {
      let tRows, rRows;
      try {
        [tRows, rRows] = await Promise.all([
          fGet(`/forum_topics?id=eq.${tid}&select=id,board,title,body,author_name,author_tag,pinned,likes_count,replies_count,last_author,media_id,created_at,last_post_at`),
          fGet(`/forum_replies?topic_id=eq.${tid}&select=id,topic_id,body,author_name,author_tag,likes_count,media_id,created_at&order=id.asc&limit=100`),
        ]);
      } catch (eCol) {
        [tRows, rRows] = await Promise.all([
          fGet(`/forum_topics?id=eq.${tid}&select=id,board,title,body,author_name,author_tag,pinned,likes_count,replies_count,last_author,created_at,last_post_at`),
          fGet(`/forum_replies?topic_id=eq.${tid}&select=id,topic_id,body,author_name,author_tag,likes_count,created_at&order=id.asc&limit=100`),
        ]);
      }
      if (!tRows || !tRows.length) {
        if (!S.curTopic) { alert("This topic is no longer available."); S.view = "list"; render(); }
        return;
      }
      S.curTopic = tRows[0];
      S.curReplies = rRows || [];
      await fetchMissingMedia([S.curTopic.media_id].concat(S.curReplies.map((r) => r.media_id)));
      const idx = S.topics.findIndex((x) => x.id === tid);
      if (idx >= 0) S.topics[idx] = S.curTopic;
      saveThreadCache(tid, S.curTopic, S.curReplies);
      if (S.view === "thread" && S.curTid === tid) renderThread(forceNet);
    } catch (e) {
      if (!S.curTopic) { S.view = "list"; render(); }
    }
  }

  function shareTopic(t) {
    const base = String(window.SHARE_URL || "https://scholarhub.smartaiintel.com").replace(/\/+$/, "");
    const url = `${base}/share/forum/${encodeURIComponent(t.id)}`;
    const text = `\ud83d\udcac "${t.title}" \u2014 Join the discussion on ScholarHub Forum:\n${url}`;
    if (window.ScholarHubShare && typeof window.ScholarHubShare.share === "function") {
      Promise.resolve(window.ScholarHubShare.share({ title: t.title, text, url })).catch(() => {});
    } else if (navigator.share) {
      navigator.share({ title: t.title, text, url }).catch(() => {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => alert("Topic link copied!\n\n" + url)).catch(() => prompt("Copy topic link:", url));
    } else {
      prompt("Copy topic link:", url);
    }
  }

  function renderThread() {
    const t = S.curTopic;
    if (!t) { S.view = "list"; return renderList(); }
    const b = boardMeta(t.board);
    const likes = likedSet();
    const blocked = blockedMap();
    const visibleReplies = S.curReplies.filter((r) => !blocked[r.author_tag]);
    const hiddenByMute = S.curReplies.length - visibleReplies.length;
    const isAdm = !!getAdminPin();
    const tLikeKey = "t:" + t.id;

    root().innerHTML = `<div class="fm-wrap">
      <div class="fm-crumb">
        <button type="button" class="fm-back" id="fmBackFromThread">\u2039 Topics</button>
        <span>${b.icon} ${esc(b.name)}</span>
        <button type="button" class="fm-crumb-act" id="fmRefThread" title="Refresh comments">\u21bb</button>
      </div>

      <!-- Post #1: Original Post -->
      <article class="fm-op">
        <div class="fm-tmeta-top">
          <span class="fm-pnum">#1 \u00b7 Topic Starter</span>
          ${t.pinned ? '<span class="fm-pill pin">\ud83d\udccc Pinned</span>' : ""}
          <span class="fm-pill brd" style="color:${b.color};border-color:${b.color}33;background:${b.color}12">${b.icon} ${esc(b.name)}</span>
        </div>
        <h1 class="fm-op-title">${esc(t.title)}</h1>
        <div class="fm-author-bar">
          <span>\ud83d\udc64 <b>@${esc(t.author_name)}</b> <i class="fm-op-tag">OP</i></span>
          <span>${timeAgo(t.created_at)}</span>
        </div>
        <div class="fm-body"><p>${formatBodyHtml(t.body)}</p>${postImgHtml(t.media_id)}</div>
        <div class="fm-pacts">
          <button type="button" class="fm-act${likes.has(tLikeKey) ? " liked" : ""}" data-like-kind="topic" data-like-id="${t.id}">\u2764\ufe0f <span>${t.likes_count || 0}</span></button>
          <button type="button" class="fm-act" data-quote="@${esc(t.author_name)}: ">\u21a9 Reply</button>
          <button type="button" class="fm-act" id="fmShareTopic">\ud83d\udd17 Share</button>
          <button type="button" class="fm-act warn" data-report-kind="topic" data-report-id="${t.id}">\ud83d\udea9 Report</button>
          ${t.author_tag !== "u_official" ? `<button type="button" class="fm-act warn" data-mute-tag="${esc(t.author_tag)}" data-mute-name="${esc(t.author_name)}">\ud83d\udeab Mute</button>` : ""}
          ${isAdm ? `<button type="button" class="fm-act adm" data-adm="${t.pinned ? "unpin_topic" : "pin_topic"}" data-adm-id="${t.id}">${t.pinned ? "Unpin" : "\ud83d\udccc Pin"}</button><button type="button" class="fm-act adm" data-adm="delete_topic" data-adm-id="${t.id}">\ud83d\uddd1 Delete</button>` : ""}
        </div>
      </article>

      ${fmNativeSlot("op-" + t.id)}

      <div class="fm-rep-hd">
        <span>\ud83d\udcac Contributions (${visibleReplies.length}${S.curReplies.length >= 80 ? " \u00b7 Thread Full" : ""})</span>
        ${hiddenByMute ? `<button type="button" class="fm-unblk-link" id="fmThreadUnmute">${hiddenByMute} muted hidden \u00b7 Unmute</button>` : ""}
      </div>

      <div class="fm-replies">
        ${visibleReplies.length ? visibleReplies.map((r, idx) => {
          const rNum = idx + 2;
          const rKey = "r:" + r.id;
          const isOp = r.author_tag && r.author_tag === t.author_tag;
          const repAd = idx > 0 && idx % 6 === 0 ? fmNativeSlot("rep-" + t.id + "-" + r.id) : "";
          return `${repAd}<div class="fm-rep" id="fmRep${rNum}">
            <div class="fm-author-bar">
              <span><b class="fm-rnum">#${rNum}</b> \u00b7 <b>@${esc(r.author_name)}</b>${isOp ? ' <i class="fm-op-tag">OP</i>' : ""}</span>
              <span>${timeAgo(r.created_at)}</span>
            </div>
            <div class="fm-body"><p>${formatBodyHtml(r.body)}</p>${postImgHtml(r.media_id)}</div>
            <div class="fm-pacts">
              <button type="button" class="fm-act${likes.has(rKey) ? " liked" : ""}" data-like-kind="reply" data-like-id="${r.id}">\u2764\ufe0f <span>${r.likes_count || 0}</span></button>
              <button type="button" class="fm-act" data-quote="@${esc(r.author_name)} (#${rNum}): ">\u21a9 Reply</button>
              <button type="button" class="fm-act warn" data-report-kind="reply" data-report-id="${r.id}">\ud83d\udea9 Report</button>
              ${r.author_tag !== "u_official" ? `<button type="button" class="fm-act warn" data-mute-tag="${esc(r.author_tag)}" data-mute-name="${esc(r.author_name)}">\ud83d\udeab Mute</button>` : ""}
              ${isAdm ? `<button type="button" class="fm-act adm" data-adm="delete_reply" data-adm-id="${r.id}">\ud83d\uddd1 Delete</button>` : ""}
            </div>
          </div>`;
        }).join("") : `<div class="fm-empty small">No contributions yet \u2014 be the first to contribute below!</div>`}
      </div>

      <!-- Contribute Box -->
      <div class="fm-card fm-reply-box" id="fmReplyBox">
        <h3>\u270d\ufe0f Contribute to this Topic</h3>
        ${rulesBoxHtml()}
        <div class="fm-err" id="fmRepErr" style="display:none"></div>
        <label class="fm-lbl" for="fmRepNick">Your Display Name</label>
        <input id="fmRepNick" class="fm-inp" type="text" maxlength="32" placeholder="e.g. Pelumi_UI" value="${esc(myNick())}">
        <label class="fm-lbl" for="fmRepBody">Your Contribution <small id="fmRepCnt">(${S.draftReply.length} / 800)</small></label>
        <textarea id="fmRepBody" class="fm-ta" rows="4" maxlength="800" placeholder="Write your reply, solution steps, or perspective\u2026">${esc(S.draftReply)}</textarea>
        <div class="fm-attach-row">
          <input type="file" id="fmRepFile" accept="image/*" hidden>
          <button type="button" class="fm-attach-btn" id="fmRepPickBtn">\ud83d\udcf7 Attach Solution / Photo (Optional)</button>
          <div class="fm-attach-prev" id="fmRepPrev" style="${S.replyImg ? "display:flex" : "display:none"}">
            <img id="fmRepPrevImg" src="${esc(S.replyImg)}" alt="Preview">
            <span>\ud83d\udcf7 Photo ready (${S.replyImgKb} KB)</span>
            <button type="button" id="fmRepClrImg">\u2715 Remove</button>
          </div>
        </div>
        <button type="button" class="fm-btn-pri full" id="fmSendReply">Post Contribution \u2192</button>
      </div>
    </div>`;

    $("#fmBackFromThread").onclick = () => { S.view = "list"; S.curTid = null; S.draftReply = ""; S.replyImg = ""; S.replyImgKb = 0; render(); window.scrollTo(0, 0); };
    $("#fmRefThread").onclick = () => openThread(t.id, true);
    $("#fmShareTopic").onclick = () => shareTopic(t);
    const um = $("#fmThreadUnmute");
    if (um) um.onclick = () => { clearBlocked(); renderThread(); };

    const repInp = $("#fmRepBody");
    repInp.oninput = () => {
      S.draftReply = repInp.value;
      $("#fmRepCnt").textContent = `(${repInp.value.length} / 800)`;
    };

    // Tap-to-zoom attached images
    root().querySelectorAll("[data-zoom-img]").forEach((imgEl) => {
      imgEl.onclick = () => openLightbox(imgEl.getAttribute("src"));
    });

    // Reply image picker
    const repFile = $("#fmRepFile"), repPick = $("#fmRepPickBtn"), repPrev = $("#fmRepPrev"), repPrevImg = $("#fmRepPrevImg");
    repPick.onclick = () => repFile.click();
    repFile.onchange = async () => {
      const f = repFile.files && repFile.files[0];
      if (!f) return;
      repPick.disabled = true; repPick.textContent = "\u23f3 Compressing photo\u2026";
      const eb = $("#fmRepErr"); eb.style.display = "none";
      try {
        const res = await compressForumImage(f);
        S.replyImg = res.dataUrl; S.replyImgKb = res.kb;
        repPrevImg.src = res.dataUrl;
        repPrev.querySelector("span").textContent = `\ud83d\udcf7 Photo ready (${res.kb} KB)`;
        repPrev.style.display = "flex";
      } catch (err) {
        eb.textContent = err.message || "Could not attach image.";
        eb.style.display = "block";
      } finally {
        repPick.disabled = false; repPick.textContent = "\ud83d\udcf7 Attach Solution / Photo (Optional)";
        repFile.value = "";
      }
    };
    $("#fmRepClrImg").onclick = () => { S.replyImg = ""; S.replyImgKb = 0; repPrev.style.display = "none"; repPrevImg.src = ""; };

    // Quote / Reply buttons
    root().querySelectorAll("[data-quote]").forEach((btn) => {
      btn.onclick = () => {
        const prefix = btn.dataset.quote;
        if (!repInp.value.includes(prefix)) {
          repInp.value = (repInp.value ? repInp.value.trimEnd() + "\n" : "") + prefix;
          S.draftReply = repInp.value;
          $("#fmRepCnt").textContent = `(${repInp.value.length} / 800)`;
        }
        repInp.scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => { repInp.focus(); repInp.setSelectionRange(repInp.value.length, repInp.value.length); }, 220);
      };
    });

    // Like buttons
    root().querySelectorAll("[data-like-kind]").forEach((btn) => {
      btn.onclick = async () => {
        const kind = btn.dataset.likeKind;
        const id = +btn.dataset.likeId;
        if (id < 0) return;
        const key = (kind === "topic" ? "t:" : "r:") + id;
        const delta = toggleLocalLike(key);
        btn.classList.toggle("liked", delta > 0);
        const sp = btn.querySelector("span");
        const curN = Math.max(0, (+sp.textContent || 0) + delta);
        sp.textContent = curN;
        if (kind === "topic") t.likes_count = curN;
        else { const rObj = S.curReplies.find((x) => x.id === id); if (rObj) rObj.likes_count = curN; }
        fRpc("forum_like", { p_kind: kind, p_id: id, p_delta: delta }).catch(() => {});
      };
    });

    // Report buttons (Google Play UGC requirement)
    root().querySelectorAll("[data-report-kind]").forEach((btn) => {
      btn.onclick = async () => {
        const kind = btn.dataset.reportKind;
        const id = +btn.dataset.reportId;
        if (!confirm("Report this post for violating ScholarHub Community Rules (spam, scam, abuse, or exam malpractice)?")) return;
        if (id > 0) {
          const out = await fRpc("forum_report", { p_kind: kind, p_id: id, p_device_id: devId() });
          if (out && out.auto_hidden) {
            alert("Thank you. Multiple community reports reached \u2014 this post has been automatically hidden.");
            if (kind === "topic") { await loadTopics(true); S.view = "list"; render(); return; }
            return openThread(t.id, true);
          }
        }
        alert("Thank you \u2014 report recorded. Posts flagged by 3 members are automatically removed.");
      };
    });

    // Mute / Block user buttons (Google Play UGC requirement)
    root().querySelectorAll("[data-mute-tag]").forEach((btn) => {
      btn.onclick = () => {
        const tag = btn.dataset.muteTag, nm = btn.dataset.muteName;
        if (!confirm(`Mute @${nm}? You won't see topics or replies from @${nm} on this device.`)) return;
        blockAuthor(tag, nm);
        if (tag === t.author_tag) { S.view = "list"; render(); }
        else renderThread();
      };
    });

    // Admin actions (Pin / Unpin / Delete when Admin PIN is unlocked)
    root().querySelectorAll("[data-adm]").forEach((btn) => {
      btn.onclick = async () => {
        const act = btn.dataset.adm, id = +btn.dataset.admId;
        if (act.startsWith("delete") && !confirm("Admin: Permanently delete this post?")) return;
        const out = await fRpc("forum_admin_action", { p_admin_pin: getAdminPin(), p_action: act, p_id: id });
        if (!out || !out.ok) { alert((out && out.error) || "Admin action failed."); return; }
        await loadTopics(true);
        if (act === "delete_topic") { S.view = "list"; render(); }
        else openThread(t.id, true);
      };
    });

    // Submit reply
    $("#fmSendReply").onclick = async () => {
      const showErr = (m) => { const eb = $("#fmRepErr"); eb.textContent = m || ""; eb.style.display = m ? "block" : "none"; };
      if (!rulesAccepted()) {
        const chk = $("#fmAgreeChk");
        if (!chk || !chk.checked) { showErr("Please tick the Community Guidelines box above first."); return; }
        acceptRules();
      }
      const nick = saveNick($("#fmRepNick").value);
      const body = repInp.value.trim();
      if (nick.length < 2) { showErr("Please enter your display name (at least 2 characters)."); $("#fmRepNick").focus(); return; }
      if (body.length < 2) { showErr("Please write your contribution before posting."); repInp.focus(); return; }
      if (t.id < 0) { showErr("Run supabase/forum_zero_bloat_setup.sql in Supabase SQL Editor first to activate live posting!"); return; }

      showErr("");
      const sbtn = $("#fmSendReply");
      sbtn.disabled = true; sbtn.textContent = "Posting\u2026";
      try {
        const payload = {
          p_topic_id: t.id,
          p_body: body,
          p_author_name: nick,
          p_device_id: devId(),
        };
        if (S.replyImg) payload.p_image = S.replyImg;
        const out = await fRpc("forum_add_reply", payload);
        if (!out || !out.ok) {
          showErr((out && out.error) || "Could not post contribution.");
          sbtn.disabled = false; sbtn.textContent = "Post Contribution \u2192";
          return;
        }
        if (out.media_id && S.replyImg) cacheMedia(out.media_id, S.replyImg);
        S.draftReply = ""; S.replyImg = ""; S.replyImgKb = 0;
        await openThread(t.id, true);
      } catch (e) {
        showErr("Network error. Check your internet connection and try again.");
        sbtn.disabled = false; sbtn.textContent = "Post Contribution \u2192";
      }
    };
  }

  window.FORUM = {
    show,
    invalidate: () => { S.loaded = false; },
    renderIfIdle: () => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT")) return;
      if (S.view !== "new") render();
    },
    openTopic: (tid) => {
      S.curTid = +tid;
      S.view = "thread";
      S.loaded = false;
    },
  };
})();
