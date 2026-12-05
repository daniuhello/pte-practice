/* =========================================================
   听写练习 —— 主程序（原生 JS，无框架，无构建）
   结构：
     1. 数据加载（http 读 JSON，file:// 回退到 data/sentences.js）
     2. 牌组 / 出题（顺序、随机、错题、收藏）
     3. 渲染：题卡（逐词空格）、答案区（词卡 + 成分块 + 解析）
     4. 输入处理（空格跳下一格、退格回上一格、粘贴整句）
     5. 朗读（Web Speech API，美音 / 英音）
     6. 弹层：牌组、设置（含导入导出）
     7. 键盘快捷键
   ========================================================= */
(function () {
  'use strict';
  var S = window.TStore, M = window.TMatch;
  var DATA = null, BYID = {}, source = '';
  var st = null;                                   // 存储对象（见 tstore.js）
  var cur = { id: null, phase: 'answer', res: null, qidx: 0, vals: [] };
  var hist = [];                                   // 本次会话看过的题 id，用于“上一题”
  var app = document.getElementById('app');
  var modalRoot = document.getElementById('modalRoot');
  var openModalKind = null, lastFocus = null;
  var sessionSeconds = 0, unsavedSeconds = 0, timerOn = true;
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  /* ---------- 小工具 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function fmt(sec) { var m = Math.floor(sec / 60), s = sec % 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  var toastT;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  /* ---------- 1. 数据加载 ---------- */
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = src;
      s.onload = resolve; s.onerror = function () { reject(new Error('无法加载 ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadData() {
    if (location.protocol === 'file:') {            // 双击打开：浏览器禁止 fetch 本地 JSON
      return loadScript('data/sentences.js').then(function () { source = 'js'; return window.TRANSLATE_DATA; });
    }
    return fetch('data/sentences.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) { source = 'json'; return d; }).catch(function () {
      return loadScript('data/sentences.js').then(function () { source = 'js'; return window.TRANSLATE_DATA; });
    });
  }

  /* ---------- 2. 牌组与出题 ---------- */
  var DIFF_NAME = { 1: '入门', 2: '进阶', 3: '挑战' };
  function allDecks() {
    var list = [{ id: 'all', name: '全部题目', desc: '所有牌组混在一起练', virtual: true }];
    DATA.decks.forEach(function (d) { list.push(d); });
    list.push({ id: 'wrong', name: '错题', desc: '答错的句子；之后连续答对 ' + S.WRONG_CLEAR + ' 次才会移出', virtual: true });
    list.push({ id: 'fav', name: '收藏', desc: '你收藏的句子', virtual: true });
    return list;
  }
  function deckById(id) { return allDecks().filter(function (d) { return d.id === id; })[0] || allDecks()[1]; }
  function deckIds(deckId, ignoreDiff) {
    var list = DATA.sentences;
    if (deckId === 'wrong') list = list.filter(function (s) { return s.id in st.wrong; });
    else if (deckId === 'fav') list = list.filter(function (s) { return st.fav[s.id]; });
    else if (deckId !== 'all') list = list.filter(function (s) { return s.deck === deckId; });
    if (!ignoreDiff && st.settings.diff) list = list.filter(function (s) { return s.difficulty === st.settings.diff; });
    if (!ignoreDiff && deckId === 'pat' && st.settings.patSub) list = list.filter(function (s) { return s.subgroup === st.settings.patSub; });
    return list.map(function (s) { return s.id; });
  }
  function weight(id) { var it = st.items[id]; return (!it || !it.last) ? 3 : 1; }   // 没练过或上次答错的更容易被抽到
  function pickRandom(queue, avoid) {
    var pool = queue.filter(function (id) { return avoid.indexOf(id) < 0; });
    if (!pool.length) pool = queue;
    var total = 0; pool.forEach(function (id) { total += weight(id); });
    var r = Math.random() * total;
    for (var i = 0; i < pool.length; i++) { r -= weight(pool[i]); if (r <= 0) return pool[i]; }
    return pool[pool.length - 1];
  }
  function recent() { return [cur.id].concat(hist.slice(-4)); }

  function loadQuestion(id) {
    var queue = deckIds(st.deck);
    cur = { id: id, phase: 'answer', res: null, qidx: Math.max(0, queue.indexOf(id)), vals: [], hintOpen: false, left: {} };
    if (id) { st.pos[st.deck] = id; S.save(); }
    closeModal(true);
    render();
  }
  function startDeck(deckId) {
    st.deck = deckId; hist = [];
    var queue = deckIds(deckId);
    var id = null;
    if (queue.length) {
      if (st.settings.mode === 'rand') id = pickRandom(queue, []);
      else id = queue.indexOf(st.pos[deckId]) >= 0 ? st.pos[deckId] : queue[0];
    }
    S.save();
    loadQuestion(id);
  }
  function goNext(random) {
    var queue = deckIds(st.deck);
    if (!queue.length) return startDeck('all');
    if (cur.id) hist.push(cur.id);
    var id;
    if (random || st.settings.mode === 'rand') id = pickRandom(queue, recent());
    else {
      var i = queue.indexOf(cur.id);
      id = i >= 0 ? queue[(i + 1) % queue.length] : queue[cur.qidx % queue.length];   // 当前题已移出队列时，原位置的新题就是下一题
    }
    loadQuestion(id);
  }
  function goPrev() {
    var queue = deckIds(st.deck);
    if (!queue.length) return;
    var id;
    if (hist.length) id = hist.pop();
    else {
      var i = queue.indexOf(cur.id);
      id = queue[((i >= 0 ? i : cur.qidx) - 1 + queue.length) % queue.length];
    }
    if (queue.indexOf(id) < 0) id = queue[0];
    loadQuestion(id);
  }

  /* ---------- 3. 渲染 ---------- */
  function deckStats(deckId) {
    var ids = deckIds(deckId, true), a = 0, c = 0, tried = 0;
    ids.forEach(function (id) { var it = st.items[id]; if (it && it.a) { a += it.a; c += it.c; tried++; } });
    return { total: ids.length, answered: a, right: c, wrong: a - c, tried: tried, rate: a ? Math.round(c / a * 100) : null };
  }
  function statsHTML() {
    var s = deckStats(st.deck);
    return '<div class="stat g"><b data-k="right">' + s.right + '</b><small>已答对</small></div>' +
           '<div class="stat r"><b data-k="wrong">' + s.wrong + '</b><small>已答错</small></div>' +
           '<div class="stat p"><b data-k="rate">' + (s.rate == null ? '—' : s.rate + '%') + '</b><small>实时正确率</small></div>';
  }
  function updateChrome() {
    var dk = $('#toolTheme'), eff = effectiveTheme();
    dk.querySelector('.tl').textContent = eff === 'dark' ? '浅色' : '深色';
    dk.querySelector('span[aria-hidden]').textContent = eff === 'dark' ? '☀️' : '🌙';
    $('#toolVoice .tl').textContent = st.settings.voice === 'gb' ? '英音' : '美音';
    $('#toolPopup').setAttribute('aria-pressed', String(!!st.settings.popup));
    $('#toolZh').setAttribute('aria-pressed', String(!!st.settings.showZh));
    var fs = $('#toolFull');
    fs.hidden = !(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    var isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
    fs.lastChild.textContent = isFull ? ' 退出全屏' : ' 全屏';
  }
  function effectiveTheme() {
    if (st.settings.theme) return st.settings.theme;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTheme() {
    if (st.settings.theme) document.documentElement.setAttribute('data-theme', st.settings.theme);
    else document.documentElement.removeAttribute('data-theme');
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt) mt.setAttribute('content', effectiveTheme() === 'dark' ? '#0f1220' : '#f6f7fb');
  }

  function prevLineHTML() {
    var l = st.last; if (!l || !BYID[l.id] || l.id === cur.id) return '';
    var s = BYID[l.id];
    return '<div class="prevline"><span class="mk ' + (l.ok ? 'ok' : 'no') + '">' + (l.ok ? '✓' : '✗') + '</span>' +
      '<span class="pen">' + esc(s.en) + '</span>' + (st.settings.showZh ? '<span>' + esc(s.zh) + '</span>' : '') + '</div>';
  }

  function render() {
    var queue = deckIds(st.deck);
    var deck = deckById(st.deck);
    if (!cur.id || !BYID[cur.id]) {
      app.innerHTML = headHTML(deck, queue) + '<div class="card empty"><p>' +
        (st.deck === 'wrong' ? '错题本是空的，太棒了！' : st.deck === 'fav' ? '还没有收藏的句子。' : '这个牌组（加上当前的难度筛选）没有题目。') +
        '</p><button class="btn btn-primary" data-act="deck-all">回到「全部题目」</button></div>';
      updateChrome(); return;
    }
    var s = BYID[cur.id];
    var reveal = cur.phase === 'reveal';
    var blanks = s.tokens.map(function (t, i) {
      var cls = 'blank', val = cur.vals[i] || '', n = Math.max(t.w.length, val.length);
      var ro = '';
      if (reveal && cur.res) {
        var r = cur.res.tokens[i];
        cls += r.ok ? ' ok' : (r.user ? ' bad' : ' miss'); ro = ' readonly tabindex="-1"';
        val = r.ok ? t.w : (r.user || '');
      }
      return '<span class="' + cls + '" style="--n:' + n + '"><input type="text" data-i="' + i + '" value="' + esc(val) + '"' + ro +
        ' placeholder=" " inputmode="text" enterkeyhint="done" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"' +
        ' aria-label="第 ' + (i + 1) + ' 个词，共 ' + s.tokens.length + ' 个"></span>';
    }).join('');
    var fav = !!st.fav[s.id];
    var att = deckStats(st.deck).tried;
    var idx = queue.indexOf(s.id);
    var progText = st.settings.mode === 'rand' ? '随机 · 已练 ' + att + '/' + queue.length : '第 ' + (idx + 1) + '/' + queue.length + ' 题 · 已练 ' + att;
    var inlineReveal = reveal && !st.settings.popup;
    app.innerHTML = headHTML(deck, queue, progText, att / queue.length) +
      '<section class="card" id="qcard">' + prevLineHTML() +
      '<div class="meta"><span class="chip d' + s.difficulty + '">' + DIFF_NAME[s.difficulty] + '</span>' +
      '<span class="chip">' + esc(deckLabel(s)) + '</span>' +
      (s.subgroup ? '<span class="chip sub">' + esc(s.subgroup) + '</span>' : '') +
      (s.bank_expr ? '<span class="chip" title="对应「万能表达」库里的表达">📚 ' + esc(s.bank_expr) + '</span>' : '') + '</div>' +
      (s.pattern && st.settings.showPattern !== false && !reveal ? patternLineHTML(s) : '') +
      '<div class="zh" lang="zh-CN">' + esc(s.zh) + '</div>' +
      hintPanelHTML(s, !cur.hintOpen) +
      '<div class="blanks" id="blanks" role="group" aria-label="英文逐词作答">' + blanks + '</div>' +
      '<div class="stats" id="stats" aria-live="polite">' + statsHTML() + '</div>' +
      '<div class="actions">' +
      '<button class="btn" data-act="prev"' + (queue.length > 1 || hist.length ? '' : ' disabled') + '>上一题</button>' +
      '<button class="btn" data-act="skip"' + (reveal ? ' disabled' : '') + '>跳过<small>空格</small></button>' +
      '<button class="btn" data-act="speak">朗读</button>' +
      '<button class="btn' + (cur.hintOpen ? ' on' : '') + '" data-act="hint" aria-pressed="' + !!cur.hintOpen + '"' + (reveal ? ' disabled' : '') + '>提示<small>H</small></button>' +
      '<button class="btn btn-primary" data-act="submit">' + (reveal ? '查看答案' : '提交') + '<small>Enter</small></button>' +
      '<button class="btn' + (fav ? ' on' : '') + '" data-act="fav" aria-pressed="' + fav + '">' + (fav ? '★ 已收藏' : '☆ 收藏') + '</button>' +
      '<button class="btn" data-act="next">下一题</button>' +
      '</div></section>' +
      (inlineReveal ? '<section class="reveal inline" id="reveal">' + revealHTML(s) + '</section>' : '');
    updateChrome();
    if (reveal && st.settings.popup) openReveal(s);
    else if (!reveal && !(coarse && !cur.touched && firstRender)) focusBlank(0);
    firstRender = false;
    if (!reveal) paintAllLive();
  }
  var firstRender = true;

  function hintPanelHTML(s, hidden) {
    var words = (s.hint_words || []).map(function (w) {
      return '<li><span class="hz" lang="zh-CN">' + esc(w.zh) + '</span><span class="arr" aria-hidden="true">→</span><span class="he">' + esc(w.en) + '</span></li>';
    }).join('');
    return '<div class="hint-panel" id="hintPanel"' + (hidden ? ' hidden' : '') + '>' +
      (s.pattern ? '<h3>句型</h3><p class="hint-pattern"><span class="pat-en">' + esc(s.pattern) + '</span><span class="pat-zh" lang="zh-CN">' + esc(s.pattern_zh || '') + '</span></p>' : '') +
      '<h3>句子主干</h3><p class="hint-core" lang="zh-CN">' + esc(s.hint_core || '') + '</p>' +
      '<h3>重要词汇</h3><ul class="hint-words">' + words + '</ul></div>';
  }

  /* 写作句型：题目下方的句型行、答案区的句型框、在例句里高亮句型用到的词 */
  function patternLineHTML(s) {
    return '<div class="pattern-line" id="patternLine"><span class="pl-tag">句型</span><span class="pat-en">' + esc(s.pattern) + '</span>' +
      '<span class="pat-zh" lang="zh-CN">' + esc(s.pattern_zh || '') + '</span></div>';
  }
  function patternBoxHTML(s) {
    return '<div class="pattern-box" id="patternBox"><span class="pl-tag">句型 · ' + esc(s.subgroup || '') + '</span>' +
      '<div class="pat-en">' + esc(s.pattern) + '</div><div class="pat-zh" lang="zh-CN">' + esc(s.pattern_zh || '') + '</div></div>';
  }
  var PAT_STOP = { a: 1, an: 1, the: 1, sb: 1, sth: 1, x: 1, y: 1 };
  function patternWordSet(s) {
    var set = {};
    (s.pattern || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").split(/[^a-z'-]+/).forEach(function (w) { if (w && !PAT_STOP[w]) set[w] = 1; });
    return set;
  }
  function inPattern(set, w) { return !!set[w.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, '')]; }
  function subgroupsOf() { var d = DATA.decks.filter(function (x) { return x.id === 'pat'; })[0]; return (d && d.subgroups) || []; }

  function deckLabel(s) { var d = DATA.decks.filter(function (x) { return x.id === s.deck; })[0]; return d ? d.name : ''; }
  function headHTML(deck, queue, progText, frac) {
    return '<div class="prog"><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round((frac || 0) * 100) + '"><i style="width:' + Math.round((frac || 0) * 100) + '%"></i></div>' +
      '<span>' + esc(progText || '') + '</span></div>' +
      '<div class="deckrow"><button class="deck-btn" data-act="decks" aria-haspopup="dialog">' + esc(deck.name) + ' <span aria-hidden="true">▾</span></button>' +
      '<button class="mode-btn" data-act="mode" title="切换出题顺序">' + (st.settings.mode === 'rand' ? '🔀 随机' : '➡️ 顺序') + '</button>' +
      (deck.id === 'pat' ? '<label class="sub-pick"><span class="sr-only">子类</span><select id="patSub" aria-label="写作句型子类">' +
        '<option value="">全部子类（' + (deck.count || 0) + '）</option>' +
        subgroupsOf().map(function (g) { return '<option value="' + esc(g.name) + '"' + (st.settings.patSub === g.name ? ' selected' : '') + '>' + esc(g.name) + '（' + g.count + '）</option>'; }).join('') +
        '</select></label>' : '') +
      (subgroupsOf().length ? '<button class="list-btn" data-act="patlist" title="浏览全部写作句型">📖 句型列表</button>' : '') +
      '<span class="timer" id="timer" title="本次练习用时">⏱ ' + fmt(sessionSeconds) + '</span></div>';
  }

  /* 答案区：词卡按“句子成分”分组 */
  var GROUP_HUE = { 主语: 215, 谓语: 145, 宾语: 28, 状语: 275, 定语: 175, 补语: 330, 表语: 15, 同位语: 200, 插入语: 0, 连词: 245, 分句: 235 };
  function hue(label) {
    if (GROUP_HUE[label] != null) return GROUP_HUE[label];
    if (/从句$/.test(label)) return 50;
    if (/^(形式|真正)/.test(label)) return 100;
    if (/宾语$/.test(label)) return 28;
    return 250;
  }
  function revealHTML(s) {
    var res = cur.res, nWrong = s.tokens.length - res.nOk;
    var banner = res.correct
      ? '<div class="banner ok">✓ 全部正确<small>' + res.nOk + '/' + s.tokens.length + ' 词</small></div>'
      : '<div class="banner no">✗ 还差一点<small>答对 ' + res.nOk + '/' + s.tokens.length + ' 词</small></div>';
    var pset = s.pattern ? patternWordSet(s) : {};
    var groups = s.groups.map(function (g) {
      var cards = '';
      for (var i = g.from; i <= g.to; i++) {
        var t = s.tokens[i], r = res.tokens[i];
        cards += '<div class="wc ' + (r.ok ? 'ok' : 'no') + (s.pattern && inPattern(pset, t.w) ? ' in-pat' : '') + '" data-i="' + i + '">' +
          (st.settings.showIpa ? '<div class="ipa">/' + esc(t.ipa) + '/</div>' : '') +
          (r.ok ? '' : '<div class="mine">' + (r.user ? esc(r.user) : '（未填）') + '</div>') +
          '<div class="wd">' + esc(t.w) + '</div>' +
          '<span class="pos p-' + esc(t.pos) + '">' + esc(t.pos) + '</span>' +
          (st.settings.showZh ? '<div class="gl" lang="zh-CN">' + esc(t.gloss_zh) + '</div>' : '') + '</div>';
      }
      return '<div class="grp" style="--gh:' + hue(g.label) + '"><span class="grp-lab">' + esc(g.label) + '</span><div class="wcards">' + cards + '</div></div>';
    }).join('');
    var bars = '';
    var seed = hash(s.id), n = 44;
    for (var k = 0; k < n; k++) { seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0; var hgt = 22 + (seed % 78); bars += '<i style="height:' + hgt + '%"></i>'; }
    var fav = !!st.fav[s.id];
    var usedHint = !!(st.hints && st.hints[s.id]);
    if (usedHint) banner = banner.replace('</div>', '<span class="chip hint-used">已用提示</span></div>');
    return banner + (s.pattern ? patternBoxHTML(s) : '') +
      '<div class="groups" id="groups">' + groups + '</div>' +
      (st.settings.showZh ? '<div class="trans" lang="zh-CN"><b>' + esc(s.zh) + '</b></div>' : '') +
      (s.bank_expr ? '<a class="bank" href="../index.html#/study">📚 万能表达：' + esc(s.bank_expr) + ' → 去学习页复习</a>' : '') +
      '<details class="note"><summary>句子解析</summary><p lang="zh-CN">' + esc(s.note) + '</p></details>' +
      '<div class="audio"><button class="play" data-act="speak" aria-label="播放朗读">▶</button><div class="wave" id="wave" aria-hidden="true">' + bars + '</div>' +
      '<select class="rate" id="rate" aria-label="语速">' + [0.75, 1, 1.25].map(function (r) { return '<option value="' + r + '"' + (Number(st.settings.rate) === r ? ' selected' : '') + '>' + r + '×</option>'; }).join('') + '</select></div>' +
      '<div class="btn-row"><button class="btn" data-act="redo">重新听写</button><button class="btn" data-act="random">随机题</button>' +
      '<button class="btn' + (fav ? ' on' : '') + '" data-act="fav" aria-pressed="' + fav + '">' + (fav ? '★ 已收藏' : '☆ 收藏') + '</button>' +
      '<button class="btn btn-primary" data-act="done">完成该题<small>Enter</small></button></div>';
  }

  /* ---------- 4. 输入处理 ---------- */
  function inputs() { return $$('#blanks input'); }
  function focusBlank(i, atEnd) {
    var ins = inputs(); if (!ins.length) return;
    i = Math.max(0, Math.min(ins.length - 1, i));
    var el = ins[i]; el.focus();
    var n = el.value.length; try { el.setSelectionRange(atEnd === false ? 0 : n, atEnd === false ? 0 : n); } catch (e) { /* 忽略 */ }
  }
  function readVals() { cur.vals = inputs().map(function (el) { return el.value; }); return cur.vals; }
  function widen(el) {
    var tok = BYID[cur.id].tokens[Number(el.dataset.i)];
    el.parentNode.style.setProperty('--n', Math.max(tok.w.length, el.value.length));
  }

  function followingOf(i) {
    var toks = BYID[cur.id].tokens;
    return toks.slice(i + 1).map(function (t) { return t.w; });
  }
  function paintBlank(el, committed) {
    var wrap = el.parentNode;
    wrap.classList.remove('live-ok', 'live-bad');
    wrap.removeAttribute('data-live');
    if (cur.phase !== 'answer' || !st.settings.liveCheck) return;
    var i = Number(el.dataset.i);
    var stt = M.liveStatus(BYID[cur.id].tokens[i].w, el.value, followingOf(i), !!committed);
    wrap.setAttribute('data-live', stt);
    if (stt === 'ok') wrap.classList.add('live-ok');
    else if (stt === 'bad') wrap.classList.add('live-bad');
  }
  function paintAllLive() {
    if (cur.phase !== 'answer') return;
    var active = document.activeElement;
    inputs().forEach(function (el) {
      var i = Number(el.dataset.i);
      var committed = !!(cur.left && cur.left[i]) && el !== active;
      paintBlank(el, committed);
    });
  }
  function leaveBlank(i) {
    if (!cur.left) cur.left = {};
    cur.left[i] = 1;
    var el = inputs()[i];
    if (el) paintBlank(el, true);
  }

  function toggleHint() {
    if (!cur.id || cur.phase !== 'answer') return;
    cur.hintOpen = !cur.hintOpen;
    if (cur.hintOpen) S.useHint(cur.id);
    var panel = $('#hintPanel');
    if (panel) panel.hidden = !cur.hintOpen;
    $$('[data-act="hint"]').forEach(function (b) {
      b.classList.toggle('on', cur.hintOpen);
      b.setAttribute('aria-pressed', String(!!cur.hintOpen));
    });
  }

  app.addEventListener('input', function (e) {
    var el = e.target; if (!el.matches || !el.matches('#blanks input')) return;
    cur.touched = true;
    var v = el.value, i = Number(el.dataset.i);
    if (/\s/.test(v)) {                                   // 输入了空格（或粘贴了多个词）：拆开，依次填到后面的空格
      var parts = v.trim().split(/\s+/).filter(Boolean);
      var ins = inputs();
      if (!parts.length) { el.value = ''; widen(el); focusBlank(i + 1); return; }
      var endsSpace = /\s$/.test(v);
      parts.forEach(function (p, k) { if (ins[i + k]) { ins[i + k].value = p; widen(ins[i + k]); if (k < parts.length - 1 || endsSpace) leaveBlank(i + k); else paintBlank(ins[i + k], false); } });
      var last = Math.min(ins.length - 1, i + parts.length - 1);
      if (endsSpace || parts.length > 1) focusBlank(Math.min(ins.length - 1, last + (endsSpace ? 1 : 0)));
      else focusBlank(last);
      return;
    }
    widen(el);
    paintBlank(el, false);
  });

  app.addEventListener('keydown', function (e) {
    var el = e.target; if (!el.matches || !el.matches('#blanks input')) return;
    var i = Number(el.dataset.i);
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); if (cur.phase === 'answer') submit(); else if (!st.settings.popup) finish(); return; }
    if (cur.phase !== 'answer') return;
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); leaveBlank(i); focusBlank(i + 1); return; }
    if (e.key === 'Backspace' && el.value === '' ) { e.preventDefault(); focusBlank(i - 1); return; }
    if (e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0 && i > 0) { e.preventDefault(); focusBlank(i - 1); return; }
    if (e.key === 'ArrowRight' && el.selectionStart === el.value.length && i < inputs().length - 1) { e.preventDefault(); focusBlank(i + 1, false); return; }
  });
  // 部分安卓输入法的 Backspace 不触发 keydown，用 beforeinput 兜底
  app.addEventListener('beforeinput', function (e) {
    var el = e.target; if (!el.matches || !el.matches('#blanks input') || cur.phase !== 'answer') return;
    if (e.inputType === 'deleteContentBackward' && el.value === '' && Number(el.dataset.i) > 0) { e.preventDefault(); leaveBlank(Number(el.dataset.i)); focusBlank(Number(el.dataset.i) - 1); }
  });
  app.addEventListener('focusout', function (e) {
    var el = e.target; if (!el.matches || !el.matches('#blanks input') || cur.phase !== 'answer') return;
    leaveBlank(Number(el.dataset.i));
  });
  app.addEventListener('focusin', function (e) {
    var el = e.target; if (!el.matches || !el.matches('#blanks input') || cur.phase !== 'answer') return;
    paintBlank(el, false);
  });
  app.addEventListener('compositionend', function (e) {
    var el = e.target; if (!el.matches || !el.matches('#blanks input') || cur.phase !== 'answer') return;
    paintBlank(el, false);
  });

  /* ---------- 提交 / 完成 ---------- */
  function submit() {
    if (cur.phase === 'reveal') { var s0 = BYID[cur.id]; if (st.settings.popup) openReveal(s0); return; }
    var s = BYID[cur.id], vals = readVals();
    if (!vals.some(function (v) { return M.norm(v); })) { toast('先写点什么吧，或者点“跳过”'); focusBlank(0); return; }
    var res = M.align(s.tokens.map(function (t) { return t.w; }), vals);
    cur.res = res; cur.phase = 'reveal';
    S.record(s.id, res.correct);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    render();
    var r = $('#reveal'); if (r) r.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    if (st.settings.autoSpeak) speak(s);
    if (!st.settings.popup) app.focus({ preventScroll: true });
  }
  function finish() { stopSpeak(); goNext(false); }
  function redo() { stopSpeak(); closeModal(true); cur.phase = 'answer'; cur.res = null; cur.vals = []; render(); }

  /* ---------- 5. 朗读 ---------- */
  var TTS = { ok: 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function', voices: [], raf: 0, t0: 0 };
  function loadVoices() { try { TTS.voices = speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); }); } catch (e) { TTS.voices = []; } }
  if (TTS.ok) { loadVoices(); try { speechSynthesis.addEventListener('voiceschanged', loadVoices); } catch (e) { /* 旧浏览器 */ } }
  function pickVoice() {
    var want = st.settings.voice === 'gb' ? 'en-gb' : 'en-us';
    var norm = function (v) { return v.lang.replace('_', '-').toLowerCase(); };
    return TTS.voices.filter(function (v) { return norm(v) === want; })[0] || TTS.voices.filter(function (v) { return norm(v).indexOf(want) === 0; })[0] || null;
  }
  function stopSpeak() {
    if (TTS.ok) { try { speechSynthesis.cancel(); } catch (e) { /* 忽略 */ } }
    cancelAnimationFrame(TTS.raf); clearWave();
  }
  function clearWave() {
    $$('#wave i').forEach(function (b) { b.classList.remove('on'); });
    $$('.wc.speaking').forEach(function (w) { w.classList.remove('speaking'); });
  }
  function waveProgress(frac) {
    var bars = $$('#wave i'); var n = Math.round(frac * bars.length);
    bars.forEach(function (b, k) { b.classList.toggle('on', k < n); });
  }
  function speak(s) {
    s = s || BYID[cur.id];
    if (!s) return;
    if (!TTS.ok) { toast('当前浏览器不支持朗读'); return; }
    stopSpeak();
    var u = new SpeechSynthesisUtterance(s.en);
    u.lang = st.settings.voice === 'gb' ? 'en-GB' : 'en-US';
    var v = pickVoice(); if (v) u.voice = v;
    u.rate = Number(st.settings.rate) || 1;
    var offs = [], pos = 0;
    s.tokens.forEach(function (t, i) { offs.push(pos); pos += t.w.length + 1; });
    u.onboundary = function (ev) {
      if (typeof ev.charIndex !== 'number') return;
      var k = 0; for (var i = 0; i < offs.length; i++) if (offs[i] <= ev.charIndex) k = i;
      $$('.wc.speaking').forEach(function (w) { w.classList.remove('speaking'); });
      var w = $('.wc[data-i="' + k + '"]'); if (w) w.classList.add('speaking');
    };
    var est = Math.max(1.2, s.en.length * 0.07 / u.rate) * 1000;     // 没有真实进度时，用估算时长驱动波形
    TTS.t0 = performance.now();
    (function tick() {
      var f = (performance.now() - TTS.t0) / est;
      waveProgress(Math.min(f, 0.98));
      if (f < 1.6) TTS.raf = requestAnimationFrame(tick);
    })();
    u.onend = u.onerror = function () { cancelAnimationFrame(TTS.raf); waveProgress(1); setTimeout(clearWave, 350); };
    try { speechSynthesis.speak(u); } catch (e) { toast('朗读失败'); }
  }

  /* ---------- 6. 弹层 ---------- */
  function openModal(kind, title, bodyHTML) {
    lastFocus = document.activeElement; openModalKind = kind;
    modalRoot.innerHTML = '<div class="modal" data-act="backdrop"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="sheet-h"><h2>' + esc(title) + '</h2><button class="x" data-act="close" aria-label="关闭">✕</button></div>' + bodyHTML + '</div></div>';
    var f = $('.sheet .x', modalRoot); if (f) f.focus();
  }
  function closeModal(silent) {
    if (!openModalKind) return;
    openModalKind = null; modalRoot.innerHTML = '';
    if (!silent && lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* 忽略 */ } }
  }
  function openReveal(s) { openModal('reveal', '答案', '<div class="reveal">' + revealHTML(s) + '</div>'); $('.sheet .x', modalRoot).blur(); }
  function openDecks() {
    var body = allDecks().map(function (d) {
      var ds = deckStats(d.id);
      var frac = ds.total ? Math.round(ds.tried / ds.total * 100) : 0;
      return '<button class="deck-item' + (d.id === st.deck ? ' cur' : '') + '" data-act="pick-deck" data-deck="' + d.id + '"><div class="t"><span>' + esc(d.name) + '</span><span>' + ds.total + ' 句</span></div>' +
        '<div class="s">' + esc(d.desc || '') + '</div><div class="bar"><i style="width:' + frac + '%"></i></div>' +
        '<div class="s" style="margin:4px 0 0">已练 ' + ds.tried + '/' + ds.total + (ds.rate == null ? '' : ' · 正确率 ' + ds.rate + '%') + '</div></button>' +
        (d.subgroups ? '<div class="sub-chips" role="group" aria-label="按子类练习写作句型">' +
          '<button class="chip' + (st.deck === 'pat' && !st.settings.patSub ? ' on' : '') + '" data-act="pick-sub" data-sub="">全部 ' + d.count + '</button>' +
          d.subgroups.map(function (g) { return '<button class="chip' + (st.deck === 'pat' && st.settings.patSub === g.name ? ' on' : '') + '" data-act="pick-sub" data-sub="' + esc(g.name) + '">' + esc(g.name) + ' ' + g.count + '</button>'; }).join('') +
          '<button class="chip" data-act="patlist">📖 句型列表</button></div>' : '');
    }).join('');
    openModal('decks', '选择牌组', body);
  }
  function sw(act, on, label, hint) {
    return '<div class="row"><label>' + label + (hint ? '<small>' + hint + '</small>' : '') + '</label><button class="sw" role="switch" data-act="' + act + '" aria-pressed="' + on + '" aria-label="' + label + '"></button></div>';
  }
  function seg(act, opts, curVal) {
    return '<div class="seg">' + opts.map(function (o) { return '<button data-act="' + act + '" data-v="' + o[0] + '" aria-pressed="' + (String(curVal) === String(o[0])) + '">' + o[1] + '</button>'; }).join('') + '</div>';
  }
  function openSettings() {
    var s = st.settings;
    var body = '<div class="row"><label>出题顺序<small>顺序：按牌组里的顺序；随机：优先抽没练过、上次答错的</small></label>' + seg('set-mode', [['seq', '顺序'], ['rand', '随机']], s.mode) + '</div>' +
      '<div class="row"><label>难度筛选</label>' + seg('set-diff', [[0, '全部'], [1, '入门'], [2, '进阶'], [3, '挑战']], s.diff) + '</div>' +
      '<div class="row"><label>朗读语速</label>' + seg('set-rate', [[0.75, '0.75×'], [1, '1×'], [1.25, '1.25×']], Number(s.rate)) + '</div>' +
      sw('set-autospeak', !!s.autoSpeak, '提交后自动朗读') + sw('set-ipa', !!s.showIpa, '答案里显示音标', '音标来自 CMU 发音词典（美式）') +
      sw('set-live', s.liveCheck !== false, '实时判对错', '输入时立刻用绿色/红色标出对错；未写完且仍可能对时先不标色。默认开启。对错统计仍只在提交后更新。') +
      sw('set-pattern', s.showPattern !== false, '显示句型', '写作句型题：在题目下方显示要用的句型。关掉后只在提示和答案里出现。默认开启。') +
      sw('set-zh', !!s.showZh, '显示中文释义和译文', '与顶部“中文”开关相同') + sw('set-popup', !!s.popup, '答案弹窗', '与顶部“答案弹窗”开关相同') +
      '<h3 style="margin:18px 0 6px">学习数据</h3><p class="muted" style="margin:0 0 8px;font-size:.88rem">进度只保存在这台设备的这个浏览器里。换设备前请先导出，再到新设备上导入。</p>' +
      '<div class="btn-row"><button class="btn" data-act="export">导出进度</button><button class="btn" data-act="import">导入进度</button>' +
      '<button class="btn" data-act="reset-deck">清除本牌组统计</button><button class="btn" data-act="reset-all" style="color:var(--bad)">清空全部</button></div>' +
      '<input type="file" id="importFile" accept="application/json,.json" hidden>' +
      '<h3 style="margin:18px 0 6px">快捷键</h3><table class="keys">' +
      '<tr><td><kbd>空格</kbd></td><td>在空格里：跳到下一个词；不在空格里：跳过本题</td></tr>' +
      '<tr><td><kbd>Backspace</kbd></td><td>空格为空时：回到上一个词</td></tr>' +
      '<tr><td><kbd>H</kbd> / <kbd>Alt</kbd>+<kbd>H</kbd></td><td>打开或关闭提示（句子主干和重要词汇）。在空格里输入时请用 Alt+H</td></tr>' +
      '<tr><td><kbd>Enter</kbd></td><td>提交；答案出来后：完成该题并进入下一题</td></tr>' +
      '<tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>在空格里：光标到头后换格</td></tr>' +
      '<tr><td><kbd>Alt</kbd>+<kbd>←</kbd> <kbd>→</kbd></td><td>上一题 / 下一题</td></tr>' +
      '<tr><td><kbd>Alt</kbd>+<kbd>L</kbd></td><td>朗读</td></tr>' +
      '<tr><td><kbd>R</kbd> <kbd>N</kbd> <kbd>F</kbd></td><td>答案出来后：重新听写 / 随机题 / 收藏</td></tr>' +
      '<tr><td><kbd>P</kbd></td><td>打开句型列表（写作句型 300）</td></tr>' +
      '<tr><td><kbd>Esc</kbd></td><td>关闭弹层</td></tr></table>' +
      '<p class="muted" style="font-size:.8rem;margin-top:14px">判分：不分大小写、忽略标点；don\'t / do not、colour / color 等都算对。音标：CMU 发音词典（美式）转 IPA。</p>';
    openModal('settings', '设置', body);
  }

  /* 句型列表：搜索 + 子类筛选 + 朗读例句 + 跳去练习 */
  function openPatternList() {
    var items = DATA.sentences.filter(function (s) { return s.deck === 'pat'; });
    if (!items.length) return;
    var subs = subgroupsOf();
    var body = '<div class="pl-tools"><input type="search" id="plSearch" placeholder="搜索句型、例句或中文…" aria-label="搜索句型" autocomplete="off">' +
      '<select id="plSub" aria-label="按子类筛选"><option value="">全部子类（' + items.length + '）</option>' +
      subs.map(function (g) { return '<option value="' + esc(g.name) + '">' + esc(g.name) + '（' + g.count + '）</option>'; }).join('') + '</select></div>' +
      '<p class="pl-count muted" id="plCount" aria-live="polite"></p><ol class="pl-list" id="plList">' +
      items.map(function (s) {
        var it = st.items[s.id];
        var mark = it && it.a ? (it.last ? '<span class="pl-mk ok" title="上次答对">✓</span>' : '<span class="pl-mk no" title="上次答错">✗</span>') : '';
        return '<li class="pl-item" data-id="' + s.id + '" data-sub="' + esc(s.subgroup) + '" data-q="' + esc((s.pattern + ' ' + s.pattern_zh + ' ' + s.en + ' ' + s.zh + ' ' + s.subgroup).toLowerCase()) + '">' +
          '<div class="pl-h"><span class="pat-en">' + esc(s.pattern) + '</span>' + mark + '<span class="chip sub">' + esc(s.subgroup) + '</span></div>' +
          '<div class="pat-zh" lang="zh-CN">' + esc(s.pattern_zh) + '</div>' +
          '<div class="pl-ex"><span class="pl-en">' + esc(s.en) + '</span>' + (st.settings.showZh ? '<span class="pl-zh" lang="zh-CN">' + esc(s.zh) + '</span>' : '') + '</div>' +
          '<div class="pl-btns"><button class="btn sm" data-act="pl-speak" data-id="' + s.id + '" aria-label="朗读例句">🔊 朗读</button>' +
          '<button class="btn sm btn-primary" data-act="pl-go" data-id="' + s.id + '">练这句 →</button></div></li>';
      }).join('') + '</ol>';
    openModal('patlist', '写作句型列表', body);
    var sel = $('#plSub'); if (sel && st.deck === 'pat' && st.settings.patSub) sel.value = st.settings.patSub;
    filterPatternList();
    var q = $('#plSearch'); if (q && !coarse) q.focus();
  }
  function filterPatternList() {
    var q = (($('#plSearch') || {}).value || '').trim().toLowerCase(), sub = ($('#plSub') || {}).value || '';
    var terms = q.split(/\s+/).filter(Boolean), n = 0;
    $$('#plList .pl-item').forEach(function (li) {
      var hay = li.getAttribute('data-q');
      var ok = (!sub || li.getAttribute('data-sub') === sub) && terms.every(function (t) { return hay.indexOf(t) >= 0; });
      li.hidden = !ok; if (ok) n++;
    });
    var c = $('#plCount'); if (c) c.textContent = n ? '共 ' + n + ' 条' : '没有找到匹配的句型';
  }
  function practisePattern(id) {
    var s = BYID[id]; if (!s) return;
    st.deck = 'pat';
    if (st.settings.patSub && st.settings.patSub !== s.subgroup) st.settings.patSub = '';
    if (st.settings.diff && st.settings.diff !== s.difficulty) { st.settings.diff = 0; toast('已取消难度筛选，方便练这句'); }
    hist = []; S.save();
    loadQuestion(id);
  }

  function doExport() {
    var blob = new Blob([S.exportJSON()], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    var d = new Date(); a.download = 'pte-translate-progress-' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('已导出进度文件');
  }
  function doImport(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        if (!confirm('导入会替换现在的听写进度，确定吗？')) return;
        S.importJSON(String(fr.result)); st = S.get(); applyTheme(); startDeck(st.deck); toast('导入成功');
      } catch (e) { toast('导入失败：' + e.message); }
    };
    fr.readAsText(file);
  }

  /* ---------- 点击事件（事件委托） ---------- */
  function onAct(act, el, e) {
    switch (act) {
      case 'prev': goPrev(); break;
      case 'next': goNext(false); break;
      case 'skip': if (cur.phase === 'answer') goNext(false); break;
      case 'random': stopSpeak(); goNext(true); break;
      case 'submit': submit(); break;
      case 'hint': toggleHint(); break;
      case 'speak': speak(); if (cur.phase === 'answer') focusBlank(firstEmpty()); break;
      case 'fav':
        var on = S.toggleFav(cur.id); toast(on ? '已收藏' : '已取消收藏');
        $$('[data-act="fav"]').forEach(function (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '★ 已收藏' : '☆ 收藏'; });
        break;
      case 'redo': redo(); break;
      case 'done': finish(); break;
      case 'decks': openDecks(); break;
      case 'deck-all': startDeck('all'); break;
      case 'pick-deck': startDeck(el.dataset.deck); break;
      case 'mode': st.settings.mode = st.settings.mode === 'rand' ? 'seq' : 'rand'; S.save(); toast(st.settings.mode === 'rand' ? '随机出题' : '顺序出题'); render(); break;
      case 'close': closeModal(); break;
      case 'backdrop': if (e.target === el) closeModal(); break;
      case 'set-mode': st.settings.mode = el.dataset.v; S.save(); openSettings(); render(); break;
      case 'set-diff': st.settings.diff = Number(el.dataset.v); S.save(); startDeck(st.deck); openSettings(); break;
      case 'set-rate': st.settings.rate = Number(el.dataset.v); S.save(); openSettings(); break;
      case 'set-autospeak': st.settings.autoSpeak = !st.settings.autoSpeak; S.save(); openSettings(); break;
      case 'set-live':
        st.settings.liveCheck = st.settings.liveCheck === false;
        S.save(); openSettings(); paintAllLive();
        toast(st.settings.liveCheck !== false ? '已开启实时判对错' : '已关闭实时判对错');
        break;
      case 'set-pattern':
        st.settings.showPattern = st.settings.showPattern === false;
        S.save(); openSettings(); render();
        toast(st.settings.showPattern ? '已显示句型' : '已隐藏句型（提示和答案里仍会显示）');
        break;
      case 'pick-sub': st.settings.patSub = el.dataset.sub || ''; startDeck('pat'); break;
      case 'patlist': openPatternList(); break;
      case 'pl-speak': speak(BYID[el.dataset.id]); break;
      case 'pl-go': practisePattern(el.dataset.id); break;
      case 'set-ipa': st.settings.showIpa = !st.settings.showIpa; S.save(); openSettings(); render(); break;
      case 'set-zh': toggleZh(); openSettings(); break;
      case 'set-popup': togglePopup(); openSettings(); break;
      case 'export': doExport(); break;
      case 'import': $('#importFile').click(); break;
      case 'reset-deck':
        if (confirm('清除「' + deckById(st.deck).name + '」的答题统计和错题记录？（收藏不受影响）')) { S.resetItems(deckIds(st.deck, true)); render(); toast('已清除'); }
        break;
      case 'reset-all':
        if (confirm('清空全部听写进度（统计、错题、收藏、设置）？此操作不能撤销。')) { S.reset(); st = S.get(); applyTheme(); closeModal(true); startDeck(st.deck); toast('已清空'); }
        break;
      // 顶栏
      case 'settings': openSettings(); break;
      case 'theme': st.settings.theme = effectiveTheme() === 'dark' ? 'light' : 'dark'; S.save(); applyTheme(); updateChrome(); break;
      case 'fullscreen': toggleFullscreen(); break;
      case 'popup': togglePopup(); break;
      case 'voice': st.settings.voice = st.settings.voice === 'gb' ? 'us' : 'gb'; S.save(); updateChrome(); toast(st.settings.voice === 'gb' ? '朗读：英音' : '朗读：美音'); break;
      case 'zh': toggleZh(); break;
    }
  }
  function firstEmpty() { var ins = inputs(); for (var i = 0; i < ins.length; i++) if (!ins[i].value) return i; return 0; }
  function toggleZh() { st.settings.showZh = !st.settings.showZh; S.save(); updateChrome(); if (cur.phase === 'reveal') render(); else render(); }
  function togglePopup() {
    st.settings.popup = !st.settings.popup; S.save(); updateChrome();
    if (cur.phase === 'reveal') { closeModal(true); render(); }
  }
  function toggleFullscreen() {
    var d = document, de = d.documentElement;
    try {
      if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else (de.requestFullscreen || de.webkitRequestFullscreen).call(de);
    } catch (e) { toast('当前浏览器不支持全屏'); }
  }
  document.addEventListener('fullscreenchange', function () { if (st) updateChrome(); });

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-act]');
    if (!el) return;
    var act = el.dataset.act;
    if (act === 'backdrop' && e.target !== el) return;
    onAct(act, el, e);
    if (!coarse && el.blur && act !== 'backdrop' && !el.matches('.sw,.seg button')) el.blur();    // 让快捷键继续生效
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'plSearch') filterPatternList(); });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'rate') { st.settings.rate = Number(e.target.value); S.save(); }
    if (e.target.id === 'patSub') { st.settings.patSub = e.target.value; S.save(); startDeck('pat'); toast(e.target.value ? '只练「' + e.target.value + '」' : '练全部写作句型'); }
    if (e.target.id === 'plSub') filterPatternList();
    if (e.target.id === 'importFile' && e.target.files[0]) { doImport(e.target.files[0]); e.target.value = ''; }
  });

  /* ---------- 7. 全局键盘快捷键 ---------- */
  document.addEventListener('keydown', function (e) {
    if (!st || e.defaultPrevented || e.isComposing) return;
    var t = e.target, tag = t.tagName;
    if (e.key === 'Escape') { if (openModalKind) { e.preventDefault(); closeModal(); } return; }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {                    // Alt 组合键在输入框里也有效
      if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); goNext(false); return; }
      if (e.key.toLowerCase() === 'l') { e.preventDefault(); speak(); return; }
      if (e.key.toLowerCase() === 'h') { e.preventDefault(); toggleHint(); return; }
    }
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SUMMARY') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (openModalKind && openModalKind !== 'reveal') return;
    if (!cur.id) return;
    if (cur.phase === 'answer') {
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); goNext(false); }
      else if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key.toLowerCase() === 'h') { e.preventDefault(); toggleHint(); }
      else if (e.key.toLowerCase() === 'p' && !openModalKind && subgroupsOf().length) { e.preventDefault(); openPatternList(); }
      else if (e.key.length === 1 && /[a-z']/i.test(e.key)) { focusBlank(firstEmpty()); }   // 直接打字：自动进入第一个空格
    } else {
      var k = e.key.toLowerCase();
      if (e.key === 'Enter') { e.preventDefault(); finish(); }
      else if (e.key === ' ' || k === 'l') { e.preventDefault(); speak(); }
      else if (k === 'r') { e.preventDefault(); redo(); }
      else if (k === 'n') { e.preventDefault(); stopSpeak(); goNext(true); }
      else if (k === 'f') { e.preventDefault(); onAct('fav', null, e); }
    }
  });

  /* ---------- 计时器：只在页面可见时计时 ---------- */
  setInterval(function () {
    if (document.hidden || !st) return;
    sessionSeconds++; unsavedSeconds++;
    var el = $('#timer'); if (el) el.textContent = '⏱ ' + fmt(sessionSeconds);
    if (unsavedSeconds >= 15) { st.seconds += unsavedSeconds; unsavedSeconds = 0; S.save(); }
  }, 1000);
  window.addEventListener('pagehide', function () { if (st && unsavedSeconds) { st.seconds += unsavedSeconds; unsavedSeconds = 0; S.save(); } });

  /* ---------- 启动 ---------- */
  function init(data) {
    DATA = data;
    DATA.sentences.forEach(function (s) { BYID[s.id] = s; });
    st = S.load();
    if (!deckById(st.deck) || (st.deck !== 'all' && st.deck !== 'wrong' && st.deck !== 'fav' && !DATA.decks.some(function (d) { return d.id === st.deck; }))) st.deck = DATA.decks[0].id;
    applyTheme();
    var queue = deckIds(st.deck), id = null;
    if (queue.length) id = queue.indexOf(st.pos[st.deck]) >= 0 ? st.pos[st.deck] : queue[0];
    if (id && st.settings.mode === 'rand' && queue.indexOf(st.pos[st.deck]) < 0) id = pickRandom(queue, []);
    loadQuestion(id);
    document.documentElement.setAttribute('data-ready', '1');
  }
  window.TR_APP = {
    openPatternList: function () { openPatternList(); },
    get data() { return DATA; }, get source() { return source; }, get state() { return st; }, get cur() { return cur; },
    go: function (id) { loadQuestion(id); }, startDeck: function (d) { startDeck(d); }
  };
  loadData().then(init).catch(function (err) {
    app.innerHTML = '<div class="card empty"><p>题库加载失败：' + esc(err.message) + '</p><p class="muted">请检查 data/sentences.json（或 sentences.js）是否存在。</p></div>';
  });
})();
