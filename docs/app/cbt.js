// ScholarHub - CBT Practice (JAMB, WAEC, NECO, Post-UTME, University CBT & School CBT) + Class Passwords + Leaderboard + floating WhatsApp button.
// Loaded after app.js and uses its helpers ($, esc, api, openUrl, maybeInterstitial, LocalNotif, isNative, state, nativeFeed, SB_URL, SB_HEADERS).
// Rules: students may start only within the three-hour window after the scheduled opening;
// each candidate's full `duration_min` timer begins when Start is confirmed; answers stay hidden until Submit.
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const EXAMS = [
    {
      id: "JAMB",
      name: "JAMB (UTME)",
      color: "#166534",
      dark: "#14532d",
      letter: "J",
      desc: "All UTME subjects \u00b7 Scheduled CBT announced here!!",
      bySchool: false,
    },
    {
      id: "WAEC",
      name: "WAEC (SSCE)",
      color: "#1d4ed8",
      dark: "#1e3a8a",
      letter: "W",
      desc: "All WASSCE subjects \u00b7 Scheduled CBT announced here!!",
      bySchool: false,
    },
    {
      id: "NECO",
      name: "NECO (SSCE)",
      color: "#7c3aed",
      dark: "#5b21b6",
      letter: "N",
      desc: "All NECO SSCE subjects \u00b7 Scheduled CBT announced here!!",
      bySchool: false,
    },
    {
      id: "POST_UTME",
      name: "Post-UTME",
      color: "#0f766e",
      dark: "#115e59",
      letter: "P",
      desc: "Universities, Polytechnics & Colleges screening",
      bySchool: true,
      schoolLabel: "Institution",
      schoolPlural: "institutions",
    },
    {
      id: "UNIV",
      name: "University CBT Test",
      color: "#b45309",
      dark: "#78350f",
      letter: "U",
      desc: "Select your university \u00b7 GST, faculty & departmental tests",
      bySchool: true,
      schoolLabel: "University",
      schoolPlural: "universities",
    },
    {
      id: "SCHOOL",
      name: "School CBT Test",
      color: "#be185d",
      dark: "#831843",
      letter: "S",
      desc: "Select your school \u00b7 Student tests & performance assessment",
      bySchool: true,
      schoolLabel: "School",
      schoolPlural: "schools",
    },
  ];
  const examMeta = (id) => EXAMS.find((e) => e.id === id) || EXAMS[0];
  const schoolOf = (s) => String((s && s.school) || "").trim() || "General";
  const initialsOf = (name) => {
    const m = String(name || "").match(/\(([A-Za-z]{2,5})\)/);
    if (m) return m[1].slice(0, 3).toUpperCase();
    const w = String(name || "").replace(/[^A-Za-z0-9\s]/g, " ").trim().split(/\s+/).filter((x) => !/^(of|the|and|for|in|at)$/i.test(x));
    return ((w[0] ? w[0][0] : "S") + (w[1] ? w[1][0] : "")).toUpperCase();
  };
  const WA_DEFAULT = "https://chat.whatsapp.com/DhVUXvIO8GZBoWsCw4IR0t";
  const TEACHER_URL = "https://scholarhub.smartaiintel.com/results/";
  const MOCK = /[?&]cbtmock/.test(location.search);                 // ?cbtmock=1 -> built-in sample data (for previewing the screens)
  const LS = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
    del: (k) => localStorage.removeItem(k),
  };
  const SS = {
    get: (k, d) => { try { const v = JSON.parse(sessionStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  const pwFor = (sid) => SS.get("cbt:pw:" + sid, "");
  const rememberPw = (sid, pw) => { if (pw) SS.set("cbt:pw:" + sid, String(pw).trim()); };

  // ---------- Supabase RPC helper ----------
  async function sbRpc(fn, payload) {
    const base = (window.SUPABASE_URL || "").replace(/\/$/, "");
    const r = await fetch(base + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        apikey: window.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + window.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload || {}),
    });
    if (r.status === 404) return { _missingRpc: true, ok: false };
    const data = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, error: (data && (data.message || data.error)) || ("Error " + r.status) };
    return data || { ok: false };
  }

  // ---------- candidate profile & anonymous device key ----------
  function devId() {
    let d = LS.get("cbt:dev", "");
    if (!d) { d = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); LS.set("cbt:dev", d); }
    return d;
  }
  function profile() { return LS.get("cbt:profile", { name: "" }); }
  function saveProfile(name) {
    const p = { name: String(name || "").replace(/\s+/g, " ").trim().slice(0, 60) };
    LS.set("cbt:profile", p);
    return p;
  }

  let clockOffset = 0;                                              // server_now - Date.now(), so wrong phone clocks still match Supabase RLS
  const now = () => Date.now() + clockOffset;
  const START_WINDOW_MIN = 180;
  const START_WINDOW_MS = START_WINDOW_MIN * 60000;
  const sStart = (s) => new Date(s.starts_at).getTime();
  const sWindowEnd = (s) => sStart(s) + START_WINDOW_MS;
  const sRev = (s) => sWindowEnd(s) + (s.duration_min + s.review_min) * 60000;
  const fmtT = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const fmtD = (ms) => new Date(ms).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  const pad = (n) => String(n).padStart(2, "0");
  const hms = (ms) => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return (s >= 3600 ? pad(Math.floor(s / 3600)) + ":" : "") + pad(Math.floor((s % 3600) / 60)) + ":" + pad(s % 60); };
  const isToday = (ms) => new Date(ms).toDateString() === new Date(now()).toDateString();
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const enc = encodeURIComponent;

  const S = {
    sessions: [], notices: [], settings: {}, tips: {},
    exam: null, school: null, schoolQ: "",
    view: "pick", pendingSid: null, checkinErr: "", editName: false,
    loaded: false, run: null, review: null, tick: null,
  };

  // ---------- scores on the phone, reset every Monday 00:00 (Nigeria time) ----------
  function weekKey() { const d = new Date(now() + 3600000); const day = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10); }
  function results() { let r = LS.get("cbt:results", null); if (!r || r.week !== weekKey()) { r = { week: weekKey(), list: [] }; LS.set("cbt:results", r); } return r; }
  function resultFor(sid) { return results().list.find((x) => x.sid === sid); }
  function attemptExpired(sid) { return LS.get("cbt:attempt-expired:" + sid, false) === true; }
  function saveResult(res) { const r = results(); r.list = r.list.filter((x) => x.sid !== res.sid); r.list.unshift(res); LS.set("cbt:results", r); }

  // ---------- upload score to Supabase leaderboard / Teacher Score Sheet ----------
  async function uploadScore(res) {
    if (MOCK || !res || res.uploaded) return;
    const shouldSave = !!(res.leaderboard || res.exam === "UNIV" || res.exam === "SCHOOL" || res.hasPassword || res.delayed);
    if (!shouldSave || !res.studentName) return;
    const usedSec = Math.max(1, Math.round((res.used || 0) / 1000));
    const pw = res.pw || pwFor(res.sid) || null;
    try {
      const rpcOut = await sbRpc("cbt_submit_result", {
        p_session_id: res.sid,
        p_student_name: res.studentName,
        p_device_id: devId(),
        p_used_sec: usedSec,
        p_password: pw,
        p_answers: res.ansMap || null,
        p_question_ids: res.qIds || null,
        p_score: typeof res.score === "number" ? res.score : null,
        p_total: res.total || null,
      });
      if (rpcOut && rpcOut.ok) {
        if (!rpcOut.delayed && typeof rpcOut.score === "number") {
          res.score = rpcOut.score;
          res.total = rpcOut.total || res.total;
          res.delayed = false;
        }
        res.uploaded = true;
        delete res.ansMap;
        delete res.qIds;
        delete res.pw;
        saveResult(res);
        return;
      }
      // Fallback for unlocked non-delayed sessions if RPC has not been installed yet
      if (rpcOut && rpcOut._missingRpc && !res.hasPassword && !res.delayed && typeof res.score === "number") {
        const url = ((window.SUPABASE_URL || "").replace(/\/$/, "")) + "/rest/v1/cbt_results";
        const r = await fetch(url, {
          method: "POST",
          headers: {
            apikey: window.SUPABASE_ANON_KEY,
            Authorization: "Bearer " + window.SUPABASE_ANON_KEY,
            "Content-Type": "application/json",
            Prefer: "resolution=ignore-duplicates,return=minimal",
          },
          body: JSON.stringify({
            session_id: res.sid,
            exam: res.exam,
            school: res.school || null,
            subject: res.subject,
            student_name: res.studentName,
            device_id: devId(),
            score: res.score,
            total: res.total,
            used_sec: usedSec,
          }),
        });
        if (r.ok || r.status === 409) {
          res.uploaded = true;
          saveResult(res);
        }
      }
    } catch (e) { console.warn("cbt score upload", e); }
  }

  // ---------- check if any delayed school/univ scores have now been released by Teacher ----------
  async function syncDelayedResults() {
    if (MOCK) return false;
    const pending = results().list.filter((r) => r.delayed);
    if (!pending.length) return false;
    let changed = false;
    for (const r of pending) {
      if (!r.uploaded) await uploadScore(r);
      const sess = S.sessions.find((x) => x.id === r.sid);
      if (sess && sess.delay_result) continue;
      try {
        const out = await sbRpc("cbt_my_result", { p_session_id: r.sid, p_device_id: devId() });
        if (out && out.ok && !out.delayed && typeof out.score === "number") {
          r.score = out.score;
          r.total = out.total || r.total;
          r.delayed = false;
          saveResult(r);
          changed = true;
          // Hydrate full question corrections if the review window is still open
          const rv = LS.get("cbt:review:" + r.sid, null);
          if (rv && rv.delayed && now() < rv.revAt) {
            const uq = await sbRpc("cbt_get_attempt_questions", { p_session_id: r.sid, p_device_id: devId(), p_password: rv.pw || pwFor(r.sid) || null });
            if (uq && uq.ok && !uq.delay_result && Array.isArray(uq.questions) && uq.questions.length) {
              const qMap = new Map(uq.questions.map((q) => [q.id, q]));
              const ordered = (rv.qIds || []).map((id) => qMap.get(id)).filter(Boolean);
              if (ordered.length) {
                const topics = {};
                ordered.forEach((q) => {
                  const tk = q.topic || "General";
                  const t = (topics[tk] = topics[tk] || [0, 0]);
                  t[1]++;
                  if ((rv.ans || {})[q.id] === q.answer) t[0]++;
                });
                r.topics = topics;
                saveResult(r);
                rv.qs = ordered;
                rv.delayed = false;
                rv.res = r;
                LS.set("cbt:review:" + r.sid, rv);
                if (S.review && S.review.sid === r.sid) S.review = rv;
              }
            }
          }
        }
      } catch (e) {}
    }
    return changed;
  }

  async function fetchLeaderboard(sid) {
    if (MOCK) {
      const p = profile();
      return [
        { student_name: p.name || "Adebayo Pelumi", score: 8, total: 8, used_sec: 95 },
        { student_name: "Chidinma Okafor", score: 7, total: 8, used_sec: 112 },
        { student_name: "Ibrahim Musa", score: 7, total: 8, used_sec: 134 },
        { student_name: "Zainab Lawal", score: 6, total: 8, used_sec: 128 },
        { student_name: "Oluwaseun Adeyemi", score: 6, total: 8, used_sec: 149 },
      ];
    }
    try {
      const r = await api(`/cbt_leaderboard?session_id=eq.${sid}&select=student_name,score,total,used_sec&order=score.desc,used_sec.asc,submitted_at.asc&limit=10`);
      return r.items || [];
    } catch (e) { return []; }
  }

  function treeNodeHtml(entry, rank, me, color) {
    const cfg = rank === 1
      ? { cls: "r1", icon: "\ud83d\udc51", title: "1st Champion", wait: "1st Place \u00b7 Open" }
      : rank === 2
      ? { cls: "r2", icon: "\ud83e\udd48", title: "2nd Place", wait: "2nd Place \u00b7 Waiting\u2026" }
      : { cls: "r3", icon: "\ud83e\udd49", title: "3rd Place", wait: "3rd Place \u00b7 Waiting\u2026" };
    if (!entry) {
      return `<div class="cb-tnode empty ${cfg.cls}">
        <span class="cb-tmedal">${cfg.icon}</span>
        <div class="cb-tnm muted">${cfg.wait}</div>
        <div class="cb-ttm">Finish fast to claim!</div>
      </div>`;
    }
    const isMe = me && String(entry.student_name || "").trim().toLowerCase() === me;
    const pct = entry.total ? Math.round((entry.score / entry.total) * 100) : 0;
    return `<div class="cb-tnode ${cfg.cls}${isMe ? " me" : ""}" style="${isMe ? `outline:2.5px solid ${color}` : ""}">
      <div class="cb-tbadge">${cfg.icon} <span>${cfg.title}</span>${isMe ? ' <b class="you">YOU</b>' : ""}</div>
      <div class="cb-tava">${esc(initialsOf(entry.student_name))}</div>
      <div class="cb-tnm" title="${esc(entry.student_name)}">${esc(entry.student_name)}</div>
      <div class="cb-tsc">${entry.score}/${entry.total} <i>(${pct}%)</i></div>
      <div class="cb-ttm">\u23f1 ${hms((entry.used_sec || 0) * 1000)}</div>
    </div>`;
  }

  function leaderboardHtml(rows, subject, myName, color) {
    const me = String(myName || "").trim().toLowerCase();
    const myIdx = me ? rows.findIndex((x) => String(x.student_name || "").trim().toLowerCase() === me) : -1;
    const myRank = myIdx >= 0 ? myIdx + 1 : 0;
    const confettiColors = ["#f59e0b", "#10b981", "#3b82f6", "#ec4899", "#8b5cf6", "#ef4444", "#eab308", "#06b6d4", "#f97316", "#22c55e", "#6366f1", "#f43f5e"];
    const confetti = rows.length
      ? `<div class="cb-confetti" aria-hidden="true">${confettiColors.map((c, i) => `<i style="--ci:${i};--cc:${c}"></i>`).join("")}</div>`
      : "";
    const myBanner = myRank === 1
      ? `<div class="cb-win-ban gold">\ud83c\udf89 \ud83d\udc51 Congratulations <b>${esc(myName)}</b>! You are #1 Champion! \ud83c\udf8a</div>`
      : myRank === 2 || myRank === 3
      ? `<div class="cb-win-ban podium">\ud83c\udf8a Congratulations <b>${esc(myName)}</b>! You made the Top 3 Champions Tree (#${myRank})! \ud83c\udfc5</div>`
      : myRank > 3
      ? `<div class="cb-win-ban top10">\ud83d\udc4f Well done <b>${esc(myName)}</b>! You ranked <b>#${myRank}</b> in the live Top 10!</div>`
      : rows.length
      ? `<div class="cb-win-ban aud">\ud83c\udf89 Celebrating Today's Top 3 Champions \u00b7 Live Standings!</div>`
      : "";
    const rest = rows.slice(3);
    return `<div class="cb-card cb-lb${rows.length ? " celebrate" : ""}">
      ${confetti}
      <div class="cb-lb-hd"><h3>\ud83c\udfc6 Champions Tree \u00b7 ${esc(subject)}</h3><button class="cb-lb-ref" id="cbLbRef" title="Refresh leaderboard">\u21bb</button></div>
      ${myBanner}
      ${rows.length
        ? `<div class="cb-tree">
            <div class="cb-tree-root">${treeNodeHtml(rows[0], 1, me, color)}</div>
            <div class="cb-tree-stem" aria-hidden="true"><span></span></div>
            <div class="cb-tree-branch" aria-hidden="true"></div>
            <div class="cb-tree-kids">
              ${treeNodeHtml(rows[1] || null, 2, me, color)}
              ${treeNodeHtml(rows[2] || null, 3, me, color)}
            </div>
          </div>
          ${rest.length ? `<div class="cb-lb-div">Runners-Up (#4 \u2013 #${rows.length})</div><div class="cb-lb-list">${rest.map((x, idx) => {
            const rk = idx + 4;
            const isMe = me && String(x.student_name || "").trim().toLowerCase() === me;
            return `<div class="cb-lb-row${isMe ? " me" : ""}" style="${isMe ? `border-color:${color}` : ""}">
              <span class="rk">${rk}.</span>
              <span class="nm">${esc(x.student_name)}</span>
              <span class="tm">\u23f1 ${hms((x.used_sec || 0) * 1000)}</span>
              <b class="sc" style="color:${color}">${x.score}/${x.total}</b>
            </div>`;
          }).join("")}</div>` : ""}`
        : `<div class="cb-muted" style="text-align:center;padding:12px 4px">\ud83c\udfc6 No submitted scores yet for this session \u2014 finish strong to claim the #1 Crown!</div>`}
      <div class="cb-muted" style="font-size:12px;margin-top:10px;text-align:center">Ranked by highest score, then fastest time \u00b7 Live across all devices.</div>
    </div>`;
  }

  // ---------- data ----------
  async function fetchAll(force) {
    if (S.loaded && !force) return;
    if (MOCK) { mock(); S.loaded = true; return; }
    try {
      try {
        const clk = await api("/cbt_now?select=t");
        if (clk.items && clk.items[0] && clk.items[0].t) clockOffset = new Date(clk.items[0].t).getTime() - Date.now();
      } catch (e) {}
      const from = new Date(now() - 7 * 864e5).toISOString();
      const [s, n, st] = await Promise.all([
        api("/cbt_sessions?active=eq.true&starts_at=gte." + enc(from) + "&order=starts_at.asc&limit=200"),
        api("/cbt_notices?active=eq.true&order=created_at.desc&limit=20"),
        api("/app_settings?select=key,value"),
      ]);
      S.sessions = s.items; S.notices = n.items; S.settings = Object.fromEntries(st.items.map((x) => [x.key, x.value]));
      LS.set("cbt:cache", { sessions: S.sessions, notices: S.notices, settings: S.settings, t: now() });
      await syncDelayedResults();
    } catch (e) {
      const c = LS.get("cbt:cache", null); if (c) { S.sessions = c.sessions; S.notices = c.notices; S.settings = c.settings; }
    }
    S.loaded = true;
  }
  async function tipsFor(exam, subject) {
    const k = exam + "|" + subject; if (S.tips[k]) return S.tips[k];
    if (MOCK) return (S.tips[k] = MOCK_TIPS);
    try {
      const r = await api("/cbt_tips?exam=eq." + enc(exam) + "&subject=eq." + enc(subject) + "&select=topic,tip");
      let map = Object.fromEntries(r.items.map((t) => [t.topic, t.tip]));
      if (!Object.keys(map).length && exam !== "JAMB") {
        const r2 = await api("/cbt_tips?exam=eq.JAMB&subject=eq." + enc(subject) + "&select=topic,tip");
        map = Object.fromEntries(r2.items.map((t) => [t.topic, t.tip]));
      }
      S.tips[k] = map;
    } catch (e) { S.tips[k] = {}; }
    return S.tips[k];
  }
  const examSessions = (ex, school) => {
    const meta = examMeta(ex);
    return S.sessions.filter((s) => s.exam === ex && (!meta.bySchool || !school || schoolOf(s) === school));
  };
  const phaseOf = (s) => (now() < sStart(s) ? "before" : now() < sWindowEnd(s) ? "live" : "closed");
  const hasOpenReview = (s) => {
    const r = resultFor(s.id);
    if (!r) return false;
    if (r.delayed) return true;
    const rv = LS.get("cbt:review:" + s.id, null);
    return !!(rv && !rv.delayed && now() < Number(r.revAt || rv.revAt || 0));
  };
  const pickCurrent = (list) =>
    list.find((s) => phaseOf(s) === "live" && !resultFor(s.id) && !attemptExpired(s.id))
    || list.find((s) => phaseOf(s) === "before")
    || list.find((s) => phaseOf(s) === "live" && attemptExpired(s.id))
    || list.find((s) => hasOpenReview(s))
    || list.find((s) => phaseOf(s) === "live" && resultFor(s.id))
    || list.slice().reverse().find((s) => phaseOf(s) === "closed" && now() < sRev(s))
    || null;
  const currentSession = (ex, school) => pickCurrent(examSessions(ex, school));

  function latestLeaderboardSession(sessions) {
    const cutoff = now() - 16 * 3600000;
    const active = sessions.filter((s) => s.leaderboard && !s.delay_result && sStart(s) <= now() && sWindowEnd(s) >= cutoff);
    return active.length ? active[active.length - 1] : null;
  }

  function cbtShareUrl(s) {
    return `https://scholarhub.smartaiintel.com/share/cbt/${encodeURIComponent(s.id)}`;
  }
  function cbtShareWhen(s) {
    const date = new Date(s.starts_at);
    if (!Number.isFinite(date.getTime())) return "Scheduled CBT practice";
    try {
      const day = new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(date);
      const time = new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit" }).format(date);
      return `${day} · ${time} WAT`;
    } catch (e) { return date.toISOString(); }
  }
  function cbtShareText(s) {
    const ex = examMeta(s.exam);
    return [
      `📝 ${s.subject} — ${ex.name}`,
      s.school ? `🏫 ${s.school}` : "",
      `📅 Opens ${cbtShareWhen(s)} · 3-hour start window`,
      `⏱ ${s.n_questions} questions · ${s.duration_min} minutes from Start`,
      s.leaderboard && !s.delay_result ? "🏆 Leaderboard available" : "",
      s.has_password ? "🔒 Password required (not included in this share)" : "",
      "Join the practice on ScholarHub:",
      cbtShareUrl(s),
    ].filter(Boolean).join("\n");
  }
  function drawCbtShareCard(s) {
    const canvas = document.createElement("canvas");
    canvas.width = 1200; canvas.height = 630;
    const x = canvas.getContext("2d");
    if (!x) return "";
    const ex = examMeta(s.exam);
    const bg = x.createLinearGradient(0, 0, 1200, 630);
    bg.addColorStop(0, ex.dark || "#0b1a3a"); bg.addColorStop(1, ex.color || "#0284c7");
    x.fillStyle = bg; x.fillRect(0, 0, 1200, 630);
    x.fillStyle = "rgba(255,255,255,.07)"; x.beginPath(); x.arc(1080, 100, 260, 0, Math.PI * 2); x.fill();
    x.fillStyle = "rgba(255,255,255,.05)"; x.beginPath(); x.arc(1040, 580, 180, 0, Math.PI * 2); x.fill();
    const rr = (X, Y, W, H, R, color) => { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R); x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); x.fillStyle = color; x.fill(); };
    x.fillStyle = "#ffffff"; x.font = "800 30px system-ui, sans-serif"; x.fillText("🎓 ScholarHub", 64, 70);
    rr(64, 102, 306, 44, 22, "rgba(255,255,255,.16)");
    x.fillStyle = "#ffffff"; x.font = "800 18px system-ui, sans-serif"; x.fillText("SCHEDULED CBT PRACTICE", 84, 131);
    x.fillStyle = "rgba(255,255,255,.94)"; x.font = "800 54px system-ui, sans-serif";
    const title = String(s.subject || "CBT Practice");
    const words = title.split(/\s+/); const lines = []; let line = "";
    for (const word of words) { const next = line ? line + " " + word : word; if (x.measureText(next).width > 780 && line) { lines.push(line); line = word; if (lines.length >= 2) break; } else line = next; }
    if (lines.length < 2 && line) lines.push(line);
    if (words.join(" ") !== lines.join(" ")) lines[lines.length - 1] = lines[lines.length - 1].replace(/\s*\S*$/, "…");
    let y = 226; for (const ln of lines.slice(0, 2)) { x.fillText(ln, 64, y, 780); y += 68; }
    x.fillStyle = "rgba(255,255,255,.82)"; x.font = "600 27px system-ui, sans-serif";
    const sub = `${ex.name}${s.school ? " · " + s.school : ""}`;
    x.fillText(sub.length > 66 ? sub.slice(0, 63) + "…" : sub, 66, y + 4, 780);
    const chips = [cbtShareWhen(s), "3-HOUR START WINDOW", `${s.n_questions} QUESTIONS`, `${s.duration_min} MIN FROM START`];
    if (s.leaderboard && !s.delay_result) chips.push("🏆 LEADERBOARD");
    if (s.has_password) chips.push("🔒 PASSWORD REQUIRED");
    let cx = 64, cy = Math.max(410, y + 70);
    x.font = "700 19px system-ui, sans-serif";
    for (const label of chips) {
      const width = Math.min(360, x.measureText(label).width + 34);
      if (cx + width > 1136) { cx = 64; cy += 56; }
      rr(cx, cy, width, 42, 21, "rgba(255,255,255,.16)");
      x.fillStyle = "#ffffff"; x.fillText(label, cx + 17, cy + 27, width - 32);
      cx += width + 12;
    }
    x.fillStyle = "rgba(255,255,255,.72)"; x.font = "600 18px system-ui, sans-serif";
    x.fillText("Practice on scholarhub.smartaiintel.com", 64, 590);
    x.fillStyle = "rgba(255,255,255,.16)"; x.beginPath(); x.arc(1042, 325, 112, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#ffffff"; x.font = "900 124px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(ex.letter || "S", 1042, 325); x.textAlign = "left"; x.textBaseline = "alphabetic";
    try { return canvas.toDataURL("image/png"); } catch (e) { return ""; }
  }
  async function uploadCbtShareCard(s, dataUrl) {
    if (!dataUrl || !window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return;
    const blob = await (await fetch(dataUrl)).blob();
    const base = String(window.SUPABASE_URL).replace(/\/$/, "");
    const url = `${base}/storage/v1/object/cards/cbt/${encodeURIComponent(s.id)}.png`;
    const response = await fetch(url, {
      method: "POST",
      headers: { apikey: window.SUPABASE_ANON_KEY, Authorization: "Bearer " + window.SUPABASE_ANON_KEY, "Content-Type": "image/png", "x-upsert": "true" },
      body: blob,
    });
    if (!response.ok) throw new Error(`CBT preview upload failed (${response.status}).`);
  }
  function shareCbtSession(s) {
    if (!s) return;
    const title = `${s.subject} — ${examMeta(s.exam).name}`;
    const url = cbtShareUrl(s);
    const text = cbtShareText(s);
    const poster = drawCbtShareCard(s);
    const upload = poster ? uploadCbtShareCard(s, poster).catch((e) => console.warn("CBT share card", e)) : Promise.resolve();
    const share = window.ScholarHubShare && window.ScholarHubShare.share
      ? window.ScholarHubShare.share({ title, text, url })
      : (navigator.share ? navigator.share({ title, text }).catch((e) => { if (!e || e.name !== "AbortError") prompt("Copy CBT share link:", url); }) : Promise.resolve(prompt("Copy CBT share link:", url)));
    Promise.allSettled([upload, share]);
  }

  function schoolsFor(ex) {
    const map = new Map();
    examSessions(ex).forEach((s) => {
      const name = schoolOf(s);
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(s);
    });
    results().list.filter((r) => r.exam === ex && r.school).forEach((r) => {
      if (!map.has(r.school)) map.set(r.school, []);
    });
    return [...map.entries()].map(([name, list]) => ({ name, list, cur: pickCurrent(list) }))
      .sort((a, b) => {
        const aLive = a.cur && phaseOf(a.cur) === "live" ? 0 : a.cur ? 1 : 2;
        const bLive = b.cur && phaseOf(b.cur) === "live" ? 0 : b.cur ? 1 : 2;
        return aLive - bLive || a.name.localeCompare(b.name);
      });
  }

  // ---------- housekeeping: wipe questions/corrections whose review window has closed ----------
  function cleanup() {
    const run = LS.get("cbt:run", null);
    if (run && now() >= run.revAt) { if (!run.submitted) finishRun(run, true); LS.del("cbt:run"); if (S.run && S.run.sid === run.sid) S.run = null; }
    if (run && !run.submitted && now() >= run.endAt && !S.run) { finishRun(run, true); }   // time ran out while the user was elsewhere
    Object.keys(localStorage).filter((k) => k.startsWith("cbt:review:")).forEach((k) => { const r = LS.get(k, null); if (!r || now() >= r.revAt) LS.del(k); });
  }

  // ---------- rendering ----------
  const root = () => $("#list");
  async function show(force) {                          // called by app.js whenever the CBT page is opened / reloaded
    document.body.classList.add("mode-cbt");
    if ($("#more")) $("#more").classList.add("hidden");
    cleanup();
    const run = LS.get("cbt:run", null);
    if (run && !run.submitted && now() < run.endAt) { S.run = run; S.exam = run.exam; S.school = run.school || null; S.view = "test"; }
    if (!S.loaded || force) root().innerHTML = '<div class="loading">Loading CBT practice\u2026</div>';
    await fetchAll(!!force);
    render(); startTick();
  }
  function render() {
    if (state.tab !== "cbt") return;
    if (S.view === "test" && S.run) return renderTest();
    if (S.view === "checkin" && S.pendingSid) return renderCheckin();
    if (S.view === "result" && S.review) return renderResult();
    if (S.view === "schools" && S.exam) return renderSchools();
    if (S.view === "exam" && S.exam) return renderExam();
    S.view = "pick"; renderPick();
  }
  function noticeHtml(ex, school) {
    const seen = new Set();
    const n = S.notices.filter((x) => {
      if (!ex) return !x.exam;
      if (x.exam !== ex) return false;
      const xs = String(x.school || "").trim();
      return school ? (!xs || xs === school) : !xs;
    }).filter((x) => { const k = String(x.body || "").trim(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
    return n.length ? `<div class="cb-notice"><b>\ud83d\udce3 FROM SCHOLARHUB</b>${n.map((x) => `<p>${esc(x.body)}</p>`).join("")}</div>` : "";
  }
  function sessionStatusLine(color, cur) {
    if (!cur) return `<span class="nx" style="color:${color}">\ud83d\udcc5 View daily timetable &amp; weekly scores</span>`;
    const ph = phaseOf(cur);
    const lk = cur.has_password ? " \ud83d\udd12" : "";
    const r = resultFor(cur.id);
    if (ph === "live" && !r && !attemptExpired(cur.id)) return `<span class="nx live-nx">\ud83d\udfe2 START WINDOW OPEN: ${esc(cur.subject)}${lk} (start by ${fmtT(sWindowEnd(cur))})</span>`;
    if (ph === "live" && attemptExpired(cur.id)) return `<span class="nx" style="color:${color}">\u23f9 Attempt expired: ${esc(cur.subject)}</span>`;
    if (ph === "before") return `<span class="nx" style="color:${color}">\u23f0 Next start window: ${esc(cur.subject)}${lk}, ${isToday(sStart(cur)) ? "today" : fmtD(sStart(cur))} ${fmtT(sStart(cur))}</span>`;
    if (r && r.delayed) return `<span class="nx" style="color:${color}">\u23f3 Submitted: ${esc(cur.subject)} \u00b7 score pending release</span>`;
    if (r) return `<span class="nx" style="color:${color}">\u2705 Completed: ${esc(cur.subject)}${hasOpenReview(cur) ? " \u00b7 corrections open" : ""}</span>`;
    return `<span class="nx" style="color:${color}">\u23f9 Start window closed: ${esc(cur.subject)}</span>`;
  }
  function categoryLineHtml(e) {
    if (!e.bySchool) return sessionStatusLine(e.color, currentSession(e.id));
    const schs = schoolsFor(e.id);
    if (!schs.length) return `<span class="nx" style="color:${e.color}">\ud83c\udfdb Tap to select your ${esc(e.schoolLabel.toLowerCase())}</span>`;
    const liveN = schs.filter((x) => x.cur && phaseOf(x.cur) === "live").length;
    const noun = schs.length === 1 ? e.schoolLabel.toLowerCase() : e.schoolPlural;
    if (liveN) return `<span class="nx live-nx">\ud83d\udfe2 LIVE NOW \u00b7 ${schs.length} ${esc(noun)} listed \u2014 tap to choose yours</span>`;
    return `<span class="nx" style="color:${e.color}">\ud83c\udfdb ${schs.length} ${esc(noun)} listed \u2014 tap to choose yours</span>`;
  }
  function renderPick() {
    document.body.classList.remove("cbt-test");
    root().innerHTML = `<div class="cb-pick"><h2>\ud83d\udcdd Free CBT Practice</h2><p>Choose an exam or institution. Each test has a 3-hour start window; your full exam timer begins when you tap Start.</p>
      ${EXAMS.map((e) => `<button class="cb-ex" data-exam="${e.id}"><div class="ic" style="background:${e.color}">${e.letter}</div><div class="tx"><b>${esc(e.name)}</b><span>${esc(e.desc)}</span>${categoryLineHtml(e)}</div><div class="arrow">\u203a</div></button>`).join("")}
      ${noticeHtml(null, null)}
      <div class="cb-note">\u2139\ufe0f Independent practice platform \u2014 ScholarHub is not affiliated with JAMB, WAEC, NECO, NUC or any government body. Practice questions are independent study materials; institutional tests are provided by participating educators.</div></div>`;
    root().querySelectorAll("[data-exam]").forEach((b) => (b.onclick = () => {
      const ex = examMeta(b.dataset.exam);
      S.exam = ex.id; S.school = null; S.schoolQ = ""; S.editName = false;
      S.view = ex.bySchool ? "schools" : "exam";
      render(); window.scrollTo(0, 0);
      if (!ex.bySchool) scheduleReminders(ex.id, null);
    }));
  }
  function crumb(label, color) { return `<div class="cb-crumb" style="${color ? `background:${color}` : ""}"><button class="cb-back" data-back="1">\u2039</button><span>${esc(label)}</span></div>`; }

  function openTeacherPortal() {
    if (typeof isNative !== "undefined" && isNative) openUrl(TEACHER_URL);
    else window.location.href = "../results/index.html";
  }

  // ---------- school / university selector (separates institutions cleanly!) ----------
  function renderSchools() {
    document.body.classList.remove("cbt-test");
    const ex = examMeta(S.exam);
    const all = schoolsFor(ex.id);
    const q = (S.schoolQ || "").trim().toLowerCase();
    const list = q ? all.filter((x) => x.name.toLowerCase().includes(q)) : all;
    const cardsHtml = list.length
      ? list.map((sc) => {
          const activeCount = sc.list.filter((s) => sRev(s) > now()).length;
          const cntTxt = activeCount ? `${activeCount} active/upcoming test${activeCount > 1 ? "s" : ""}` : `${sc.list.length} test${sc.list.length === 1 ? "" : "s"} this week`;
          return `<button class="cb-ex cb-sch" data-school="${esc(sc.name)}"><div class="ic" style="background:${ex.color};font-size:17px">${esc(initialsOf(sc.name))}</div><div class="tx"><b>${esc(sc.name)}</b><span>${cntTxt}</span>${sessionStatusLine(ex.color, sc.cur)}</div><div class="arrow">\u203a</div></button>`;
        }).join("")
      : `<div class="cb-card"><div class="cb-muted">${all.length ? `No ${esc(ex.schoolLabel.toLowerCase())} matches "${esc(S.schoolQ)}". Clear search to see all.` : `No ${esc(ex.schoolLabel.toLowerCase())} has a scheduled test open right now. Check back soon or tap \u21bb at the top to refresh.`}</div></div>`;

    const isSchoolOrUniv = ex.id === "SCHOOL" || ex.id === "UNIV";
    const partnerMsg = ex.id === "POST_UTME"
      ? "Want a specific university, polytechnic or college Post-UTME mock added? Let us know on WhatsApp."
      : `Are you a lecturer, HOD, principal or teacher? Host password-protected ${ex.name} assessments for your class \u2014 with live Excel/CSV score sheets via Teacher PIN.`;

    root().innerHTML = `${crumb(ex.name + " \u00b7 Select " + ex.schoolLabel, ex.color)}<div class="cb-page">
      ${noticeHtml(ex.id, null)}
      ${all.length > 1 ? `<div class="cb-sbox"><input id="cbSchQ" type="search" placeholder="Search ${esc(ex.schoolLabel.toLowerCase())} name\u2026" value="${esc(S.schoolQ)}"></div>` : ""}
      <div id="cbSchList">${cardsHtml}</div>
      <div class="cb-card cb-partner">
        <h3>\ud83c\udfdb ${isSchoolOrUniv ? `For ${esc(ex.schoolLabel)}s, Principals & Lecturers` : `Upload questions for your ${esc(ex.schoolLabel.toLowerCase())}`}</h3>
        <div class="cb-muted">${esc(partnerMsg)}</div>
        ${isSchoolOrUniv ? `<button class="cb-btn-sec" id="cbTeachPortal">\ud83d\udcca Teacher / Lecturer Score Sheet (Enter PIN) \u2192</button>` : ""}
        <button class="cb-btn" style="background:${ex.color}" id="cbWaPartner">Contact ScholarHub on WhatsApp \u2197</button>
      </div>
      <div class="cb-note">\u2139\ufe0f Independent practice &amp; assessment platform \u2014 not an official portal of any government agency or exam board unless explicitly announced by your lecturer/school.</div>
    </div>`;

    bindCommon();
    const inp = $("#cbSchQ");
    if (inp) {
      inp.oninput = () => {
        S.schoolQ = inp.value;
        const pos = inp.selectionStart;
        renderSchools();
        const inp2 = $("#cbSchQ"); if (inp2) { inp2.focus(); try { inp2.setSelectionRange(pos, pos); } catch (e) {} }
      };
    }
    root().querySelectorAll("[data-school]").forEach((b) => (b.onclick = () => {
      S.school = b.dataset.school; S.editName = false; S.view = "exam"; render(); window.scrollTo(0, 0);
      scheduleReminders(ex.id, S.school);
    }));
    const tp = $("#cbTeachPortal"); if (tp) tp.onclick = openTeacherPortal;
    const wp = $("#cbWaPartner"); if (wp) wp.onclick = () => openUrl(S.settings.whatsapp_partner_url || S.settings.whatsapp_url || WA_DEFAULT);
  }

  function candidateStripHtml(ex) {
    const p = profile();
    if (S.editName || !p.name) {
      return `<div class="cb-card cb-cand">
        <h3>\ud83d\udc64 Candidate Name</h3>
        <div class="cb-muted" style="margin-bottom:8px">Enter your full name so it appears on your result and class score sheet.</div>
        <input id="cbPName" class="cb-inp" type="text" maxlength="60" placeholder="Your full name (e.g. Adebayo Pelumi)" value="${esc(p.name)}">
        <div class="cb-cand-act">
          ${p.name ? `<button class="ghost" id="cbPCancel">Cancel</button>` : ""}
          <button style="background:${ex.color}" id="cbPSave">Save name</button>
        </div>
      </div>`;
    }
    return `<div class="cb-cand-bar"><span>\ud83d\udc64 <b>${esc(p.name)}</b></span><button id="cbPEdit" style="color:${ex.color}">Edit</button></div>`;
  }

  function renderExam() {
    document.body.classList.remove("cbt-test");
    const ex = examMeta(S.exam);
    if (ex.bySchool && !S.school) { S.view = "schools"; return renderSchools(); }
    const sessions = examSessions(ex.id, S.school);
    const cur = pickCurrent(sessions); const res = cur && resultFor(cur.id); const ph = cur && phaseOf(cur);
    const heroBg = `style="background:linear-gradient(135deg,${ex.dark},${ex.color})"`;
    let top;
    if (!cur) top = `<div class="cb-next" ${heroBg}><div class="lbl">${esc(S.school || "Next scheduled test")}</div><div class="sub">No test scheduled right now</div><div class="info">New ${esc(S.school || ex.name)} sessions appear on the timetable below as soon as they are scheduled. Tap \u21bb to refresh.</div></div>`;
    else {
      const lockBadge = cur.has_password ? ' \u00b7 <span class="cb-lock-pill">\ud83d\udd12 Password Protected</span>' : "";
      const when = `${isToday(sStart(cur)) ? "Today" : fmtD(sStart(cur))} \u00b7 ${fmtT(sStart(cur))}–${fmtT(sWindowEnd(cur))} start window \u00b7 ${cur.n_questions} questions \u00b7 ${cur.duration_min} minutes from Start${cur.leaderboard && !cur.delay_result ? " \u00b7 \ud83c\udfc6 Leaderboard" : ""}${lockBadge}`;
      const localReview = res ? LS.get("cbt:review:" + cur.id, null) : null;
      const reviewUntil = res ? Number(res.revAt || (localReview && localReview.revAt) || 0) : 0;
      const canReview = !!(localReview && !localReview.delayed && now() < reviewUntil);
      let big = "", btn = "";
      if (ph === "before") {
        big = `<div class="cd" id="cbCd">${hms(sStart(cur) - now())}</div><div class="info">Opens at ${fmtT(sStart(cur))}. You can start for 3 hours after opening; your full ${cur.duration_min}-minute timer begins only when you tap Start.${cur.has_password ? " Have your Class Password ready." : ""}</div>`;
        btn = `<button disabled style="color:${ex.dark}">Start window not open yet</button>`;
      } else if (ph === "live" && !res && !attemptExpired(cur.id)) {
        big = `<div class="cd" id="cbCd">${hms(sWindowEnd(cur) - now())}</div><div class="info">Start by ${fmtT(sWindowEnd(cur))}. Your full ${cur.duration_min}-minute timer starts when you tap Start.</div>`;
        btn = `<button data-start="${cur.id}" style="color:${ex.dark}">${cur.has_password ? "\ud83d\udd12 Enter Password & Start Test" : "Start test now"}</button>`;
      } else if (res && res.delayed) {
        big = `<div class="cd" style="font-size:30px">\u2705 Submitted</div><div class="info">${res.studentName ? esc(res.studentName) + " \u00b7 " : ""}Recorded on your school's result sheet. Score awaits teacher release.</div>`;
        btn = `<button data-check-rel="${cur.id}" style="color:${ex.dark}">Check if score is released \u21bb</button>`;
      } else if (res) {
        big = `<div class="cd">${res.score} / ${res.total}</div><div class="info">${res.studentName ? esc(res.studentName) + " \u00b7 " : ""}Submitted.${canReview ? ` Corrections open until ${fmtT(reviewUntil)}.` : ""}</div>`;
        if (canReview) btn = `<button data-review="${cur.id}" style="color:${ex.dark}">See corrections${cur.leaderboard ? " & leaderboard" : ""}</button>`;
      } else if (ph === "live" && attemptExpired(cur.id)) {
        big = `<div class="cd">Time expired</div><div class="info">This device's attempt has expired and cannot be restarted.</div>`;
      } else {
        big = `<div class="cd">Start window closed</div><div class="info">You can no longer start this test. Tests must be started within the 3-hour window. Check the timetable below for the next one.</div>`;
      }
      const liveNow = ph === "live" && !res && !attemptExpired(cur.id);
      const stateLabel = liveNow ? "\ud83d\udfe2 Start window open" : ph === "before" ? "Next scheduled test" : res ? "Completed" : ph === "live" && attemptExpired(cur.id) ? "Attempt expired" : "Start window closed";
      top = `<div class="cb-next${liveNow ? " live" : ""}" ${liveNow ? "" : heroBg}><div class="lbl">${stateLabel}${S.school ? " \u00b7 " + esc(S.school) : ""}</div><div class="sub">${esc(cur.subject)}</div><div class="info">${when}</div>${big}${btn}</div>`;
    }
    const dayStart = new Date(now()); dayStart.setHours(0, 0, 0, 0);
    const tt = sessions.filter((s) => sStart(s) >= dayStart.getTime() && sStart(s) < dayStart.getTime() + 14 * 864e5);
    let lastDay = "";
    const rows = tt.map((s) => {
      const d = isToday(sStart(s)) ? "Today (" + new Date(sStart(s)).toLocaleDateString([], { weekday: "short" }) + ")" : fmtD(sStart(s));
      const first = d !== lastDay; lastDay = d;
      const p = phaseOf(s); const r = resultFor(s.id);
      const lbIcon = s.leaderboard && !s.delay_result ? ' <span title="Leaderboard active">\ud83c\udfc6</span>' : "";
      const lkIcon = s.has_password ? ' <span title="Password protected">\ud83d\udd12</span>' : "";
      const scoreTxt = r ? (r.delayed ? "\u23f3 Submitted" : `${r.score}/${r.total}`) : "";
      const localReview = r ? LS.get("cbt:review:" + s.id, null) : null;
      const canReview = !!(localReview && !localReview.delayed && now() < Number(r && r.revAt || (localReview && localReview.revAt) || 0));
      const pill = !r && p === "live" && !attemptExpired(s.id) ? `<button class="pill live cb-act" data-start="${s.id}">OPEN \u00b7 Start</button>`
        : r && r.delayed ? `<button class="pill next cb-act" data-check-rel="${s.id}">${scoreTxt}</button>`
        : r && canReview ? `<button class="pill done cb-act" data-review="${s.id}">${scoreTxt} \u00b7 Review</button>`
        : r ? `<i class="pill done">${scoreTxt}</i>`
        : p === "live" && attemptExpired(s.id) ? '<i class="pill miss">Expired</i>'
        : p === "closed" ? '<i class="pill miss">Missed</i>'
        : cur && s.id === cur.id ? '<i class="pill next">Next</i>' : "";
      return `<tr class="${isToday(sStart(s)) ? "today" : ""}"><td>${first ? d : ""}</td><td>${esc(s.subject)}${lkIcon}${lbIcon}${pill}<button type="button" class="cb-share-btn" data-share-cbt="${esc(s.id)}" aria-label="Share ${esc(s.subject)} CBT session">↗ Share</button></td><td>${fmtT(sStart(s))}</td></tr>`;
    }).join("");
    const my = results().list.filter((r) => r.exam === ex.id && (!ex.bySchool || (r.school || "General") === S.school));
    const lbSess = latestLeaderboardSession(sessions);
    const isSchoolOrUniv = ex.id === "SCHOOL" || ex.id === "UNIV";
    const headTitle = ex.bySchool ? `${S.school} \u00b7 ${ex.name}` : `${ex.name} \u00b7 CBT Practice`;
    root().innerHTML = `${crumb(headTitle, ex.color)}<div class="cb-page">${candidateStripHtml(ex)}${top}${noticeHtml(ex.id, S.school)}
      ${lbSess ? `<div id="cbExamLb"></div>` : ""}
      <div class="cb-card"><h3>\ud83d\udcc5 ${S.school ? esc(S.school) + " Timetable" : "Timetable"}</h3>${rows ? `<table class="cb-tt"><tr><th>Day</th><th>Subject / Course</th><th>Time</th></tr>${rows}</table>` : '<div class="cb-muted">No upcoming tests scheduled yet. Tap \u21bb at the top to refresh.</div>'}</div>
      <div class="cb-card cb-score"><h3>\ud83d\udcc8 Your scores this week</h3>${my.length ? my.map((r) => `<div><span>${esc(r.subject)}${r.studentName ? " (" + esc(r.studentName) + ")" : ""} \u00b7 ${fmtD(r.at)} ${fmtT(r.at)}</span><b>${r.delayed ? "\u23f3 Pending release" : `${r.score} / ${r.total}`}</b></div>`).join("") : '<div class="cb-muted">No test taken yet this week.</div>'}<div class="cb-muted" style="text-align:center;margin-top:8px">Scores are kept on this device and reset every Monday.</div></div>
      ${isSchoolOrUniv ? `<div class="cb-card cb-partner"><h3>\ud83d\udcca Teacher / Exam Officer?</h3><div class="cb-muted">View live participant scores or download the Excel/CSV broadsheet for <b>${esc(S.school)}</b> using your Teacher PIN.</div><button class="cb-btn-sec" id="cbExamTeachBtn">Open Teacher Score Sheet (PIN) \u2192</button></div>` : ""}
    </div>`;
    bindCommon();
    root().querySelectorAll("[data-share-cbt]").forEach((btn) => {
      btn.onclick = (event) => {
        event.preventDefault(); event.stopPropagation();
        const session = S.sessions.find((item) => String(item.id) === String(btn.dataset.shareCbt));
        if (session) shareCbtSession(session);
      };
    });
    const pe = $("#cbPEdit"); if (pe) pe.onclick = () => { S.editName = true; renderExam(); const i = $("#cbPName"); if (i) i.focus(); };
    const pc = $("#cbPCancel"); if (pc) pc.onclick = () => { S.editName = false; renderExam(); };
    const ps = $("#cbPSave"); if (ps) ps.onclick = () => {
      const nm = ($("#cbPName") ? $("#cbPName").value : "").trim();
      if (nm.length < 2) { alert("Please enter your name (at least 2 letters)."); return; }
      saveProfile(nm);
      S.editName = false; renderExam();
    };
    const tb = $("#cbExamTeachBtn"); if (tb) tb.onclick = openTeacherPortal;
    root().querySelectorAll("[data-start]").forEach((st) => (st.onclick = () => startTest(+st.dataset.start, false)));
    root().querySelectorAll("[data-review]").forEach((rv) => (rv.onclick = () => openReview(+rv.dataset.review)));
    root().querySelectorAll("[data-check-rel]").forEach((ck) => (ck.onclick = async () => {
      const sid = +ck.dataset.checkRel;
      ck.disabled = true; ck.textContent = "Checking\u2026";
      await fetchAll(true);
      const updated = resultFor(sid);
      if (updated && !updated.delayed) {
        const rv = LS.get("cbt:review:" + sid, null);
        if (rv && !rv.delayed && now() < rv.revAt) return openReview(sid);
      }
      renderExam();
      if (updated && updated.delayed) alert("Your teacher has not released scores for this assessment yet. Please check back later.");
    }));
    S.refreshLb = null;
    if (lbSess) {
      const drawLb = async () => {
        const box = $("#cbExamLb"); if (!box) return;
        const rowsLb = await fetchLeaderboard(lbSess.id);
        const box2 = $("#cbExamLb"); if (!box2) return;
        box2.innerHTML = leaderboardHtml(rowsLb, lbSess.subject, profile().name, ex.color);
        const rf = box2.querySelector("#cbLbRef"); if (rf) rf.onclick = drawLb;
      };
      S.refreshLb = drawLb;
      drawLb();
    }
  }
  function bindCommon() {
    const b = root().querySelector("[data-back]");
    if (b) b.onclick = () => {
      const ex = examMeta(S.exam);
      if (S.view === "checkin") { S.pendingSid = null; S.checkinErr = ""; S.view = "exam"; }
      else if (S.view === "schools") { S.view = "pick"; S.exam = null; S.school = null; }
      else if (S.view === "exam") { if (ex.bySchool) { S.view = "schools"; S.school = null; } else { S.view = "pick"; S.exam = null; } }
      else S.view = "exam";
      render(); window.scrollTo(0, 0);
    };
  }

  // ---------- candidate check-in before starting (Name + Class Password when locked) ----------
  function renderCheckin() {
    document.body.classList.remove("cbt-test");
    const s = S.sessions.find((x) => x.id === S.pendingSid);
    if (!s || phaseOf(s) !== "live") { S.pendingSid = null; S.checkinErr = ""; S.view = "exam"; return render(); }
    const ex = examMeta(s.exam), p = profile();
    const isInst = s.exam === "SCHOOL" || s.exam === "UNIV";
    const namePh = isInst ? "e.g. Adebayo Pelumi (or Name + Class/Matric)" : "e.g. Adebayo Pelumi";
    const savedPw = pwFor(s.id);
    root().innerHTML = `${crumb((s.school ? s.school + " \u00b7 " : "") + s.subject, ex.color)}<div class="cb-page">
      <div class="cb-card cb-cand">
        <h3>${s.has_password ? "\ud83d\udd12 Restricted CBT Hall" : "\ud83d\udcdd Enter CBT Hall"}</h3>
        <div class="cb-muted" style="margin-bottom:10px">${s.has_password ? `Enter your full name and the <b>Class Password</b> from your teacher to start <b>${esc(s.subject)}</b>.` : `Enter your name before starting <b>${esc(s.subject)}</b>.`} You have <b id="cbChkTm">${hms(sWindowEnd(s) - now())}</b> left to begin. Your ${s.duration_min}-minute exam timer starts only when you press Start.</div>
        ${S.checkinErr ? `<div class="cb-err" id="cbChkErr">${esc(S.checkinErr)}</div>` : `<div class="cb-err" id="cbChkErr" style="display:none"></div>`}
        <label class="cb-lbl" for="cbChkName">Participant Full Name</label>
        <input id="cbChkName" class="cb-inp" type="text" maxlength="60" placeholder="${esc(namePh)}" value="${esc(p.name)}">
        ${s.has_password ? `
          <label class="cb-lbl" for="cbChkPw">\ud83d\udd12 Class / Subject Password</label>
          <div class="cb-pw-wrap">
            <input id="cbChkPw" class="cb-inp" type="password" maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Enter password from your teacher" value="${esc(savedPw)}">
            <button type="button" class="cb-pw-tog" id="cbPwTog">Show</button>
          </div>
        ` : ""}
        <button class="cb-btn" style="background:${ex.color}" id="cbChkGo">${s.has_password ? "Verify Password & Start Test \u2192" : "Start Timed Test Now \u2192"}</button>
      </div>
    </div>`;
    bindCommon();
    const nameInp = $("#cbChkName");
    const pwInp = $("#cbChkPw");
    const errBox = $("#cbChkErr");
    const showErr = (msg) => {
      S.checkinErr = msg;
      if (errBox) { errBox.textContent = msg; errBox.style.display = msg ? "block" : "none"; }
    };
    if (nameInp && !p.name) nameInp.focus();
    else if (pwInp && !savedPw) pwInp.focus();
    const tog = $("#cbPwTog");
    if (tog && pwInp) {
      tog.onclick = () => {
        const show = pwInp.type === "password";
        pwInp.type = show ? "text" : "password";
        tog.textContent = show ? "Hide" : "Show";
      };
    }
    const go = () => {
      const nm = (nameInp ? nameInp.value : "").trim();
      if (nm.length < 2) { showErr("Please enter your full name (at least 2 letters)."); if (nameInp) nameInp.focus(); return; }
      const pw = pwInp ? pwInp.value.trim() : "";
      if (s.has_password && !pw) { showErr("Please enter the Class / Subject Password provided by your teacher."); if (pwInp) pwInp.focus(); return; }
      showErr("");
      saveProfile(nm);
      const btn = $("#cbChkGo");
      if (btn) { btn.disabled = true; btn.textContent = "Verifying & loading questions\u2026"; }
      launchQuestions(s.id, pw, true);
    };
    $("#cbChkGo").onclick = go;
    if (pwInp) pwInp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    if (nameInp && !pwInp) nameInp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  }

  // ---------- the test ----------
  async function startTest(sid) {
    const s = S.sessions.find((x) => x.id === sid); if (!s || phaseOf(s) !== "live") { render(); return; }
    const p = profile();
    if (s.has_password || !p.name || p.name.length < 2) {
      S.pendingSid = sid; S.checkinErr = ""; S.view = "checkin"; render(); window.scrollTo(0, 0);
      return;
    }
    return launchQuestions(sid, "", false);
  }

  async function launchQuestions(sid, pw, fromCheckin) {
    const s = S.sessions.find((x) => x.id === sid);
    if (!s || phaseOf(s) !== "live") { S.pendingSid = null; S.view = "exam"; render(); return; }
    const ex = examMeta(s.exam), p = profile();
    if (!fromCheckin) root().innerHTML = '<div class="loading">Starting your timed test…</div>';

    let qs = [], delayResult = !!s.delay_result;
    let startedAt = now(), endAt = startedAt + s.duration_min * 60000, reviewAt = startedAt + (s.duration_min + s.review_min) * 60000;
    let studentName = p.name;
    if (MOCK) {
      if (s.has_password && String(pw || "").trim().toUpperCase() !== String(s.mock_pw || "DEMO2026").toUpperCase()) {
        S.pendingSid = sid; S.checkinErr = "Incorrect class password. (Demo password is DEMO2026)"; S.view = "checkin"; render(); return;
      }
      qs = MOCK_QS;
    } else {
      let out;
      try {
        out = await sbRpc("cbt_start_attempt", {
          p_session_id: sid,
          p_device_id: devId(),
          p_student_name: p.name,
          p_password: pw || null,
        });
      } catch (e) { out = { ok: false, error: "Could not connect to start this test. Check your connection and try again." }; }

      if (out && out.server_now) {
        const serverTime = new Date(out.server_now).getTime();
        if (Number.isFinite(serverTime)) clockOffset = serverTime - Date.now();
      }
      if (!out || !out.ok) {
        if (out && out.code === "BAD_PASSWORD") {
          S.pendingSid = sid; S.checkinErr = out.error || "Incorrect class password. Please check with your teacher and try again."; S.view = "checkin"; render(); return;
        }
        if (out && out.code === "ALREADY_SUBMITTED") {
          const submittedAt = new Date(out.submitted_at || out.server_now || now()).getTime();
          const reviewUntil = new Date(out.review_until || 0).getTime();
          saveResult({
            sid, exam: s.exam, school: s.school ? schoolOf(s) : null, subject: s.subject,
            leaderboard: !!s.leaderboard, hasPassword: !!s.has_password,
            delayed: !!out.delayed, studentName: out.student_name || p.name,
            at: Number.isFinite(submittedAt) ? submittedAt : now(),
            score: typeof out.score === "number" ? out.score : null, total: out.total || s.n_questions,
            used: Math.max(0, Number(out.used_sec || 0) * 1000), revAt: Number.isFinite(reviewUntil) ? reviewUntil : 0,
            uploaded: true,
          });
          S.pendingSid = null; S.checkinErr = ""; S.view = "exam"; render();
          alert("This device has already submitted this test. You cannot start a second attempt.");
          return;
        }
        if (out && out.code === "TIME_EXPIRED") {
          LS.set("cbt:attempt-expired:" + sid, true);
          S.pendingSid = null; S.checkinErr = ""; S.view = "exam"; render();
          alert(out.error || "The time for this device's attempt has expired.");
          return;
        }
        if (out && out.code === "WINDOW_CLOSED") {
          S.pendingSid = null; S.checkinErr = ""; S.view = "exam"; render();
          alert(out.error || "The 3-hour start window has closed. You can no longer begin this test.");
          return;
        }
        S.pendingSid = sid;
        S.checkinErr = out && out._missingRpc
          ? "The timed-start database update is not installed yet. Please contact ScholarHub."
          : (out && out.error) || "Could not start the test. Check your connection and try again.";
        S.view = "checkin"; render(); return;
      }

      qs = Array.isArray(out.questions) ? out.questions : [];
      delayResult = !!out.delay_result;
      const serverStart = new Date(out.started_at).getTime();
      const serverEnd = new Date(out.ends_at).getTime();
      const serverReviewEnd = new Date(out.review_until).getTime();
      if (!Number.isFinite(serverStart) || !Number.isFinite(serverEnd) || serverEnd <= serverStart) {
        S.pendingSid = sid; S.checkinErr = "The server returned an invalid exam timer. Please try again."; S.view = "checkin"; render(); return;
      }
      startedAt = serverStart; endAt = serverEnd;
      reviewAt = Number.isFinite(serverReviewEnd) ? serverReviewEnd : serverEnd + s.review_min * 60000;
      studentName = out.student_name || p.name;
    }

    if (!qs.length) {
      S.pendingSid = sid;
      S.checkinErr = "Questions are not available yet. Check your connection and try again before the start window closes.";
      S.view = "checkin"; render(); return;
    }

    if (s.has_password && pw) rememberPw(sid, pw);
    S.pendingSid = null; S.checkinErr = "";

    // Keep the server-selected question set; randomise only the order shown to this candidate.
    const n = MOCK ? Math.min(s.n_questions || 40, qs.length) : qs.length;
    const picked = shuffle(qs).slice(0, n);
    S.run = {
      sid,
      exam: s.exam,
      school: s.school ? schoolOf(s) : null,
      subject: s.subject,
      leaderboard: !!s.leaderboard,
      hasPassword: !!s.has_password,
      delayResult,
      pw: s.has_password ? (pw || pwFor(sid) || "") : "",
      studentName,
      qs: picked,
      ans: {},
      idx: 0,
      startedAt,
      endAt,
      revAt: reviewAt,
      submitted: false,
    };
    LS.set("cbt:run", S.run); S.view = "test"; render(); window.scrollTo(0, 0);
  }

  const LET = ["A", "B", "C", "D"];
  function renderTest() {
    const r = S.run, q = r.qs[r.idx], ex = examMeta(r.exam); document.body.classList.add("cbt-test");
    const img = q.image ? `<div class="cb-fig">${/^\s*<svg/i.test(q.image) ? q.image : `<img src="${esc(q.image)}" alt="">`}</div>` : "";
    const headLbl = (r.school ? r.school + " \u00b7 " : r.exam + " \u00b7 ") + r.subject;
    root().innerHTML = `<div class="cb-test${LS.get("cbt:big", false) ? " big" : ""}" style="--cb-c:${ex.color}"><div class="cb-thead" style="background:${ex.color}"><b>${esc(headLbl)}</b><span class="timer" id="cbTm" style="color:${ex.color}">${hms(r.endAt - now())}</span><button class="cb-az" id="cbAz" title="Text size">A<sup>+</sup></button></div>
      <div class="cb-qnum">Question ${r.idx + 1} of ${r.qs.length}${r.studentName ? ` \u00b7 \ud83d\udc64 ${esc(r.studentName)}` : ""}</div>${q.passage ? `<div class="cb-passage">${esc(q.passage)}</div>` : ""}<p class="cb-q">${esc(q.question)}</p>${img}
      ${LET.map((L) => `<button class="cb-opt${r.ans[q.id] === L ? " sel" : ""}" data-pick="${L}"><i>${L}.</i><span>${esc(q[L.toLowerCase()])}</span></button>`).join("")}
      <div class="cb-nav"><button data-nav="-1" ${r.idx === 0 ? "disabled" : ""}>\u2039 Previous</button><button data-nav="1" ${r.idx === r.qs.length - 1 ? "disabled" : ""}>Next \u203a</button><button class="submit" style="background:${ex.color};border-color:${ex.color}" data-submit="1">Submit</button></div>
      <div class="cb-grid">${r.qs.map((x, i) => `<span class="${r.ans[x.id] ? "done" : ""}${i === r.idx ? " cur" : ""}" data-go="${i}">${i + 1}</span>`).join("")}</div>
      <div class="cb-note">Answered ${Object.keys(r.ans).length}/${r.qs.length} \u00b7 Yellow ring = current \u00b7 Tap any number to jump</div></div>`;
    root().querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => { r.ans[q.id] = b.dataset.pick; LS.set("cbt:run", r); if (r.idx < r.qs.length - 1) { r.idx++; renderTest(); } else renderTest(); }));
    root().querySelectorAll("[data-nav]").forEach((b) => (b.onclick = () => { r.idx = Math.max(0, Math.min(r.qs.length - 1, r.idx + +b.dataset.nav)); LS.set("cbt:run", r); renderTest(); window.scrollTo(0, 0); }));
    root().querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { r.idx = +b.dataset.go; LS.set("cbt:run", r); renderTest(); window.scrollTo(0, 0); }));
    $("#cbAz").onclick = () => { LS.set("cbt:big", !LS.get("cbt:big", false)); renderTest(); };
    root().querySelector("[data-submit]").onclick = () => { const left = r.qs.length - Object.keys(r.ans).length; if (confirm(left ? `You have ${left} unanswered question${left > 1 ? "s" : ""}. Submit anyway?` : "Submit your answers?")) submit(false); };
  }
  function finishRun(run, auto) {                       // score it, keep the corrections until the review window closes
    const delayed = !!run.delayResult;
    const topics = {};
    let score = 0;
    if (!delayed) {
      run.qs.forEach((q) => {
        const tk = q.topic || "General";
        const t = (topics[tk] = topics[tk] || [0, 0]);
        t[1]++;
        if (run.ans[q.id] === q.answer) { score++; t[0]++; }
      });
    }
    const qIds = run.qs.map((q) => q.id);
    const ansCopy = Object.assign({}, run.ans);
    const res = {
      sid: run.sid,
      exam: run.exam,
      school: run.school || null,
      subject: run.subject,
      leaderboard: !!run.leaderboard,
      hasPassword: !!run.hasPassword,
      delayed,
      pw: run.pw || pwFor(run.sid) || "",
      ansMap: ansCopy,
      qIds,
      ansCount: Object.keys(ansCopy).length,
      studentName: run.studentName || profile().name || "",
      at: now(),
      revAt: run.revAt,
      score: delayed ? null : score,
      total: run.qs.length,
      topics,
      used: Math.max(1000, Math.min(now(), run.endAt) - run.startedAt),
      auto: !!auto,
      uploaded: false,
    };
    saveResult(res); run.submitted = true; LS.set("cbt:run", run);
    if (delayed) {
      LS.set("cbt:review:" + run.sid, {
        sid: run.sid,
        exam: run.exam,
        school: run.school || null,
        subject: run.subject,
        leaderboard: false,
        delayed: true,
        qIds,
        ans: ansCopy,
        pw: run.pw || pwFor(run.sid) || "",
        revAt: run.revAt,
        res,
      });
    } else {
      LS.set("cbt:review:" + run.sid, {
        sid: run.sid,
        exam: run.exam,
        school: run.school || null,
        subject: run.subject,
        leaderboard: !!run.leaderboard,
        delayed: false,
        qs: run.qs,
        ans: ansCopy,
        revAt: run.revAt,
        res,
      });
    }
    uploadScore(res);
    return res;
  }
  async function submit(auto) {
    const run = S.run; if (!run || run.submitted) return;
    const res = finishRun(run, auto); S.run = null; LS.del("cbt:run");
    document.body.classList.remove("cbt-test"); waShow(true);
    try { await uploadScore(res); } catch (e) {}
    try { if (typeof maybeInterstitial === "function") await maybeInterstitial(); } catch (e) {}   // natural break: done, waiting for the score
    openReview(run.sid);
  }
  function openReview(sid) {
    const rv = LS.get("cbt:review:" + sid, null); const res = resultFor(sid);
    if (res && res.delayed) {
      S.review = rv || { sid, exam: res.exam, school: res.school, subject: res.subject, delayed: true, revAt: now() + 600000, res };
      S.view = "result"; render(); window.scrollTo(0, 0);
      return;
    }
    if (!rv || rv.delayed || now() >= rv.revAt) {
      if (rv && now() >= rv.revAt) LS.del("cbt:review:" + sid);
      S.view = "exam"; render();
      if (res) alert("The correction window for this test has closed. Your score (" + res.score + "/" + res.total + ") is kept under Your scores.");
      return;
    }
    S.review = rv; S.view = "result"; render(); window.scrollTo(0, 0);
  }
  async function renderResult() {
    const rv = S.review, res = resultFor(rv.sid) || rv.res, ex = examMeta(rv.exam); document.body.classList.remove("cbt-test");
    if (res && !res.uploaded) await uploadScore(res);
    const subTag = (rv.school ? rv.school + " \u00b7 " : rv.exam + " \u00b7 ") + rv.subject;
    const candLine = res.studentName ? `<div class="cb-res-name">\ud83d\udc64 ${esc(res.studentName)}</div>` : "";

    // Delayed-release view (when a school holds scores until later)
    if (res && res.delayed) {
      root().innerHTML = `${crumb(subTag + " Submitted", ex.color)}<div class="cb-page">
        <div class="cb-res" style="background:linear-gradient(135deg,${ex.dark},${ex.color})">
          ${candLine}
          <div class="sm">${esc(subTag)} \u00b7 ${fmtD(res.at)} ${fmtT(res.at)}${res.auto ? " \u00b7 auto-submitted" : ""}</div>
          <div class="big" style="font-size:34px;margin:10px 0">\u2705 Submitted</div>
          <div class="sm">${typeof res.ansCount === "number" ? `${res.ansCount} of ${res.total} answered \u00b7 ` : ""}Time used ${hms(res.used)}</div>
        </div>
        <div class="cb-card cb-focus">
          <h3>\u23f3 Score Pending Teacher Release</h3>
          <p>Your answers and score have been securely recorded on your school's result spreadsheet. Your teacher has set scores to be released after grading closes.</p>
          <button class="cb-btn" style="background:${ex.color}" id="cbCheckRelBtn">Check if Score is Released \u21bb</button>
        </div>
        <button class="cb-btn-sec" data-back="1">Back to ${esc(rv.school || ex.name)}</button>
      </div>`;
      root().querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => { S.review = null; S.view = "exam"; S.exam = rv.exam; S.school = rv.school || null; render(); window.scrollTo(0, 0); }));
      const ck = $("#cbCheckRelBtn");
      if (ck) ck.onclick = async () => {
        ck.disabled = true; ck.textContent = "Checking\u2026";
        await fetchAll(true);
        const updated = resultFor(rv.sid);
        if (updated && !updated.delayed) {
          const freshRv = LS.get("cbt:review:" + rv.sid, null);
          if (freshRv && !freshRv.delayed && now() < freshRv.revAt) { S.review = freshRv; return renderResult(); }
          S.review = null; S.view = "exam"; return render();
        }
        ck.disabled = false; ck.textContent = "Check if Score is Released \u21bb";
        alert("Your teacher has not released scores yet. Please check back later.");
      };
      return;
    }

    const tips = await tipsFor(rv.exam, rv.subject); if (S.view !== "result") return;
    const tl = Object.entries(res.topics || {}).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]);
    const weak = tl.filter(([, v]) => v[0] / v[1] < 0.5).slice(0, 3);
    const pct = Math.round((res.score / res.total) * 100);
    const adEvery = 10, hasNative = typeof nativeFeed !== "undefined" && nativeFeed;
    root().innerHTML = `${crumb(subTag + " Result", ex.color)}<div class="cb-page">
      <div class="cb-res" style="background:linear-gradient(135deg,${ex.dark},${ex.color})">${candLine}<div class="sm">${esc(subTag)} \u00b7 ${fmtD(res.at)} ${fmtT(res.at)}${res.auto ? " \u00b7 auto-submitted" : ""}</div><div class="big">${res.score} / ${res.total}</div><div class="sm">${pct}% \u00b7 ${res.total - res.score} wrong \u00b7 Time used ${hms(res.used)}</div></div>
      ${rv.leaderboard ? `<div id="cbResLb"></div>` : ""}
      ${tl.length ? `<div class="cb-card"><h3>\ud83d\udcca Topic breakdown</h3><div class="cb-topics">${tl.map(([t, v]) => `<span class="${v[0] / v[1] < 0.5 ? "weak" : "ok"}">${esc(t)} ${v[0]}/${v[1]} ${v[0] / v[1] < 0.5 ? "\u26a0\ufe0f" : "\u2705"}</span>`).join("")}</div></div>` : ""}
      ${weak.length ? `<div class="cb-card cb-focus"><h3>\ud83d\udca1 Focus on this before the next test</h3>${weak.map(([t, v]) => `<p><b>${esc(t)}</b> \u2014 you missed ${v[1] - v[0]} of ${v[1]}. ${esc(tips[t] || "Revise this topic from your notes/textbook and practise more questions on it.")}</p>`).join("")}</div>` : `<div class="cb-card cb-focus"><h3>\ud83c\udf89 Well done</h3><p>You scored 50% or more in every topic. Keep practising daily to stay sharp.</p></div>`}
      <div class="cb-muted" style="margin:4px 2px 10px">Review \u2014 your answer and the correct option for every question. Closes at <b>${fmtT(rv.revAt)}</b> (<span id="cbRv">${hms(rv.revAt - now())}</span>).</div>
      ${(rv.qs || []).map((q, i) => { const my = (rv.ans || {})[q.id]; const ok = my === q.answer;
        const ad = hasNative && i > 0 && i % adEvery === 0 ? `<div class="cb-card ad-slot"><capacitor-admob-native feed-id="list" slot-key="cbt-ad-${rv.sid}-${i}" style="display:block;height:300px"></capacitor-admob-native></div>` : "";
        return `${ad}<div class="cb-rev"><div class="tag ${ok ? "ok" : "no"}">${ok ? "\u2713" : "\u2717"} Question ${i + 1} \u2014 ${ok ? "Correct" : my ? "Wrong" : "Not answered"} \u00b7 <i>${esc(q.topic || "General")}</i></div>${q.passage ? `<div class="cb-passage small">${esc(q.passage)}</div>` : ""}<p class="q">${esc(q.question)}</p>${q.image ? `<div class="cb-fig">${/^\s*<svg/i.test(q.image) ? q.image : `<img src="${esc(q.image)}" alt="">`}</div>` : ""}
          ${LET.map((L) => `<div class="o${L === q.answer ? " right" : ""}${my === L && !ok ? " wrong" : ""}">${L}. ${esc(q[L.toLowerCase()])}${L === q.answer ? " \u2713" + (ok ? "" : " correct") : ""}${my === L && !ok ? " \u2014 your answer" : ""}</div>`).join("")}
          ${q.explanation ? `<div class="exp">\ud83d\udca1 ${esc(q.explanation)}</div>` : ""}</div>`; }).join("")}
      <div class="cb-note">Corrections disappear when the review closes. Your score and topic breakdown stay under "Your scores this week".</div>
      <button class="cb-btn" style="background:${ex.color}" data-back="1">Back to ${esc(rv.school || ex.name)}</button></div>`;
    root().querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => { S.review = null; S.view = "exam"; S.exam = rv.exam; S.school = rv.school || null; render(); window.scrollTo(0, 0); }));
    S.refreshLb = null;
    if (rv.leaderboard) {
      const drawResLb = async () => {
        const box = $("#cbResLb"); if (!box) return;
        const rowsLb = await fetchLeaderboard(rv.sid);
        const box2 = $("#cbResLb"); if (!box2) return;
        box2.innerHTML = leaderboardHtml(rowsLb, rv.subject, res.studentName, ex.color);
        const rf = box2.querySelector("#cbLbRef"); if (rf) rf.onclick = drawResLb;
      };
      S.refreshLb = drawResLb;
      drawResLb();
      setTimeout(() => { if (S.view === "result" && S.review && S.review.sid === rv.sid) drawResLb(); }, 3500);
    }
  }

  // ---------- one-second tick: availability countdowns, per-attempt auto-submit, review expiry ----------
  function startTick() {
    if (S.tick) return;
    S.tick = setInterval(() => {
      const run = LS.get("cbt:run", null);
      if (run && !run.submitted && now() >= run.endAt) {                     // time up -> auto-submit (even if the user is on another page)
        if (S.run && state.tab === "cbt" && S.view === "test") { submit(true); return; }
        finishRun(run, true); LS.del("cbt:run"); S.run = null; if (typeof showToast === "function") showToast("\ud83d\udcdd CBT", "Time is up \u2014 your " + run.subject + " test was submitted. Open CBT Practice to see your result.", 9000);
      }
      if (state.tab !== "cbt") return;
      if (S.view === "test" && S.run) { const t = $("#cbTm"); if (t) t.textContent = hms(S.run.endAt - now()); return; }
      if (S.view === "checkin" && S.pendingSid) {
        const s = S.sessions.find((x) => x.id === S.pendingSid);
        if (!s || phaseOf(s) !== "live") { S.pendingSid = null; S.checkinErr = ""; S.view = "exam"; render(); return; }
        const t = $("#cbChkTm"); if (t) t.textContent = hms(sWindowEnd(s) - now()); return;
      }
      if (S.view === "result" && S.review && !S.review.delayed) { const t = $("#cbRv"); if (t) t.textContent = hms(S.review.revAt - now()); if (now() >= S.review.revAt) { LS.del("cbt:review:" + S.review.sid); S.review = null; S.view = "exam"; render(); } return; }
      if (S.view === "exam" && S.exam) {
        const cur = currentSession(S.exam, S.school); const cd = $("#cbCd");
        if (cur && phaseOf(cur) === "before") { if (cd) cd.textContent = hms(sStart(cur) - now()); if (sStart(cur) - now() <= 0) render(); }
        else if (cur && phaseOf(cur) === "live" && !resultFor(cur.id) && !attemptExpired(cur.id)) { if (cd) cd.textContent = hms(sWindowEnd(cur) - now()); }
        else if (cur && cd) render();
        if (!cur && cd) render();
      }
    }, 1000);
    setInterval(() => { if (state.tab === "cbt" && !document.hidden && (S.view === "exam" || S.view === "result") && typeof S.refreshLb === "function") S.refreshLb(); }, 25000);  // live Top 3 Tree updates for audience
    setInterval(() => { if (state.tab === "cbt" && S.view !== "test" && S.view !== "checkin") fetchAll(true).then(() => { if (S.view !== "test" && S.view !== "checkin") render(); }); }, 5 * 60000);  // refresh the timetable every 5 min
  }

  // ---------- "starts in 10 minutes" reminders, scheduled on the phone for the coming week ----------
  async function scheduleReminders(ex, school) {
    if (!isNative || !LocalNotif) return;
    try {
      const key = ex + "|" + (school || "");
      const p = await LocalNotif.getPending();
      const mine = p.notifications.filter((n) => n.extra && n.extra.cbtKey === key);
      if (mine.length) await LocalNotif.cancel({ notifications: mine.map((n) => ({ id: n.id })) });
      const idx = Math.max(0, EXAMS.findIndex((e) => e.id === ex));
      const list = examSessions(ex, school).filter((s) => sStart(s) - 600000 > now() && sStart(s) < now() + 7 * 864e5).slice(0, 14).map((s) => ({
        id: 880000000 + idx * 150000 + (s.id % 140000),
        title: `\u23f0 ${(s.school ? s.school + " \u00b7 " : s.exam + " ")}${s.subject} start window opens in 10 mins`,
        body: `Opens at ${fmtT(sStart(s))} and closes at ${fmtT(sWindowEnd(s))}. Your full timer starts when you tap Start.`,
        summaryText: `ScholarHub \u00b7 ${s.school || s.exam} CBT`,
        schedule: { at: new Date(Date.now() + (sStart(s) - 600000 - now())), allowWhileIdle: true },
        extra: { cbt: s.exam, school: s.school || "", cbtKey: key },
        smallIcon: "ic_stat_push",
        channelId: "scholarhub_deadlines",
      }));
      if (list.length) await LocalNotif.schedule({ notifications: list });
    } catch (e) { console.warn("cbt reminders", e); }
  }

  // ---------- floating WhatsApp button (draggable, remembers its place, long-press to hide; comes back after an exam / next launch) ----------
  let waHidden = false;
  function waShow(force) { const b = $("#waFab"); if (!b) return; if (force) waHidden = false; b.style.display = waHidden ? "none" : ""; }
  function initWA() {
    if ($("#waFab")) return;
    const b = document.createElement("button"); b.id = "waFab"; b.setAttribute("aria-label", "Join our WhatsApp group");
    b.innerHTML = '<svg viewBox="0 0 32 32" width="30" height="30" fill="#fff"><path d="M16 3C9.4 3 4 8.3 4 14.9c0 2.3.7 4.5 1.9 6.4L4 29l7.9-1.9c1.8 1 3.9 1.5 6.1 1.5 6.6 0 12-5.3 12-11.9S22.6 3 16 3zm0 21.7c-1.9 0-3.8-.5-5.4-1.5l-.4-.2-4.7 1.1 1.2-4.4-.3-.4a9.6 9.6 0 0 1-1.6-5.4C4.8 9.5 9.8 4.8 16 4.8s11.2 4.7 11.2 10.1-5 9.8-11.2 9.8zm6.1-7.3c-.3-.2-2-1-2.3-1.1-.3-.1-.5-.2-.8.2-.2.3-.9 1.1-1.1 1.3-.2.2-.4.3-.7.1-.3-.2-1.4-.5-2.7-1.7-1-.9-1.7-2-1.9-2.3-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6l-1-2.5c-.3-.6-.6-.5-.8-.5h-.7c-.2 0-.6.1-.9.4-.3.3-1.2 1.2-1.2 2.9s1.2 3.3 1.4 3.6c.2.2 2.4 3.7 5.9 5.1 2.9 1.2 3.5 1 4.1.9.6-.1 2-.8 2.3-1.6.3-.8.3-1.5.2-1.6-.1-.2-.3-.3-.7-.5z"/></svg>';
    document.body.appendChild(b);
    const pos = LS.get("wa:pos", null); if (pos) place(pos.x, pos.y, false);
    function bounds() { const tabs = document.querySelector(".tabs"); const top = (document.querySelector("header") || { getBoundingClientRect: () => ({ bottom: 60 }) }).getBoundingClientRect().bottom + 8; const bottom = (tabs ? tabs.getBoundingClientRect().top : window.innerHeight) - 8 - 56; return { top, bottom, left: 8, right: window.innerWidth - 8 - 56 }; }
    function place(x, y, save) { const bb = bounds(); x = Math.max(bb.left, Math.min(bb.right, x)); y = Math.max(bb.top, Math.min(bb.bottom, y)); b.style.left = x + "px"; b.style.top = y + "px"; b.style.right = "auto"; b.style.bottom = "auto"; if (save) LS.set("wa:pos", { x, y }); }
    let sx = 0, sy = 0, ox = 0, oy = 0, drag = false, press = null, longed = false;
    b.addEventListener("pointerdown", (e) => { const r = b.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; drag = false; longed = false; b.setPointerCapture(e.pointerId); press = setTimeout(() => { longed = true; if (confirm("Hide the WhatsApp button? It comes back after your next exam or when you reopen the app.")) { waHidden = true; waShow(); } }, 650); });
    b.addEventListener("pointermove", (e) => { const dx = e.clientX - sx, dy = e.clientY - sy; if (!drag && Math.hypot(dx, dy) > 6) { drag = true; clearTimeout(press); b.classList.add("drag"); } if (drag) place(ox + dx, oy + dy, false); });
    const up = (e) => { clearTimeout(press); b.classList.remove("drag"); if (drag) { const r = b.getBoundingClientRect(); const bb = bounds(); place(r.left + 28 < window.innerWidth / 2 ? bb.left : bb.right, r.top, true); } else if (!longed && e.type === "pointerup") openUrl(S.settings.whatsapp_url || WA_DEFAULT); drag = false; };
    b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
    window.addEventListener("resize", () => { const p = LS.get("wa:pos", null); if (p) place(p.x, p.y, false); });
    api("/app_settings?select=key,value").then((r) => { S.settings = Object.assign(S.settings, Object.fromEntries(r.items.map((x) => [x.key, x.value]))); }).catch(() => {});
  }

  // ---------- sample data for ?cbtmock=1 previews ----------
  const MOCK_TIPS = { Geometry: "Revise angles in polygons (sum = (n - 2) x 180 degrees), circle theorems and properties of triangles.", Trigonometry: "Revise SOHCAHTOA, special angles (30, 45, 60 degrees) and the sine/cosine rules." };
  const MOCK_QS = [];
  function mock() {
    const t0 = now() - 30000;
    S.sessions = [
      { id: 1, exam: "JAMB", school: null, subject: "Mathematics", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: true, has_password: false, delay_result: false },
      { id: 2, exam: "WAEC", school: null, subject: "English Language", starts_at: new Date(t0).toISOString(), duration_min: 35, review_min: 30, n_questions: 8, leaderboard: true, has_password: false, delay_result: false },
      { id: 3, exam: "NECO", school: null, subject: "Biology", starts_at: new Date(t0).toISOString(), duration_min: 35, review_min: 30, n_questions: 8, leaderboard: false, has_password: false, delay_result: false },
      { id: 4, exam: "POST_UTME", school: "University of Ibadan (UI)", subject: "UI Post-UTME General Screening", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: true, has_password: false, delay_result: false },
      { id: 5, exam: "POST_UTME", school: "University of Lagos (UNILAG)", subject: "UNILAG Post-UTME Practice", starts_at: new Date(t0 + 3600000).toISOString(), duration_min: 30, review_min: 30, n_questions: 40, leaderboard: false, has_password: false, delay_result: false },
      { id: 6, exam: "UNIV", school: "University of Ibadan (UI)", subject: "GES 101 \u2014 Use of English", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: false, has_password: true, mock_pw: "DEMO2026", delay_result: false },
      { id: 7, exam: "SCHOOL", school: "International School Ibadan (ISI)", subject: "SS3 Mathematics Continuous Assessment", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: false, has_password: true, mock_pw: "DEMO2026", delay_result: false },
    ];
    S.notices = [
      { exam: null, school: null, body: "Free CBT practice runs daily across JAMB, WAEC, NECO, Post-UTME, University CBT and School CBT." },
    ];
    const circ = '<svg viewBox="0 0 240 220" width="240" height="220" font-family="system-ui" font-size="16"><circle cx="120" cy="115" r="90" fill="none" stroke="#0f172a" stroke-width="2.5"/><circle cx="120" cy="115" r="3"/><text x="112" y="140">O</text><line x1="120" y1="115" x2="46" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="120" y1="115" x2="194" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="46" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><line x1="194" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><text x="106" y="96" fill="#dc2626" font-size="14">110\u00b0</text><text x="28" y="60">A</text><text x="200" y="60">B</text><text x="113" y="222">C</text></svg>';
    MOCK_QS.length = 0;
    MOCK_QS.push(
      { id: 1, topic: "Algebra", question: "If 2x + 3y = 12 and x \u2212 y = 1, find the value of x.", a: "1", b: "3", c: "5", d: "7", answer: "B", explanation: "From x \u2212 y = 1, x = y + 1. Substitute: 2(y + 1) + 3y = 12, so 5y = 10, y = 2 and x = 3." },
      { id: 2, topic: "Geometry", question: "The sum of the interior angles of a hexagon is", a: "540\u00b0", b: "720\u00b0", c: "900\u00b0", d: "1080\u00b0", answer: "B", explanation: "Sum = (n \u2212 2) \u00d7 180\u00b0 = 4 \u00d7 180\u00b0 = 720\u00b0." },
      { id: 3, topic: "Geometry", image: circ, question: "In the diagram, O is the centre of the circle and \u2220AOB = 110\u00b0. Find \u2220ACB.", a: "45\u00b0", b: "55\u00b0", c: "70\u00b0", d: "110\u00b0", answer: "B", explanation: "The angle at the centre is twice the angle at the circumference: 110\u00b0 \u00f7 2 = 55\u00b0." },
      { id: 4, topic: "Trigonometry", question: "Evaluate sin 30\u00b0 + cos 60\u00b0.", a: "0", b: "\u00bd", c: "1", d: "\u221a3", answer: "C", explanation: "sin 30\u00b0 = \u00bd and cos 60\u00b0 = \u00bd, so the sum is 1." },
      { id: 5, topic: "Statistics", question: "The mean of 4, 6, 8, x and 12 is 8. Find x.", a: "8", b: "10", c: "12", d: "14", answer: "B", explanation: "Sum = 8 \u00d7 5 = 40; 4 + 6 + 8 + 12 = 30, so x = 10." },
      { id: 6, topic: "Indices and logarithms", question: "Simplify 2\u00b3 \u00d7 2\u2074 \u00f7 2\u2075.", a: "2", b: "4", c: "8", d: "16", answer: "B", explanation: "Add the powers when multiplying and subtract when dividing: 3 + 4 \u2212 5 = 2, so 2\u00b2 = 4." },
      { id: 7, topic: "Trigonometry", question: "A ladder 10 m long leans against a wall making 60\u00b0 with the ground. How high up the wall does it reach?", a: "5 m", b: "5\u221a3 m", c: "10\u221a3 m", d: "20 m", answer: "B", explanation: "Height = 10 \u00d7 sin 60\u00b0 = 10 \u00d7 (\u221a3/2) = 5\u221a3 m." },
      { id: 8, topic: "Probability", question: "A fair die is thrown once. What is the probability of getting a prime number?", a: "1/6", b: "1/3", c: "1/2", d: "2/3", answer: "C", explanation: "Primes on a die: 2, 3, 5 \u2192 3 out of 6 = 1/2." }
    );
  }

  window.CBT = {
    show,
    invalidate: () => { S.loaded = false; S.tips = {}; LS.del("cbt:cache"); },
    open: (ex, school) => {
      const m = EXAMS.find((e) => e.id === ex) || EXAMS[0];
      S.exam = m.id;
      S.school = m.bySchool && school ? school : null;
      S.view = m.bySchool && !S.school ? "schools" : "exam";
      S.loaded = false;
    },
    inTest: () => !!(S.run && state.tab === "cbt" && S.view === "test"),
    onExit: () => { document.body.classList.remove("mode-cbt", "cbt-test"); },
  };
  initWA();
  cleanup(); startTick();   // so a running test still auto-submits on time even if the user never returns to the page
})();
