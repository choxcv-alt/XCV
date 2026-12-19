/* ══════════════════════════════════════════════════════════════════════
   🎫🚨 XCV 교통 퀴즈 공용 모드 모듈 (subway-quiz · bus-quiz 공유)
   - 🎫 세계 노선 패스포트 & 스탬프: localStorage 영구 저장 + 서버(api/passport) 동기화
   - 🚨 돌발 미션: LED 경고 배너 + 제한시간(10~15초) + 보너스 배율(×2/×3) + 비프/진동/TTS
   - 100% 오프라인 동작 (서버 API 없으면 조용히 localStorage만 사용)
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var XM = {};
  var STYLE_ID = "xcv-modes-style";

  /* ── 유틸 ─────────────────────────────────────────────── */
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function lsGet(k, fallback) {
    try {
      var raw = localStorage.getItem(k);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) { return fallback; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; }
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* ── 사운드 · 진동 ─────────────────────────────────────── */
  var audioCtx = null;
  function getAudio() {
    if (audioCtx) return audioCtx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      return audioCtx;
    } catch (_) { return null; }
  }
  function beep(kind) {
    try {
      var ctx = getAudio();
      if (!ctx) return;
      if (ctx.state === "suspended") { try { ctx.resume(); } catch (_) {} }
      var now = ctx.currentTime;
      var seq = kind === "alert" ? [[880, 0], [660, 0.13], [880, 0.26], [660, 0.39]]
        : kind === "success" ? [[660, 0], [880, 0.09], [1174.66, 0.18]]
        : kind === "fail" ? [[330, 0], [220, 0.14]]
        : [[600, 0]];
      seq.forEach(function (p) {
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = kind === "alert" ? "square" : "triangle";
        o.frequency.value = p[0];
        g.gain.setValueAtTime(0.0001, now + p[1]);
        g.gain.exponentialRampToValueAtTime(kind === "alert" ? 0.07 : 0.09, now + p[1] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + p[1] + 0.11);
        o.connect(g); g.connect(ctx.destination);
        o.start(now + p[1]); o.stop(now + p[1] + 0.13);
      });
    } catch (_) {}
  }
  function vibrate(pattern) {
    try { if (navigator && typeof navigator.vibrate === "function") navigator.vibrate(pattern); } catch (_) {}
  }

  /* ── 공용 CSS 주입 ─────────────────────────────────────── */
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = [
      /* 빠른 버튼 (🎫 패스포트 · 🚨 돌발 미션) */
      ".xcv-quick-row{display:flex;gap:6px;align-items:center;}",
      ".xcv-quick-btn{flex:1 1 0;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:8px 10px;border-radius:12px;border:1px solid rgba(140,190,240,.45);background:linear-gradient(180deg,rgba(20,44,74,.92),rgba(10,24,44,.92));color:#eaf6ff;font-size:12px;font-weight:900;letter-spacing:-.01em;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.18),inset 0 0 12px rgba(95,217,245,.08);-webkit-tap-highlight-color:transparent;transition:transform .12s ease, box-shadow .15s ease;}",
      ".xcv-quick-btn:active{transform:translateY(1px);}",
      ".xcv-quick-btn .q-pct{font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:800;color:#ffd66b;padding:1px 6px;border-radius:999px;background:rgba(255,214,107,.14);border:1px solid rgba(255,214,107,.35);}",
      ".xcv-quick-btn.danger{border-color:rgba(255,120,90,.6);background:linear-gradient(180deg,#4a1410,#2a0b09);color:#ffe2d6;box-shadow:0 2px 10px rgba(0,0,0,.2),0 0 14px rgba(255,90,60,.18),inset 0 0 12px rgba(255,120,90,.1);}",
      ".xcv-quick-btn.danger.live{animation:xcvQBlink .7s steps(2) infinite;}",
      "@keyframes xcvQBlink{50%{filter:brightness(1.45);}}",

      /* 🚨 돌발 미션 LED 경고 배너 */
      ".xcv-mission-banner{position:fixed;left:8px;right:8px;top:calc(44px + env(safe-area-inset-top));z-index:11400;pointer-events:none;max-width:560px;margin:0 auto;padding:9px 12px 10px;border-radius:14px;color:#fff3d6;background:linear-gradient(180deg,rgba(46,10,6,.97),rgba(20,5,4,.97));border:1.5px solid #ff5a36;box-shadow:0 10px 34px rgba(0,0,0,.55),0 0 26px rgba(255,90,54,.5),inset 0 0 20px rgba(255,120,60,.16);font-family:'Pretendard','Apple SD Gothic Neo',sans-serif;overflow:hidden;transform:translateY(-140%);opacity:0;transition:transform .26s cubic-bezier(.2,.9,.25,1.15),opacity .2s ease;}",
      ".xcv-mission-banner.show{transform:translateY(0);opacity:1;}",
      ".xcv-mission-banner::after{content:'';position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(255,255,255,.045) 0 1px,transparent 1px 3px);mix-blend-mode:screen;}",
      ".xcv-mission-banner.ok{border-color:#3df5b9;color:#d9fff2;background:linear-gradient(180deg,rgba(5,46,36,.97),rgba(4,24,20,.97));box-shadow:0 10px 34px rgba(0,0,0,.55),0 0 30px rgba(61,245,185,.55);}",
      ".xcv-mission-banner.fail{border-color:#8b98a8;color:#d7e0ea;background:linear-gradient(180deg,rgba(24,32,44,.97),rgba(12,16,24,.97));box-shadow:0 10px 34px rgba(0,0,0,.55);}",
      ".xm-top{display:flex;align-items:center;gap:8px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:800;letter-spacing:.06em;}",
      ".xm-tag{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:6px;background:#ff5a36;color:#1b0503;animation:xcvQMBlink .8s steps(2) infinite;}",
      "@keyframes xcvQMBlink{50%{opacity:.55;}}",
      ".xcv-mission-banner.ok .xm-tag{background:#3df5b9;color:#042019;animation:none;}",
      ".xcv-mission-banner.fail .xm-tag{background:#8b98a8;color:#10161e;animation:none;}",
      ".xm-mult{margin-left:auto;padding:2px 8px;border-radius:999px;background:linear-gradient(180deg,#ffd166,#ff9f1a);color:#3a1c00;font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:900;box-shadow:0 0 12px rgba(255,190,60,.7);}",
      ".xm-time{min-width:52px;text-align:right;font-size:19px;font-weight:900;line-height:1;color:#ffe27a;text-shadow:0 0 10px rgba(255,180,60,.85);}",
      ".xm-text{margin-top:5px;font-size:13px;font-weight:900;line-height:1.28;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;}",
      ".xm-text span{display:inline-block;padding-left:100%;animation:xmMarquee 7.5s linear infinite;text-shadow:0 0 8px rgba(255,120,60,.75);}",
      "@keyframes xmMarquee{0%{transform:translateX(0);}100%{transform:translateX(-100%);}}",
      ".xm-bar{margin-top:6px;height:5px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden;}",
      ".xm-bar i{display:block;height:100%;width:100%;border-radius:99px;background:linear-gradient(90deg,#ffd166,#ff5a36);box-shadow:0 0 10px rgba(255,140,60,.8);transition:width .12s linear;}",
      ".xcv-mission-banner.ok .xm-bar i{background:#3df5b9;}",
      ".xcv-mission-banner.fail .xm-bar i{background:#8b98a8;}",

      /* 🎫 세계 노선 패스포트 */
      ".xcv-pass-overlay{position:fixed;inset:0;z-index:12100;display:flex;align-items:flex-end;justify-content:center;background:rgba(2,6,14,.82);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);}",
      ".xcv-pass-overlay[hidden]{display:none;}",
      "@media(min-width:760px){.xcv-pass-overlay{align-items:center;}}",
      ".xcv-pass-sheet{position:relative;width:min(560px,100%);max-height:min(94dvh,900px);display:flex;flex-direction:column;overflow:hidden;color:#f3ead2;background:radial-gradient(120% 80% at 50% -10%,#163155 0%,#0a1526 52%,#050912 100%);border:1px solid rgba(232,196,106,.42);border-bottom:none;border-radius:22px 22px 0 0;box-shadow:0 -18px 60px rgba(0,0,0,.7),0 0 0 1px rgba(232,196,106,.12),inset 0 0 38px rgba(232,196,106,.05);animation:schUp .24s cubic-bezier(.2,.8,.2,1);}",
      "@media(min-width:760px){.xcv-pass-sheet{border-radius:22px;border-bottom:1px solid rgba(232,196,106,.42);}}",
      ".xcv-pass-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 14px 8px;padding-top:max(13px,env(safe-area-inset-top));}",
      ".xcv-pass-head b{display:block;font-size:16px;font-weight:900;color:#fff7e0;letter-spacing:-.01em;}",
      ".xcv-pass-head i{display:block;font-style:normal;font-size:9px;font-weight:800;letter-spacing:.16em;color:#e8c46a;font-family:'JetBrains Mono',monospace;}",
      ".xcv-pass-close{flex:0 0 auto;width:34px;height:34px;border-radius:50%;border:1px solid rgba(232,196,106,.4);background:rgba(255,255,255,.06);color:#ffe9b0;font-size:15px;font-weight:800;cursor:pointer;}",
      ".xcv-pass-hero{display:flex;align-items:center;gap:12px;margin:2px 12px 8px;padding:11px 12px;border-radius:16px;background:linear-gradient(135deg,rgba(232,196,106,.16),rgba(232,196,106,.04) 55%,rgba(34,211,238,.08));border:1px solid rgba(232,196,106,.34);}",
      ".xcv-pass-ring{position:relative;flex:0 0 auto;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(#ffd66b calc(var(--p)*1%),rgba(255,255,255,.1) 0);box-shadow:0 0 18px rgba(255,214,107,.35);}",
      ".xcv-pass-ring::before{content:'';position:absolute;inset:5px;border-radius:50%;background:#0a1526;border:1px solid rgba(232,196,106,.3);}",
      ".xcv-pass-ring b{position:relative;font-family:'JetBrains Mono',monospace;font-size:14px;font-weight:900;color:#ffe9a8;}",
      ".xcv-pass-hero-main{min-width:0;flex:1 1 auto;}",
      ".xcv-pass-title{font-size:15px;font-weight:900;color:#fff7e0;letter-spacing:-.01em;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}",
      ".xcv-pass-grade{font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:900;padding:1px 7px;border-radius:6px;background:linear-gradient(180deg,#ffe08a,#f0b43c);color:#3a2500;box-shadow:0 0 10px rgba(255,200,80,.5);}",
      ".xcv-pass-sub{font-size:10.5px;font-weight:700;color:#c9d8ea;margin-top:2px;line-height:1.35;}",
      ".xcv-pass-hero .bar{margin-top:6px;height:6px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden;}",
      ".xcv-pass-hero .bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#ffd66b,#ff9f1a 55%,#22d3ee);box-shadow:0 0 10px rgba(255,190,60,.6);}",
      ".xcv-pass-body{flex:1 1 auto;overflow-y:auto;padding:2px 12px 14px;display:flex;flex-direction:column;gap:10px;-webkit-overflow-scrolling:touch;}",
      ".xcv-pass-nation{border-radius:16px;border:1px solid rgba(140,190,240,.16);background:rgba(255,255,255,.03);padding:9px 10px 10px;}",
      ".xcv-pass-nhead{display:flex;align-items:center;gap:7px;margin-bottom:7px;}",
      ".xcv-pass-nhead .nflag{font-size:17px;line-height:1;}",
      ".xcv-pass-nhead .nlab{font-size:13px;font-weight:900;color:#fff3d6;letter-spacing:-.01em;}",
      ".xcv-pass-nhead .nsub{margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:9.5px;font-weight:800;color:#9fc4e6;text-align:right;line-height:1.25;}",
      ".xcv-pass-nhead .nsub b{color:#ffd66b;}",
      ".xcv-pass-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px;}",
      ".xcv-stamp{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 3px 6px;border-radius:13px;border:1px solid rgba(140,190,240,.14);background:rgba(4,12,24,.55);color:#8fa8c4;cursor:default;text-align:center;overflow:hidden;}",
      ".xcv-stamp .st-medal{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-size:16px;border:1.5px dashed rgba(140,170,200,.35);background:rgba(255,255,255,.03);color:#5f7c9a;}",
      ".xcv-stamp .st-name{font-size:10.5px;font-weight:900;letter-spacing:-.02em;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;}",
      ".xcv-stamp .st-pct{font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:800;color:#7e9cbc;}",
      ".xcv-stamp .st-bar{width:86%;height:3px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden;}",
      ".xcv-stamp .st-bar i{display:block;height:100%;border-radius:99px;background:currentColor;}",
      ".xcv-stamp.t1{color:#ffcf9a;border-color:rgba(230,150,80,.55);background:linear-gradient(180deg,rgba(92,52,20,.5),rgba(20,14,8,.6));}",
      ".xcv-stamp.t1 .st-medal{border-style:solid;border-color:#e6954e;background:radial-gradient(circle at 35% 30%,#ffe0bd,#c96a2c 70%);color:#3a1a00;box-shadow:0 0 10px rgba(230,150,80,.45);}",
      ".xcv-stamp.t2{color:#e3eeff;border-color:rgba(180,205,235,.7);background:linear-gradient(180deg,rgba(38,60,92,.55),rgba(8,16,30,.6));}",
      ".xcv-stamp.t2 .st-medal{border-style:solid;border-color:#cfdff5;background:radial-gradient(circle at 35% 30%,#ffffff,#9db4d2 70%);color:#1c2a3d;box-shadow:0 0 12px rgba(200,220,255,.55);}",
      ".xcv-stamp.t3{color:#fff2c2;border-color:rgba(255,210,90,.9);background:linear-gradient(180deg,rgba(98,72,16,.6),rgba(24,16,4,.7));box-shadow:0 0 18px rgba(255,201,71,.4),inset 0 0 14px rgba(255,214,107,.15);animation:xcvGoldGlow 2.4s ease-in-out infinite;}",
      ".xcv-stamp.t3 .st-medal{border-style:solid;border-color:#ffe08a;background:radial-gradient(circle at 35% 30%,#fffbe0,#f2b632 72%);color:#4a2f00;box-shadow:0 0 16px rgba(255,210,90,.9);}",
      "@keyframes xcvGoldGlow{50%{box-shadow:0 0 26px rgba(255,210,90,.65),inset 0 0 18px rgba(255,214,107,.25);}}",
      ".xcv-pass-foot{padding:8px 14px calc(10px + env(safe-area-inset-bottom));font-size:9.5px;font-weight:700;color:#93a8bf;line-height:1.4;border-top:1px solid rgba(140,190,240,.12);background:rgba(5,10,18,.6);}",
      ".xcv-pass-foot b{color:#ffd66b;}",
      ".xcv-pass-toast{position:absolute;left:50%;bottom:54px;transform:translate(-50%,10px);padding:7px 14px;border-radius:999px;background:#0e2b22;border:1px solid #3df5b9;color:#cffff0;font-size:11.5px;font-weight:800;opacity:0;pointer-events:none;transition:all .25s ease;z-index:5;}",
      ".xcv-pass-toast.show{opacity:1;transform:translate(-50%,0);}"
    ].join("\n");
    document.head.appendChild(st);
  }

  /* ══════════════════════════════════════════════════════
     🎫 패스포트
     ══════════════════════════════════════════════════════ */
  var P = {
    app: null, catalog: null, state: null, cities: {}, nations: {}, order: [],
    listeners: [], onPickCity: null, saveTimer: null, syncTimer: null, remoteOK: null,
    modal: null, modalBody: null, modalHero: null, _inited: false
  };

  P._key = function () { return "xcv_passport_" + P.app; };
  P._norm = function (s) {
    var out = { v: 1, answers: {}, missions: 0, updated: 0 };
    if (s && typeof s === "object") {
      if (s.answers && typeof s.answers === "object") {
        Object.keys(s.answers).forEach(function (c) {
          var row = s.answers[c];
          if (!row || typeof row !== "object") return;
          var clean = {};
          Object.keys(row).forEach(function (k) {
            var n = Number(row[k]);
            if (isFinite(n) && n > 0) clean[k] = Math.floor(n);
          });
          if (Object.keys(clean).length) out.answers[c] = clean;
        });
      }
      out.missions = Math.max(0, Math.floor(Number(s.missions) || 0));
      out.updated = Number(s.updated) || 0;
    }
    return out;
  };
  P._merge = function (a, b) {
    var out = P._norm(a);
    var src = P._norm(b);
    Object.keys(src.answers).forEach(function (c) {
      if (!out.answers[c]) out.answers[c] = {};
      Object.keys(src.answers[c]).forEach(function (k) {
        var v = Math.max(out.answers[c][k] || 0, src.answers[c][k]);
        out.answers[c][k] = v;
      });
    });
    out.missions = Math.max(out.missions, src.missions);
    out.updated = Math.max(out.updated, src.updated);
    return out;
  };
  P.init = function (opts) {
    opts = opts || {};
    P.app = opts.app || "subway";
    P.catalog = opts.catalog || { nations: [] };
    P.onPickCity = opts.onPickCity || null;
    P.cities = {}; P.nations = {}; P.order = [];
    (P.catalog.nations || []).forEach(function (n) {
      var nn = { id: n.id, flag: n.flag, label: n.label, cities: [] };
      (n.cities || []).forEach(function (c) {
        c.nation = n.id;
        c.native = c.native || "";
        P.cities[c.key] = c;
        P.order.push(c.key);
        nn.cities.push(c);
      });
      P.nations[n.id] = nn;
    });
    P.state = P._norm(lsGet(P._key(), null));
    injectStyles();
    P._buildModal();
    P._loadRemote();
    P._inited = true;
    return P;
  };
  P._cityAns = function (cityKey) { return P.state.answers[cityKey] || {}; };
  P.lineStats = function (cityKey, line) {
    var ans = P._cityAns(cityKey);
    var items = (line && line.items) || [];
    var a = 0;
    for (var i = 0; i < items.length; i += 1) if ((ans[items[i]] || 0) > 0) a += 1;
    var t = items.length;
    var pct = t ? Math.round((a / t) * 100) : 0;
    return { total: t, answered: a, pct: pct, lit: t > 0 && a > 0 && pct >= 30, done: t > 0 && a >= t };
  };
  P.cityStats = function (cityKey) {
    var c = P.cities[cityKey];
    if (!c) return null;
    var ans = P._cityAns(cityKey);
    var items = c.items || [];
    var a = 0;
    for (var i = 0; i < items.length; i += 1) if ((ans[items[i]] || 0) > 0) a += 1;
    var t = items.length;
    var pct = t ? Math.round((a / t) * 100) : 0;
    var stamp = pct >= 100 ? 3 : pct >= 50 ? 2 : pct >= 10 ? 1 : 0;
    var linesTotal = (c.lines || []).length, linesLit = 0, linesDone = 0;
    (c.lines || []).forEach(function (ln) {
      var s = P.lineStats(cityKey, ln);
      if (s.lit) linesLit += 1;
      if (s.done) linesDone += 1;
    });
    return {
      key: cityKey, total: t, answered: a, pct: pct, stamp: stamp, conquered: stamp > 0,
      linesTotal: linesTotal, linesLit: linesLit, linesDone: linesDone
    };
  };
  P.nationStats = function (nationId) {
    var n = P.nations[nationId];
    if (!n) return null;
    var total = 0, answered = 0, conquered = 0, gold = 0, cities = n.cities.length;
    n.cities.forEach(function (c) {
      var s = P.cityStats(c.key);
      if (!s) return;
      total += s.total; answered += s.answered;
      if (s.stamp >= 1) conquered += 1;
      if (s.stamp >= 3) gold += 1;
    });
    var pct = total ? Math.round((answered / total) * 100) : 0;
    return { id: nationId, flag: n.flag, label: n.label, cities: cities, conquered: conquered, gold: gold, total: total, answered: answered, pct: pct };
  };
  P.overall = function () {
    var total = 0, answered = 0, conquered = 0, gold = 0, cities = P.order.length;
    P.order.forEach(function (k) {
      var s = P.cityStats(k);
      if (!s) return;
      total += s.total; answered += s.answered;
      if (s.stamp >= 1) conquered += 1;
      if (s.stamp >= 3) gold += 1;
    });
    var pct = total ? Math.round((answered / total) * 100) : 0;
    return { total: total, answered: answered, pct: pct, conquered: conquered, gold: gold, cities: cities, missions: P.state.missions };
  };
  P.rankFor = function (pct) {
    if (pct >= 100) return { icon: "👑", title: "그랜드 노선 마스터", grade: "S+" };
    if (pct >= 80) return { icon: "🏆", title: "세계 노선 마스터", grade: "S" };
    if (pct >= 55) return { icon: "🌏", title: "대륙 횡단 여행자", grade: "A" };
    if (pct >= 30) return { icon: "🚄", title: "노선 수집가", grade: "B" };
    if (pct >= 10) return { icon: "🧳", title: "도시 탐험가", grade: "C" };
    return { icon: "🎫", title: "첫 발권 승객", grade: "D" };
  };
  P.emit = function () {
    P.listeners.forEach(function (fn) { try { fn(P.state); } catch (_) {} });
  };
  P.onChange = function (fn) { if (typeof fn === "function") P.listeners.push(fn); };
  P.save = function () {
    P.state.updated = Date.now();
    lsSet(P._key(), P.state);
    P.emit();
    if (P.remoteOK !== false) {
      if (P.syncTimer) clearTimeout(P.syncTimer);
      P.syncTimer = setTimeout(function () { P._pushRemote(); }, 700);
    }
  };
  /** 정답 기록: keys = 이번에 맞힌 항목 키 배열 (station name / "s:정류장" / "r:질문") */
  P.record = function (cityKey, keys) {
    if (!P._inited) return null;
    if (!cityKey) return null;
    var c = P.cities[cityKey];
    if (!c) return null;
    if (!Array.isArray(keys)) keys = [keys];
    var row = P.state.answers[cityKey] || (P.state.answers[cityKey] = {});
    var changed = false;
    keys.forEach(function (k) {
      if (!k) return;
      row[k] = (row[k] || 0) + 1;
      changed = true;
    });
    if (changed) P.save();
    return P.cityStats(cityKey);
  };
  P.recordMission = function () {
    if (!P._inited) return;
    P.state.missions = (P.state.missions || 0) + 1;
    P.save();
  };
  /* 서버 동기화 (피클 미니앱 백엔드가 있을 때만; GitHub Pages에서는 조용히 건너뜀) */
  P._loadRemote = function () {
    if (typeof fetch !== "function") return;
    /* 웹(GitHub Pages)에는 백엔드가 없다 — 미니앱 플랫폼이 api/load 결과를 initialData로 주입한 경우에만 서버 동기화 시도 */
    if (typeof window.initialData === "undefined") { P.remoteOK = false; return; }
    try {
      fetch("api/passport", { method: "GET", headers: { "Accept": "application/json" } }).then(function (r) {
        if (!r.ok) throw new Error("no_api");
        return r.json();
      }).then(function (data) {
        P.remoteOK = true;
        var remote = data && data.data;
        if (remote && remote.answers) {
          P.state = P._merge(P.state, remote);
          lsSet(P._key(), P.state);
          P.emit();
          if (P.modal && !P.modal.hidden) P._renderModal();
        }
        if (data && data.data == null) P._pushRemote();
      }).catch(function () { P.remoteOK = false; });
    } catch (_) { P.remoteOK = false; }
  };
  P._pushRemote = function () {
    if (P.remoteOK === false || typeof fetch !== "function") return;
    try {
      fetch("api/passport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: P.state })
      }).then(function (r) { if (r.ok) return r.json(); throw new Error("no_api"); })
        .then(function (res) {
          if (res && res.data && res.data.answers) {
            var merged = P._merge(P.state, res.data);
            if (JSON.stringify(merged.answers) !== JSON.stringify(P.state.answers) || merged.missions !== P.state.missions) {
              P.state = merged;
              lsSet(P._key(), P.state);
              P.emit();
              if (P.modal && !P.modal.hidden) P._renderModal();
            }
          }
        }).catch(function () {});
    } catch (_) {}
  };

  /* ── 패스포트 모달 ─────────────────────────────────────── */
  P._buildModal = function () {
    if (P.modal) return;
    var ov = document.createElement("div");
    ov.className = "xcv-pass-overlay";
    ov.id = "xcvPassportOverlay";
    ov.hidden = true;
    ov.innerHTML =
      '<div class="xcv-pass-sheet" role="dialog" aria-modal="true" aria-label="세계 노선 패스포트">' +
        '<div class="xcv-pass-head">' +
          '<div><b>🎫 세계 노선 패스포트</b><i id="xcvPassSub">WORLD TRANSIT PASSPORT</i></div>' +
          '<button class="xcv-pass-close" type="button" aria-label="닫기">✕</button>' +
        '</div>' +
        '<div class="xcv-pass-hero" id="xcvPassHero"></div>' +
        '<div class="xcv-pass-body" id="xcvPassBody"></div>' +
        '<div class="xcv-pass-foot">정복 기준 · 도시 <b>10%</b> 이상 🥉 브론즈 · <b>50%</b> 이상 🥈 실버 · <b>100%</b> 🥇 황금 스탬프 · 노선 <b>30%</b> 이상 네온 점등 · 진행 상황은 이 기기와 피클 미니앱 서버에 자동 저장돼요.</div>' +
        '<div class="xcv-pass-toast" id="xcvPassToast"></div>' +
      '</div>';
    document.body.appendChild(ov);
    P.modal = ov;
    P.modalHero = ov.querySelector("#xcvPassHero");
    P.modalBody = ov.querySelector("#xcvPassBody");
    ov.addEventListener("click", function (e) { if (e.target === ov) P.close(); });
    ov.querySelector(".xcv-pass-close").addEventListener("click", function () { P.close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && ov.hidden === false) P.close(); });
  };
  P._medal = function (stamp) { return stamp >= 3 ? "🥇" : stamp >= 2 ? "🥈" : stamp >= 1 ? "🥉" : "·"; };
  P._renderModal = function () {
    if (!P.modal) P._buildModal();
    var appLabel = P.app === "bus" ? "BUS · STOP PASSPORT" : "SUBWAY · LINE PASSPORT";
    var sub = P.modal.querySelector("#xcvPassSub");
    if (sub) sub.textContent = appLabel;
    var all = P.overall();
    var rk = P.rankFor(all.pct);
    P.modalHero.innerHTML =
      '<div class="xcv-pass-ring" style="--p:' + all.pct + '"><b>' + all.pct + '%</b></div>' +
      '<div class="xcv-pass-hero-main">' +
        '<div class="xcv-pass-title"><span>' + rk.icon + " " + esc(rk.title) + '</span><span class="xcv-pass-grade">' + rk.grade + '</span></div>' +
        '<div class="xcv-pass-sub">' + all.cities + '개 도시 중 <b>' + all.conquered + '곳</b> 정복 · 문제 <b>' + all.answered + ' / ' + all.total + '</b> · 황금 스탬프 <b>' + all.gold + '개</b> · 돌발 미션 <b>' + all.missions + '회</b></div>' +
        '<div class="bar"><i style="width:' + all.pct + '%"></i></div>' +
      '</div>';
    var html = "";
    (P.catalog.nations || []).forEach(function (n) {
      var ns = P.nationStats(n.id);
      if (!ns) return;
      html += '<section class="xcv-pass-nation" data-nation="' + esc(n.id) + '">' +
        '<div class="xcv-pass-nhead"><span class="nflag">' + n.flag + '</span><span class="nlab">' + esc(n.label) + '</span>' +
        '<span class="nsub"><b>' + ns.pct + '%</b> · ' + ns.conquered + '/' + ns.cities + ' 도시 정복<br>' + ns.answered + ' / ' + ns.total + ' 문제</span></div>' +
        '<div class="xcv-pass-grid">';
      (n.cities || []).forEach(function (c) {
        var s = P.cityStats(c.key);
        if (!s) return;
        html += '<button type="button" class="xcv-stamp t' + s.stamp + '" data-city="' + esc(c.key) + '" title="' + esc(c.label) + ' · ' + s.pct + '%">' +
          '<span class="st-medal">' + P._medal(s.stamp) + '</span>' +
          '<span class="st-name">' + esc(c.label) + '</span>' +
          '<span class="st-pct">' + s.pct + '% · 노선 ' + s.linesLit + '/' + s.linesTotal + '</span>' +
          '<span class="st-bar"><i style="width:' + s.pct + '%"></i></span>' +
        '</button>';
      });
      html += '</div></section>';
    });
    P.modalBody.innerHTML = html;
    P.modalBody.querySelectorAll(".xcv-stamp").forEach(function (b) {
      b.addEventListener("click", function () {
        var ck = b.getAttribute("data-city");
        if (P.onPickCity) {
          try { P.close(); P.onPickCity(ck); return; } catch (_) {}
        }
      });
    });
  };
  P.open = function () {
    if (!P._inited) return;
    P._buildModal();
    P._renderModal();
    P.modal.hidden = false;
    document.body.classList.add("xcv-pass-open");
    try { beep("ok"); } catch (_) {}
  };
  P.close = function () {
    if (P.modal) P.modal.hidden = true;
    document.body.classList.remove("xcv-pass-open");
  };
  P.isOpen = function () { return !!(P.modal && P.modal.hidden === false); };

  /* ══════════════════════════════════════════════════════
     🚨 돌발 미션 엔진
     ══════════════════════════════════════════════════════ */
  function createMission(opts) {
    opts = opts || {};
    var M = {
      active: false, mult: 2, total: 12, endsAt: 0, tick: null, hideTimer: null,
      banner: null, elTag: null, elMult: null, elTime: null, elText: null, elBar: null, elBarFill: null,
      onResult: opts.onResult || null, speak: opts.speak || null, label: opts.label || "긴급"
    };
    function ensureBanner() {
      if (M.banner) return;
      injectStyles();
      var b = document.createElement("div");
      b.className = "xcv-mission-banner";
      b.id = "xcvMissionBanner";
      b.setAttribute("role", "alert");
      b.setAttribute("aria-live", "assertive");
      b.innerHTML =
        '<div class="xm-top"><span class="xm-tag" id="xmTag">🚨 EMERGENCY</span>' +
          '<span class="xm-mult" id="xmMult">×2 보너스</span><span class="xm-time" id="xmTime">12.0</span></div>' +
        '<div class="xm-text"><span id="xmText"></span></div>' +
        '<div class="xm-bar"><i id="xmBarFill"></i></div>';
      document.body.appendChild(b);
      M.banner = b;
      M.elTag = b.querySelector("#xmTag");
      M.elMult = b.querySelector("#xmMult");
      M.elTime = b.querySelector("#xmTime");
      M.elText = b.querySelector("#xmText");
      M.elBarFill = b.querySelector("#xmBarFill");
    }
    function stopTick() { if (M.tick) { clearInterval(M.tick); M.tick = null; } }
    function hideBanner(delay) {
      if (M.hideTimer) clearTimeout(M.hideTimer);
      M.hideTimer = setTimeout(function () {
        if (M.banner && !M.active) M.banner.classList.remove("show");
      }, delay == null ? 1500 : delay);
    }
    function paint() {
      var left = Math.max(0, (M.endsAt - Date.now()) / 1000);
      if (M.elTime) M.elTime.textContent = left.toFixed(1);
      if (M.elBarFill) M.elBarFill.style.width = Math.max(0, Math.min(100, (left / M.total) * 100)) + "%";
      return left;
    }
    M.start = function (cfg) {
      cfg = cfg || {};
      if (M.active) return false;
      ensureBanner();
      if (M.hideTimer) { clearTimeout(M.hideTimer); M.hideTimer = null; }
      M.total = Math.max(10, Math.min(15, Number(cfg.secs) || 12));
      M.mult = [2, 3].indexOf(Number(cfg.mult)) >= 0 ? Number(cfg.mult) : 2;
      M.endsAt = Date.now() + M.total * 1000;
      M.active = true;
      if (M.elTag) M.elTag.textContent = "🚨 " + (cfg.tag || "EMERGENCY");
      if (M.elMult) M.elMult.textContent = "×" + M.mult + " 보너스";
      if (M.elText) M.elText.textContent = cfg.message || "긴급 상황! 지금 정답을 맞히면 보너스!";
      if (M.banner) {
        M.banner.classList.remove("ok", "fail");
        M.banner.classList.add("show");
      }
      paint();
      stopTick();
      M.tick = setInterval(function () {
        if (!M.active) return;
        var left = paint();
        if (left <= 0) M.finish("timeout");
      }, 100);
      beep("alert");
      vibrate([90, 50, 90]);
      if (typeof M.speak === "function") { try { M.speak(cfg.message || "돌발 미션 발생! 보너스 기회를 잡으세요!", "urgent"); } catch (_) {} }
      return true;
    };
    M.finish = function (result, opts2) {
      if (!M.active) return 0;
      opts2 = opts2 || {};
      M.active = false;
      stopTick();
      var mult = M.mult;
      ensureBanner();
      if (M.banner) {
        M.banner.classList.remove("ok", "fail");
        M.banner.classList.add(result === "success" ? "ok" : "fail");
      }
      if (result === "success") {
        if (M.elTag) M.elTag.textContent = "✅ 미션 성공";
        if (M.elText) M.elText.textContent = "돌발 미션 성공! ×" + mult + " 보너스 점수 획득!";
        if (M.elTime) M.elTime.textContent = "×" + mult;
        if (M.elBarFill) M.elBarFill.style.width = "100%";
        beep("success");
        vibrate([30, 30, 30]);
      } else if (result === "timeout") {
        if (M.elTag) M.elTag.textContent = "⏰ 시간 초과";
        if (M.elText) M.elText.textContent = "돌발 미션 시간 초과 — 보너스가 사라졌어요!";
        if (M.elTime) M.elTime.textContent = "0.0";
        if (M.elBarFill) M.elBarFill.style.width = "0%";
        beep("fail");
      } else {
        if (M.elTag) M.elTag.textContent = "❌ 미션 실패";
        if (M.elText) M.elText.textContent = "돌발 미션 실패 — 다음에 다시 도전!";
        if (M.elTime) M.elTime.textContent = "0.0";
        if (M.elBarFill) M.elBarFill.style.width = "0%";
        beep("fail");
      }
      hideBanner(result === "success" ? 1300 : 1500);
      if (typeof M.onResult === "function") { try { M.onResult({ result: result, mult: mult, manual: !!opts2.manual }); } catch (_) {} }
      return result === "success" ? mult : 0;
    };
    /** 문제에 답했을 때 호출: 활성 미션이면 종료하고, 성공 시 배율을 돌려준다 */
    M.answer = function (correct) {
      if (!M.active) return 0;
      return M.finish(correct ? "success" : "fail", { manual: true });
    };
    M.cancel = function () {
      if (!M.active) return;
      M.active = false;
      stopTick();
      if (M.banner) M.banner.classList.remove("show", "ok", "fail");
    };
    M.isActive = function () { return M.active; };
    M.mult = function () { return M.mult; };
    M.remaining = function () { return Math.max(0, (M.endsAt - Date.now()) / 1000); };
    return M;
  }

  /* ── 내보내기 ─────────────────────────────────────────── */
  XM.passport = P;
  XM.createMission = createMission;
  XM.beep = beep;
  XM.vibrate = vibrate;
  XM.injectStyles = injectStyles;
  XM.esc = esc;
  window.XCV_MODES = XM;
})();
