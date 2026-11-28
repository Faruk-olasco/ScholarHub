// ScholarHub - CBT Practice (JAMB, WAEC, NECO, Post-UTME, University CBT & School CBT) + Leaderboard + floating WhatsApp button.
// Loaded after app.js and uses its helpers ($, esc, api, openUrl, maybeInterstitial, LocalNotif, isNative, state, nativeFeed, SB_URL, SB_HEADERS).
// Rules: tests run ONLY at scheduled times; candidate enters name before starting; answers hidden until Submit; auto-submit when time is up;
// optional per-subject leaderboard (`leaderboard = true`) auto-deletes from Supabase within 16 hours; local scores reset every Monday.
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
      needReg: false,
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
      needReg: true,
      regLabel: "Matric / Reg Number",
      regHint: "e.g. 230491 or CSC/2024/019",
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
      needReg: true,
      regLabel: "Class / Admission No.",
      regHint: "e.g. SS3A or ADM-104",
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
  const MOCK = /[?&]cbtmock/.test(location.search);                 // ?cbtmock=1 -> built-in sample data (for previewing the screens)
  const LS = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
    del: (k) => localStorage.removeItem(k),
  };

  // ---------- candidate profile & anonymous device key ----------
  function devId() {
    let d = LS.get("cbt:dev", "");
    if (!d) { d = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); LS.set("cbt:dev", d); }
    return d;
  }
  function profile() { return LS.get("cbt:profile", { name: "", reg: "" }); }
  function saveProfile(name, reg) {
    const p = profile();
    if (name !== undefined) p.name = String(name || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (reg !== undefined) p.reg = String(reg || "").replace(/\s+/g, " ").trim().slice(0, 40);
    LS.set("cbt:profile", p);
    return p;
  }

  let clockOffset = 0;                                              // server_now - Date.now(), so wrong phone clocks still match Supabase RLS
  const now = () => Date.now() + clockOffset;
  const sStart = (s) => new Date(s.starts_at).getTime();
  const sEnd = (s) => sStart(s) + s.duration_min * 60000;
  const sRev = (s) => sEnd(s) + s.review_min * 60000;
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
    view: "pick", pendingSid: null, editName: false,
    loaded: false, run: null, review: null, tick: null,
  };

  // ---------- scores on the phone, reset every Monday 00:00 (Nigeria time) ----------
  function weekKey() { const d = new Date(now() + 3600000); const day = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10); }
  function results() { let r = LS.get("cbt:results", null); if (!r || r.week !== weekKey()) { r = { week: weekKey(), list: [] }; LS.set("cbt:results", r); } return r; }
  function resultFor(sid) { return results().list.find((x) => x.sid === sid); }
  function saveResult(res) { const r = results(); r.list = r.list.filter((x) => x.sid !== res.sid); r.list.unshift(res); LS.set("cbt:results", r); }

  // ---------- upload score to temporary 16-hour Supabase leaderboard / school sheet ----------
  async function uploadScore(res) {
    if (MOCK || !res || res.uploaded) return;
    const shouldSave = !!(res.leaderboard || res.exam === "UNIV" || res.exam === "SCHOOL");
    if (!shouldSave || !res.studentName) return;
    try {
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
          reg_no: res.regNo || null,
          device_id: devId(),
          score: res.score,
          total: res.total,
          used_sec: Math.max(1, Math.round((res.used || 0) / 1000)),
        }),
      });
      if (r.ok || r.status === 409) {
        res.uploaded = true;
        saveResult(res);
      }
    } catch (e) { console.warn("cbt score upload", e); }
  }

  async function fetchLeaderboard(sid) {
    if (MOCK) {
      const p = profile();
      return [
        { student_name: p.name || "Adebayo Pelumi", score: 8, total: 8, used_sec: 95 },
        { student_name: "Chidinma Okafor", score: 7, total: 8, used_sec: 112 },
        { student_name: "Ibrahim Musa", score: 7, total: 8, used_sec: 134 },
      ];
    }
    try {
      const r = await api(`/cbt_leaderboard?session_id=eq.${sid}&select=student_name,score,total,used_sec&order=score.desc,used_sec.asc,submitted_at.asc&limit=10`);
      return r.items || [];
    } catch (e) { return []; }
  }

  function leaderboardHtml(rows, subject, myName, color) {
    const medals = ["\ud83e\udd47", "\ud83e\udd48", "\ud83e\udd49"];
    const me = String(myName || "").trim().toLowerCase();
    return `<div class="cb-card cb-lb">
      <div class="cb-lb-hd"><h3>\ud83c\udfc6 Top 10 Leaderboard \u00b7 ${esc(subject)}</h3><button class="cb-lb-ref" id="cbLbRef" title="Refresh leaderboard">\u21bb</button></div>
      ${rows.length
        ? `<div class="cb-lb-list">${rows.map((x, i) => {
            const isMe = me && String(x.student_name || "").trim().toLowerCase() === me;
            return `<div class="cb-lb-row${isMe ? " me" : ""}" style="${isMe ? `border-color:${color}` : ""}">
              <span class="rk">${medals[i] || (i + 1) + "."}</span>
              <span class="nm">${esc(x.student_name)}</span>
              <span class="tm">\u23f1 ${hms((x.used_sec || 0) * 1000)}</span>
              <b class="sc" style="color:${color}">${x.score}/${x.total}</b>
            </div>`;
          }).join("")}</div>`
        : `<div class="cb-muted">No submitted scores yet for this session. Be the first to finish!</div>`}
      <div class="cb-muted" style="font-size:12px;margin-top:8px;text-align:center">Ranked by highest score, then fastest time \u00b7 Auto-clears within 16 hours.</div>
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
  const phaseOf = (s) => (now() < sStart(s) ? "before" : now() < sEnd(s) ? "live" : now() < sRev(s) ? "review" : "over");
  const pickCurrent = (list) =>
    list.find((s) => phaseOf(s) === "live" && !resultFor(s.id))
    || list.find((s) => phaseOf(s) === "live")
    || list.find((s) => phaseOf(s) === "review" && resultFor(s.id))
    || list.find((s) => phaseOf(s) === "before")
    || list.find((s) => phaseOf(s) === "review")
    || null;
  const currentSession = (ex, school) => pickCurrent(examSessions(ex, school));

  function latestLeaderboardSession(sessions) {
    const cutoff = now() - 16 * 3600000;
    const active = sessions.filter((s) => s.leaderboard && sStart(s) <= now() && sEnd(s) >= cutoff);
    return active.length ? active[active.length - 1] : null;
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
    if (ph === "live") return `<span class="nx live-nx">\ud83d\udfe2 LIVE NOW: ${esc(cur.subject)} (closes ${fmtT(sEnd(cur))})</span>`;
    if (ph === "review") return `<span class="nx" style="color:${color}">\ud83d\udcdd Just finished: ${esc(cur.subject)} \u00b7 review open</span>`;
    return `<span class="nx" style="color:${color}">\u23f0 Next test: ${esc(cur.subject)}, ${isToday(sStart(cur)) ? "today" : fmtD(sStart(cur))} ${fmtT(sStart(cur))}</span>`;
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
    root().innerHTML = `<div class="cb-pick"><h2>\ud83d\udcdd Free CBT Practice</h2><p>Choose your exam or institution category. Tests run at scheduled times, just like the real CBT hall.</p>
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

    const partnerMsg = ex.id === "POST_UTME"
      ? "Want a specific university, polytechnic or college Post-UTME mock added? Let us know on WhatsApp."
      : `Are you a lecturer, HOD, principal or teacher? Host timed ${ex.name} assessments for your students on ScholarHub \u2014 separated cleanly under your ${ex.schoolLabel.toLowerCase()}'s name.`;

    root().innerHTML = `${crumb(ex.name + " \u00b7 Select " + ex.schoolLabel, ex.color)}<div class="cb-page">
      ${noticeHtml(ex.id, null)}
      ${all.length > 1 ? `<div class="cb-sbox"><input id="cbSchQ" type="search" placeholder="Search ${esc(ex.schoolLabel.toLowerCase())} name\u2026" value="${esc(S.schoolQ)}"></div>` : ""}
      <div id="cbSchList">${cardsHtml}</div>
      <div class="cb-card cb-partner"><h3>\ud83c\udfdb Upload questions for your ${esc(ex.schoolLabel.toLowerCase())}</h3><div class="cb-muted">${esc(partnerMsg)}</div><button class="cb-btn" style="background:${ex.color}" id="cbWaPartner">Contact ScholarHub on WhatsApp \u2197</button></div>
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
    const wp = $("#cbWaPartner"); if (wp) wp.onclick = () => openUrl(S.settings.whatsapp_partner_url || S.settings.whatsapp_url || WA_DEFAULT);
  }

  function candidateStripHtml(ex) {
    const p = profile();
    if (S.editName || !p.name || (ex.needReg && !p.reg)) {
      return `<div class="cb-card cb-cand">
        <h3>\ud83d\udc64 Candidate details</h3>
        <div class="cb-muted" style="margin-bottom:8px">Enter your name now so it appears on your result${ex.needReg ? " and school score sheet" : " and any active leaderboard"}.</div>
        <input id="cbPName" class="cb-inp" type="text" maxlength="60" placeholder="Your full name (e.g. Adebayo Pelumi)" value="${esc(p.name)}">
        ${ex.needReg ? `<input id="cbPReg" class="cb-inp" type="text" maxlength="40" placeholder="${esc(ex.regLabel + " (" + ex.regHint + ")")}" value="${esc(p.reg)}">` : ""}
        <div class="cb-cand-act">
          ${p.name ? `<button class="ghost" id="cbPCancel">Cancel</button>` : ""}
          <button style="background:${ex.color}" id="cbPSave">Save name</button>
        </div>
      </div>`;
    }
    return `<div class="cb-cand-bar"><span>\ud83d\udc64 <b>${esc(p.name)}</b>${ex.needReg && p.reg ? ` \u00b7 <small>${esc(p.reg)}</small>` : ""}</span><button id="cbPEdit" style="color:${ex.color}">Edit</button></div>`;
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
      const when = `${isToday(sStart(cur)) ? "Today" : fmtD(sStart(cur))} \u00b7 ${fmtT(sStart(cur))} \u2013 ${fmtT(sEnd(cur))} \u00b7 ${cur.n_questions} questions${cur.leaderboard ? " \u00b7 \ud83c\udfc6 Leaderboard" : ""}${cur.access_code ? " \u00b7 \ud83d\udd12 Code" : ""}`;
      let big = "", btn = "";
      if (ph === "before") { big = `<div class="cd" id="cbCd">${hms(sStart(cur) - now())}</div><div class="info">Set your name above and stay on this page \u2014 starts automatically at 00:00.</div>`; btn = `<button disabled style="color:${ex.dark}">Test not started yet</button>`; }
      else if (ph === "live" && !res) { big = `<div class="cd" id="cbCd">${hms(sEnd(cur) - now())}</div><div class="info">The test is LIVE. Time left until it closes for everyone.</div>`; btn = `<button data-start="${cur.id}" style="color:${ex.dark}">Start test now</button>`; }
      else if (ph === "live" && res) { big = `<div class="cd">${res.score} / ${res.total}</div><div class="info">${res.studentName ? esc(res.studentName) + " \u00b7 " : ""}Submitted. Corrections open until ${fmtT(sRev(cur))}.</div>`; btn = `<button data-review="${cur.id}" style="color:${ex.dark}">See corrections${cur.leaderboard ? " & leaderboard" : ""}</button>`; }
      else if (ph === "review" && res) { big = `<div class="cd">${res.score} / ${res.total}</div><div class="info">${res.studentName ? esc(res.studentName) + " \u00b7 " : ""}Test closed. Corrections open until ${fmtT(sRev(cur))}.</div>`; btn = `<button data-review="${cur.id}" style="color:${ex.dark}">See corrections${cur.leaderboard ? " & leaderboard" : ""}</button>`; }
      else { big = `<div class="cd">Closed</div><div class="info">You missed this test. Check the timetable below for the next subject.</div>`; }
      top = `<div class="cb-next${ph === "live" ? " live" : ""}" ${ph === "live" ? "" : heroBg}><div class="lbl">${ph === "live" ? "\ud83d\udfe2 Live now" : ph === "review" ? "Just finished" : "Next scheduled test"}${S.school ? " \u00b7 " + esc(S.school) : ""}</div><div class="sub">${esc(cur.subject)}</div><div class="info">${when}</div>${big}${btn}</div>`;
    }
    const dayStart = new Date(now()); dayStart.setHours(0, 0, 0, 0);
    const tt = sessions.filter((s) => sStart(s) >= dayStart.getTime() && sStart(s) < dayStart.getTime() + 14 * 864e5);
    let lastDay = ""; const rows = tt.map((s) => { const d = isToday(sStart(s)) ? "Today (" + new Date(sStart(s)).toLocaleDateString([], { weekday: "short" }) + ")" : fmtD(sStart(s)); const first = d !== lastDay; lastDay = d; const p = phaseOf(s); const r = resultFor(s.id);
      const lbIcon = s.leaderboard ? ' <span title="Leaderboard active">\ud83c\udfc6</span>' : "";
      const pill = p === "live" && !r ? `<button class="pill live cb-act" data-start="${s.id}">LIVE \u00b7 Start</button>`
        : (p === "live" || p === "review") && r ? `<button class="pill done cb-act" data-review="${s.id}">${r.score}/${r.total} \u00b7 Review</button>`
        : p === "over" || p === "review" ? (r ? `<i class="pill done">${r.score}/${r.total}</i>` : '<i class="pill miss">Missed</i>')
        : cur && s.id === cur.id ? '<i class="pill next">Next</i>' : "";
      return `<tr class="${isToday(sStart(s)) ? "today" : ""}"><td>${first ? d : ""}</td><td>${esc(s.subject)}${lbIcon}${pill}</td><td>${fmtT(sStart(s))}</td></tr>`; }).join("");
    const my = results().list.filter((r) => r.exam === ex.id && (!ex.bySchool || (r.school || "General") === S.school));
    const lbSess = latestLeaderboardSession(sessions);
    const headTitle = ex.bySchool ? `${S.school} \u00b7 ${ex.name}` : `${ex.name} \u00b7 CBT Practice`;
    root().innerHTML = `${crumb(headTitle, ex.color)}<div class="cb-page">${candidateStripHtml(ex)}${top}${noticeHtml(ex.id, S.school)}
      ${lbSess ? `<div id="cbExamLb"></div>` : ""}
      <div class="cb-card"><h3>\ud83d\udcc5 ${S.school ? esc(S.school) + " Timetable" : "Timetable"}</h3>${rows ? `<table class="cb-tt"><tr><th>Day</th><th>Subject / Course</th><th>Time</th></tr>${rows}</table>` : '<div class="cb-muted">No upcoming tests scheduled yet. Tap \u21bb at the top to refresh.</div>'}</div>
      <div class="cb-card cb-score"><h3>\ud83d\udcc8 Your scores this week</h3>${my.length ? my.map((r) => `<div><span>${esc(r.subject)}${r.studentName ? " (" + esc(r.studentName) + ")" : ""} \u00b7 ${fmtD(r.at)} ${fmtT(r.at)}</span><b>${r.score} / ${r.total}</b></div>`).join("") : '<div class="cb-muted">No test taken yet this week.</div>'}<div class="cb-muted" style="text-align:center;margin-top:8px">Scores are kept on this phone only and reset every Monday.</div></div></div>`;
    bindCommon();
    const pe = $("#cbPEdit"); if (pe) pe.onclick = () => { S.editName = true; renderExam(); const i = $("#cbPName"); if (i) i.focus(); };
    const pc = $("#cbPCancel"); if (pc) pc.onclick = () => { S.editName = false; renderExam(); };
    const ps = $("#cbPSave"); if (ps) ps.onclick = () => {
      const nm = ($("#cbPName") ? $("#cbPName").value : "").trim();
      const rg = ($("#cbPReg") ? $("#cbPReg").value : "").trim();
      if (nm.length < 2) { alert("Please enter your full name (at least 2 letters)."); return; }
      if (ex.needReg && rg.length < 2) { alert("Please enter your " + ex.regLabel + "."); return; }
      saveProfile(nm, ex.needReg ? rg : undefined);
      S.editName = false; renderExam();
    };
    root().querySelectorAll("[data-start]").forEach((st) => (st.onclick = () => startTest(+st.dataset.start, false)));
    root().querySelectorAll("[data-review]").forEach((rv) => (rv.onclick = () => openReview(+rv.dataset.review)));
    if (lbSess) {
      const drawLb = async () => {
        const box = $("#cbExamLb"); if (!box) return;
        const rowsLb = await fetchLeaderboard(lbSess.id);
        const box2 = $("#cbExamLb"); if (!box2) return;
        box2.innerHTML = leaderboardHtml(rowsLb, lbSess.subject, profile().name, ex.color);
        const rf = box2.querySelector("#cbLbRef"); if (rf) rf.onclick = drawLb;
      };
      drawLb();
    }
  }
  function bindCommon() {
    const b = root().querySelector("[data-back]");
    if (b) b.onclick = () => {
      const ex = examMeta(S.exam);
      if (S.view === "checkin") { S.pendingSid = null; S.view = "exam"; }
      else if (S.view === "schools") { S.view = "pick"; S.exam = null; S.school = null; }
      else if (S.view === "exam") { if (ex.bySchool) { S.view = "schools"; S.school = null; } else { S.view = "pick"; S.exam = null; } }
      else S.view = "exam";
      render(); window.scrollTo(0, 0);
    };
  }

  // ---------- candidate check-in before starting if name / reg / access_code is needed ----------
  function renderCheckin() {
    document.body.classList.remove("cbt-test");
    const s = S.sessions.find((x) => x.id === S.pendingSid);
    if (!s || phaseOf(s) !== "live") { S.pendingSid = null; S.view = "exam"; return render(); }
    const ex = examMeta(s.exam), p = profile(), needCode = !!String(s.access_code || "").trim();
    root().innerHTML = `${crumb((s.school ? s.school + " \u00b7 " : "") + s.subject, ex.color)}<div class="cb-page">
      <div class="cb-card cb-cand">
        <h3>\ud83d\udcdd Enter CBT Hall</h3>
        <div class="cb-muted" style="margin-bottom:10px">Confirm your details before starting <b>${esc(s.subject)}</b>. Time remaining: <b id="cbChkTm">${hms(sEnd(s) - now())}</b>.</div>
        <label class="cb-lbl">Full Name</label>
        <input id="cbChkName" class="cb-inp" type="text" maxlength="60" placeholder="e.g. Adebayo Pelumi" value="${esc(p.name)}">
        ${ex.needReg ? `<label class="cb-lbl">${esc(ex.regLabel)}</label><input id="cbChkReg" class="cb-inp" type="text" maxlength="40" placeholder="${esc(ex.regHint)}" value="${esc(p.reg)}">` : ""}
        ${needCode ? `<label class="cb-lbl">Test Access Code</label><input id="cbChkCode" class="cb-inp" type="text" maxlength="30" placeholder="Enter code from ${esc(s.school || s.exam)}">` : ""}
        <button class="cb-btn" style="background:${ex.color}" id="cbChkGo">Start Timed Test Now \u2192</button>
      </div>
    </div>`;
    bindCommon();
    const nameInp = $("#cbChkName"); if (nameInp && !p.name) nameInp.focus();
    $("#cbChkGo").onclick = () => {
      const nm = ($("#cbChkName").value || "").trim();
      const rg = ex.needReg ? ($("#cbChkReg").value || "").trim() : p.reg;
      const cd = needCode ? ($("#cbChkCode").value || "").trim() : "";
      if (nm.length < 2) { alert("Please enter your full name before starting."); return; }
      if (ex.needReg && rg.length < 2) { alert("Please enter your " + ex.regLabel + "."); return; }
      if (needCode && cd.toLowerCase() !== String(s.access_code || "").trim().toLowerCase()) { alert("Incorrect test code. Please check with your school or lecturer."); return; }
      saveProfile(nm, ex.needReg ? rg : undefined);
      const sid = S.pendingSid; S.pendingSid = null;
      launchQuestions(sid);
    };
  }

  // ---------- the test ----------
  async function startTest(sid, fromAuto) {
    const s = S.sessions.find((x) => x.id === sid); if (!s || phaseOf(s) !== "live") { render(); return; }
    const ex = examMeta(s.exam), p = profile(), needCode = !!String(s.access_code || "").trim();
    if (!p.name || p.name.length < 2 || (ex.needReg && (!p.reg || p.reg.length < 2)) || needCode) {
      S.pendingSid = sid; S.view = "checkin"; render(); window.scrollTo(0, 0);
      return;
    }
    if (fromAuto) return launchQuestions(sid);
    return launchQuestions(sid);
  }

  async function launchQuestions(sid) {
    const s = S.sessions.find((x) => x.id === sid); if (!s || phaseOf(s) !== "live") { S.view = "exam"; render(); return; }
    const ex = examMeta(s.exam), p = profile();
    root().innerHTML = '<div class="loading">Loading questions\u2026</div>';
    let qs = [];
    try { qs = MOCK ? MOCK_QS : (await api("/cbt_questions?session_id=eq." + sid + "&select=id,topic,passage,image,question,a,b,c,d,answer,explanation&order=id")).items; } catch (e) {}
    if (!qs.length) { root().innerHTML = `${crumb(s.subject, ex.color)}<div class="cb-page"><div class="cb-card"><h3>Questions not available</h3><div class="cb-muted">Could not load the questions yet. Check your internet connection and tap Try again.</div><button class="cb-btn" style="background:${ex.color}" data-start="${sid}">Try again</button></div></div>`; bindCommon(); root().querySelector("[data-start]").onclick = () => launchQuestions(sid); return; }
    // pick n questions spread across topics (round-robin over shuffled topic buckets), then shuffle the order
    const n = Math.min(s.n_questions || 40, qs.length); const buckets = {}; shuffle(qs).forEach((q) => (buckets[q.topic || "General"] = buckets[q.topic || "General"] || []).push(q));
    const keys = shuffle(Object.keys(buckets)); const pick = []; let k = 0;
    while (pick.length < n) { const b = buckets[keys[k % keys.length]]; if (b.length) pick.push(b.pop()); k++; if (!Object.values(buckets).some((x) => x.length)) break; }
    S.run = {
      sid,
      exam: s.exam,
      school: s.school ? schoolOf(s) : null,
      subject: s.subject,
      leaderboard: !!s.leaderboard,
      studentName: p.name,
      regNo: ex.needReg ? p.reg : "",
      qs: shuffle(pick),
      ans: {},
      idx: 0,
      startedAt: now(),
      endAt: sEnd(s),
      revAt: sRev(s),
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
    const topics = {}; let score = 0;
    run.qs.forEach((q) => { const tk = q.topic || "General"; const t = (topics[tk] = topics[tk] || [0, 0]); t[1]++; if (run.ans[q.id] === q.answer) { score++; t[0]++; } });
    const res = {
      sid: run.sid,
      exam: run.exam,
      school: run.school || null,
      subject: run.subject,
      leaderboard: !!run.leaderboard,
      studentName: run.studentName || profile().name || "",
      regNo: run.regNo || "",
      at: now(),
      score,
      total: run.qs.length,
      topics,
      used: Math.max(1000, Math.min(now(), run.endAt) - run.startedAt),
      auto: !!auto,
      uploaded: false,
    };
    saveResult(res); run.submitted = true; LS.set("cbt:run", run);
    LS.set("cbt:review:" + run.sid, { sid: run.sid, exam: run.exam, school: run.school || null, subject: run.subject, leaderboard: !!run.leaderboard, qs: run.qs, ans: run.ans, revAt: run.revAt, res });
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
    if (!rv || now() >= rv.revAt) { if (rv) LS.del("cbt:review:" + sid); S.view = "exam"; render(); if (res) alert("The correction window for this test has closed. Your score (" + res.score + "/" + res.total + ") is kept under Your scores."); return; }
    S.review = rv; S.view = "result"; render(); window.scrollTo(0, 0);
  }
  async function renderResult() {
    const rv = S.review, res = resultFor(rv.sid) || rv.res, ex = examMeta(rv.exam); document.body.classList.remove("cbt-test");
    if (res && !res.uploaded) uploadScore(res);
    const tips = await tipsFor(rv.exam, rv.subject); if (S.view !== "result") return;
    const tl = Object.entries(res.topics).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]);
    const weak = tl.filter(([, v]) => v[0] / v[1] < 0.5).slice(0, 3);
    const pct = Math.round((res.score / res.total) * 100);
    const adEvery = 10, hasNative = typeof nativeFeed !== "undefined" && nativeFeed;
    const subTag = (rv.school ? rv.school + " \u00b7 " : rv.exam + " \u00b7 ") + rv.subject;
    const candLine = res.studentName ? `<div class="cb-res-name">\ud83d\udc64 ${esc(res.studentName)}${res.regNo ? " \u00b7 " + esc(res.regNo) : ""}</div>` : "";
    root().innerHTML = `${crumb(subTag + " Result", ex.color)}<div class="cb-page">
      <div class="cb-res" style="background:linear-gradient(135deg,${ex.dark},${ex.color})">${candLine}<div class="sm">${esc(subTag)} \u00b7 ${fmtD(res.at)} ${fmtT(res.at)}${res.auto ? " \u00b7 auto-submitted" : ""}</div><div class="big">${res.score} / ${res.total}</div><div class="sm">${pct}% \u00b7 ${res.total - res.score} wrong \u00b7 Time used ${hms(res.used)}</div></div>
      ${rv.leaderboard ? `<div id="cbResLb"></div>` : ""}
      <div class="cb-card"><h3>\ud83d\udcca Topic breakdown</h3><div class="cb-topics">${tl.map(([t, v]) => `<span class="${v[0] / v[1] < 0.5 ? "weak" : "ok"}">${esc(t)} ${v[0]}/${v[1]} ${v[0] / v[1] < 0.5 ? "\u26a0\ufe0f" : "\u2705"}</span>`).join("")}</div></div>
      ${weak.length ? `<div class="cb-card cb-focus"><h3>\ud83d\udca1 Focus on this before the next test</h3>${weak.map(([t, v]) => `<p><b>${esc(t)}</b> \u2014 you missed ${v[1] - v[0]} of ${v[1]}. ${esc(tips[t] || "Revise this topic from your notes/textbook and practise more questions on it.")}</p>`).join("")}</div>` : `<div class="cb-card cb-focus"><h3>\ud83c\udf89 Well done</h3><p>You scored 50% or more in every topic. Keep practising daily to stay sharp.</p></div>`}
      <div class="cb-muted" style="margin:4px 2px 10px">Review \u2014 your answer and the correct option for every question. Closes at <b>${fmtT(rv.revAt)}</b> (<span id="cbRv">${hms(rv.revAt - now())}</span>).</div>
      ${rv.qs.map((q, i) => { const my = rv.ans[q.id]; const ok = my === q.answer;
        const ad = hasNative && i > 0 && i % adEvery === 0 ? `<div class="cb-card ad-slot"><capacitor-admob-native feed-id="list" slot-key="cbt-ad-${rv.sid}-${i}" style="display:block;height:300px"></capacitor-admob-native></div>` : "";
        return `${ad}<div class="cb-rev"><div class="tag ${ok ? "ok" : "no"}">${ok ? "\u2713" : "\u2717"} Question ${i + 1} \u2014 ${ok ? "Correct" : my ? "Wrong" : "Not answered"} \u00b7 <i>${esc(q.topic || "General")}</i></div>${q.passage ? `<div class="cb-passage small">${esc(q.passage)}</div>` : ""}<p class="q">${esc(q.question)}</p>${q.image ? `<div class="cb-fig">${/^\s*<svg/i.test(q.image) ? q.image : `<img src="${esc(q.image)}" alt="">`}</div>` : ""}
          ${LET.map((L) => `<div class="o${L === q.answer ? " right" : ""}${my === L && !ok ? " wrong" : ""}">${L}. ${esc(q[L.toLowerCase()])}${L === q.answer ? " \u2713" + (ok ? "" : " correct") : ""}${my === L && !ok ? " \u2014 your answer" : ""}</div>`).join("")}
          ${q.explanation ? `<div class="exp">\ud83d\udca1 ${esc(q.explanation)}</div>` : ""}</div>`; }).join("")}
      <div class="cb-note">Corrections disappear when the review closes. Your score and topic breakdown stay under "Your scores this week".</div>
      <button class="cb-btn" style="background:${ex.color}" data-back="1">Back to ${esc(rv.school || ex.name)}</button></div>`;
    root().querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => { S.review = null; S.view = "exam"; S.exam = rv.exam; S.school = rv.school || null; render(); window.scrollTo(0, 0); }));
    if (rv.leaderboard) {
      const drawResLb = async () => {
        const box = $("#cbResLb"); if (!box) return;
        const rowsLb = await fetchLeaderboard(rv.sid);
        const box2 = $("#cbResLb"); if (!box2) return;
        box2.innerHTML = leaderboardHtml(rowsLb, rv.subject, res.studentName, ex.color);
        const rf = box2.querySelector("#cbLbRef"); if (rf) rf.onclick = drawResLb;
      };
      drawResLb();
    }
  }

  // ---------- one-second tick: countdowns, auto-start, auto-submit, review expiry ----------
  function startTick() {
    if (S.tick) return;
    S.tick = setInterval(() => {
      const run = LS.get("cbt:run", null);
      if (run && !run.submitted && now() >= run.endAt) {                     // time up -> auto-submit (even if the user is on another page)
        if (S.run && state.tab === "cbt" && S.view === "test") { submit(true); return; }
        finishRun(run, true); LS.del("cbt:run"); S.run = null; if (typeof showToast === "function") showToast("\ud83d\udcdd CBT", "Time is up \u2014 your " + run.subject + " test was submitted. Open CBT Practice to see your corrections.", 9000);
      }
      if (state.tab !== "cbt") return;
      if (S.view === "test" && S.run) { const t = $("#cbTm"); if (t) t.textContent = hms(S.run.endAt - now()); return; }
      if (S.view === "checkin" && S.pendingSid) {
        const s = S.sessions.find((x) => x.id === S.pendingSid);
        if (!s || phaseOf(s) !== "live") { S.pendingSid = null; S.view = "exam"; render(); return; }
        const t = $("#cbChkTm"); if (t) t.textContent = hms(sEnd(s) - now()); return;
      }
      if (S.view === "result" && S.review) { const t = $("#cbRv"); if (t) t.textContent = hms(S.review.revAt - now()); if (now() >= S.review.revAt) { LS.del("cbt:review:" + S.review.sid); S.review = null; S.view = "exam"; render(); } return; }
      if (S.view === "exam" && S.exam) {
        const cur = currentSession(S.exam, S.school); const cd = $("#cbCd");
        if (cur && phaseOf(cur) === "before") { if (cd) cd.textContent = hms(sStart(cur) - now()); if (sStart(cur) - now() <= 0) render(); }
        else if (cur && phaseOf(cur) === "live" && !resultFor(cur.id)) { if (cd) cd.textContent = hms(sEnd(cur) - now()); if (!document.hidden && !S.editName && cur._autoStarted !== true && now() - sStart(cur) < 3000) { cur._autoStarted = true; startTest(cur.id, true); } }  // auto-start at the exact start time
        else if (cur && phaseOf(cur) === "live" && resultFor(cur.id)) { /* submitted: nothing to count */ }
        else if (cur && (phaseOf(cur) === "review" || phaseOf(cur) === "over") && cd) render();
        if (!cur && cd) render();
      }
    }, 1000);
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
        title: `\u23f0 ${(s.school ? s.school + " \u00b7 " : s.exam + " ")}${s.subject} starts in 10 mins`,
        body: `Opens at ${fmtT(sStart(s))}. Open ScholarHub and be ready.`,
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
      { id: 1, exam: "JAMB", school: null, subject: "Mathematics", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: true },
      { id: 2, exam: "WAEC", school: null, subject: "English Language", starts_at: new Date(t0).toISOString(), duration_min: 35, review_min: 30, n_questions: 8, leaderboard: true },
      { id: 3, exam: "NECO", school: null, subject: "Biology", starts_at: new Date(t0).toISOString(), duration_min: 35, review_min: 30, n_questions: 8, leaderboard: false },
      { id: 4, exam: "POST_UTME", school: "University of Ibadan (UI)", subject: "UI Post-UTME General Screening", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: true },
      { id: 5, exam: "POST_UTME", school: "University of Lagos (UNILAG)", subject: "UNILAG Post-UTME Practice", starts_at: new Date(t0 + 3600000).toISOString(), duration_min: 30, review_min: 30, n_questions: 40, leaderboard: false },
      { id: 6, exam: "UNIV", school: "University of Ibadan (UI)", subject: "GES 101 \u2014 Use of English", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: false },
      { id: 7, exam: "SCHOOL", school: "International School Ibadan (ISI)", subject: "SS3 Mathematics Continuous Assessment", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8, leaderboard: false },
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
