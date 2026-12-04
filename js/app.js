/*
 * app.js —— 入口：加载数据、路由、各页面渲染与交互
 * 依赖（按顺序用普通 <script> 加载）：match.js → store.js → app.js
 * 不使用 ES module / 框架，双击 index.html（file://）即可运行。
 */
(function () {
  'use strict';

  var M = window.PTEMatch;
  var S = window.PTEStore;

  /* ======================== 全局数据 ======================== */
  var APP = {
    items: [],        // 全部表达（已预处理）
    byId: {},
    categories: [],   // 按数据中首次出现的顺序，不写死
    prompts: [],
    source: ''        // 'json' 或 'js'（file:// 后备）
  };
  /* 各页面的临时界面状态（不持久化） */
  var ui = {
    study: { cat: '', q: '', star: false, status: 'all' },
    flash: null,      // 闪卡会话
    quiz: null,       // 测验会话
    quizSetup: { type: 'mixed', scope: 'all', cat: '', count: 10 },
    flashSetup: { cat: '', star: false, count: 20 },
    write: { tips: false, check: false }
  };
  var view = document.getElementById('view');
  var currentRoute = '';

  /* ======================== 小工具 ======================== */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function fmtDate(s) { if (!s) return ''; var p = s.split('-'); return +p[1] + '月' + +p[2] + '日'; }
  function relDay(s) {
    if (!s) return '';
    var n = S.daysBetween(S.today(), s);
    if (n <= 0) return '今天';
    if (n === 1) return '明天';
    return n + ' 天后';
  }

  /* ======================== 数据加载 ========================
   * 1) 网页通过 http(s) 打开（GitHub Pages / Netlify / 本地服务器）：fetch('data/xxx.json')，
   *    你直接改 JSON 就生效。
   * 2) 双击打开（file://）：Chrome 禁止 fetch 本地文件，所以直接改为动态加载 data/xxx.js
   *    （其中 window.XXX_DATA = [...]，由 tools/json2js.py 从 JSON 生成）。
   *    file:// 下不尝试 fetch，以免控制台报错。
   */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('无法加载 ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadData(jsonUrl, jsUrl, globalName) {
    var viaJS = function () {
      return loadScript(jsUrl).then(function () {
        if (!Array.isArray(window[globalName])) throw new Error(jsUrl + ' 中没有 ' + globalName);
        return { data: window[globalName], source: 'js' };
      });
    };
    if (location.protocol === 'file:' || !window.fetch) return viaJS();
    return fetch(jsonUrl, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { if (!Array.isArray(d)) throw new Error('JSON 顶层不是数组'); return { data: d, source: 'json' }; })
      .catch(function (e) { console.warn('读取 ' + jsonUrl + ' 失败，改用 ' + jsUrl, e); return viaJS(); });
  }

  /* 简单字符串哈希：数据里缺 id 时临时生成稳定 id */
  function hashId(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return 'auto-' + h.toString(16);
  }

  /* 预处理条目：补默认值、拆出简短中文义 / 场景 / SWT 提示、预生成挖空 */
  function prepItems(raw) {
    var out = [], seen = {};
    raw.forEach(function (r, i) {
      if (!r || !r.expression) return;
      var it = {
        id: String(r.id || hashId(String(r.expression))),
        category: String(r.category || '未分类').trim(),
        expression: String(r.expression).trim(),
        meaning_cn: String(r.meaning_cn || ''),
        example1: String(r.example1 || ''),
        example2: String(r.example2 || ''),
        alternatives: Array.isArray(r.alternatives) ? r.alternatives.map(String)
          : String(r.alternatives || '').split(/;\s*|；/).filter(Boolean),
        pitfall: String(r.pitfall || ''),
        level: String(r.level || '').indexOf('★') >= 0 ? '★' : '☆',
        _order: i
      };
      if (seen[it.id]) it.id = it.id + '-' + i;
      seen[it.id] = 1;
      var m = it.meaning_cn;
      it.short = (m.split(/。|场景[：:]/)[0] || m).trim();
      var sc = m.match(/场景[：:]\s*([^。]*)/);
      it.scene = sc ? sc[1].trim() : '';
      var swt = m.match(/SWT[：:]\s*([^。]*)/);
      it.swt = swt ? swt[1].trim() : '';
      it.swtOK = !!it.swt && !/不宜|不用|避免/.test(it.swt.slice(0, 4));
      it.clozes = [it.example1, it.example2].map(function (ex) { return ex ? M.makeCloze(it, ex) : null; }).filter(Boolean);
      out.push(it);
    });
    return out;
  }

  /* ======================== 朗读（Web Speech API，可选） ======================== */
  var Speech = {
    ok: 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function',
    voices: [],
    init: function () {
      if (!this.ok) return;
      var self = this;
      var load = function () {
        try { self.voices = speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); }); } catch (e) { self.voices = []; }
      };
      load();
      try { speechSynthesis.addEventListener('voiceschanged', function () { load(); if (currentRoute === 'settings') renderSettings(); }); } catch (e) { /* 旧浏览器 */ }
    },
    /* 选声音：用户设置 → en-GB → en-US → 任意英语 */
    pick: function () {
      var uri = S.state.settings.voiceURI, v = this.voices;
      return v.filter(function (x) { return x.voiceURI === uri; })[0] ||
        v.filter(function (x) { return /en[-_]GB/i.test(x.lang); })[0] ||
        v.filter(function (x) { return /en[-_]US/i.test(x.lang); })[0] || v[0] || null;
    },
    speak: function (text) {
      if (!this.ok) { toast('此浏览器不支持朗读'); return; }
      try {
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(text);
        var v = this.pick();
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
        u.rate = S.state.settings.rate || 0.95;
        speechSynthesis.speak(u);
      } catch (e) { toast('朗读失败'); }
    }
  };
  function speakBtn(text) {
    if (!Speech.ok || !text) return '';
    return '<button type="button" class="speak" data-act="speak" data-text="' + esc(text) + '" aria-label="朗读例句" title="朗读">🔊</button>';
  }

  /* 把例句中本条表达的部分用 <mark> 标出 */
  function markSentence(item, sentence) {
    var hit = M.findExpression(item, sentence);
    if (!hit) return esc(sentence);
    var html = '', pos = 0;
    hit.spans.forEach(function (sp) {
      html += esc(sentence.slice(pos, sp.s)) + '<mark>' + esc(sentence.slice(sp.s, sp.e)) + '</mark>';
      pos = sp.e;
    });
    return html + esc(sentence.slice(pos));
  }
  function levelBadge(it) {
    return it.level === '★' ? '<span class="badge badge-star" title="必背">★ 必背</span>' : '<span class="badge badge-adv" title="进阶">☆ 进阶</span>';
  }
  function statusBadge(id) {
    var st = S.status(id), p = S.peek(id);
    if (st === 'mastered') return '<span class="badge badge-mastered">已掌握</span>';
    if (p && p.flagged) return '<span class="badge badge-flag">待复习</span>';
    if (st === 'learning') return '<span class="badge badge-learning">学习中</span>';
    return '';
  }

  /* ======================== 主题 ======================== */
  function effectiveDark() {
    var t = S.state.settings.theme;
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  }
  function applyTheme() {
    var t = S.state.settings.theme;
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    var dark = effectiveDark();
    var btn = document.getElementById('themeToggle');
    btn.innerHTML = '<span aria-hidden="true">' + (dark ? '☀️' : '🌙') + '</span>';
    btn.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0f1220' : '#f6f7fb');
  }

  /* ======================== 路由（hash，兼容 file:// 和 Pages） ======================== */
  var routes = {
    today: renderToday, study: renderStudy, flash: renderFlash, quiz: renderQuiz, write: renderWrite,
    mistakes: renderMistakes, progress: renderProgress, settings: renderSettings, more: renderMore
  };
  function parseHash() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/').map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    return { name: routes[parts[0]] ? parts[0] : 'today', args: parts.slice(1) };
  }
  function router() {
    var r = parseHash();
    var changed = r.name !== currentRoute;
    currentRoute = r.name;
    routes[r.name](r.args);
    updateNav();
    if (changed) { window.scrollTo(0, 0); view.focus({ preventScroll: true }); }
  }
  function go(hash) { if (location.hash === hash) router(); else location.hash = hash; }
  function updateNav() {
    var active = currentRoute;
    var mobile = !window.matchMedia('(min-width: 900px)').matches;
    if (mobile && (active === 'mistakes' || active === 'progress' || active === 'settings')) active = 'more';
    document.querySelectorAll('.tabbar a').forEach(function (a) {
      if (a.getAttribute('data-route') === active || (!mobile && a.getAttribute('data-route') === currentRoute)) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    var due = S.dueIds(APP.items).length;
    var b = document.getElementById('dueBadge');
    b.hidden = !due; b.textContent = due > 99 ? '99+' : due;
    var mc = Object.keys(S.state.mistakes).length;
    var mb = document.getElementById('mistakeBadge');
    mb.hidden = !mc; mb.textContent = mc;
    var st = S.streak();
    var sc = document.getElementById('streakChip');
    sc.hidden = !st; sc.textContent = '🔥 ' + st + ' 天';
  }

  /* ======================== 1. 今日任务 ======================== */
  function renderToday() {
    var d = S.ensureDaily(APP.items);
    var done = {};
    d.done.forEach(function (id) { done[id] = 1; });
    var newDone = d.newIds.filter(function (id) { return done[id]; }).length;
    var revDone = d.reviewIds.filter(function (id) { return done[id]; }).length;
    var total = d.newIds.length + d.reviewIds.length, doneN = newDone + revDone;
    var queue = S.dailyQueue();
    var mistakeIds = Object.keys(S.state.mistakes).filter(function (id) { return APP.byId[id]; });
    var revMist = d.reviewIds.filter(function (id) { return S.state.mistakes[id] && !done[id]; }).length;
    var week = ['日', '一', '二', '三', '四', '五', '六'][new Date().getDay()];
    var mastered = APP.items.filter(function (x) { return S.status(x.id) === 'mastered'; }).length;
    var html = '' +
      '<section class="card hero" aria-labelledby="todayTitle">' +
        '<div class="hero-top"><div><p class="muted">' + fmtDate(S.today()) + ' · 星期' + week + '</p>' +
        '<h1 id="todayTitle">今日任务</h1></div>' +
        '<div class="streak-box" aria-label="连续学习 ' + S.streak() + ' 天"><b>🔥 ' + S.streak() + '</b><small>连续天数</small></div></div>' +
        '<div class="progress" role="progressbar" aria-label="今日完成度" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + doneN + '"><span style="width:' + pct(doneN, total) + '%"></span></div>' +
        '<div class="hero-stats"><span>新学 <b>' + newDone + '</b>/' + d.newIds.length + '</span>' +
        '<span>复习 <b>' + revDone + '</b>/' + d.reviewIds.length + (revMist ? '（含错题 ' + revMist + '）' : '') + '</span>' +
        '<span>完成 <b>' + pct(doneN, total) + '%</b></span></div>' +
        (queue.length
          ? '<button class="btn btn-primary btn-lg btn-block" data-act="flash-start" data-src="daily">▶ 开始今日任务（剩 ' + queue.length + ' 张）</button>'
          : '<p><b>🎉 今日任务已完成！</b></p><button class="btn btn-ghost btn-block" data-act="more-new">再学 5 条新的</button>') +
      '</section>' +
      (mistakeIds.length ? '<div class="card"><div class="section-title" style="margin-top:0"><h2>📕 错题本 · ' + mistakeIds.length + ' 条</h2></div>' +
        '<p class="muted small">答错 / 忘记的表达会自动收集，连续答对 ' + S.MISTAKE_CLEAR_STREAK + ' 次后移出。</p>' +
        '<div class="btn-row"><button class="btn btn-primary" data-act="flash-start" data-src="mistakes">优先复习错题</button>' +
        '<button class="btn" data-act="quiz-mistakes">错题测验</button></div></div>' : '') +
      '<div class="section-title"><h2>练习入口</h2><span class="muted small">题库 ' + APP.items.length + ' 条 · ' + APP.categories.length + ' 类 · 已掌握 ' + mastered + '</span></div>' +
      '<div class="grid-2">' +
        tile('#/study', '📚', '学习模式', '按分类浏览、标记') +
        tile('#/quiz', '✅', '测验', '中译英 / 填空 / 选择') +
        tile('#/write', '✍️', '写作练习', 'Essay & SWT') +
        tile('translate/index.html', '🎧', '听写练习', '中译英逐词听写') +
        tile('#/mistakes', '📕', '错题本', '优先复习答错的') +
        tile('#/progress', '📈', '学习进度', '分类完成度') +
      '</div>';
    view.innerHTML = html;
  }
  function tile(href, icon, title, sub) {
    return '<a class="tile" href="' + href + '"><span class="ti" aria-hidden="true">' + icon + '</span><b>' + title + '</b><span class="muted">' + sub + '</span></a>';
  }

  /* ======================== 2. 学习模式 ======================== */
  function renderStudy() {
    var st = ui.study;
    var counts = {};
    APP.items.forEach(function (x) { counts[x.category] = (counts[x.category] || 0) + 1; });
    var chips = '<button type="button" data-act="study-cat" data-cat="" aria-pressed="' + (!st.cat) + '">全部<span class="count">' + APP.items.length + '</span></button>' +
      APP.categories.map(function (c) {
        return '<button type="button" data-act="study-cat" data-cat="' + esc(c) + '" aria-pressed="' + (st.cat === c) + '">' + esc(c) + '<span class="count">' + counts[c] + '</span></button>';
      }).join('');
    view.innerHTML =
      '<h1>学习模式</h1>' +
      '<div class="filters">' +
        '<div class="filter-row"><label class="visually-hidden" for="studySearch">搜索表达</label>' +
        '<input id="studySearch" class="input" type="search" placeholder="搜索英文 / 中文 / 例句…" value="' + esc(st.q) + '" autocomplete="off">' +
        '<label class="visually-hidden" for="studyStatus">按状态筛选</label>' +
        '<select id="studyStatus" class="input">' +
          [['all', '全部状态'], ['new', '未学'], ['learning', '学习中'], ['flagged', '待复习'], ['mastered', '已掌握']].map(function (o) {
            return '<option value="' + o[0] + '"' + (st.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select></div>' +
        '<div class="chips" role="group" aria-label="按分类筛选">' + chips +
        '<button type="button" data-act="study-star" aria-pressed="' + st.star + '">★ 只看必背</button></div>' +
      '</div>' +
      '<p class="muted small" id="studyCount"></p>' +
      '<div id="studyList"></div>';
    renderStudyList();
  }
  function studyFiltered() {
    var st = ui.study, q = st.q.trim().toLowerCase();
    return APP.items.filter(function (x) {
      if (st.cat && x.category !== st.cat) return false;
      if (st.star && x.level !== '★') return false;
      if (st.status !== 'all') {
        var s = S.status(x.id), p = S.peek(x.id);
        if (st.status === 'flagged') { if (!(p && p.flagged)) return false; }
        else if (s !== st.status) return false;
      }
      if (q) {
        var hay = (x.expression + ' ' + x.meaning_cn + ' ' + x.example1 + ' ' + x.example2 + ' ' + x.alternatives.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function renderStudyList() {
    var list = studyFiltered();
    $('#studyCount').textContent = '共 ' + list.length + ' 条';
    $('#studyList').innerHTML = list.length ? list.map(cardHTML).join('') :
      '<div class="empty"><span class="big">🔍</span>没有符合条件的表达</div>';
  }
  function cardHTML(x) {
    var p = S.peek(x.id) || {};
    var st = S.status(x.id);
    var sched = st === 'mastered' ? '已掌握' : (p.box ? 'Leitner ' + p.box + ' 号盒 · 下次 ' + relDay(p.due) : '未学');
    return '<article class="xcard" id="card-' + esc(x.id) + '" data-id="' + esc(x.id) + '">' +
      '<header><h3 class="expr">' + esc(x.expression) + '</h3><div class="badges">' + levelBadge(x) + statusBadge(x.id) + '</div></header>' +
      '<p class="meaning">' + esc(x.short) + '</p>' +
      (x.scene ? '<p class="scene">场景：' + esc(x.scene) + '</p>' : '') +
      (x.swt ? '<p class="swt-line"><span class="tag">SWT</span>' + esc(x.swt) + '</p>' : '') +
      '<ol class="examples">' + [x.example1, x.example2].filter(Boolean).map(function (ex) {
        return '<li><span class="ex">' + markSentence(x, ex) + '</span>' + speakBtn(ex) + '</li>';
      }).join('') + '</ol>' +
      (x.alternatives.length ? '<div class="alts"><span class="label">替换表达</span>' + x.alternatives.map(function (a) { return '<span class="chip">' + esc(a) + '</span>'; }).join('') + '</div>' : '') +
      (x.pitfall ? '<div class="pitfall"><b>⚠ 易错：</b>' + esc(x.pitfall) + '</div>' : '') +
      '<footer>' +
        '<button type="button" class="btn btn-sm toggle-btn t-master" data-act="toggle-mastered" data-id="' + esc(x.id) + '" aria-pressed="' + (st === 'mastered') + '">✓ 已掌握</button>' +
        '<button type="button" class="btn btn-sm toggle-btn t-flag" data-act="toggle-flag" data-id="' + esc(x.id) + '" aria-pressed="' + !!p.flagged + '">⟳ 待复习</button>' +
        '<span class="sched">' + esc(sched) + '</span>' +
      '</footer></article>';
  }
  function refreshCard(id) {
    var el = document.getElementById('card-' + id);
    if (el) el.outerHTML = cardHTML(APP.byId[id]);
    updateNav();
  }

  /* ======================== 3. 闪卡复习 ======================== */
  /* 根据来源生成卡片队列 */
  function flashIds(src) {
    if (src === 'daily') { S.ensureDaily(APP.items); return S.dailyQueue(); }   // 先复习（错题优先）后新学
    if (src === 'due') return S.sortReviews(S.dueIds(APP.items));
    if (src === 'mistakes') return S.sortReviews(Object.keys(S.state.mistakes).filter(function (id) { return APP.byId[id]; }));
    // 自选：分类 + ★ 筛选，未掌握的条目随机抽取，到期的优先
    var fs = ui.flashSetup;
    var pool = APP.items.filter(function (x) {
      return (!fs.cat || x.category === fs.cat) && (!fs.star || x.level === '★') && S.status(x.id) !== 'mastered';
    });
    var due = shuffle(pool.filter(function (x) { return S.isDue(x.id); }));
    var rest = shuffle(pool.filter(function (x) { return !S.isDue(x.id); }));
    return due.concat(rest).slice(0, fs.count).map(function (x) { return x.id; });
  }
  var SRC_LABEL = { daily: '今日任务', due: '到期复习', mistakes: '错题优先', custom: '自选练习' };
  function startFlash(src) {
    var ids = flashIds(src);
    if (!ids.length) { toast('没有需要复习的卡片'); return; }
    ui.flash = { src: src, ids: ids, idx: 0, flipped: false, requeued: {}, tally: { good: 0, hard: 0, again: 0 } };
    go('#/flash');
  }
  function renderFlash() {
    var f = ui.flash;
    if (!f) return renderFlashMenu();
    if (f.idx >= f.ids.length) return renderFlashDone();
    var x = APP.byId[f.ids[f.idx]];
    if (!x) { f.idx++; return renderFlash(); }
    var p = S.peek(x.id) || { box: 0 };
    var nextGood = p.box >= S.MAX_BOX ? '→ 已掌握' : relDay(S.addDays(S.today(), S.INTERVALS[p.box + 1]));
    var ex = x.example1 || x.example2;
    var top = '<div class="fc-top"><span class="chip">' + esc(x.category) + '</span>' + levelBadge(x) + '</div>';
    var face = !f.flipped
      ? top + '<p class="fc-meaning">' + esc(x.short) + '</p>' +
        (x.scene ? '<p class="muted small">' + esc(x.scene) + '</p>' : '') +
        '<p class="fc-hint">先在心里说出英文表达，再点击卡片翻面</p>'
      : top + '<p class="fc-expr">' + esc(x.expression) + '</p>' +
        '<p class="meaning">' + esc(x.short) + '</p>' +
        '<ol class="examples"><li><span class="ex">' + markSentence(x, ex) + '</span>' + speakBtn(ex) + '</li></ol>' +
        (x.alternatives.length ? '<div class="alts"><span class="label">替换</span>' + x.alternatives.map(function (a) { return '<span class="chip">' + esc(a) + '</span>'; }).join('') + '</div>' : '') +
        (x.pitfall ? '<div class="pitfall small"><b>⚠ </b>' + esc(x.pitfall) + '</div>' : '');
    view.innerHTML =
      '<h1 class="visually-hidden">闪卡复习</h1>' +
      '<div class="session-bar"><button class="btn btn-sm" data-act="flash-quit" aria-label="结束本轮">✕ 结束</button>' +
      '<div class="progress" aria-hidden="true"><span style="width:' + pct(f.idx, f.ids.length) + '%"></span></div>' +
      '<span class="muted small" aria-live="polite">' + (f.idx + 1) + ' / ' + f.ids.length + '</span></div>' +
      '<p class="muted small" style="margin-bottom:8px">' + SRC_LABEL[f.src] + ' · ' + (p.box ? 'Leitner ' + p.box + ' 号盒' : '新词') +
        (S.state.mistakes[x.id] ? ' · <span style="color:var(--bad)">错题</span>' : '') + '</p>' +
      '<div class="flashcard' + (f.flipped ? ' flipped' : '') + '" id="flashcard" ' +
        (f.flipped ? 'tabindex="-1"' : 'data-act="flash-flip" role="button" tabindex="0" aria-label="翻面查看英文表达"') + '>' + face + '</div>' +
      (f.flipped
        ? '<div class="rate-row" role="group" aria-label="记忆打分">' +
            '<button class="btn r-again" data-act="flash-rate" data-r="again">忘了<small>进错题本</small></button>' +
            '<button class="btn r-hard" data-act="flash-rate" data-r="hard">模糊<small>明天再看</small></button>' +
            '<button class="btn r-good" data-act="flash-rate" data-r="good">记得<small>' + nextGood + '</small></button></div>'
        : '<button class="btn btn-primary btn-lg btn-block" style="margin-top:14px" data-act="flash-flip">翻面</button>') +
      '<p class="kbd-hint">键盘：空格 翻面 · 1 忘了 · 2 模糊 · 3 记得</p>';
    var card = document.getElementById('flashcard');
    if (card) card.focus({ preventScroll: true });
  }
  function renderFlashMenu() {
    S.ensureDaily(APP.items);
    var nDaily = S.dailyQueue().length, nDue = S.dueIds(APP.items).length;
    var nMist = Object.keys(S.state.mistakes).filter(function (id) { return APP.byId[id]; }).length;
    var fs = ui.flashSetup;
    view.innerHTML = '<h1>闪卡复习</h1><p class="muted">先看中文回忆英文，翻面后按记忆程度打分。间隔：1 → 3 → 7 → 14 天（Leitner 盒子），14 天盒再记得即"已掌握"。</p>' +
      '<div class="menu-list">' +
        menuBtn('daily', '📅', '今日任务', '到期复习 + 今日新学', nDaily) +
        menuBtn('due', '⏰', '到期复习', '只复习今天到期的', nDue) +
        menuBtn('mistakes', '📕', '错题优先', '错题本里的条目', nMist) +
      '</div>' +
      '<div class="card" style="margin-top:14px"><h2>自选练习</h2>' +
        '<label class="field" for="fsCat">分类</label><select id="fsCat" class="input">' + catOptions(fs.cat) + '</select>' +
        '<div class="filter-row" style="margin-top:10px"><label class="field" for="fsCount" style="margin:0">数量</label>' +
        '<select id="fsCount" class="input">' + [10, 20, 30, 50].map(function (n) { return '<option' + (fs.count === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' +
        '<span class="radio-row"><label><input type="checkbox" id="fsStar"' + (fs.star ? ' checked' : '') + '> 只要 ★</label></span></div>' +
        '<button class="btn btn-primary btn-block" data-act="flash-start" data-src="custom">开始</button></div>';
  }
  function menuBtn(src, icon, title, sub, n) {
    return '<button class="menu-item" data-act="flash-start" data-src="' + src + '"' + (n ? '' : ' disabled') + '>' +
      '<span class="ti" aria-hidden="true">' + icon + '</span><span class="mi-body"><b>' + title + '</b><span class="muted small">' + sub + '</span></span>' +
      '<span class="count" aria-label="' + n + ' 张">' + n + '</span></button>';
  }
  function catOptions(sel) {
    return '<option value="">全部分类</option>' + APP.categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (sel === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
  }
  function renderFlashDone() {
    var f = ui.flash, t = f.tally;
    view.innerHTML = '<div class="card" style="text-align:center"><p style="font-size:2.6rem;margin:0">🎉</p><h1>本轮完成</h1>' +
      '<p>共 ' + (t.good + t.hard + t.again) + ' 次打分：<b style="color:var(--good)">记得 ' + t.good + '</b> · <b style="color:var(--hard)">模糊 ' + t.hard + '</b> · <b style="color:var(--bad)">忘了 ' + t.again + '</b></p>' +
      '<div class="btn-row"><button class="btn btn-primary" data-act="flash-reset-go">回到今日</button>' +
      '<button class="btn" data-act="flash-reset">再练一组</button></div></div>';
  }
  function rateCurrent(r) {
    var f = ui.flash;
    if (!f || !f.flipped) return;
    var id = f.ids[f.idx];
    S.rate(id, r);
    f.tally[r]++;
    // 忘了的卡片本轮末尾再出现一次（只补一次）
    if (r === 'again' && !f.requeued[id]) { f.requeued[id] = 1; f.ids.push(id); }
    f.idx++; f.flipped = false;
    renderFlash(); updateNav();
  }

  /* ======================== 4. 测验 ======================== */
  var QTYPE_LABEL = { recall: '中译英 · 写出表达', cloze: '句子填空', mc: '选择最合适的表达' };

  /* 中文义的字符重合度：避免把意思几乎一样的同类表达当干扰项 */
  function meaningOverlap(a, b) {
    var sa = {}, sb = {}, inter = 0;
    a.short.replace(/[\u4e00-\u9fa5]/g, function (c) { sa[c] = 1; });
    b.short.replace(/[\u4e00-\u9fa5]/g, function (c) { sb[c] = 1; });
    var ka = Object.keys(sa), nb = Object.keys(sb).length;
    ka.forEach(function (c) { if (sb[c]) inter++; });
    return inter / Math.max(1, Math.min(ka.length, nb));
  }
  /*
   * 干扰项：
   *   mode 'meaning'（看中文选英文）：1 个同类但意思差别大的 + 其余来自其他分类；
   *   mode 'sentence'（句子选表达）：优先其他分类，避免同类表达也说得通。
   */
  function pickDistractors(item, k, mode) {
    var key = M.normalize(item.expression);
    var others = shuffle(APP.items.filter(function (x) { return x.category !== item.category; }));
    var same = shuffle(APP.items.filter(function (x) {
      return x.id !== item.id && x.category === item.category && meaningOverlap(x, item) < 0.4;
    }));
    var res = mode === 'meaning' ? same.slice(0, 1).concat(others, same.slice(1)) : others.concat(same);
    var out = [], seen = {};
    seen[key] = 1;
    for (var i = 0; i < res.length && out.length < k; i++) {
      var nk = M.normalize(res[i].expression);
      if (!seen[nk]) { seen[nk] = 1; out.push(res[i]); }
    }
    return out;
  }
  function quizPool(setup) {
    if (setup.scope === 'mistakes') return APP.items.filter(function (x) { return S.state.mistakes[x.id]; });
    return APP.items.filter(function (x) {
      if (setup.scope === 'star' && x.level !== '★') return false;
      if (setup.scope === 'cat' && setup.cat && x.category !== setup.cat) return false;
      return true;
    });
  }
  function makeQuestion(x, type) {
    var q = { id: x.id, type: type, answered: false };
    if (type === 'cloze' || (type === 'mc' && Math.random() < 0.5 && x.clozes.length)) {
      q.cloze = x.clozes[Math.floor(Math.random() * x.clozes.length)];
      if (type === 'mc') q.variant = 'sentence';
    } else if (type === 'mc') q.variant = 'meaning';
    if (type === 'mc') q.options = shuffle([x].concat(pickDistractors(x, 3, q.variant))).map(function (o) { return o.id; });
    return q;
  }
  function startQuiz(setup) {
    var pool = shuffle(quizPool(setup));
    if (!pool.length) { toast('这个范围没有题目'); return; }
    var types = setup.type === 'mixed' ? ['recall', 'cloze', 'mc'] : [setup.type];
    var qs = [];
    for (var i = 0; i < pool.length && qs.length < setup.count; i++) {
      var x = pool[i];
      var t = types[qs.length % types.length];
      if (t === 'cloze' && !x.clozes.length) t = types.length > 1 ? 'recall' : null;
      if (!t) continue;
      qs.push(makeQuestion(x, t));
    }
    if (!qs.length) { toast('没有可出题的条目'); return; }
    ui.quiz = { qs: qs, idx: 0, right: 0, wrong: [] };
    go('#/quiz');
  }
  function renderQuiz() {
    var z = ui.quiz;
    if (!z) return renderQuizSetup();
    if (z.idx >= z.qs.length) return renderQuizDone();
    var q = z.qs[z.idx], x = APP.byId[q.id];
    var body = '';
    if (q.type === 'recall') {
      body = '<p class="q-stem">' + esc(x.short) + '</p>' + (x.scene ? '<p class="muted small">' + esc(x.scene) + '</p>' : '') +
        answerInput(q, '写出英文表达（… 部分可省略）');
    } else if (q.type === 'cloze') {
      body = '<p class="muted small">补全句子中挖掉的表达' + (q.cloze.blanks > 1 ? '（共 ' + q.cloze.blanks + ' 处，按顺序填写，用 … 或空格隔开）' : '') + '</p>' +
        '<p class="q-sentence">' + clozeHTML(q.cloze, q.answered) + '</p>' +
        '<p class="muted small">提示：' + esc(x.short) + '</p>' +
        (q.choice ? optionsHTML(q) : answerInput(q, '填入空格的英文') +
          (q.answered ? '' : '<button class="btn btn-sm btn-ghost" style="margin-top:8px" data-act="quiz-to-choice">给我选项</button>'));
    } else {
      body = (q.variant === 'sentence'
        ? '<p class="muted small">选择最适合填入空格的表达</p><p class="q-sentence">' + clozeHTML(q.cloze, q.answered) + '</p>'
        : '<p class="muted small">哪个英文表达最符合这个意思？</p><p class="q-stem">' + esc(x.short) + '</p>') + optionsHTML(q);
    }
    view.innerHTML =
      '<h1 class="visually-hidden">测验</h1>' +
      '<div class="session-bar"><button class="btn btn-sm" data-act="quiz-quit">✕ 结束</button>' +
      '<div class="progress" aria-hidden="true"><span style="width:' + pct(z.idx, z.qs.length) + '%"></span></div>' +
      '<span class="muted small">' + (z.idx + 1) + ' / ' + z.qs.length + '</span></div>' +
      '<section class="q-card" aria-labelledby="qType" data-qtype="' + q.type + '"><p class="q-type" id="qType">' + QTYPE_LABEL[q.type] + ' · ' + esc(x.category) + '</p>' + body +
      '<div id="feedback">' + (q.answered ? feedbackHTML(q) : '') + '</div></section>';
    var inp = document.getElementById('quizInput');
    if (inp && !q.answered) inp.focus({ preventScroll: true });
    var nx = document.getElementById('quizNext');
    if (nx) nx.focus({ preventScroll: true });
  }
  function clozeHTML(c, reveal) {
    return c.parts.map(function (p) {
      if (!p.blank) return esc(p.text);
      return reveal ? '<mark>' + esc(p.text) + '</mark>' : '<span class="blank" aria-label="空格 ' + p.n + '">' + (c.blanks > 1 ? p.n : '&nbsp;') + '</span>';
    }).join('');
  }
  function answerInput(q, ph) {
    return '<form class="answer-row" data-form="quiz-answer" autocomplete="off">' +
      '<label class="visually-hidden" for="quizInput">' + ph + '</label>' +
      '<input id="quizInput" class="input" type="text" placeholder="' + ph + '" autocapitalize="off" autocorrect="off" spellcheck="false"' +
        (q.answered ? ' disabled value="' + esc(q.input) + '"' : '') + '>' +
      (q.answered ? '' : '<button class="btn btn-primary" type="submit">提交</button>') + '</form>' +
      (q.answered ? '' : '<button class="btn btn-sm btn-ghost" style="margin-top:8px" data-act="quiz-giveup">不会，看答案</button>');
  }
  function optionsHTML(q) {
    return '<div class="options" role="group" aria-label="选项">' + q.options.map(function (id, i) {
      var o = APP.byId[id], cls = '';
      if (q.answered) { if (id === q.id) cls = ' correct'; else if (id === q.picked) cls = ' wrong'; }
      return '<button type="button" class="option' + cls + '" data-act="quiz-pick" data-id="' + esc(id) + '"' + (q.answered ? ' disabled' : '') + '>' +
        String.fromCharCode(65 + i) + '. ' + esc(o.expression) + '</button>';
    }).join('') + '</div>';
  }
  function feedbackHTML(q) {
    var x = APP.byId[q.id], r = q.result, h = '';
    h += '<div class="feedback ' + (q.correct ? 'ok' : 'no') + '" role="status">';
    h += '<p class="verdict">' + (q.correct ? (r && !r.exact ? '✓ 基本正确（注意拼写）' : '✓ 正确') : '✗ 不对，已加入错题本') + '</p>';
    if (r && q.input) {
      h += '<p class="small">相似度 ' + Math.round(r.score * 100) + '%' + (r.viaAlternative ? ' · 你写的是替换表达，也算对 👍' : '') + '</p>';
      if (!r.exact) {
        h += '<p class="diff small">对比：' + M.wordDiff(q.input, r.best).map(function (d) {
          return d.t === 'same' ? esc(d.w) : '<span class="' + d.t + '" title="' + (d.t === 'miss' ? '应有' : '多余/错误') + '">' + esc(d.w) + '</span>';
        }).join(' ') + '</p><p class="small muted">绿色下划线 = 应有的词，删除线 = 多余或写错的词</p>';
      }
    }
    h += '<p>标准表达：<b class="en">' + esc(x.expression) + '</b> ' + levelBadge(x) + '</p>';
    if (q.cloze) h += '<p class="small">原句：<span class="en">' + markSentence(x, q.cloze.sentence) + '</span> ' + speakBtn(q.cloze.sentence) + '</p>';
    else if (x.example1) h += '<p class="small">例句：<span class="en">' + markSentence(x, x.example1) + '</span> ' + speakBtn(x.example1) + '</p>';
    if (x.alternatives.length) h += '<p class="small">也可用：' + x.alternatives.map(esc).join(' / ') + '</p>';
    if (!q.correct && x.pitfall) h += '<p class="small">⚠ ' + esc(x.pitfall) + '</p>';
    h += '</div><button class="btn btn-primary btn-block" style="margin-top:12px" id="quizNext" data-act="quiz-next">' +
      (ui.quiz.idx + 1 >= ui.quiz.qs.length ? '查看结果' : '下一题 →') + '</button>';
    return h;
  }
  /* 提交答案：判分 → 记录到错题本/统计 */
  function answerQuiz(q, correct, extra) {
    if (q.answered) return;
    Object.assign(q, extra || {});
    q.answered = true; q.correct = correct;
    var removed = S.recordQuiz(q.id, correct);
    if (correct) ui.quiz.right++; else ui.quiz.wrong.push(q.id);
    if (removed) toast('连续答对 ' + S.MISTAKE_CLEAR_STREAK + ' 次，已移出错题本');
    renderQuiz(); updateNav();
  }
  function renderQuizSetup() {
    var s = ui.quizSetup;
    var nMist = Object.keys(S.state.mistakes).filter(function (id) { return APP.byId[id]; }).length;
    if (s.scope === 'mistakes' && !nMist) s.scope = 'all';
    var seg = function (name, val, label) {
      return '<button type="button" data-act="qs-set" data-k="' + name + '" data-v="' + val + '" aria-pressed="' + (String(s[name]) === String(val)) + '">' + label + '</button>';
    };
    view.innerHTML = '<h1>测验模式</h1><p class="muted">答错的条目会自动进入错题本；同一条连续答对 ' + S.MISTAKE_CLEAR_STREAK + ' 次后移出。</p>' +
      '<div class="card"><h2 id="qsType">题型</h2><div class="seg" role="group" aria-labelledby="qsType">' +
        seg('type', 'mixed', '混合') + seg('type', 'recall', '中译英') + seg('type', 'cloze', '句子填空') + seg('type', 'mc', '选择题') + '</div>' +
      '<h2 id="qsScope" style="margin-top:16px">范围</h2><div class="seg" role="group" aria-labelledby="qsScope">' +
        seg('scope', 'all', '全部') + seg('scope', 'star', '只考 ★') + seg('scope', 'cat', '按分类') +
        (nMist ? seg('scope', 'mistakes', '错题本 (' + nMist + ')') : '') + '</div>' +
      (s.scope === 'cat' ? '<label class="field" for="qsCat" style="margin-top:10px">分类</label><select id="qsCat" class="input">' + catOptions(s.cat) + '</select>' : '') +
      '<h2 id="qsCount" style="margin-top:16px">题量</h2><div class="seg" role="group" aria-labelledby="qsCount">' +
        seg('count', 10, '10 题') + seg('count', 20, '20 题') + seg('count', 30, '30 题') + '</div>' +
      '<button class="btn btn-primary btn-lg btn-block" style="margin-top:18px" data-act="quiz-start">开始测验</button></div>';
  }
  function renderQuizDone() {
    var z = ui.quiz, n = z.qs.length;
    var wrongs = z.wrong.filter(function (id, i, a) { return a.indexOf(id) === i; });
    view.innerHTML = '<div class="card" style="text-align:center"><h1>测验结果</h1><p class="score-big">' + z.right + ' / ' + n + '</p>' +
      '<p class="muted">正确率 ' + pct(z.right, n) + '%</p></div>' +
      (wrongs.length ? '<div class="card"><h2>本轮错题（已加入错题本）</h2>' + wrongs.map(function (id) {
        var x = APP.byId[id];
        return '<p><b class="en">' + esc(x.expression) + '</b><br><span class="muted small">' + esc(x.short) + '</span></p>';
      }).join('') + '</div>' : '') +
      '<div class="btn-row"><button class="btn btn-primary" data-act="quiz-again">再来一组</button>' +
      (wrongs.length ? '<a class="btn" href="#/mistakes">去错题本</a>' : '') + '</div>';
  }

  /* ======================== 5. 写作练习 ======================== */
  /*
   * 推荐表达：按题型选"功能"——分类名包含关键词即匹配（不写死完整分类名，新增分类也能用）。
   * 每个功能取若干条：★ 优先；话题相关（例句含题目关键词）加分；SWT 只取标注"SWT：可用/句中可用"的条目。
   */
  var TIP_PLAN = {
    essay: [['引入', 1], ['观点', 3], ['同意', 2], ['让步', 2], ['因果', 2], ['举例', 2], ['递进', 1], ['转折', 1], ['强调', 1], ['趋势', 1], ['建议', 2], ['假设', 1], ['委婉', 1], ['总结', 2]],
    swt: [['因果', 2], ['让步', 2], ['递进', 2], ['转折', 2], ['举例', 1], ['观点', 1], ['总结', 1], ['同意', 1]]
  };
  function suggestFor(p) {
    var plan = TIP_PLAN[p.type] || TIP_PLAN.essay;
    var kws = (p.keywords || []).map(function (k) { return String(k).toLowerCase(); });
    var used = {}, groups = [];
    plan.forEach(function (step) {
      APP.categories.filter(function (c) { return c.indexOf(step[0]) >= 0; }).forEach(function (cat) {
        var cands = APP.items.filter(function (x) {
          if (x.category !== cat || used[x.id]) return false;
          return p.type === 'swt' ? x.swtOK : true;
        });
        // 打分：★ +3，例句与题目关键词相关 +1~3（同分时稳定：按数据顺序）
        var scored = cands.map(function (x) {
          var hay = (x.example1 + ' ' + x.example2).toLowerCase(), rel = 0;
          kws.forEach(function (k) { if (hay.indexOf(k) >= 0) rel++; });
          return { x: x, s: (x.level === '★' ? 3 : 0) + Math.min(rel, 3) };
        });
        scored.sort(function (a, b) { return b.s - a.s || a.x._order - b.x._order; });
        var picks = scored.slice(0, step[1]).map(function (o) { return o.x; });
        if (!picks.length) return;
        picks.forEach(function (x) { used[x.id] = 1; });
        var g = groups.filter(function (gr) { return gr.cat === cat; })[0];
        if (g) g.items = g.items.concat(picks); else groups.push({ cat: cat, items: picks });
      });
    });
    return groups;
  }
  /* 找出文本中用到的题库表达（逐句匹配，避免跨句误配；只有一个短词的不算） */
  function findUsed(text) {
    var used = [], spans = [], sentences = [];
    var re = /[^.!?\n]+[.!?]*/g, m;
    while ((m = re.exec(text))) sentences.push({ s: m.index, t: m[0] });
    APP.items.forEach(function (x) {
      for (var i = 0; i < sentences.length; i++) {
        var hit = M.findExpression(x, sentences[i].t);
        if (!hit) continue;
        var len = hit.spans.reduce(function (n, sp) { return n + sp.e - sp.s; }, 0);
        if (hit.words < 2 && len < 6) continue;
        used.push(x);
        hit.spans.forEach(function (sp) { spans.push({ s: sp.s + sentences[i].s, e: sp.e + sentences[i].s }); });
        break;
      }
    });
    // 合并重叠区间后生成高亮 HTML
    spans.sort(function (a, b) { return a.s - b.s; });
    var merged = [];
    spans.forEach(function (sp) {
      var last = merged[merged.length - 1];
      if (last && sp.s <= last.e) last.e = Math.max(last.e, sp.e); else merged.push({ s: sp.s, e: sp.e });
    });
    var html = '', pos = 0;
    merged.forEach(function (sp) { html += esc(text.slice(pos, sp.s)) + '<mark>' + esc(text.slice(sp.s, sp.e)) + '</mark>'; pos = sp.e; });
    return { items: used, html: html + esc(text.slice(pos)) };
  }
  function topicLabel(t) {
    return { education: '教育', technology: '科技', environment: '环境', health: '健康', society: '社会' }[t] || t || '综合';
  }
  function renderWrite(args) {
    var id = args && args[0];
    var p = id && APP.prompts.filter(function (x) { return x.id === id; })[0];
    if (!p) return renderPromptList();
    if (ui.write.promptId !== p.id) { ui.write.promptId = p.id; ui.write.tips = false; }   // 换题时收起推荐面板
    var draft = S.state.drafts[p.id] || '';
    var isSWT = p.type === 'swt';
    view.innerHTML =
      '<p><a href="#/write">← 全部题目</a></p>' +
      '<div class="card"><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
        '<span class="badge badge-learning">' + (isSWT ? 'Summarize Written Text' : 'Write Essay') + '</span><span class="chip">' + esc(topicLabel(p.topic)) + '</span></div>' +
        '<h1>' + esc(p.title) + '</h1>' +
        (isSWT
          ? '<p class="muted small">' + esc(p.prompt) + '</p><details class="passage-box" open><summary>阅读原文（' + M.countWords(p.passage) + ' 词）</summary><div class="passage">' + esc(p.passage) + '</div></details>' +
            '<p class="small" style="margin-top:8px">要求：<b>只写一句话</b>，5–75 词（建议 25–50），以句号结尾；用连接词把要点串起来。</p>'
          : '<p class="prompt-text">' + esc(p.prompt) + '</p><p class="small muted">要求：20 分钟，200–300 词；4–5 段：开头表明立场 → 主体段论证举例 → 结论。</p>') +
      '</div>' +
      '<label class="field" for="writeBox">你的作答</label>' +
      '<textarea id="writeBox" class="input" data-prompt="' + esc(p.id) + '" placeholder="' + (isSWT ? 'Write ONE sentence here…' : 'Start writing your essay here…') + '" spellcheck="true"' + (isSWT ? ' style="min-height:150px"' : '') + '>' + esc(draft) + '</textarea>' +
      '<div class="counter" id="writeCounter" aria-live="polite"></div>' +
      '<div class="btn-row">' +
        '<button class="btn btn-primary" data-act="write-tips" aria-expanded="' + ui.write.tips + '" aria-controls="tipsPanel">💡 查看本篇可用的万能表达</button>' +
        '<button class="btn" data-act="write-check" aria-controls="checkPanel">🔍 检查已用表达</button>' +
        (p.sample ? '<button class="btn" data-act="write-sample" aria-controls="samplePanel">📄 参考答案</button>' : '') +
        '<button class="btn btn-ghost btn-danger" data-act="write-clear">清空</button>' +
      '</div>' +
      (p.sample ? '<div id="samplePanel" class="card" style="margin-top:14px" hidden><h2>参考答案（' + M.countWords(p.sample) + ' 词）</h2><p class="en">' + esc(p.sample) + '</p></div>' : '') +
      '<div id="checkPanel"></div>' +
      '<div id="tipsPanel"></div>';
    updateCounter(p);
    if (ui.write.tips) renderTips(p);
  }
  function renderPromptList() {
    var item = function (p) {
      var d = S.state.drafts[p.id];
      return '<a class="prompt-item" href="#/write/' + encodeURIComponent(p.id) + '"><div class="pi-top">' +
        '<span class="badge ' + (p.type === 'swt' ? 'badge-star' : 'badge-learning') + '">' + (p.type === 'swt' ? 'SWT' : 'Essay') + '</span>' +
        '<span class="chip">' + esc(topicLabel(p.topic)) + '</span>' + (d ? '<span class="chip">草稿 ' + M.countWords(d) + ' 词</span>' : '') + '</div>' +
        '<b>' + esc(p.title) + '</b>' + (p.type === 'swt' ? '' : '<p class="muted small en" style="margin:4px 0 0">' + esc((p.prompt || '').slice(0, 110)) + '…</p>') + '</a>';
    };
    var es = APP.prompts.filter(function (p) { return p.type !== 'swt'; }), sw = APP.prompts.filter(function (p) { return p.type === 'swt'; });
    view.innerHTML = '<h1>写作练习</h1><p class="muted">选一道题，边写边看词数；写完点「查看本篇可用的万能表达」或「检查已用表达」。草稿自动保存在本机。</p>' +
      '<div class="section-title"><h2>Write Essay（200–300 词）</h2></div><div class="prompt-list">' + es.map(item).join('') + '</div>' +
      '<div class="section-title"><h2>Summarize Written Text（一句话，5–75 词）</h2></div><div class="prompt-list">' + sw.map(item).join('') + '</div>';
  }
  function updateCounter(p) {
    var box = document.getElementById('writeBox'), out = document.getElementById('writeCounter');
    if (!box || !out) return;
    var text = box.value, n = M.countWords(text), html = '';
    if (p.type === 'swt') {
      var sc = M.countSentences(text), endsDot = /\.\s*$/.test(text.trim());
      var cls = n === 0 ? '' : (n < 5 || n > 75) ? 'bad' : (n < 25 || n > 50) ? 'warn' : 'ok';
      html = '<span>词数 <b class="' + cls + '" id="wordCount">' + n + '</b> / 5–75（建议 25–50）</span>' +
        '<span>句子 <b class="' + (sc > 1 ? 'bad' : sc === 1 ? 'ok' : '') + '" id="sentCount">' + sc + '</b></span>';
      if (sc > 1) html += '<span class="bad" id="sentWarn">⚠ SWT 只能写一句话，请用连接词合并</span>';
      else if (n > 0 && !endsDot) html += '<span class="warn">⚠ 记得以句号结尾</span>';
      if (n > 75) html += '<span class="bad">⚠ 超过 75 词会得 0 分</span>';
    } else {
      var c2 = n === 0 ? '' : n < 200 ? 'warn' : n > 300 ? 'bad' : 'ok';
      html = '<span>词数 <b class="' + c2 + '" id="wordCount">' + n + '</b> / 200–300</span>' +
        '<span class="muted">段落 ' + text.split(/\n\s*\n/).filter(function (s) { return s.trim(); }).length + '</span>';
      if (n > 300) html += '<span class="bad">⚠ 超过 300 词会扣形式分</span>';
      else if (n > 0 && n < 200) html += '<span class="warn">还差 ' + (200 - n) + ' 词</span>';
    }
    out.innerHTML = html;
  }
  function renderTips(p) {
    var groups = suggestFor(p);
    var panel = document.getElementById('tipsPanel');
    if (!groups.length) { panel.innerHTML = '<div class="card" style="margin-top:14px"><p class="muted">题库中暂时没有适合本题型的表达。</p></div>'; return; }
    panel.innerHTML = '<div class="card" style="margin-top:14px"><h2>本篇可用的万能表达</h2>' +
      '<p class="muted small">按写作功能分组；★ 为必背。点「插入」把表达放到光标处。' + (p.type === 'swt' ? '只列出适合 SWT 的条目（不用第一人称）。' : '') + '</p>' +
      groups.map(function (g) {
        return '<div class="tips-group"><h3>' + esc(g.cat) + '</h3>' + g.items.map(function (x) {
          return '<div class="tip"><div class="tip-body"><span class="en tip-expr">' + esc(x.expression) + '</span> ' + levelBadge(x) +
            '<br><span class="small muted">' + esc(x.short) + '</span><br><span class="small en">' + markSentence(x, x.example1) + '</span></div>' +
            '<button class="btn btn-sm" data-act="write-insert" data-id="' + esc(x.id) + '" aria-label="插入 ' + esc(x.expression) + '">插入</button></div>';
        }).join('') + '</div>';
      }).join('') + '</div>';
  }
  function renderCheck() {
    var text = document.getElementById('writeBox').value;
    var panel = document.getElementById('checkPanel');
    if (!text.trim()) { panel.innerHTML = '<div class="card" style="margin-top:14px"><p class="muted">先写点内容再检查。</p></div>'; return; }
    var r = findUsed(text);
    var cats = {};
    r.items.forEach(function (x) { cats[x.category] = 1; });
    var missing = APP.categories.filter(function (c) { return !cats[c]; });
    panel.innerHTML = '<div class="card" style="margin-top:14px"><h2 id="usedTitle">已用到 ' + r.items.length + ' 个万能表达</h2>' +
      (r.items.length ? '<div class="alts">' + r.items.map(function (x) { return '<span class="chip" title="' + esc(x.category) + '">' + esc(x.expression) + '</span>'; }).join('') + '</div>'
        : '<p class="muted">还没有检测到题库里的表达，试试点「查看本篇可用的万能表达」。</p>') +
      (missing.length ? '<p class="small muted">还没用到的功能：' + missing.map(esc).join('、') + '</p>' : '') +
      '<h3 style="margin-top:10px">高亮预览</h3><div class="preview">' + r.html + '</div></div>';
    S.markStudy(); updateNav();
  }

  /* ======================== 6. 错题本 ======================== */
  function mistakeIdsSorted() {
    var ms = S.state.mistakes;
    return Object.keys(ms).filter(function (id) { return APP.byId[id]; }).sort(function (a, b) {
      return ms[b].count - ms[a].count || String(ms[b].last || '').localeCompare(String(ms[a].last || ''));
    });
  }
  function renderMistakes() {
    var ids = mistakeIdsSorted(), need = S.MISTAKE_CLEAR_STREAK;
    view.innerHTML = '<h1>错题本</h1><p class="muted">闪卡点「忘了」或测验答错会自动收集；连续答对 ' + need + ' 次自动移出。按错误次数排序。</p>' +
      (ids.length
        ? '<div class="btn-row" style="margin-bottom:14px"><button class="btn btn-primary" data-act="flash-start" data-src="mistakes">🃏 优先复习这些（闪卡）</button>' +
          '<button class="btn" data-act="quiz-mistakes">✅ 错题测验</button></div>' +
          ids.map(function (id) {
            var x = APP.byId[id], m = S.state.mistakes[id], dots = '';
            for (var i = 0; i < need; i++) dots += '<i class="' + (i < m.streak ? 'on' : '') + '"></i>';
            return '<div class="card mistake" data-mistake="' + esc(id) + '"><div class="m-body"><b class="en">' + esc(x.expression) + '</b> ' + levelBadge(x) +
              '<p class="small" style="margin:4px 0">' + esc(x.short) + '</p>' +
              '<p class="small muted" style="margin:0">连续答对 <span class="dots" aria-label="' + m.streak + '/' + need + '">' + dots + '</span> · 最近答错 ' + fmtDate(m.last) + '</p></div>' +
              '<div style="text-align:right"><div class="m-count" aria-label="错 ' + m.count + ' 次">×' + m.count + '</div>' +
              '<button class="btn btn-sm btn-ghost" data-act="mistake-remove" data-id="' + esc(id) + '" aria-label="移出错题本：' + esc(x.expression) + '">移出</button></div></div>';
          }).join('') +
          '<button class="btn btn-ghost btn-danger btn-block" data-act="mistake-clear">清空错题本</button>'
        : '<div class="empty"><span class="big">👍</span>暂无错题。去 <a href="#/quiz">测验</a> 检验一下吧！</div>');
  }

  /* ======================== 7. 进度 ======================== */
  function stat(v, label, id) { return '<div class="stat"' + (id ? ' id="' + id + '"' : '') + '><b>' + v + '</b><span>' + label + '</span></div>'; }
  function renderProgress() {
    var total = APP.items.length, st = S.state.stats;
    var by = { mastered: 0, learning: 0, 'new': 0 }, boxes = [0, 0, 0, 0, 0];
    APP.items.forEach(function (x) {
      var s = S.status(x.id); by[s]++;
      var p = S.peek(x.id);
      if (s === 'mastered') boxes[0]++; else if (p && p.box) boxes[p.box]++;
    });
    var due = S.dueIds(APP.items).length, mist = mistakeIdsSorted().length;
    var cats = APP.categories.map(function (c) {
      var items = APP.items.filter(function (x) { return x.category === c; });
      var ma = items.filter(function (x) { return S.status(x.id) === 'mastered'; }).length;
      var le = items.filter(function (x) { return S.status(x.id) === 'learning'; }).length;
      return '<div class="cat-row"><div class="cat-head"><span>' + esc(c) + '</span><span class="muted small">' + ma + ' 掌握 · ' + le + ' 学习中 / ' + items.length + '（' + pct(ma, items.length) + '%）</span></div>' +
        '<div class="progress" role="progressbar" aria-label="' + esc(c) + ' 完成度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct(ma, items.length) + '">' +
        '<span class="good" style="width:' + pct(ma, items.length) + '%"></span><span class="learn" style="width:' + pct(le, items.length) + '%"></span></div></div>';
    }).join('');
    var heat = '';
    for (var i = 27; i >= 0; i--) {
      var d = S.addDays(S.today(), -i), n = S.state.days[d] || 0;
      var lv = n === 0 ? '' : n < 10 ? 'l1' : n < 30 ? 'l2' : 'l3';
      heat += '<span class="' + lv + (i === 0 ? ' today' : '') + '" title="' + d + '：' + n + ' 次"></span>';
    }
    view.innerHTML = '<h1>学习进度</h1>' +
      '<div class="stats-grid">' +
        stat(by.mastered + '<small class="muted" style="font-size:.9rem"> / ' + total + '</small>', '已掌握（' + pct(by.mastered, total) + '%）', 'statMastered') +
        stat('🔥 ' + S.streak(), '连续学习天数', 'statStreak') +
        stat(due, '今日到期复习', 'statDue') +
        stat(by.learning, '学习中', 'statLearning') +
        stat(st.reviews, '累计闪卡复习', 'statReviews') +
        stat(st.quizAnswered ? pct(st.quizCorrect, st.quizAnswered) + '%' : '—', '测验正确率（' + st.quizAnswered + ' 题）', 'statQuiz') +
        stat(mist, '错题本', 'statMistakes') +
        stat(Object.keys(S.state.days).length, '累计学习天数') +
        stat(by['new'], '未学') +
      '</div>' +
      '<div class="card" style="margin-top:14px"><h2>各分类完成度</h2><div class="legend"><span><i style="background:var(--good)"></i>已掌握</span><span><i style="background:color-mix(in srgb, var(--primary) 55%, transparent)"></i>学习中</span></div>' + cats + '</div>' +
      '<div class="card"><h2>Leitner 盒子分布</h2><div class="boxes">' +
        [1, 2, 3, 4].map(function (b) { return '<div><b>' + boxes[b] + '</b><small>' + b + ' 号盒<br>' + S.INTERVALS[b] + ' 天</small></div>'; }).join('') +
        '<div><b>' + boxes[0] + '</b><small>已掌握<br>毕业</small></div></div></div>' +
      '<div class="card"><h2>最近 4 周</h2><div class="heat" aria-label="最近 28 天学习记录">' + heat + '</div></div>';
  }

  /* ======================== 设置 / 更多 ======================== */
  function renderSettings() {
    var s = S.state.settings, voices = Speech.voices;
    view.innerHTML = '<h1>设置与数据</h1>' +
      (S.storageOK ? '' : '<div class="card" style="background:var(--bad-bg)">⚠ 当前浏览器禁止本地存储（可能是隐私模式），进度不会保存。请用「导出进度」手动备份。</div>') +
      '<div class="card">' +
        '<div class="setting"><label class="field" for="setDaily">每日新学数量</label><div class="stepper">' +
          '<button class="btn btn-sm" data-act="daily-step" data-d="-5" aria-label="减少 5">−5</button>' +
          '<input id="setDaily" class="input" type="number" min="0" max="60" step="1" value="' + s.dailyNew + '">' +
          '<button class="btn btn-sm" data-act="daily-step" data-d="5" aria-label="增加 5">+5</button><span class="muted small">条 / 天</span></div></div>' +
        '<div class="setting"><span class="field" id="themeLbl">外观</span><div class="radio-row" role="radiogroup" aria-labelledby="themeLbl">' +
          [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(function (o) {
            return '<label><input type="radio" name="theme" value="' + o[0] + '"' + (s.theme === o[0] ? ' checked' : '') + '> ' + o[1] + '</label>';
          }).join('') + '</div></div>' +
        '<div class="setting"><label class="field" for="setVoice">朗读声音</label>' +
          (Speech.ok
            ? '<select id="setVoice" class="input"><option value="">自动（优先英式 en-GB）</option>' + voices.map(function (v) {
                return '<option value="' + esc(v.voiceURI) + '"' + (s.voiceURI === v.voiceURI ? ' selected' : '') + '>' + esc(v.name + ' (' + v.lang + ')') + '</option>';
              }).join('') + '</select>' +
              '<label class="field" for="setRate" style="margin-top:10px">语速 <span id="rateVal">' + s.rate + '</span></label>' +
              '<input id="setRate" type="range" min="0.6" max="1.3" step="0.05" value="' + s.rate + '" style="width:100%">' +
              '<button class="btn btn-sm" data-act="speak" data-text="It is widely believed that education is the key to success.">🔊 试听</button>'
            : '<p class="muted">此浏览器不支持语音朗读（Web Speech API），其他功能不受影响。</p>') +
        '</div></div>' +
      '<div class="card"><h2>进度备份（换设备用）</h2><p class="muted small">进度保存在本浏览器的 localStorage。换手机/电脑时：旧设备「导出」→ 新设备「导入」。</p>' +
        '<div class="btn-row"><button class="btn btn-primary" data-act="export">⬇ 导出进度（JSON）</button>' +
        '<label class="btn" for="importFile" tabindex="0" role="button" data-act="import-click">⬆ 导入进度</label>' +
        '<input id="importFile" class="visually-hidden" type="file" accept="application/json,.json" tabindex="-1"></div>' +
        '<button class="btn btn-ghost btn-danger btn-block" style="margin-top:12px" data-act="reset">重置全部学习进度</button></div>' +
      '<div class="card"><h2>关于题库</h2><p class="small">共 <b id="bankCount">' + APP.items.length + '</b> 条表达，' + APP.categories.length + ' 个分类：' + APP.categories.map(esc).join('、') + '。</p>' +
        '<p class="small muted">数据来源：<span id="dataSource">' + (APP.source === 'json' ? 'data/expressions.json' : 'data/expressions.js（双击打开时的后备文件；修改 JSON 后请运行 tools/json2js.py 同步）') + '</span></p>' +
        '<p class="small muted">写作题目：' + APP.prompts.length + ' 道。</p></div>';
  }
  function renderMore() {
    var mc = mistakeIdsSorted().length;
    view.innerHTML = '<h1>更多</h1><div class="menu-list">' +
      '<a class="menu-item" href="translate/index.html"><span class="ti" aria-hidden="true">🎧</span><span class="mi-body"><b>听写练习</b><span class="muted small">中文翻译成英文，逐词听写，约 300 句</span></span></a>' +
      '<a class="menu-item" href="#/mistakes"><span class="ti" aria-hidden="true">📕</span><span class="mi-body"><b>错题本</b><span class="muted small">自动收集的错题，优先复习</span></span><span class="count">' + mc + '</span></a>' +
      '<a class="menu-item" href="#/progress"><span class="ti" aria-hidden="true">📈</span><span class="mi-body"><b>学习进度</b><span class="muted small">掌握数、分类完成度、连续天数</span></span></a>' +
      '<a class="menu-item" href="#/settings"><span class="ti" aria-hidden="true">⚙️</span><span class="mi-body"><b>设置与数据</b><span class="muted small">每日数量、深色模式、导出/导入进度</span></span></a>' +
      '</div>';
  }

  /* ======================== 导出 / 导入 ======================== */
  function exportProgress() {
    var blob = new Blob([JSON.stringify(S.exportData(), null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = 'pte-progress-' + S.today() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('已导出进度文件');
  }
  function importProgress(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var obj;
      try { obj = JSON.parse(String(reader.result).replace(/^\uFEFF/, '')); }
      catch (e) { toast('导入失败：文件不是合法 JSON'); return; }
      if (!window.confirm('导入会覆盖当前设备上的学习进度（旧进度会自动备份一份）。确定导入吗？')) return;
      var r = S.importData(obj);
      if (!r.ok) { toast('导入失败：' + r.error); return; }
      applyTheme();
      toast('导入成功：' + r.summary.items + ' 条学习记录，' + r.summary.mistakes + ' 条错题');
      router();
    };
    reader.onerror = function () { toast('读取文件失败'); };
    reader.readAsText(file);
  }

  /* ======================== 事件（统一委托） ======================== */
  var ACT = {
    'toggle-theme': function () {
      S.state.settings.theme = effectiveDark() ? 'light' : 'dark';
      S.save(); applyTheme();
      if (currentRoute === 'settings') renderSettings();
    },
    speak: function (el) { Speech.speak(el.getAttribute('data-text')); },
    'more-new': function () { S.addBonus(5, APP.items); startFlash('daily'); },
    // 学习
    'study-cat': function (el) { ui.study.cat = el.getAttribute('data-cat'); renderStudy(); },
    'study-star': function () { ui.study.star = !ui.study.star; renderStudy(); },
    'toggle-mastered': function (el) {
      var id = el.getAttribute('data-id'), on = S.status(id) !== 'mastered';
      S.setMastered(id, on); toast(on ? '已标记为已掌握' : '已取消掌握，今天会复习'); refreshCard(id);
    },
    'toggle-flag': function (el) {
      var id = el.getAttribute('data-id'), p = S.peek(id), on = !(p && p.flagged);
      S.setFlagged(id, on); toast(on ? '已加入待复习（今天到期）' : '已取消待复习'); refreshCard(id);
    },
    // 闪卡
    'flash-start': function (el) {
      var src = el.getAttribute('data-src');
      if (src === 'custom') {
        ui.flashSetup.cat = $('#fsCat').value;
        ui.flashSetup.count = parseInt($('#fsCount').value, 10) || 20;
        ui.flashSetup.star = $('#fsStar').checked;
      }
      startFlash(src);
    },
    'flash-flip': function () { if (ui.flash && !ui.flash.flipped) { ui.flash.flipped = true; renderFlash(); } },
    'flash-rate': function (el) { rateCurrent(el.getAttribute('data-r')); },
    'flash-quit': function () { ui.flash = null; renderFlash(); updateNav(); },
    'flash-reset': function () { ui.flash = null; renderFlash(); },
    'flash-reset-go': function () { ui.flash = null; go('#/today'); },
    // 测验
    'qs-set': function (el) {
      var k = el.getAttribute('data-k'), v = el.getAttribute('data-v');
      ui.quizSetup[k] = k === 'count' ? parseInt(v, 10) : v;
      renderQuizSetup();
    },
    'quiz-start': function () { var c = $('#qsCat'); if (c) ui.quizSetup.cat = c.value; startQuiz(ui.quizSetup); },
    'quiz-mistakes': function () { ui.quizSetup.scope = 'mistakes'; ui.quizSetup.type = 'mixed'; startQuiz(ui.quizSetup); },
    'quiz-quit': function () { ui.quiz = null; renderQuiz(); },
    'quiz-again': function () { ui.quiz = null; startQuiz(ui.quizSetup); },
    'quiz-next': function () { ui.quiz.idx++; renderQuiz(); },
    'quiz-giveup': function () { answerQuiz(ui.quiz.qs[ui.quiz.idx], false, { input: '', result: null }); },
    'quiz-to-choice': function () {
      var q = ui.quiz.qs[ui.quiz.idx], x = APP.byId[q.id];
      q.choice = true;
      q.options = shuffle([x].concat(pickDistractors(x, 3, 'sentence'))).map(function (o) { return o.id; });
      renderQuiz();
    },
    'quiz-pick': function (el) {
      var q = ui.quiz.qs[ui.quiz.idx], id = el.getAttribute('data-id');
      answerQuiz(q, id === q.id, { picked: id });
    },
    // 写作
    'write-tips': function (el) {
      ui.write.tips = !ui.write.tips;
      el.setAttribute('aria-expanded', ui.write.tips);
      if (ui.write.tips) { renderTips(currentPrompt()); S.markStudy(); updateNav(); $('#tipsPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else $('#tipsPanel').innerHTML = '';
    },
    'write-check': function () { renderCheck(); $('#checkPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    'write-sample': function () { var sp = $('#samplePanel'); if (sp) sp.hidden = !sp.hidden; },
    'write-clear': function () {
      var p = currentPrompt();
      if (!window.confirm('清空本题的作答？')) return;
      delete S.state.drafts[p.id]; S.save();
      $('#writeBox').value = ''; updateCounter(p); $('#checkPanel').innerHTML = '';
    },
    'write-insert': function (el) {
      var x = APP.byId[el.getAttribute('data-id')], box = $('#writeBox');
      var ins = x.expression + ' ';
      var s = typeof box.selectionStart === 'number' ? box.selectionStart : box.value.length;
      var e = typeof box.selectionEnd === 'number' ? box.selectionEnd : s;
      box.value = box.value.slice(0, s) + ins + box.value.slice(e);
      box.focus(); box.selectionStart = box.selectionEnd = s + ins.length;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      toast('已插入，记得替换 … 部分');
    },
    // 错题本
    'mistake-remove': function (el) { S.removeMistake(el.getAttribute('data-id')); renderMistakes(); updateNav(); },
    'mistake-clear': function () { if (window.confirm('确定清空错题本？')) { S.clearMistakes(); renderMistakes(); updateNav(); } },
    // 设置
    'daily-step': function (el) { setDaily(S.state.settings.dailyNew + parseInt(el.getAttribute('data-d'), 10)); renderSettings(); },
    'export': exportProgress,
    reset: function () {
      if (!window.confirm('确定重置全部学习进度吗？（掌握记录、错题本、连续天数都会清空，设置保留）')) return;
      S.reset(); ui.flash = null; ui.quiz = null; toast('已重置'); router();
    }
  };
  function currentPrompt() {
    var box = $('#writeBox'), id = box && box.getAttribute('data-prompt');
    return APP.prompts.filter(function (p) { return p.id === id; })[0];
  }
  function setDaily(n) {
    n = Math.min(60, Math.max(0, parseInt(n, 10) || 0));
    S.state.settings.dailyNew = n; S.ensureDaily(APP.items); S.save();
    toast('每日新学：' + n + ' 条');
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    var fn = ACT[el.getAttribute('data-act')];
    if (!fn) return;          // 例如 import-click：交给 <label for> 的默认行为打开文件选择
    e.preventDefault();
    fn(el, e);
  });
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.getAttribute('data-form') !== 'quiz-answer') return;
    e.preventDefault();
    var q = ui.quiz && ui.quiz.qs[ui.quiz.idx];
    if (!q || q.answered) return;
    var input = $('#quizInput').value;
    if (!input.trim()) { toast('先输入答案，或点「不会，看答案」'); return; }
    var x = APP.byId[q.id];
    var r = q.type === 'cloze' ? M.judgeCloze(input, x, q.cloze) : M.judge(input, x);
    answerQuiz(q, r.correct, { input: input, result: r });
  });
  var draftTimer = null;
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'studySearch') { ui.study.q = t.value; renderStudyList(); }
    else if (t.id === 'writeBox') {
      var p = currentPrompt();
      updateCounter(p);
      clearTimeout(draftTimer);
      draftTimer = setTimeout(function () {
        if (t.value.trim()) S.state.drafts[p.id] = t.value; else delete S.state.drafts[p.id];
        S.save();
      }, 400);
    } else if (t.id === 'setRate') {
      S.state.settings.rate = parseFloat(t.value); $('#rateVal').textContent = t.value; S.save();
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'studyStatus') { ui.study.status = t.value; renderStudyList(); }
    else if (t.id === 'setDaily') setDaily(t.value);
    else if (t.name === 'theme') { S.state.settings.theme = t.value; S.save(); applyTheme(); }
    else if (t.id === 'setVoice') { S.state.settings.voiceURI = t.value; S.save(); }
    else if (t.id === 'importFile') { if (t.files && t.files[0]) importProgress(t.files[0]); t.value = ''; }
  });
  /* 键盘：闪卡 空格/回车 翻面、1/2/3 打分；role=button 的非按钮元素支持回车/空格 */
  document.addEventListener('keydown', function (e) {
    var t = e.target, tag = (t.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (currentRoute === 'flash' && ui.flash && ui.flash.idx < ui.flash.ids.length) {
      var onBtn = tag === 'button' || tag === 'a';
      if ((e.key === ' ' || e.key === 'Enter') && !ui.flash.flipped && !onBtn) { e.preventDefault(); ACT['flash-flip'](); return; }
      var map = { '1': 'again', '2': 'hard', '3': 'good' };
      if (ui.flash.flipped && map[e.key]) { e.preventDefault(); rateCurrent(map[e.key]); return; }
    }
    if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute && t.getAttribute('role') === 'button' && tag !== 'button') {
      var act = t.getAttribute('data-act');
      if (act === 'import-click') { e.preventDefault(); $('#importFile').click(); }
      else if (act && ACT[act]) { e.preventDefault(); ACT[act](t, e); }
    }
  });
  window.addEventListener('hashchange', router);
  if (window.matchMedia) {
    var mq = matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', applyTheme); else if (mq.addListener) mq.addListener(applyTheme);
    var mw = matchMedia('(min-width: 900px)');
    if (mw.addEventListener) mw.addEventListener('change', updateNav);
  }

  /* ======================== 启动 ======================== */
  applyTheme();
  Speech.init();
  Promise.all([
    loadData('data/expressions.json', 'data/expressions.js', 'EXPRESSIONS_DATA'),
    loadData('data/prompts.json', 'data/prompts.js', 'PROMPTS_DATA').catch(function () { return { data: [], source: 'none' }; })
  ]).then(function (res) {
    APP.items = prepItems(res[0].data);
    APP.source = res[0].source;
    APP.items.forEach(function (x) {
      APP.byId[x.id] = x;
      if (APP.categories.indexOf(x.category) < 0) APP.categories.push(x.category);   // 分类按首次出现顺序
    });
    APP.prompts = (res[1].data || []).filter(function (p) { return p && p.id; });
    window.PTE_APP = APP;   // 方便在控制台调试
    /* 调试/自动化测试钩子（只读用途）：查看当前测验题 */
    window.PTE_DEBUG = { currentQuestion: function () { return ui.quiz && ui.quiz.qs[ui.quiz.idx]; }, ui: ui };
    document.documentElement.setAttribute('data-ready', '1');
    router();
  }).catch(function (err) {
    console.error(err);
    view.innerHTML = '<div class="card"><h1>题库加载失败</h1><p>' + esc(err.message) + '</p>' +
      '<p class="small muted">双击打开时，请确认 data/expressions.js 存在（运行 <code>python3 tools/json2js.py</code> 生成）；' +
      '在服务器上时，请检查 data/expressions.json 是否为合法 JSON。</p></div>';
  });
})();
