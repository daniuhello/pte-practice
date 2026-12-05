/* =========================================================
   听写判分 —— 大小写不敏感、忽略标点、接受缩写 / 展开 / 英美拼写
   对外：window.TMatch = { norm, canon, align }
   普通脚本（非 ES module），保证双击 index.html（file://）也能运行。
   ========================================================= */
(function () {
  'use strict';

  /** 规范化一个词：小写、统一撇号、去掉首尾标点（保留词内的 ' 和 -） */
  function norm(s) {
    s = String(s || '').toLowerCase().replace(/[\u2018\u2019\u02bc`]/g, "'").replace(/[\u2010-\u2015]/g, '-');
    s = s.replace(/[^a-z0-9'\-\u00e0-\u00ff]/g, '');
    return s.replace(/^[-']+|[-']+$/g, '');
  }

  // ---------- 缩写表 ----------
  var IRREG = { "can't": ['can', 'not'], 'cannot': ['can', 'not'], "won't": ['will', 'not'], "shan't": ['shall', 'not'],
    "ain't": ['am', 'not'], "let's": ['let', 'us'], "i'm": ['i', 'am'], "y'all": ['you', 'all'], "o'clock": ["o'clock"] };
  var NO_APOS = {}; // dont → ['do','not']
  var BASES = ['do', 'does', 'did', 'is', 'are', 'was', 'were', 'have', 'has', 'had', 'would', 'could', 'should', 'must', 'need', 'might'];
  BASES.forEach(function (b) { NO_APOS[b + 'nt'] = [b, 'not']; });
  NO_APOS['cant'] = ['can', 'not']; NO_APOS['wont'] = ['will', 'not']; NO_APOS['im'] = ['i', 'am']; NO_APOS['lets'] = ['let', 'us'];
  ['i', 'you', 'we', 'they', 'he', 'she', 'it', 'that', 'there', 'who', 'what'].forEach(function (p) {
    NO_APOS[p + 'll'] = [p, 'will']; NO_APOS[p + 've'] = [p, 'have']; NO_APOS[p + 're'] = [p, 'are'];
    NO_APOS[p + 'd'] = [p, 'would'];
  });
  var IS_HOST = { it: 1, he: 1, she: 1, that: 1, there: 1, what: 1, who: 1, here: 1, where: 1, how: 1, everyone: 1, something: 1 };

  // ---------- 英美拼写：统一成英式 ----------
  var US2UK = { color: 'colour', colors: 'colours', favor: 'favour', favorite: 'favourite', behavior: 'behaviour', labor: 'labour',
    neighbor: 'neighbour', neighbors: 'neighbours', neighborhood: 'neighbourhood', center: 'centre', centers: 'centres',
    skeptical: 'sceptical', aging: 'ageing', counseling: 'counselling', fueled: 'fuelled', traveling: 'travelling', traveled: 'travelled',
    analyze: 'analyse', defense: 'defence', honor: 'honour', humor: 'humour', flavor: 'flavour', theater: 'theatre', gray: 'grey',
    program: 'programme', catalog: 'catalogue', fulfill: 'fulfil', enrollment: 'enrolment', judgment: 'judgement', mom: 'mum' };
  var KEEP_IZE = { size: 1, prize: 1, seize: 1, sized: 1, sizes: 1, prizes: 1, capsize: 1, citizen: 1, resize: 1, oversize: 1 };
  function uk(w) {
    if (US2UK[w]) return US2UK[w];
    if (KEEP_IZE[w]) return w;
    if (w.length > 5) {
      var m = w.match(/^(.*)(ization|izations|ize|ized|izes|izing)$/);
      if (m) return m[1] + m[2].replace('iz', 'is');
    }
    return w;
  }

  /** 把一个词展开成"标准词序列"：don't → [do, not]，face-to-face → [face, to, face] */
  function canon(raw) {
    var w = norm(raw);
    if (!w) return [];
    if (IRREG[w]) return IRREG[w].slice();
    if (NO_APOS[w]) return NO_APOS[w].slice();
    if (w.indexOf('-') >= 0) {
      var parts = w.split('-').filter(Boolean), out = [];
      parts.forEach(function (p) { out = out.concat(canon(p)); });
      return out;
    }
    var m;
    if ((m = w.match(/^(.+)n't$/))) return [uk(m[1]), 'not'];
    if ((m = w.match(/^(.+)'ll$/))) return [uk(m[1]), 'will'];
    if ((m = w.match(/^(.+)'ve$/))) return [uk(m[1]), 'have'];
    if ((m = w.match(/^(.+)'re$/))) return [uk(m[1]), 'are'];
    if ((m = w.match(/^(.+)'m$/))) return [uk(m[1]), 'am'];
    if ((m = w.match(/^(.+)'d$/))) return [uk(m[1]), 'would'];
    if ((m = w.match(/^(.+)'s$/)) && IS_HOST[m[1]]) return [m[1], 'is'];
    return [uk(w.replace(/'/g, ''))]; // 所有格：children's / childrens 视为相同
  }

  /**
   * 对齐：expected 为标准答案词数组（原样，含标点），user 为用户在各空格里填的内容数组（可含空串）
   * 返回 { tokens: [{ok, user}], correct: bool, nOk }
   * 用动态规划求最小代价对齐：匹配(0) / 替换(1) / 漏填(1) / 多填(1)；
   * 一个答案词可以对应多个用户词（don't ↔ do not），反之亦然。
   */
  function align(expected, user) {
    var E = expected.map(canon);
    var U = [];
    user.forEach(function (v, idx) {
      var c = canon(v);
      if (norm(v)) U.push({ raw: String(v).trim(), c: c, idx: idx });
    });
    var n = E.length, m = U.length, INF = 1e9;
    var dp = [], bk = [];
    for (var i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(INF)); bk.push(new Array(m + 1).fill(null)); }
    dp[0][0] = 0;
    function relax(i, j, cost, from) {
      if (cost < dp[i][j] - 1e-12) { dp[i][j] = cost; bk[i][j] = from; }
    }
    for (var i2 = 0; i2 <= n; i2++) {
      for (var j2 = 0; j2 <= m; j2++) {
        var cur = dp[i2][j2];
        if (cur >= INF) continue;
        if (i2 < n) relax(i2 + 1, j2, cur + 1, { t: 'miss', i: i2, j: j2 });                   // 漏填
        if (j2 < m) relax(i2, j2 + 1, cur + 1, { t: 'extra', i: i2, j: j2 });                  // 多填
        if (i2 < n && j2 < m) {
          // 替换（含位置偏移的微小惩罚，保证没有歧义时按位置对齐）
          relax(i2 + 1, j2 + 1, cur + 1 + 0.001 * Math.abs(i2 - U[j2].idx), { t: 'sub', i: i2, j: j2 });
          // 匹配：a 个答案词 ↔ b 个用户词
          for (var a = 1; a <= 3 && i2 + a <= n; a++) {
            var es = [];
            for (var x = 0; x < a; x++) es = es.concat(E[i2 + x]);
            var ejoin = es.join(' ');
            for (var b = 1; b <= 3 && j2 + b <= m; b++) {
              var us = [];
              for (var y = 0; y < b; y++) us = us.concat(U[j2 + y].c);
              if (us.join(' ') === ejoin) relax(i2 + a, j2 + b, cur + 0.001 * Math.abs(i2 - U[j2].idx), { t: 'match', i: i2, j: j2, a: a, b: b });
            }
          }
        }
      }
    }
    var res = expected.map(function () { return { ok: false, user: '' }; });
    var i3 = n, j3 = m;
    while (i3 > 0 || j3 > 0) {
      var s = bk[i3][j3];
      if (!s) break;
      if (s.t === 'match') {
        var shown = [];
        for (var y2 = 0; y2 < s.b; y2++) shown.push(U[s.j + y2].raw);
        for (var x2 = 0; x2 < s.a; x2++) res[s.i + x2] = { ok: true, user: x2 === 0 ? shown.join(' ') : '' };
      } else if (s.t === 'sub') {
        res[s.i] = { ok: false, user: U[s.j].raw };
      }
      i3 = s.i; j3 = s.j;
    }
    var nOk = res.filter(function (r) { return r.ok; }).length;
    return { tokens: res, correct: nOk === n && m >= 1 && dp[n][m] < 0.5, nOk: nOk };
  }

  // UK → US（用于前缀判断：colour / color 都算同一词的拼写）
  var UK2US = {};
  Object.keys(US2UK).forEach(function (us) { UK2US[US2UK[us]] = us; });
  function usSpell(w) {
    if (UK2US[w]) return UK2US[w];
    if (w.length > 5) {
      var m = w.match(/^(.*)(isation|isations|ise|ised|ises|ising)$/);
      if (m) return m[1] + m[2].replace('is', 'iz');
    }
    return w;
  }

  /** 一个词（及它后面最多两个词，用于 don't ↔ do not）的全部完整拼写，用于前缀判断 */
  function forms(target, following) {
    following = following || [];
    var set = {};
    function add(x) {
      var n = norm(x);
      if (!n) return;
      function put(z) {
        if (!z) return;
        set[z] = 1;
        set[z.replace(/'/g, '')] = 1;
        set[z.replace(/-/g, '')] = 1;
        set[z.replace(/-/g, ' ')] = 1;
      }
      put(n);
      put(uk(n));
      put(usSpell(n));
      put(uk(n.replace(/'/g, '')));
      put(usSpell(n.replace(/'/g, '')));
    }
    function addCanon(words) {
      var parts = [];
      words.forEach(function (w) { parts = parts.concat(canon(w)); });
      if (!parts.length) return;
      add(parts.join(' '));
      add(parts.join(''));
      // 常见缩写：do not → don't / dont
      if (parts.length === 2 && parts[1] === 'not') add(parts[0] + "n't");
      if (parts.length === 2 && parts[1] === 'will') add(parts[0] + "'ll");
      if (parts.length === 2 && parts[1] === 'have') add(parts[0] + "'ve");
      if (parts.length === 2 && parts[1] === 'are') add(parts[0] + "'re");
      if (parts.length === 2 && parts[1] === 'am') add(parts[0] + "'m");
      if (parts.length === 2 && parts[1] === 'would') add(parts[0] + "'d");
      if (parts.length === 2 && parts[1] === 'is') add(parts[0] + "'s");
    }
    add(target);
    addCanon([target]);
    for (var k = 1; k <= 2 && k <= following.length; k++) {
      addCanon([target].concat(following.slice(0, k)));
    }
    return Object.keys(set);
  }

  function isPrefix(partial, complete) {
    if (!partial) return true;
    if (complete.indexOf(partial) === 0) return true;
    var a = partial.replace(/['-]/g, ''), b = complete.replace(/['-]/g, '');
    return !!a && b.indexOf(a) === 0;
  }

  /**
   * 逐格实时判分。target 为本格答案，following 为后面的答案词（处理 don't ↔ do not）。
   * 返回 'empty' | 'prefix'（仍可能对，尚未写完） | 'ok' | 'bad'
   * committed 为 true 时（离开本格），未写完的前缀视为 bad。
   */
  function liveStatus(target, input, following, committed) {
    var u = norm(input);
    if (!u) return 'empty';
    var fol = following || [];
    var cU = canon(input).join(' ');
    function seq(n) {
      var p = canon(target);
      for (var i = 0; i < n; i++) p = p.concat(canon(fol[i]));
      return p.join(' ');
    }
    if (cU === seq(0)) return 'ok';
    for (var k = 1; k <= 2 && k <= fol.length; k++) {
      if (cU === seq(k)) return 'ok';
    }
    // 完整拼写（含英美、缩写）直接相等
    var all = forms(target, fol);
    var u2 = u.replace(/['-]/g, '');
    for (var i = 0; i < all.length; i++) {
      if (all[i] === u || all[i].replace(/['-]/g, '') === u2) return 'ok';
    }
    for (var j = 0; j < all.length; j++) {
      if (isPrefix(u, all[j])) return committed ? 'bad' : 'prefix';
    }
    return 'bad';
  }

  window.TMatch = { norm: norm, canon: canon, align: align, liveStatus: liveStatus, forms: forms };
})();
