// ScholarHub - CBT Practice (JAMB, WAEC & NECO) + floating WhatsApp button.
// Loaded after app.js and uses its helpers ($, esc, api, openUrl, maybeInterstitial, LocalNotif, isNative, state, nativeFeed).
// Rules (approved): tests run ONLY at scheduled times; answers hidden until Submit; auto-submit when time is up;
// corrections readable for review_min after the test closes, then wiped from the phone; scores kept on the phone and reset every Monday.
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
      subjects: "Use of English \u00b7 Mathematics \u00b7 Physics \u00b7 Chemistry \u00b7 Biology \u00b7 Economics \u00b7 Government \u00b7 Literature \u00b7 CRS \u00b7 Commerce",
    },
    {
      id: "WAEC",
      name: "WAEC (WASSCE)",
      color: "#1d4ed8",
      dark: "#1e3a8a",
      letter: "W",
      subjects: "English Language \u00b7 Mathematics \u00b7 Biology \u00b7 Civic Education \u00b7 Physics \u00b7 Chemistry \u00b7 Economics \u00b7 Government \u00b7 Literature \u00b7 CRS",
    },
    {
      id: "NECO",
      name: "NECO (SSCE)",
      color: "#7c3aed",
      dark: "#5b21b6",
      letter: "N",
      subjects: "English Language \u00b7 Mathematics \u00b7 Biology \u00b7 Civic Education \u00b7 Physics \u00b7 Chemistry \u00b7 Economics \u00b7 Government \u00b7 Literature \u00b7 CRS",
    },
  ];
  const examMeta = (id) => EXAMS.find((e) => e.id === id) || EXAMS[0];
  const WA_DEFAULT = "https://chat.whatsapp.com/DhVUXvIO8GZBoWsCw4IR0t";
  const MOCK = /[?&]cbtmock/.test(location.search);                 // ?cbtmock=1 -> built-in sample data (for previewing the screens)
  const LS = {
    get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
    del: (k) => localStorage.removeItem(k),
  };
  const now = () => Date.now();
  const sStart = (s) => new Date(s.starts_at).getTime();
  const sEnd = (s) => sStart(s) + s.duration_min * 60000;
  const sRev = (s) => sEnd(s) + s.review_min * 60000;
  const fmtT = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const fmtD = (ms) => new Date(ms).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  const pad = (n) => String(n).padStart(2, "0");
  const hms = (ms) => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return (s >= 3600 ? pad(Math.floor(s / 3600)) + ":" : "") + pad(Math.floor((s % 3600) / 60)) + ":" + pad(s % 60); };
  const isToday = (ms) => new Date(ms).toDateString() === new Date().toDateString();
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const enc = encodeURIComponent;

  const S = { sessions: [], notices: [], settings: {}, tips: {}, exam: null, view: "pick", loaded: false, run: null, review: null, tick: null };

  // ---------- scores on the phone, reset every Monday 00:00 (Nigeria time) ----------
  function weekKey() { const d = new Date(now() + 3600000); const day = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10); }
  function results() { let r = LS.get("cbt:results", null); if (!r || r.week !== weekKey()) { r = { week: weekKey(), list: [] }; LS.set("cbt:results", r); } return r; }
  function resultFor(sid) { return results().list.find((x) => x.sid === sid); }
  function saveResult(res) { const r = results(); r.list = r.list.filter((x) => x.sid !== res.sid); r.list.unshift(res); LS.set("cbt:results", r); }

  // ---------- data ----------
  async function fetchAll(force) {
    if (S.loaded && !force) return;
    if (MOCK) { mock(); S.loaded = true; return; }
    try {
      const from = new Date(now() - 7 * 864e5).toISOString();
      const [s, n, st] = await Promise.all([
        api("/cbt_sessions?active=eq.true&starts_at=gte." + enc(from) + "&order=starts_at.asc&limit=150"),
        api("/cbt_notices?active=eq.true&order=created_at.desc&limit=10"),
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
    try { const r = await api("/cbt_tips?exam=eq." + enc(exam) + "&subject=eq." + enc(subject) + "&select=topic,tip"); S.tips[k] = Object.fromEntries(r.items.map((t) => [t.topic, t.tip])); } catch (e) { S.tips[k] = {}; }
    return S.tips[k];
  }
  const examSessions = (ex) => S.sessions.filter((s) => s.exam === ex);
  const phaseOf = (s) => (now() < sStart(s) ? "before" : now() < sEnd(s) ? "live" : now() < sRev(s) ? "review" : "over");
  const currentSession = (ex) => {
    const list = examSessions(ex);
    return list.find((s) => phaseOf(s) === "live" && !resultFor(s.id))
      || list.find((s) => phaseOf(s) === "live")
      || list.find((s) => phaseOf(s) === "review" && resultFor(s.id))
      || list.find((s) => phaseOf(s) === "before")
      || list.find((s) => phaseOf(s) === "review")
      || null;
  };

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
    if (run && !run.submitted && now() < run.endAt) { S.run = run; S.exam = run.exam; S.view = "test"; }
    if (!S.loaded || force) root().innerHTML = '<div class="loading">Loading CBT practice\u2026</div>';
    await fetchAll(!!force);
    render(); startTick();
  }
  function render() {
    if (state.tab !== "cbt") return;
    if (S.view === "test" && S.run) return renderTest();
    if (S.view === "result" && S.review) return renderResult();
    if (S.view === "exam" && S.exam) return renderExam();
    S.view = "pick"; renderPick();
  }
  function noticeHtml(ex) {
    const seen = new Set();
    const n = S.notices.filter((x) => (ex ? x.exam === ex : !x.exam)).filter((x) => { const k = String(x.body || "").trim(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
    return n.length ? `<div class="cb-notice"><b>\ud83d\udce3 FROM SCHOLARHUB</b>${n.map((x) => `<p>${esc(x.body)}</p>`).join("")}</div>` : "";
  }
  function nextLineHtml(e, cur) {
    if (!cur) return `<span class="nx" style="color:${e.color}">\ud83d\udcc5 View daily timetable &amp; weekly scores</span>`;
    const ph = phaseOf(cur);
    if (ph === "live") return `<span class="nx live-nx">\ud83d\udfe2 LIVE NOW: ${esc(cur.subject)} (closes ${fmtT(sEnd(cur))})</span>`;
    if (ph === "review") return `<span class="nx" style="color:${e.color}">\ud83d\udcdd Just finished: ${esc(cur.subject)} \u00b7 review open</span>`;
    return `<span class="nx" style="color:${e.color}">\u23f0 Next test: ${esc(cur.subject)}, ${isToday(sStart(cur)) ? "today" : fmtD(sStart(cur))} ${fmtT(sStart(cur))}</span>`;
  }
  function renderPick() {
    document.body.classList.remove("cbt-test");
    root().innerHTML = `<div class="cb-pick"><h2>\ud83d\udcdd Free CBT Practice</h2><p>Choose your exam (JAMB, WAEC or NECO). Tests run at scheduled times every day, just like the real CBT hall.</p>
      ${EXAMS.map((e) => { const cur = currentSession(e.id);
        return `<button class="cb-ex" data-exam="${e.id}"><div class="ic" style="background:${e.color}">${e.letter}</div><div class="tx"><b>${e.name}</b><span>${esc(e.subjects)}</span>${nextLineHtml(e, cur)}</div><div class="arrow">\u203a</div></button>`; }).join("")}
      ${noticeHtml(null)}</div>`;
    root().querySelectorAll("[data-exam]").forEach((b) => (b.onclick = () => { if (!b.dataset.exam) return; S.exam = b.dataset.exam; S.view = "exam"; render(); window.scrollTo(0, 0); scheduleReminders(S.exam); }));
  }
  function crumb(label, color) { return `<div class="cb-crumb" style="${color ? `background:${color}` : ""}"><button class="cb-back" data-back="1">\u2039</button><span>${esc(label)}</span></div>`; }
  function renderExam() {
    document.body.classList.remove("cbt-test");
    const ex = examMeta(S.exam);
    const cur = currentSession(ex.id); const res = cur && resultFor(cur.id); const ph = cur && phaseOf(cur);
    const heroBg = `style="background:linear-gradient(135deg,${ex.dark},${ex.color})"`;
    let top;
    if (!cur) top = `<div class="cb-next" ${heroBg}><div class="lbl">Next scheduled test</div><div class="sub">Today's timetable updating</div><div class="info">New ${esc(ex.id)} sessions are added every morning. Pull down or tap \u21bb to check the latest schedule.</div></div>`;
    else {
      const when = `${isToday(sStart(cur)) ? "Today" : fmtD(sStart(cur))} \u00b7 ${fmtT(sStart(cur))} \u2013 ${fmtT(sEnd(cur))} \u00b7 ${cur.n_questions} questions`;
      let big = "", btn = "";
      if (ph === "before") { big = `<div class="cd" id="cbCd">${hms(sStart(cur) - now())}</div><div class="info">Starts automatically. Be on this page when the time comes.</div>`; btn = `<button disabled style="color:${ex.dark}">Test not started yet</button>`; }
      else if (ph === "live" && !res) { big = `<div class="cd" id="cbCd">${hms(sEnd(cur) - now())}</div><div class="info">The test is LIVE. Time left until it closes for everyone.</div>`; btn = `<button data-start="${cur.id}" style="color:${ex.dark}">Start test now</button>`; }
      else if (ph === "live" && res) { big = `<div class="cd">${res.score} / ${res.total}</div><div class="info">Submitted. Corrections open until ${fmtT(sRev(cur))}.</div>`; btn = `<button data-review="${cur.id}" style="color:${ex.dark}">See corrections</button>`; }
      else if (ph === "review" && res) { big = `<div class="cd">${res.score} / ${res.total}</div><div class="info">Test closed. Corrections open until ${fmtT(sRev(cur))}.</div>`; btn = `<button data-review="${cur.id}" style="color:${ex.dark}">See corrections</button>`; }
      else { big = `<div class="cd">Closed</div><div class="info">You missed this test. Check the timetable below for the next subject.</div>`; }
      top = `<div class="cb-next${ph === "live" ? " live" : ""}" ${ph === "live" ? "" : heroBg}><div class="lbl">${ph === "live" ? "\ud83d\udfe2 Live now" : ph === "review" ? "Just finished" : "Next scheduled test"}</div><div class="sub">${esc(cur.subject)}</div><div class="info">${when}</div>${big}${btn}</div>`;
    }
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    const tt = examSessions(ex.id).filter((s) => sStart(s) >= dayStart.getTime() && sStart(s) < dayStart.getTime() + 8 * 864e5);
    let lastDay = ""; const rows = tt.map((s) => { const d = isToday(sStart(s)) ? "Today (" + new Date(sStart(s)).toLocaleDateString([], { weekday: "short" }) + ")" : fmtD(sStart(s)); const first = d !== lastDay; lastDay = d; const p = phaseOf(s); const r = resultFor(s.id);
      const pill = p === "live" && !r ? `<button class="pill live cb-act" data-start="${s.id}">LIVE \u00b7 Start</button>`
        : (p === "live" || p === "review") && r ? `<button class="pill done cb-act" data-review="${s.id}">${r.score}/${r.total} \u00b7 Review</button>`
        : p === "over" || p === "review" ? (r ? `<i class="pill done">${r.score}/${r.total}</i>` : '<i class="pill miss">Missed</i>')
        : cur && s.id === cur.id ? '<i class="pill next">Next</i>' : "";
      return `<tr class="${isToday(sStart(s)) ? "today" : ""}"><td>${first ? d : ""}</td><td>${esc(s.subject)}${pill}</td><td>${fmtT(sStart(s))}</td></tr>`; }).join("");
    const my = results().list.filter((r) => r.exam === ex.id);
    root().innerHTML = `${crumb(ex.name + " \u00b7 CBT Practice", ex.color)}<div class="cb-page">${top}${noticeHtml(ex.id)}
      <div class="cb-card"><h3>\ud83d\udcc5 Timetable</h3>${rows ? `<table class="cb-tt"><tr><th>Day</th><th>Subject</th><th>Time</th></tr>${rows}</table>` : '<div class="cb-muted">Today\u2019s timetable will appear here shortly. Tap \u21bb at the top to refresh.</div>'}</div>
      <div class="cb-card cb-score"><h3>\ud83d\udcc8 Your ${esc(ex.id)} scores this week</h3>${my.length ? my.map((r) => `<div><span>${esc(r.subject)} \u00b7 ${fmtD(r.at)} ${fmtT(r.at)}</span><b>${r.score} / ${r.total}</b></div>`).join("") : '<div class="cb-muted">No test taken yet this week.</div>'}<div class="cb-muted" style="text-align:center;margin-top:8px">Scores are kept on this phone only and reset every Monday.</div></div></div>`;
    bindCommon();
    root().querySelectorAll("[data-start]").forEach((st) => (st.onclick = () => startTest(+st.dataset.start)));
    root().querySelectorAll("[data-review]").forEach((rv) => (rv.onclick = () => openReview(+rv.dataset.review)));
  }
  function bindCommon() { const b = root().querySelector("[data-back]"); if (b) b.onclick = () => { S.view = S.view === "exam" ? "pick" : "exam"; render(); window.scrollTo(0, 0); }; }

  // ---------- the test ----------
  async function startTest(sid) {
    const s = S.sessions.find((x) => x.id === sid); if (!s || phaseOf(s) !== "live") { render(); return; }
    const ex = examMeta(s.exam);
    root().innerHTML = '<div class="loading">Loading questions\u2026</div>';
    let qs = [];
    try { qs = MOCK ? MOCK_QS : (await api("/cbt_questions?session_id=eq." + sid + "&select=id,topic,passage,image,question,a,b,c,d,answer,explanation&order=id")).items; } catch (e) {}
    if (!qs.length) { root().innerHTML = `${crumb(s.subject, ex.color)}<div class="cb-page"><div class="cb-card"><h3>Questions not available</h3><div class="cb-muted">Could not load the questions yet. Check your internet connection and tap Try again.</div><button class="cb-btn" style="background:${ex.color}" data-start="${sid}">Try again</button></div></div>`; bindCommon(); root().querySelector("[data-start]").onclick = () => startTest(sid); return; }
    // pick n questions spread across topics (round-robin over shuffled topic buckets), then shuffle the order
    const n = Math.min(s.n_questions || 40, qs.length); const buckets = {}; shuffle(qs).forEach((q) => (buckets[q.topic] = buckets[q.topic] || []).push(q));
    const keys = shuffle(Object.keys(buckets)); const pick = []; let k = 0;
    while (pick.length < n) { const b = buckets[keys[k % keys.length]]; if (b.length) pick.push(b.pop()); k++; if (!Object.values(buckets).some((x) => x.length)) break; }
    S.run = { sid, exam: s.exam, subject: s.subject, qs: shuffle(pick), ans: {}, idx: 0, startedAt: now(), endAt: sEnd(s), revAt: sRev(s), submitted: false };
    LS.set("cbt:run", S.run); S.view = "test"; render(); window.scrollTo(0, 0);
  }
  const LET = ["A", "B", "C", "D"];
  function renderTest() {
    const r = S.run, q = r.qs[r.idx], ex = examMeta(r.exam); document.body.classList.add("cbt-test");
    const img = q.image ? `<div class="cb-fig">${/^\s*<svg/i.test(q.image) ? q.image : `<img src="${esc(q.image)}" alt="">`}</div>` : "";
    root().innerHTML = `<div class="cb-test${LS.get("cbt:big", false) ? " big" : ""}" style="--cb-c:${ex.color}"><div class="cb-thead" style="background:${ex.color}"><b>${esc(r.exam)} \u00b7 ${esc(r.subject)}</b><span class="timer" id="cbTm" style="color:${ex.color}">${hms(r.endAt - now())}</span><button class="cb-az" id="cbAz" title="Text size">A<sup>+</sup></button></div>
      <div class="cb-qnum">Question ${r.idx + 1} of ${r.qs.length}</div>${q.passage ? `<div class="cb-passage">${esc(q.passage)}</div>` : ""}<p class="cb-q">${esc(q.question)}</p>${img}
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
    run.qs.forEach((q) => { const t = (topics[q.topic] = topics[q.topic] || [0, 0]); t[1]++; if (run.ans[q.id] === q.answer) { score++; t[0]++; } });
    const res = { sid: run.sid, exam: run.exam, subject: run.subject, at: now(), score, total: run.qs.length, topics, used: Math.min(now(), run.endAt) - run.startedAt, auto: !!auto };
    saveResult(res); run.submitted = true; LS.set("cbt:run", run);
    LS.set("cbt:review:" + run.sid, { sid: run.sid, exam: run.exam, subject: run.subject, qs: run.qs, ans: run.ans, revAt: run.revAt, res });
    return res;
  }
  async function submit(auto) {
    const run = S.run; if (!run || run.submitted) return;
    finishRun(run, auto); S.run = null; LS.del("cbt:run");
    document.body.classList.remove("cbt-test"); waShow(true);
    try { if (typeof maybeInterstitial === "function") await maybeInterstitial(); } catch (e) {}   // natural break: done, waiting for the score
    openReview(run.sid);
  }
  function openReview(sid) {
    const rv = LS.get("cbt:review:" + sid, null); const res = resultFor(sid);
    if (!rv || now() >= rv.revAt) { if (rv) LS.del("cbt:review:" + sid); S.view = "exam"; render(); if (res) alert("The correction window for this test has closed. Your score (" + res.score + "/" + res.total + ") is kept under Your scores."); return; }
    S.review = rv; S.view = "result"; render(); window.scrollTo(0, 0);
  }
  async function renderResult() {
    const rv = S.review, res = rv.res, ex = examMeta(rv.exam); document.body.classList.remove("cbt-test");
    const tips = await tipsFor(rv.exam, rv.subject); if (S.view !== "result") return;
    const tl = Object.entries(res.topics).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]);
    const weak = tl.filter(([, v]) => v[0] / v[1] < 0.5).slice(0, 3);
    const pct = Math.round((res.score / res.total) * 100);
    const adEvery = 10, hasNative = typeof nativeFeed !== "undefined" && nativeFeed;
    root().innerHTML = `${crumb(rv.exam + " \u00b7 " + rv.subject + " Result", ex.color)}<div class="cb-page">
      <div class="cb-res" style="background:linear-gradient(135deg,${ex.dark},${ex.color})"><div class="sm">${esc(rv.exam)} \u00b7 ${esc(rv.subject)} \u00b7 ${fmtD(res.at)} ${fmtT(res.at)}${res.auto ? " \u00b7 auto-submitted" : ""}</div><div class="big">${res.score} / ${res.total}</div><div class="sm">${pct}% \u00b7 ${res.total - res.score} wrong \u00b7 Time used ${hms(res.used)}</div></div>
      <div class="cb-card"><h3>\ud83d\udcca Topic breakdown</h3><div class="cb-topics">${tl.map(([t, v]) => `<span class="${v[0] / v[1] < 0.5 ? "weak" : "ok"}">${esc(t)} ${v[0]}/${v[1]} ${v[0] / v[1] < 0.5 ? "\u26a0\ufe0f" : "\u2705"}</span>`).join("")}</div></div>
      ${weak.length ? `<div class="cb-card cb-focus"><h3>\ud83d\udca1 Focus on this before the next test</h3>${weak.map(([t, v]) => `<p><b>${esc(t)}</b> \u2014 you missed ${v[1] - v[0]} of ${v[1]}. ${esc(tips[t] || "Revise this topic from your textbook and practise more past questions on it.")}</p>`).join("")}</div>` : `<div class="cb-card cb-focus"><h3>\ud83c\udf89 Well done</h3><p>You scored 50% or more in every topic. Keep practising daily to stay sharp.</p></div>`}
      <div class="cb-muted" style="margin:4px 2px 10px">Review \u2014 your answer and the correct option for every question. Closes at <b>${fmtT(rv.revAt)}</b> (<span id="cbRv">${hms(rv.revAt - now())}</span>).</div>
      ${rv.qs.map((q, i) => { const my = rv.ans[q.id]; const ok = my === q.answer;
        const ad = hasNative && i > 0 && i % adEvery === 0 ? `<div class="cb-card ad-slot"><capacitor-admob-native feed-id="list" slot-key="cbt-ad-${rv.sid}-${i}" style="display:block;height:300px"></capacitor-admob-native></div>` : "";
        return `${ad}<div class="cb-rev"><div class="tag ${ok ? "ok" : "no"}">${ok ? "\u2713" : "\u2717"} Question ${i + 1} \u2014 ${ok ? "Correct" : my ? "Wrong" : "Not answered"} \u00b7 <i>${esc(q.topic)}</i></div>${q.passage ? `<div class="cb-passage small">${esc(q.passage)}</div>` : ""}<p class="q">${esc(q.question)}</p>${q.image ? `<div class="cb-fig">${/^\s*<svg/i.test(q.image) ? q.image : `<img src="${esc(q.image)}" alt="">`}</div>` : ""}
          ${LET.map((L) => `<div class="o${L === q.answer ? " right" : ""}${my === L && !ok ? " wrong" : ""}">${L}. ${esc(q[L.toLowerCase()])}${L === q.answer ? " \u2713" + (ok ? "" : " correct") : ""}${my === L && !ok ? " \u2014 your answer" : ""}</div>`).join("")}
          ${q.explanation ? `<div class="exp">\ud83d\udca1 ${esc(q.explanation)}</div>` : ""}</div>`; }).join("")}
      <div class="cb-note">Corrections disappear when the review closes. Your score and topic breakdown stay under "Your scores this week".</div>
      <button class="cb-btn" style="background:${ex.color}" data-back="1">Back to ${esc(ex.name)}</button></div>`;
    root().querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => { S.review = null; S.view = "exam"; S.exam = rv.exam; render(); window.scrollTo(0, 0); }));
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
      if (S.view === "result" && S.review) { const t = $("#cbRv"); if (t) t.textContent = hms(S.review.revAt - now()); if (now() >= S.review.revAt) { LS.del("cbt:review:" + S.review.sid); S.review = null; S.view = "exam"; render(); } return; }
      if (S.view === "exam" && S.exam) {
        const cur = currentSession(S.exam); const cd = $("#cbCd");
        if (cur && phaseOf(cur) === "before") { if (cd) cd.textContent = hms(sStart(cur) - now()); if (sStart(cur) - now() <= 0) render(); }
        else if (cur && phaseOf(cur) === "live" && !resultFor(cur.id)) { if (cd) cd.textContent = hms(sEnd(cur) - now()); if (!document.hidden && cur._autoStarted !== true && now() - sStart(cur) < 3000) { cur._autoStarted = true; startTest(cur.id); } }  // auto-start at the exact start time for people already on the page
        else if (cur && phaseOf(cur) === "live" && resultFor(cur.id)) { /* submitted: nothing to count */ }
        else if (cur && (phaseOf(cur) === "review" || phaseOf(cur) === "over") && cd) render();
        if (!cur && cd) render();
      }
    }, 1000);
    setInterval(() => { if (state.tab === "cbt" && S.view !== "test") fetchAll(true).then(() => { if (S.view !== "test") render(); }); }, 5 * 60000);  // refresh the timetable every 5 min
  }

  // ---------- "starts in 10 minutes" reminders, scheduled on the phone for the coming week ----------
  async function scheduleReminders(ex) {
    if (!isNative || !LocalNotif) return;
    try {
      const p = await LocalNotif.getPending(); const mine = p.notifications.filter((n) => n.extra && n.extra.cbt === ex); if (mine.length) await LocalNotif.cancel({ notifications: mine.map((n) => ({ id: n.id })) });
      const offset = ex === "WAEC" ? 300000 : ex === "NECO" ? 600000 : 0;
      const list = examSessions(ex).filter((s) => sStart(s) - 600000 > now() && sStart(s) < now() + 7 * 864e5).slice(0, 14).map((s) => ({
        id: 880000000 + offset + (s.id % 250000), title: `\u23f0 ${s.exam} ${s.subject} starts in 10 minutes`, body: `${s.exam} CBT practice opens at ${fmtT(sStart(s))}. Open ScholarHub and be ready.`,
        summaryText: `ScholarHub \u00b7 ${s.exam} CBT Practice`, schedule: { at: new Date(sStart(s) - 600000), allowWhileIdle: true }, extra: { cbt: s.exam }, smallIcon: "ic_stat_push", channelId: "scholarhub_deadlines" }));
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
    const t0 = now() - 30000; // live now for immediate preview
    S.sessions = [
      { id: 1, exam: "JAMB", subject: "Mathematics", starts_at: new Date(t0).toISOString(), duration_min: 30, review_min: 30, n_questions: 8 },
      { id: 2, exam: "JAMB", subject: "Use of English", starts_at: new Date(t0 + 7200000).toISOString(), duration_min: 40, review_min: 30, n_questions: 60 },
      { id: 3, exam: "WAEC", subject: "English Language", starts_at: new Date(t0).toISOString(), duration_min: 35, review_min: 30, n_questions: 8 },
      { id: 4, exam: "WAEC", subject: "Economics", starts_at: new Date(t0 + 5400000).toISOString(), duration_min: 40, review_min: 30, n_questions: 40 },
      { id: 5, exam: "NECO", subject: "Biology", starts_at: new Date(t0).toISOString(), duration_min: 35, review_min: 30, n_questions: 8 },
      { id: 6, exam: "NECO", subject: "Government", starts_at: new Date(t0 + 10800000).toISOString(), duration_min: 40, review_min: 30, n_questions: 40 },
    ];
    S.notices = [
      { exam: null, body: "Free JAMB, WAEC and NECO CBT practice runs daily across Science, Commercial and Arts subjects. Be on time for each scheduled session." },
      { exam: "JAMB", body: "Each JAMB practice session runs for 40 minutes. Corrections stay open for 30 minutes after the test closes." },
      { exam: "WAEC", body: "WAEC objective practice covers core and elective subjects daily. Review explanations immediately after submitting." },
      { exam: "NECO", body: "NECO SSCE objective practice runs daily. Scores are tracked on your phone and reset every Monday." },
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
    open: (ex) => { S.exam = EXAMS.some((e) => e.id === ex) ? ex : "JAMB"; S.view = "exam"; S.loaded = false; },
    inTest: () => !!(S.run && state.tab === "cbt" && S.view === "test"),
    onExit: () => { document.body.classList.remove("mode-cbt", "cbt-test"); },
  };
  initWA();
  cleanup(); startTick();   // so a running test still auto-submits on time even if the user never returns to the page
})();
