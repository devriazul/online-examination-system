/* Online Exam Platform — static demo (no server). Data lives in localStorage. */
(function () {
  "use strict";

  const KEY = "oes_demo_state_v1";
  const SESSION = "oes_demo_session";
  const app = document.getElementById("app");
  let timerHandle = null;
  let activeRun = null; // { examId, studentId } while an exam is in progress

  /* ---------------- helpers ---------------- */
  const BN = "০১২৩৪৫৬৭৮৯";
  const bn = (v) => String(v).replace(/[0-9]/g, (d) => BN[d]);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtNum = (n) => bn(Number.isInteger(n) ? n : n.toFixed(2).replace(/\.?0+$/, ""));
  const fmtDate = (t) => new Date(t).toLocaleString("bn-BD", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  const fmtDur = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return bn(String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0")); };
  const LETTERS = ["ক", "খ", "গ", "ঘ"];
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const ICON = {
    cap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z"/></svg>',
    dash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"/></svg>',
    user: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>',
  };

  function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function shuffled(arr, seedStr) {
    let seed = hashStr(seedStr) || 1;
    const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909)) >>> 0) / 4294967296;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------------- state ---------------- */
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.version === SEED.version) return s;
    } catch (e) { /* fall through */ }
    const fresh = JSON.parse(JSON.stringify(SEED));
    localStorage.setItem(KEY, JSON.stringify(fresh));
    return fresh;
  }
  let S = load();
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  const session = {
    get: () => { try { return JSON.parse(sessionStorage.getItem(SESSION)); } catch (e) { return null; } },
    set: (v) => sessionStorage.setItem(SESSION, JSON.stringify(v)),
    clear: () => sessionStorage.removeItem(SESSION),
  };
  const qById = (id) => S.questions.find((q) => q.id === id);
  const examById = (id) => S.exams.find((e) => e.id === id);
  const studentById = (id) => S.students.find((s) => s.id === id);
  const subjName = (id) => (S.subjects.find((s) => s.id === id) || {}).name || id;
  const examStatus = (e) => { const n = Date.now(); return n < e.start ? "upcoming" : n > e.end ? "ended" : "live"; };
  const attemptOf = (examId, sid) => S.attempts.find((a) => a.examId === examId && a.studentId === sid);
  const examForStudent = (e, st) => e.batch === "সকল ব্যাচ" || e.batch === st.batch;

  function grade(exam, attempt) {
    let correct = 0, wrong = 0, skipped = 0;
    const bySubj = {};
    exam.qids.forEach((qid) => {
      const q = qById(qid); if (!q) return;
      const b = (bySubj[q.subject] = bySubj[q.subject] || { total: 0, correct: 0 });
      b.total++;
      const a = attempt.answers[qid];
      if (a === undefined || a === null) skipped++;
      else if (a === q.ans) { correct++; b.correct++; }
      else wrong++;
    });
    const marks = Math.max(0, correct - wrong * (exam.neg || 0));
    return { correct, wrong, skipped, marks, total: exam.qids.length, pct: exam.qids.length ? (marks / exam.qids.length) * 100 : 0, bySubj };
  }
  function ranking(examId) {
    const exam = examById(examId);
    return S.attempts.filter((a) => a.examId === examId && studentById(a.studentId))
      .map((a) => ({ a, g: grade(exam, a), st: studentById(a.studentId) }))
      .sort((x, y) => y.g.marks - x.g.marks || x.a.timeTaken - y.a.timeTaken)
      .map((r, i) => Object.assign(r, { rank: i + 1 }));
  }

  /* ---------------- ui helpers ---------------- */
  let toastTimer;
  function toast(msg, warn) {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast" + (warn ? " warn" : ""); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
  }
  function modal(title, bodyHtml, actions) {
    const m = $("#modal");
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = bodyHtml;
    const box = $("#modalActions"); box.innerHTML = "";
    actions.forEach(({ label, cls, onClick }) => {
      const b = document.createElement("button");
      b.className = "btn " + (cls || ""); b.textContent = label; b.type = "button";
      b.onclick = () => { m.hidden = true; onClick && onClick(); };
      box.appendChild(b);
    });
    m.hidden = false;
    box.lastChild && box.lastChild.focus();
  }
  const go = (h) => { if (location.hash === h) render(); else location.hash = h; };

  function topbar(right) {
    return `<header class="topbar"><div class="container">
      <a class="brand" href="#/"><img src="assets/logo.png" alt="Dev Riazul"><span>অনলাইন এক্সাম</span></a>
      ${right || ""}</div></header>`;
  }
  function studentBar(st) {
    return topbar(`<div class="user-chip"><div class="avatar">${esc(st.name.trim()[0])}</div>
      <div><div><b>${esc(st.name)}</b></div><div class="muted small mono">${esc(st.id)}</div></div>
      <button class="btn ghost sm" data-logout>লগআউট</button></div>`);
  }
  function bindLogout() { $$("[data-logout]").forEach((b) => (b.onclick = () => { session.clear(); go("#/"); })); }

  /* ---------------- pages: landing & login ---------------- */
  function pageHome() {
    app.innerHTML = `
      <section class="hero"><div class="container">
        <div class="logo-pill"><img src="assets/logo.png" alt="Dev Riazul"></div>
        <div class="eyebrow">বার কাউন্সিল কোচিং-এর জন্য</div>
        <h1>অনলাইন এক্সাম প্ল্যাটফর্ম</h1>
        <p>স্টুডেন্ট আইডি দিয়ে লগইন, টাইমারসহ লাইভ পরীক্ষা, তাৎক্ষণিক রেজাল্ট ও মেরিট লিস্ট — ওয়েব ও মোবাইলে একই অভিজ্ঞতা।</p>
      </div></section>
      <div class="container role-cards">
        <div class="grid c2">
          <div class="card role-card">
            <div class="icon">${ICON.cap}</div>
            <h2>স্টুডেন্ট হিসেবে দেখুন</h2>
            <p class="muted" style="margin:0">লগইন করে লাইভ পরীক্ষা দিন, রেজাল্ট ও মেরিট পজিশন দেখুন।</p>
            <div class="cred">স্টুডেন্ট আইডি: <code>BC26-0001</code> &nbsp; পাসওয়ার্ড: <code>123456</code></div>
            <a class="btn" href="#/login">স্টুডেন্ট লগইন</a>
          </div>
          <div class="card role-card">
            <div class="icon">${ICON.dash}</div>
            <h2>অ্যাডমিন প্যানেল দেখুন</h2>
            <p class="muted" style="margin:0">স্টুডেন্ট আইডি তৈরি, প্রশ্ন ব্যাংক, পরীক্ষা তৈরি ও রেজাল্ট।</p>
            <div class="cred">ইউজারনেম: <code>admin</code> &nbsp; পাসওয়ার্ড: <code>admin123</code></div>
            <a class="btn dark" href="#/admin-login">অ্যাডমিন লগইন</a>
          </div>
        </div>
        <div class="section-title"><h2>এই ডেমোতে যা দেখতে পাবেন</h2></div>
        <div class="grid c3">
          <div class="card"><h3>স্টুডেন্ট</h3><ul class="features muted"><li>স্টুডেন্ট আইডি ও পাসওয়ার্ড দিয়ে লগইন</li><li>টাইমারসহ MCQ পরীক্ষা, সময় শেষে অটো সাবমিট</li><li>তাৎক্ষণিক রেজাল্ট, ব্যাখ্যাসহ উত্তর</li><li>মেরিট লিস্ট ও বিষয়ভিত্তিক অ্যানালাইসিস</li></ul></div>
          <div class="card"><h3>অ্যাডমিন</h3><ul class="features muted"><li>একজন বা একসাথে অনেক স্টুডেন্ট আইডি তৈরি</li><li>পাসওয়ার্ড রিসেট ও ব্লক/আনব্লক</li><li>বিষয়ভিত্তিক প্রশ্ন ব্যাংক</li><li>পরীক্ষা তৈরি, নেগেটিভ মার্কিং, রেজাল্ট CSV</li></ul></div>
          <div class="card"><h3>নিরাপত্তা</h3><ul class="features muted"><li>প্রত্যেক স্টুডেন্টের জন্য প্রশ্ন ও অপশনের ভিন্ন ক্রম</li><li>পরীক্ষার সময় ট্যাব/অ্যাপ বদলালে সতর্কতা ও রেকর্ড</li><li>রিফ্রেশ করলেও টাইমার চলতে থাকে</li><li>ব্লক করা আইডি দিয়ে লগইন করা যায় না</li></ul></div>
        </div>
      </div>
      <footer class="footer">ডেমো তৈরি করেছেন <a href="https://www.devriazul.pro.bd" target="_blank" rel="noopener">Dev Riazul</a> · dev.riazul@gmail.com · 01722754100</footer>`;
  }

  function pageLogin(admin) {
    app.innerHTML = `<div class="auth-wrap"><form class="card auth-card" id="loginForm" novalidate>
      <div class="head"><img src="assets/logo.png" alt="Dev Riazul">
        <div class="cap">${admin ? ICON.dash : ICON.cap}</div>
        <h2>${admin ? "অ্যাডমিন লগইন" : "স্টুডেন্ট লগইন"}</h2>
        <div class="muted small">${admin ? "কোচিং কর্তৃপক্ষের জন্য" : "আপনার স্টুডেন্ট আইডি ও পাসওয়ার্ড দিন"}</div></div>
      <div id="err"></div>
      <div class="field"><label for="u">${admin ? "ইউজারনেম" : "স্টুডেন্ট আইডি"}</label>
        <input class="input" id="u" autocomplete="username" placeholder="${admin ? "admin" : "যেমন BC26-0001"}" required></div>
      <div class="field"><label for="p">পাসওয়ার্ড</label>
        <input class="input" id="p" type="password" autocomplete="current-password" placeholder="••••••" required></div>
      <button class="btn block ${admin ? "dark" : ""}" type="submit">লগইন</button>
      <div class="cred" style="margin-top:14px">ডেমো: <code>${admin ? "admin" : "BC26-0001"}</code> / <code>${admin ? "admin123" : "123456"}</code>
        <button type="button" class="link-btn" id="fill">অটো ফিল</button></div>
      <p class="small muted" style="text-align:center;margin:14px 0 0"><a href="#/">← হোমে ফিরুন</a></p>
    </form></div>`;
    $("#fill").onclick = () => { $("#u").value = admin ? "admin" : "BC26-0001"; $("#p").value = admin ? "admin123" : "123456"; };
    $("#loginForm").onsubmit = (ev) => {
      ev.preventDefault();
      const u = $("#u").value.trim(), p = $("#p").value;
      const fail = (m) => ($("#err").innerHTML = `<div class="error">${m}</div>`);
      if (admin) {
        if (u === "admin" && p === "admin123") { session.set({ role: "admin" }); go("#/admin"); }
        else fail("ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।");
        return;
      }
      const st = S.students.find((s) => s.id.toLowerCase() === u.toLowerCase());
      if (!st || st.pass !== p) return fail("স্টুডেন্ট আইডি বা পাসওয়ার্ড সঠিক নয়।");
      if (!st.active) return fail("এই আইডিটি ব্লক করা আছে। কোচিং অফিসে যোগাযোগ করুন।");
      session.set({ role: "student", id: st.id });
      go("#/student");
    };
  }

  /* ---------------- pages: student ---------------- */
  function needStudent() {
    const s = session.get();
    const st = s && s.role === "student" && studentById(s.id);
    if (!st || !st.active) { session.clear(); go("#/login"); return null; }
    return st;
  }

  function pageStudent() {
    const st = needStudent(); if (!st) return;
    const mine = S.exams.filter((e) => examForStudent(e, st));
    const done = mine.filter((e) => attemptOf(e.id, st.id));
    const live = mine.filter((e) => examStatus(e) === "live" && !attemptOf(e.id, st.id));
    const upcoming = mine.filter((e) => examStatus(e) === "upcoming");
    const results = done.map((e) => { const rk = ranking(e.id); const me = rk.find((r) => r.st.id === st.id); return { e, me, n: rk.length }; });
    const avg = results.length ? results.reduce((t, r) => t + r.me.g.pct, 0) / results.length : 0;
    const best = results.length ? Math.min(...results.map((r) => r.me.rank)) : null;

    const examCard = (e, kind) => {
      const status = kind === "live" ? `<span class="badge live pulse">লাইভ</span>` : `<span class="badge warn">আসন্ন</span>`;
      return `<div class="card exam-card">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><h3>${esc(e.title)}</h3>${status}</div>
        <div class="meta"><span>প্রশ্ন: ${bn(e.qids.length)}টি</span><span>সময়: ${bn(e.duration)} মিনিট</span><span>নেগেটিভ: ${e.neg ? fmtNum(e.neg) : "নেই"}</span></div>
        <div class="meta"><span>${kind === "live" ? "শেষ হবে" : "শুরু হবে"}: ${fmtDate(kind === "live" ? e.end : e.start)}</span></div>
        <div class="actions">${kind === "live" ? `<a class="btn" href="#/exam/${e.id}">পরীক্ষা শুরু করুন</a>` : `<button class="btn ghost" disabled>এখনো শুরু হয়নি</button>`}</div>
      </div>`;
    };

    app.innerHTML = studentBar(st) + `<div class="container page">
      <h1 style="font-size:26px">স্বাগতম, ${esc(st.name.split(" ")[0])}!</h1>
      <div class="muted">ব্যাচ: ${esc(st.batch)}</div>
      <div class="grid c4" style="margin-top:18px">
        <div class="card stat accent"><span class="num">${bn(done.length)}</span><span class="lbl">পরীক্ষা দিয়েছেন</span></div>
        <div class="card stat"><span class="num">${results.length ? fmtNum(Math.round(avg)) + "%" : "—"}</span><span class="lbl">গড় নম্বর</span></div>
        <div class="card stat"><span class="num">${best ? bn(best) : "—"}</span><span class="lbl">সেরা মেরিট পজিশন</span></div>
        <div class="card stat"><span class="num">${bn(live.length)}</span><span class="lbl">এখন লাইভ পরীক্ষা</span></div>
      </div>
      <div class="section-title"><h2>লাইভ ও আসন্ন পরীক্ষা</h2></div>
      ${live.length + upcoming.length ? `<div class="grid c2">${live.map((e) => examCard(e, "live")).join("")}${upcoming.map((e) => examCard(e, "up")).join("")}</div>` : `<div class="card muted">এই মুহূর্তে কোনো পরীক্ষা নেই।</div>`}
      <div class="section-title"><h2>আমার রেজাল্ট</h2></div>
      <div class="card table-wrap">${results.length ? `<table><thead><tr><th>পরীক্ষা</th><th>নম্বর</th><th>সঠিক / ভুল</th><th>মেরিট</th><th></th></tr></thead><tbody>
        ${results.map(({ e, me, n }) => `<tr><td>${esc(e.title)}</td><td><b>${fmtNum(me.g.marks)}</b> / ${bn(me.g.total)}</td><td>${bn(me.g.correct)} / ${bn(me.g.wrong)}</td><td>${bn(me.rank)} / ${bn(n)}</td>
          <td style="white-space:nowrap"><a class="btn ghost sm" href="#/result/${e.id}">বিস্তারিত</a> <a class="btn ghost sm" href="#/merit/${e.id}">মেরিট লিস্ট</a></td></tr>`).join("")}
      </tbody></table>` : `<p class="muted" style="margin:0">এখনো কোনো পরীক্ষা দেননি।</p>`}</div>
    </div>`;
    bindLogout();
  }

  function runKey(examId, sid) { return `oes_run_${examId}_${sid}`; }

  function pageExam(examId) {
    const st = needStudent(); if (!st) return;
    const exam = examById(examId);
    if (!exam || !examForStudent(exam, st)) return go("#/student");
    if (attemptOf(examId, st.id)) return go("#/result/" + examId);
    if (examStatus(exam) !== "live") { toast("এই পরীক্ষাটি এখন লাইভ নয়।", true); return go("#/student"); }

    let run = null;
    try { run = JSON.parse(localStorage.getItem(runKey(examId, st.id))); } catch (e) { run = null; }
    if (!run) return examIntro(exam, st);
    examRunner(exam, st, run);
  }

  function examIntro(exam, st) {
    app.innerHTML = studentBar(st) + `<div class="container page" style="max-width:760px">
      <div class="card">
        <span class="badge live pulse">লাইভ</span>
        <h1 style="font-size:26px;margin-top:10px">${esc(exam.title)}</h1>
        <div class="grid c3" style="margin:16px 0">
          <div class="stat"><span class="num">${bn(exam.qids.length)}</span><span class="lbl">প্রশ্ন</span></div>
          <div class="stat"><span class="num">${bn(exam.duration)} মি.</span><span class="lbl">সময়</span></div>
          <div class="stat"><span class="num">${exam.neg ? "-" + fmtNum(exam.neg) : "নেই"}</span><span class="lbl">প্রতি ভুলে নেগেটিভ</span></div>
        </div>
        <h3>নির্দেশনা</h3>
        <ul class="rules muted">
          <li>প্রতিটি সঠিক উত্তরে ১ নম্বর${exam.neg ? `, প্রতিটি ভুলে ${fmtNum(exam.neg)} নম্বর কাটা যাবে` : ""}।</li>
          <li>সময় শেষ হলে উত্তরপত্র স্বয়ংক্রিয়ভাবে জমা হয়ে যাবে।</li>
          <li>পরীক্ষা চলাকালে অন্য ট্যাব বা অ্যাপে গেলে তা রেকর্ড করা হবে।</li>
          <li>পেজ রিফ্রেশ করলেও আপনার উত্তর ও সময় থেকে যাবে।</li>
          <li>একবার জমা দিলে আর পরিবর্তন করা যাবে না।</li>
        </ul>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px">
          <button class="btn" id="start">পরীক্ষা শুরু করুন</button>
          <a class="btn ghost" href="#/student">পরে দেব</a>
        </div>
      </div></div>`;
    bindLogout();
    $("#start").onclick = () => {
      const order = shuffled(exam.qids, st.id + exam.id);
      const optOrder = {};
      order.forEach((qid) => (optOrder[qid] = shuffled([0, 1, 2, 3], st.id + qid)));
      const run = { startedAt: Date.now(), order, optOrder, answers: {}, cur: 0, tabSwitches: 0 };
      localStorage.setItem(runKey(exam.id, st.id), JSON.stringify(run));
      examRunner(exam, st, run);
    };
  }

  function examRunner(exam, st, run) {
    const key = runKey(exam.id, st.id);
    const persist = () => localStorage.setItem(key, JSON.stringify(run));
    const total = exam.duration * 60;
    const remaining = () => total - (Date.now() - run.startedAt) / 1000;
    activeRun = { examId: exam.id, studentId: st.id, onSwitch: () => { run.tabSwitches++; persist(); } };

    app.innerHTML = `<div class="exam-top"><div class="container">
        <div class="title">${esc(exam.title)}</div>
        <div class="timer" id="timer" aria-label="বাকি সময়">--:--</div>
      </div><div class="progress"><div id="prog" style="width:0"></div></div></div>
      <div class="container page"><div class="exam-layout">
        <div class="card q-card" id="qcard"></div>
        <aside class="exam-side">
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center"><b>প্রশ্ন তালিকা</b><span class="muted small" id="cnt"></span></div>
            <div class="palette" id="palette"></div>
            <div class="legend"><span><i class="a"></i>উত্তর দেওয়া</span><span><i></i>বাকি</span></div>
            <button class="btn block" id="submit" style="margin-top:16px">জমা দিন</button>
          </div>
          <div class="card rules-box" style="margin-top:16px"><b>${esc(st.name)}</b><div class="muted small mono">${esc(st.id)}</div>
            <div class="muted small" style="margin-top:8px">নেগেটিভ মার্কিং: ${exam.neg ? fmtNum(exam.neg) : "নেই"}</div></div>
        </aside>
      </div></div>`;

    function drawQ() {
      const qid = run.order[run.cur], q = qById(qid);
      const chosen = run.answers[qid];
      $("#qcard").innerHTML = `
        <div class="q-meta"><span class="badge dark">প্রশ্ন ${bn(run.cur + 1)} / ${bn(run.order.length)}</span><span class="badge">${esc(subjName(q.subject))}</span></div>
        <div class="q-text">${esc(q.text)}</div>
        ${run.optOrder[qid].map((oi, k) => `<button type="button" class="opt ${chosen === oi ? "sel" : ""}" data-oi="${oi}" aria-pressed="${chosen === oi}"><span class="key">${LETTERS[k]}</span><span>${esc(q.opts[oi])}</span></button>`).join("")}
        <div class="q-nav">
          <button class="btn ghost" id="prev" ${run.cur === 0 ? "disabled" : ""}>← আগের</button>
          ${chosen !== undefined ? `<button class="btn ghost" id="clear">উত্তর মুছুন</button>` : ""}
          ${run.cur < run.order.length - 1 ? `<button class="btn dark" id="next">পরের →</button>` : `<button class="btn" id="finish">জমা দিন</button>`}
        </div>`;
      $$(".opt").forEach((b) => (b.onclick = () => { run.answers[qid] = Number(b.dataset.oi); persist(); drawQ(); drawPalette(); }));
      $("#prev").onclick = () => { run.cur--; persist(); drawQ(); drawPalette(); };
      $("#next") && ($("#next").onclick = () => { run.cur++; persist(); drawQ(); drawPalette(); });
      $("#finish") && ($("#finish").onclick = confirmSubmit);
      $("#clear") && ($("#clear").onclick = () => { delete run.answers[qid]; persist(); drawQ(); drawPalette(); });
    }
    function drawPalette() {
      const answered = Object.keys(run.answers).length;
      $("#cnt").textContent = `${bn(answered)}/${bn(run.order.length)} উত্তর`;
      $("#prog").style.width = (answered / run.order.length) * 100 + "%";
      $("#palette").innerHTML = run.order.map((qid, i) => `<button type="button" class="${run.answers[qid] !== undefined ? "ans" : ""} ${i === run.cur ? "cur" : ""}" data-i="${i}" aria-label="প্রশ্ন ${bn(i + 1)}">${bn(i + 1)}</button>`).join("");
      $$("#palette button").forEach((b) => (b.onclick = () => { run.cur = Number(b.dataset.i); persist(); drawQ(); drawPalette(); }));
    }
    function confirmSubmit() {
      const left = run.order.length - Object.keys(run.answers).length;
      modal("উত্তরপত্র জমা দেবেন?", `<p class="muted">${left ? `আপনি এখনো <b>${bn(left)}টি</b> প্রশ্নের উত্তর দেননি। ` : "সব প্রশ্নের উত্তর দিয়েছেন। "}জমা দেওয়ার পর আর পরিবর্তন করা যাবে না।</p>`,
        [{ label: "ফিরে যান", cls: "ghost" }, { label: "জমা দিন", onClick: () => submit(false) }]);
    }
    function submit(auto) {
      clearInterval(timerHandle); timerHandle = null; activeRun = null;
      S.attempts.push({ examId: exam.id, studentId: st.id, answers: run.answers, tabSwitches: run.tabSwitches,
        timeTaken: Math.min(total, Math.round((Date.now() - run.startedAt) / 1000)), submittedAt: Date.now() });
      save(); localStorage.removeItem(key);
      if (auto) toast("সময় শেষ! আপনার উত্তরপত্র স্বয়ংক্রিয়ভাবে জমা হয়েছে।");
      go("#/result/" + exam.id);
    }
    function tick() {
      const r = remaining();
      if (r <= 0) return submit(true);
      const t = $("#timer"); if (!t) return;
      t.textContent = fmtDur(r);
      t.classList.toggle("low", r <= 60);
    }
    $("#submit").onclick = confirmSubmit;
    drawQ(); drawPalette(); tick();
    timerHandle = setInterval(tick, 1000);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && activeRun) {
      activeRun.onSwitch();
      setTimeout(() => toast("সতর্কতা: পরীক্ষা চলাকালে অন্য ট্যাব/অ্যাপে যাওয়া রেকর্ড করা হয়েছে।", true), 300);
    }
  });

  function pageResult(examId) {
    const st = needStudent(); if (!st) return;
    const exam = examById(examId), at = exam && attemptOf(examId, st.id);
    if (!at) return go("#/student");
    const rk = ranking(examId), me = rk.find((r) => r.st.id === st.id), g = me.g;
    const pct = Math.round(g.pct);
    const subjRows = Object.entries(g.bySubj).map(([sid, b]) => {
      const p = Math.round((b.correct / b.total) * 100);
      return `<div class="subj-row"><span>${esc(subjName(sid))}</span><div class="bar"><div style="width:${p}%"></div></div><b>${bn(p)}%</b></div>`;
    }).join("");
    const review = exam.qids.map((qid, i) => {
      const q = qById(qid), a = at.answers[qid];
      const status = a === undefined ? `<span class="badge">উত্তর দেননি</span>` : a === q.ans ? `<span class="badge ok">সঠিক</span>` : `<span class="badge live">ভুল</span>`;
      return `<div class="review-item"><div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
        <b>${bn(i + 1)}. ${esc(q.text)}</b>${status}</div>
        ${a !== undefined && a !== q.ans ? `<div class="review-opt wrong">আপনার উত্তর: ${esc(q.opts[a])}</div>` : ""}
        <div class="review-opt right">সঠিক উত্তর: ${esc(q.opts[q.ans])}</div>
        ${q.exp ? `<div class="explain"><b>ব্যাখ্যা:</b> ${esc(q.exp)}</div>` : ""}</div>`;
    }).join("");

    app.innerHTML = studentBar(st) + `<div class="container page">
      <p><a href="#/student">← ড্যাশবোর্ড</a></p>
      <div class="card score-hero">
        <div class="ring" style="--p:${pct}"><div><b>${bn(pct)}%</b><small>স্কোর</small></div></div>
        <div>
          <div class="muted small" style="color:#bdbdbd">${esc(exam.title)}</div>
          <h2 style="font-size:28px;margin:4px 0">${fmtNum(g.marks)} / ${bn(g.total)} নম্বর</h2>
          <div style="color:#d0d0d0">মেরিট পজিশন: <b style="color:#fff">${bn(me.rank)}</b> / ${bn(rk.length)} জন · সময় লেগেছে ${fmtDur(at.timeTaken)} মিনিট</div>
          <div class="chips"><span class="chip g"><b>${bn(g.correct)}</b>সঠিক</span><span class="chip r"><b>${bn(g.wrong)}</b>ভুল</span><span class="chip"><b>${bn(g.skipped)}</b>উত্তর দেননি</span>${exam.neg ? `<span class="chip"><b>-${fmtNum(g.wrong * exam.neg)}</b>নেগেটিভ</span>` : ""}</div>
        </div>
      </div>
      ${at.tabSwitches ? `<div class="error" style="margin-top:16px">পরীক্ষা চলাকালে ${bn(at.tabSwitches)} বার অন্য ট্যাব/অ্যাপে যাওয়া রেকর্ড হয়েছে — অ্যাডমিন প্যানেলে এটি দেখা যাবে।</div>` : ""}
      <div class="grid c2" style="margin-top:16px">
        <div class="card"><h3>বিষয়ভিত্তিক অ্যানালাইসিস</h3><p class="muted small">কোন বিষয়ে আরও পড়তে হবে তা বুঝতে সাহায্য করবে।</p>${subjRows}</div>
        <div class="card"><h3>মেরিট লিস্ট (শীর্ষ ৫)</h3>${meritTable(rk.slice(0, 5), st.id, true)}
          <a class="btn ghost sm" href="#/merit/${exam.id}" style="margin-top:12px">পূর্ণ মেরিট লিস্ট</a></div>
      </div>
      <div class="section-title"><h2>উত্তর ও ব্যাখ্যা</h2></div>
      <div class="card">${review}</div>
    </div>`;
    bindLogout();
  }

  function meritTable(rows, meId, compact) {
    return `<div class="table-wrap"><table><thead><tr><th>মেরিট</th><th>নাম</th>${compact ? "" : "<th>আইডি</th><th>সঠিক / ভুল</th><th>সময়</th>"}<th>নম্বর</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="${r.st.id === meId ? "me" : ""}"><td><span class="rank ${r.rank <= 3 ? "r" + r.rank : ""}">${bn(r.rank)}</span></td>
        <td>${esc(r.st.name)}${r.st.id === meId ? " (আপনি)" : ""}</td>
        ${compact ? "" : `<td class="mono">${esc(r.st.id)}</td><td>${bn(r.g.correct)} / ${bn(r.g.wrong)}</td><td>${fmtDur(r.a.timeTaken)}</td>`}
        <td><b>${fmtNum(r.g.marks)}</b></td></tr>`).join("")}
    </tbody></table></div>`;
  }

  function pageMerit(examId) {
    const st = needStudent(); if (!st) return;
    const exam = examById(examId); if (!exam) return go("#/student");
    const rk = ranking(examId);
    app.innerHTML = studentBar(st) + `<div class="container page">
      <p><a href="#/student">← ড্যাশবোর্ড</a></p>
      <h1 style="font-size:26px">মেরিট লিস্ট</h1><div class="muted">${esc(exam.title)} · মোট ${bn(rk.length)} জন</div>
      <div class="card" style="margin-top:16px">${meritTable(rk, st.id, false)}</div></div>`;
    bindLogout();
  }

  /* ---------------- pages: admin ---------------- */
  const ADMIN_NAV = [["#/admin", "ড্যাশবোর্ড"], ["#/admin/students", "স্টুডেন্ট"], ["#/admin/questions", "প্রশ্ন ব্যাংক"], ["#/admin/exams", "পরীক্ষা"], ["#/admin/results", "রেজাল্ট"]];
  function adminShell(active, title, actionHtml, body) {
    const nav = ADMIN_NAV.map(([h, l]) => `<a href="${h}" class="${h === active ? "active" : ""}">${l}</a>`).join("");
    app.innerHTML = `<div class="tabs-mobile">${nav}<a href="#/" data-logout>লগআউট</a></div>
      <div class="admin-shell">
        <aside class="sidebar"><div class="logo-pill"><img src="assets/logo.png" alt="Dev Riazul"></div>
          <nav>${nav}</nav>
          <div class="bottom">অ্যাডমিন প্যানেল<br><button class="link-btn" data-logout style="padding:0;margin-top:6px">লগআউট</button></div></aside>
        <section class="admin-main"><div class="admin-head"><h1>${title}</h1><div>${actionHtml || ""}</div></div>${body}</section>
      </div>`;
    bindLogout();
  }
  function needAdmin() { const s = session.get(); if (!s || s.role !== "admin") { go("#/admin-login"); return false; } return true; }

  function pageAdminDash() {
    if (!needAdmin()) return;
    const live = S.exams.filter((e) => examStatus(e) === "live");
    const subjCounts = S.subjects.map((s) => [s.name, S.questions.filter((q) => q.subject === s.id).length]);
    const maxC = Math.max(1, ...subjCounts.map((x) => x[1]));
    const recent = S.attempts.slice().sort((a, b) => b.submittedAt - a.submittedAt).slice(0, 6);
    adminShell("#/admin", "ড্যাশবোর্ড", `<a class="btn" href="#/admin/exams">+ নতুন পরীক্ষা</a>`, `
      <div class="grid c4">
        <div class="card stat accent"><span class="num">${bn(S.students.length)}</span><span class="lbl">মোট স্টুডেন্ট</span></div>
        <div class="card stat"><span class="num">${bn(S.questions.length)}</span><span class="lbl">প্রশ্ন ব্যাংকে প্রশ্ন</span></div>
        <div class="card stat"><span class="num">${bn(S.exams.length)}</span><span class="lbl">মোট পরীক্ষা</span></div>
        <div class="card stat"><span class="num">${bn(S.attempts.length)}</span><span class="lbl">জমা পড়া উত্তরপত্র</span></div>
      </div>
      <div class="grid c2" style="margin-top:16px">
        <div class="card"><h3>এখন লাইভ</h3>
          ${live.length ? live.map((e) => { const n = S.attempts.filter((a) => a.examId === e.id).length; const elig = S.students.filter((s) => examForStudent(e, s)).length;
            return `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(e.title)}</b><span class="badge live pulse">লাইভ</span></div>
            <div class="muted small">${bn(n)} / ${bn(elig)} জন জমা দিয়েছে</div><div class="bar" style="margin-top:6px"><div style="width:${(n / Math.max(1, elig)) * 100}%"></div></div></div>`; }).join("") : `<p class="muted">কোনো লাইভ পরীক্ষা নেই।</p>`}
        </div>
        <div class="card"><h3>বিষয়ভিত্তিক প্রশ্ন</h3>
          ${subjCounts.map(([n, c]) => `<div class="subj-row"><span>${esc(n)}</span><div class="bar"><div style="width:${(c / maxC) * 100}%"></div></div><b>${bn(c)}</b></div>`).join("")}
        </div>
      </div>
      <div class="section-title"><h2>সাম্প্রতিক জমা</h2></div>
      <div class="card table-wrap"><table><thead><tr><th>স্টুডেন্ট</th><th>পরীক্ষা</th><th>নম্বর</th><th>সময়</th></tr></thead><tbody>
        ${recent.map((a) => { const e = examById(a.examId), s = studentById(a.studentId); if (!e || !s) return ""; const g = grade(e, a);
          return `<tr><td>${esc(s.name)} <span class="muted mono small">${esc(s.id)}</span></td><td>${esc(e.title)}</td><td><b>${fmtNum(g.marks)}</b> / ${bn(g.total)}</td><td class="muted small">${fmtDate(a.submittedAt)}</td></tr>`; }).join("")}
      </tbody></table></div>`);
  }

  function nextStudentId() {
    const max = S.students.reduce((m, s) => Math.max(m, Number(s.id.split("-")[1]) || 0), 0);
    return "BC26-" + String(max + 1).padStart(4, "0");
  }
  const randPass = () => String(Math.floor(100000 + Math.random() * 900000));
  const BATCHES = ["MCQ ব্যাচ-১", "লিখিত ব্যাচ"];

  function pageAdminStudents() {
    if (!needAdmin()) return;
    const qs = (sessionStorage.getItem("oes_st_q") || "").toLowerCase();
    const list = S.students.filter((s) => !qs || s.name.toLowerCase().includes(qs) || s.id.toLowerCase().includes(qs) || s.phone.includes(qs));
    adminShell("#/admin/students", "স্টুডেন্ট ম্যানেজমেন্ট", "", `
      <div class="grid c2">
        <form class="card" id="addSt"><h3>নতুন স্টুডেন্ট আইডি তৈরি</h3>
          <div class="field"><label for="sn">নাম</label><input class="input" id="sn" required placeholder="স্টুডেন্টের নাম"></div>
          <div class="row"><div class="field"><label for="sp">মোবাইল</label><input class="input" id="sp" inputmode="tel" placeholder="01XXXXXXXXX"></div>
            <div class="field"><label for="sb">ব্যাচ</label><select class="input" id="sb">${BATCHES.map((b) => `<option>${b}</option>`).join("")}</select></div></div>
          <button class="btn" type="submit">আইডি তৈরি করুন</button><div id="newCred"></div></form>
        <form class="card" id="bulk"><h3>একসাথে অনেক স্টুডেন্ট (Excel থেকে)</h3>
          <p class="muted small" style="margin-top:0">প্রতি লাইনে: <b>নাম, মোবাইল</b> — Excel থেকে কপি করে পেস্ট করুন।</p>
          <textarea class="input" id="bt" rows="4" placeholder="করিম উদ্দিন, 01711000000&#10;রহিমা বেগম, 01811000000"></textarea>
          <div class="row" style="margin-top:10px;align-items:end"><div><label for="bb">ব্যাচ</label><select class="input" id="bb">${BATCHES.map((b) => `<option>${b}</option>`).join("")}</select></div>
            <div><button class="btn dark block" type="submit">সব আইডি তৈরি করুন</button></div></div>
          <div id="bulkOut"></div></form>
      </div>
      <div class="section-title"><h2>সকল স্টুডেন্ট (${bn(S.students.length)})</h2>
        <input class="input" id="search" placeholder="নাম, আইডি বা মোবাইল দিয়ে খুঁজুন" value="${esc(qs)}" style="max-width:300px"></div>
      <div class="card table-wrap"><table><thead><tr><th>আইডি</th><th>নাম</th><th>মোবাইল</th><th>ব্যাচ</th><th>পাসওয়ার্ড</th><th>অবস্থা</th><th></th></tr></thead><tbody>
        ${list.map((s) => `<tr><td class="mono"><b>${esc(s.id)}</b></td><td>${esc(s.name)}</td><td class="mono">${esc(s.phone)}</td><td>${esc(s.batch)}</td>
          <td class="mono">${esc(s.pass)}</td><td>${s.active ? `<span class="badge ok">সক্রিয়</span>` : `<span class="badge live">ব্লক</span>`}</td>
          <td style="white-space:nowrap"><button class="btn ghost sm" data-reset="${esc(s.id)}">পাসওয়ার্ড রিসেট</button>
          <button class="btn ghost sm" data-block="${esc(s.id)}">${s.active ? "ব্লক" : "আনব্লক"}</button></td></tr>`).join("") || `<tr><td colspan="7" class="muted">কেউ পাওয়া যায়নি।</td></tr>`}
      </tbody></table></div>`);

    $("#addSt").onsubmit = (ev) => {
      ev.preventDefault();
      const name = $("#sn").value.trim(); if (!name) return toast("নাম লিখুন", true);
      const s = { id: nextStudentId(), name, phone: $("#sp").value.trim() || "—", batch: $("#sb").value, pass: randPass(), active: true };
      S.students.push(s); save(); pageAdminStudents();
      $("#newCred").innerHTML = `<div class="new-cred">✅ আইডি তৈরি হয়েছে — <b>${esc(s.name)}</b><br>স্টুডেন্ট আইডি: <b class="mono">${s.id}</b> &nbsp; পাসওয়ার্ড: <b class="mono">${s.pass}</b><br><span class="small muted">আসল সিস্টেমে এটি SMS-এ স্টুডেন্টের মোবাইলে চলে যাবে।</span></div>`;
    };
    $("#bulk").onsubmit = (ev) => {
      ev.preventDefault();
      const lines = $("#bt").value.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return toast("অন্তত একটি লাইন দিন", true);
      const batch = $("#bb").value, made = [];
      lines.forEach((l) => { const [name, phone] = l.split(/[,\t]/).map((x) => (x || "").trim()); if (!name) return;
        const s = { id: nextStudentId(), name, phone: phone || "—", batch, pass: randPass(), active: true }; S.students.push(s); made.push(s); });
      save(); pageAdminStudents();
      $("#bulkOut").innerHTML = `<div class="new-cred">✅ ${bn(made.length)}টি আইডি তৈরি হয়েছে:<br>${made.map((s) => `<span class="mono">${s.id}</span> — ${esc(s.name)} (পাস: <span class="mono">${s.pass}</span>)`).join("<br>")}</div>`;
    };
    const search = $("#search");
    search.oninput = () => { sessionStorage.setItem("oes_st_q", search.value); const pos = search.selectionStart; pageAdminStudents(); const n = $("#search"); n.focus(); n.setSelectionRange(pos, pos); };
    $$("[data-reset]").forEach((b) => (b.onclick = () => {
      const s = studentById(b.dataset.reset); s.pass = randPass(); save(); pageAdminStudents();
      modal("পাসওয়ার্ড রিসেট হয়েছে", `<p>${esc(s.name)} (<span class="mono">${esc(s.id)}</span>)<br>নতুন পাসওয়ার্ড: <b class="mono" style="font-size:20px">${s.pass}</b></p>`, [{ label: "ঠিক আছে" }]);
    }));
    $$("[data-block]").forEach((b) => (b.onclick = () => { const s = studentById(b.dataset.block); s.active = !s.active; save(); pageAdminStudents(); toast(s.active ? "আনব্লক করা হয়েছে" : "ব্লক করা হয়েছে — এই আইডি দিয়ে আর লগইন করা যাবে না"); }));
  }

  function pageAdminQuestions() {
    if (!needAdmin()) return;
    const f = sessionStorage.getItem("oes_q_f") || "";
    const list = S.questions.filter((q) => !f || q.subject === f);
    adminShell("#/admin/questions", "প্রশ্ন ব্যাংক", "", `
      <details class="card" id="addBox"><summary style="cursor:pointer;font-weight:600">+ নতুন প্রশ্ন যোগ করুন</summary>
        <form id="addQ" style="margin-top:14px">
          <div class="row"><div class="field"><label for="qs">বিষয়</label><select class="input" id="qs">${S.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div>
            <div class="field"><label for="qa">সঠিক উত্তর</label><select class="input" id="qa">${LETTERS.map((l, i) => `<option value="${i}">${l}</option>`).join("")}</select></div></div>
          <div class="field"><label for="qt">প্রশ্ন</label><textarea class="input" id="qt" rows="2" required></textarea></div>
          <div class="row">${LETTERS.map((l, i) => `<div class="field"><label for="o${i}">অপশন ${l}</label><input class="input" id="o${i}" required></div>`).join("")}</div>
          <div class="field"><label for="qe">ব্যাখ্যা (ঐচ্ছিক)</label><input class="input" id="qe"></div>
          <button class="btn" type="submit">প্রশ্ন সংরক্ষণ</button>
        </form></details>
      <div class="toolbar" style="margin-top:18px"><select class="input" id="filter"><option value="">সব বিষয় (${bn(S.questions.length)})</option>
        ${S.subjects.map((s) => `<option value="${s.id}" ${f === s.id ? "selected" : ""}>${esc(s.name)} (${bn(S.questions.filter((q) => q.subject === s.id).length)})</option>`).join("")}</select>
        <span class="muted small">Excel/Word থেকে একসাথে প্রশ্ন আপলোড — আসল সিস্টেমে থাকবে</span></div>
      <div class="card">${list.map((q, i) => `<div class="review-item">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><b>${bn(i + 1)}. ${esc(q.text)}</b>
          <span style="display:flex;gap:6px;align-items:center"><span class="badge">${esc(subjName(q.subject))}</span><button class="btn ghost sm" data-del="${q.id}" aria-label="মুছুন">মুছুন</button></span></div>
        <div class="row small" style="margin-top:8px">${q.opts.map((o, k) => `<span class="${k === q.ans ? "badge ok" : "muted"}">${LETTERS[k]}) ${esc(o)}</span>`).join("")}</div></div>`).join("") || `<p class="muted">কোনো প্রশ্ন নেই।</p>`}</div>`);

    $("#filter").onchange = (e) => { sessionStorage.setItem("oes_q_f", e.target.value); pageAdminQuestions(); };
    $("#addQ").onsubmit = (ev) => {
      ev.preventDefault();
      const opts = [0, 1, 2, 3].map((i) => $("#o" + i).value.trim());
      if (!$("#qt").value.trim() || opts.some((o) => !o)) return toast("প্রশ্ন ও চারটি অপশন পূরণ করুন", true);
      S.questions.push({ id: "q" + Date.now(), subject: $("#qs").value, text: $("#qt").value.trim(), opts, ans: Number($("#qa").value), exp: $("#qe").value.trim() });
      save(); pageAdminQuestions(); toast("প্রশ্ন যোগ হয়েছে");
    };
    $$("[data-del]").forEach((b) => (b.onclick = () => {
      const used = S.exams.some((e) => e.qids.includes(b.dataset.del));
      if (used) return toast("এই প্রশ্নটি কোনো পরীক্ষায় ব্যবহৃত হয়েছে — মোছা যাবে না", true);
      S.questions = S.questions.filter((q) => q.id !== b.dataset.del); save(); pageAdminQuestions(); toast("প্রশ্ন মুছে ফেলা হয়েছে");
    }));
  }

  function toLocalInput(t) { const d = new Date(t - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); }

  function pageAdminExams() {
    if (!needAdmin()) return;
    const statusBadge = (e) => ({ live: `<span class="badge live pulse">লাইভ</span>`, upcoming: `<span class="badge warn">আসন্ন</span>`, ended: `<span class="badge">শেষ</span>` }[examStatus(e)]);
    adminShell("#/admin/exams", "পরীক্ষা", "", `
      <form class="card" id="addE"><h3>নতুন পরীক্ষা তৈরি</h3>
        <div class="row"><div class="field" style="flex:2 1 260px"><label for="et">পরীক্ষার নাম</label><input class="input" id="et" required placeholder="যেমন: মডেল টেস্ট ০৩"></div>
          <div class="field"><label for="eb">ব্যাচ</label><select class="input" id="eb"><option>সকল ব্যাচ</option>${BATCHES.map((b) => `<option>${b}</option>`).join("")}</select></div></div>
        <div class="row"><div class="field"><label for="ed">সময় (মিনিট)</label><input class="input" id="ed" type="number" min="1" value="10"></div>
          <div class="field"><label for="en">প্রশ্ন সংখ্যা</label><input class="input" id="en" type="number" min="1" value="10"></div>
          <div class="field"><label for="eg">নেগেটিভ মার্কিং</label><select class="input" id="eg"><option value="0">নেই</option><option value="0.25" selected>০.২৫</option><option value="0.5">০.৫</option></select></div>
          <div class="field"><label for="es">শুরুর সময়</label><input class="input" id="es" type="datetime-local" value="${toLocalInput(Date.now())}"></div>
          <div class="field"><label for="eh">চলবে (ঘণ্টা)</label><input class="input" id="eh" type="number" min="1" value="24"></div></div>
        <label>বিষয় (এসব বিষয় থেকে প্রশ্ন এলোমেলোভাবে নেওয়া হবে)</label>
        <div class="row" style="margin-bottom:14px">${S.subjects.map((s) => `<label style="font-weight:500;flex:0 1 auto"><input type="checkbox" name="subj" value="${s.id}" checked> ${esc(s.name)}</label>`).join("")}</div>
        <button class="btn" type="submit">পরীক্ষা প্রকাশ করুন</button></form>
      <div class="section-title"><h2>সকল পরীক্ষা</h2></div>
      <div class="card table-wrap"><table><thead><tr><th>পরীক্ষা</th><th>ব্যাচ</th><th>প্রশ্ন</th><th>সময়</th><th>শুরু</th><th>অবস্থা</th><th>জমা</th><th></th></tr></thead><tbody>
        ${S.exams.map((e) => `<tr><td><b>${esc(e.title)}</b></td><td>${esc(e.batch)}</td><td>${bn(e.qids.length)}</td><td>${bn(e.duration)} মি.</td><td class="small">${fmtDate(e.start)}</td>
          <td>${statusBadge(e)}</td><td>${bn(S.attempts.filter((a) => a.examId === e.id).length)}</td>
          <td style="white-space:nowrap"><a class="btn ghost sm" href="#/admin/results/${e.id}">রেজাল্ট</a> <button class="btn ghost sm" data-delx="${e.id}">মুছুন</button></td></tr>`).join("")}
      </tbody></table></div>`);

    $("#addE").onsubmit = (ev) => {
      ev.preventDefault();
      const title = $("#et").value.trim(); if (!title) return toast("পরীক্ষার নাম লিখুন", true);
      const subs = $$("input[name=subj]:checked").map((c) => c.value);
      const pool = S.questions.filter((q) => subs.includes(q.subject));
      const n = Math.max(1, Number($("#en").value) || 1);
      if (!pool.length) return toast("অন্তত একটি বিষয় নির্বাচন করুন", true);
      const qids = shuffled(pool.map((q) => q.id), title + Date.now()).slice(0, n);
      const start = new Date($("#es").value).getTime() || Date.now();
      S.exams.push({ id: "e" + Date.now(), title, batch: $("#eb").value, duration: Math.max(1, Number($("#ed").value) || 10), neg: Number($("#eg").value),
        qids, start, end: start + Math.max(1, Number($("#eh").value) || 24) * 3600e3 });
      save(); pageAdminExams();
      toast(qids.length < n ? `প্রশ্ন ব্যাংকে যথেষ্ট প্রশ্ন নেই — ${bn(qids.length)}টি প্রশ্ন নিয়ে পরীক্ষা তৈরি হয়েছে` : "পরীক্ষা প্রকাশিত হয়েছে — স্টুডেন্টরা এখন দেখতে পাবে");
    };
    $$("[data-delx]").forEach((b) => (b.onclick = () => modal("পরীক্ষাটি মুছবেন?", `<p class="muted">এই পরীক্ষার সব রেজাল্টও মুছে যাবে।</p>`, [{ label: "বাতিল", cls: "ghost" }, { label: "মুছুন", onClick: () => {
      S.exams = S.exams.filter((e) => e.id !== b.dataset.delx); S.attempts = S.attempts.filter((a) => a.examId !== b.dataset.delx); save(); pageAdminExams(); } }])));
  }

  function pageAdminResults(examId) {
    if (!needAdmin()) return;
    const withAttempts = S.exams.filter((e) => S.attempts.some((a) => a.examId === e.id));
    const exam = examById(examId) || withAttempts[0] || S.exams[0];
    if (!exam) return adminShell("#/admin/results", "রেজাল্ট", "", `<div class="card muted">কোনো পরীক্ষা নেই।</div>`);
    const rk = ranking(exam.id);
    const avg = rk.length ? rk.reduce((t, r) => t + r.g.marks, 0) / rk.length : 0;
    adminShell("#/admin/results", "রেজাল্ট ও মেরিট লিস্ট", rk.length ? `<button class="btn dark" id="csv">CSV / Excel ডাউনলোড</button>` : "", `
      <div class="toolbar"><select class="input" id="pick" style="max-width:340px">${S.exams.map((e) => `<option value="${e.id}" ${e.id === exam.id ? "selected" : ""}>${esc(e.title)}</option>`).join("")}</select></div>
      <div class="grid c4">
        <div class="card stat accent"><span class="num">${bn(rk.length)}</span><span class="lbl">পরীক্ষার্থী</span></div>
        <div class="card stat"><span class="num">${rk.length ? fmtNum(rk[0].g.marks) : "—"}</span><span class="lbl">সর্বোচ্চ নম্বর</span></div>
        <div class="card stat"><span class="num">${rk.length ? fmtNum(Math.round(avg * 100) / 100) : "—"}</span><span class="lbl">গড় নম্বর (${bn(exam.qids.length)}-এর মধ্যে)</span></div>
        <div class="card stat"><span class="num">${bn(rk.filter((r) => r.a.tabSwitches).length)}</span><span class="lbl">ট্যাব বদলের রেকর্ড</span></div>
      </div>
      <div class="card table-wrap" style="margin-top:16px">${rk.length ? `<table><thead><tr><th>মেরিট</th><th>আইডি</th><th>নাম</th><th>সঠিক</th><th>ভুল</th><th>বাদ</th><th>সময়</th><th>সতর্কতা</th><th>নম্বর</th></tr></thead><tbody>
        ${rk.map((r) => `<tr><td><span class="rank ${r.rank <= 3 ? "r" + r.rank : ""}">${bn(r.rank)}</span></td><td class="mono">${esc(r.st.id)}</td><td>${esc(r.st.name)}</td>
          <td>${bn(r.g.correct)}</td><td>${bn(r.g.wrong)}</td><td>${bn(r.g.skipped)}</td><td>${fmtDur(r.a.timeTaken)}</td>
          <td>${r.a.tabSwitches ? `<span class="badge warn">${bn(r.a.tabSwitches)} বার ট্যাব বদল</span>` : `<span class="muted">—</span>`}</td><td><b>${fmtNum(r.g.marks)}</b></td></tr>`).join("")}
      </tbody></table>` : `<p class="muted" style="margin:0">এই পরীক্ষায় এখনো কেউ উত্তরপত্র জমা দেয়নি।</p>`}</div>`);

    $("#pick").onchange = (e) => go("#/admin/results/" + e.target.value);
    $("#csv") && ($("#csv").onclick = () => {
      const rows = [["Merit", "Student ID", "Name", "Correct", "Wrong", "Skipped", "Marks", "Time (sec)", "Tab switches"]]
        .concat(rk.map((r) => [r.rank, r.st.id, r.st.name, r.g.correct, r.g.wrong, r.g.skipped, r.g.marks, r.a.timeTaken, r.a.tabSwitches]));
      const csv = "﻿" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      a.download = `result-${exam.id}.csv`; a.click(); URL.revokeObjectURL(a.href);
    });
  }

  /* ---------------- router ---------------- */
  function render() {
    clearInterval(timerHandle); timerHandle = null; activeRun = null;
    $("#modal").hidden = true;
    const parts = (location.hash.replace(/^#\/?/, "") || "").split("/");
    const [a, b, c] = parts;
    window.scrollTo(0, 0);
    switch (a) {
      case "": return pageHome();
      case "login": return pageLogin(false);
      case "admin-login": return pageLogin(true);
      case "student": return pageStudent();
      case "exam": return pageExam(b);
      case "result": return pageResult(b);
      case "merit": return pageMerit(b);
      case "admin":
        if (!b) return pageAdminDash();
        if (b === "students") return pageAdminStudents();
        if (b === "questions") return pageAdminQuestions();
        if (b === "exams") return pageAdminExams();
        if (b === "results") return pageAdminResults(c);
        return go("#/admin");
      default: return go("#/");
    }
  }
  window.addEventListener("hashchange", render);
  document.getElementById("resetDemo").onclick = () => modal("ডেমো রিসেট করবেন?", `<p class="muted">সব স্টুডেন্ট, প্রশ্ন, পরীক্ষা ও রেজাল্ট শুরুর অবস্থায় ফিরে যাবে।</p>`,
    [{ label: "বাতিল", cls: "ghost" }, { label: "রিসেট", onClick: () => {
      Object.keys(localStorage).filter((k) => k.startsWith("oes_")).forEach((k) => localStorage.removeItem(k));
      sessionStorage.clear(); S = load(); go("#/"); toast("ডেমো রিসেট হয়েছে");
    } }]);
  render();
})();
