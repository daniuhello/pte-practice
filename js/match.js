/*
 * match.js —— 文本规范化、近似匹配（Levenshtein）、句子挖空（cloze）
 * 纯函数，无 DOM 依赖。挂在全局 window.PTEMatch 上（不用 ES module，保证 file:// 能运行）。
 */
(function (global) {
  'use strict';

  /* ---------- 1. 规范化 ----------
   * 用于比较答案：小写、统一引号、去掉省略号（… / ...）和占位符（+ doing）、去掉标点，压缩空格。
   */
  function normalize(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[’‘`´]/g, "'")
      .replace(/…|\.{2,}/g, ' ')
      .replace(/\+\s*doing\b/g, ' ')
      .replace(/\bsb\b|\bsth\b/g, ' ')
      .replace(/[^a-z0-9'\s-]/g, ' ')
      .replace(/(^|\s)['-]+|['-]+(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ---------- 2. 展开模板写法 ----------
   * 一个表达常含"选择"和"可选"写法，展开成所有可能的具体形式：
   *   "result in… / result from…"  → 短语级二选一：["result in…", "result from…"]
   *   "take / hold the view that…" → 词级二选一："take the view that…" / "hold the view that…"
   *   "From a(n) economic / social point of view" → a / an，economic / social
   *   "This argument is (largely) unconvincing" → 有或没有 largely
   * 返回原始（未规范化）字符串数组，保留 … 以便挖空时分段。
   */
  function expandForms(expr) {
    // 去掉语法占位符：+ doing / + noun / doing / sb / sth
    var raw = String(expr || '')
      .replace(/\+\s*(noun|doing|sb|sth|adj|verb|n\.|v-ing)(\s*\/\s*(noun|doing|sb|sth|adj|verb|n\.|v-ing))*/gi, '')
      .replace(/\s{2,}/g, ' ').trim();
    var out = [raw];
    /* 短语级还是词级二选一？
     *   短语级（整段二选一）：各部分首词相同（result in… / result from…）、
     *     或右半部分首字母大写（In contrast, … / By contrast, …；Despite / In spite of），
     *     或左半以虚词/省略号结尾且两边都 ≥2 词（appear to / seem to…）；
     *   其余按词级处理（take / hold the view that…）。 */
    if (/\s\/\s/.test(raw)) {
      var parts = raw.split(/\s+\/\s+/);
      var words = function (p) { return p.match(/[A-Za-z']+/g) || []; };
      var first = function (p) { return (words(p)[0] || '').toLowerCase(); };
      var FUNC = /(?:\b(?:to|in|that|of|for|with|on|at|by|from)|…|\.\.\.)\s*,?\s*$/i;
      var phrase = parts.every(function (p) { return first(p) === first(parts[0]); });
      for (var pi = 1; pi < parts.length && !phrase; pi++) {
        var left = parts[pi - 1], right = parts[pi];
        if (/^[^A-Za-z]*[A-Z]/.test(right)) phrase = true;
        else if (FUNC.test(left) && words(left).length >= 2 && words(right).length >= 2) phrase = true;
      }
      if (phrase) out = parts.slice();
    }
    var guard = 0;
    var changed = true;
    while (changed && guard++ < 8) {
      changed = false;
      var next = [];
      out.forEach(function (s) {
        var m = s.match(/(\S+)\s*\/\s*(\S+)/);           // 词级 x / y
        if (m) {
          changed = true;
          next.push(s.replace(m[0], m[1]));
          next.push(s.replace(m[0], m[2]));
          return;
        }
        var p = s.match(/\(([^)]*)\)/);                   // 可选部分 (xxx)
        if (p) {
          changed = true;
          next.push(s.replace(p[0], p[1]));
          next.push(s.replace(p[0], '').replace(/\s{2,}/g, ' '));
          return;
        }
        next.push(s);
      });
      out = next.slice(0, 96);
    }
    // 去重
    var seen = {};
    return out.map(function (s) { return s.trim(); }).filter(function (s) {
      var k = normalize(s);
      if (!k || seen[k]) return false;
      seen[k] = 1;
      return true;
    });
  }

  /* ---------- 3. Levenshtein 编辑距离 & 相似度 ---------- */
  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = new Array(b.length + 1);
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }
  function similarity(a, b) {
    var max = Math.max(a.length, b.length);
    return max ? 1 - levenshtein(a, b) / max : 1;
  }

  /* 一个规范化标准答案允许的编辑次数：约 15% 的字符数，至少 1 个（容忍小拼写错误）。 */
  function allowedEdits(len) { return Math.max(1, Math.round(len * 0.15)); }

  /* 生成某条表达所有可接受的规范化答案（含替换表达；"be ..." 开头的也接受省略 be）。 */
  function acceptedAnswers(item, includeAlternatives) {
    // 原样写法（如照抄 "appear to / seem to"）也接受，再加上所有展开形式
    var list = [item.expression].concat(expandForms(item.expression));
    if (includeAlternatives !== false) {
      (item.alternatives || []).forEach(function (a) { list = list.concat(expandForms(a)); });
    }
    var out = [];
    var seen = {};
    list.forEach(function (s) {
      var n = normalize(s);
      [n, n.replace(/^be /, '')].forEach(function (v) {
        if (v && !seen[v]) { seen[v] = 1; out.push(v); }
      });
    });
    return out;
  }

  /*
   * judge(input, item) —— 判断"看中文写英文"的答案
   * 规则：规范化后与每个可接受答案比编辑距离，取最接近的；
   *   距离 ≤ allowedEdits → 正确（距离 0 为完全正确，>0 为"基本正确，注意拼写"）
   * 返回 { correct, exact, score(0-1), best(最接近的标准形式), viaAlternative }
   */
  function judge(input, item, extraAnswers) {
    var u = normalize(input);
    var answers = acceptedAnswers(item, true);
    var mainSet = {};
    acceptedAnswers(item, false).forEach(function (a) { mainSet[a] = 1; });
    (extraAnswers || []).forEach(function (a) { var n = normalize(a); if (n) { answers.push(n); mainSet[n] = 1; } });
    var best = null, bestD = Infinity;
    answers.forEach(function (a) {
      var d = levenshtein(u, a);
      if (d < bestD) { bestD = d; best = a; }
    });
    if (!u) return { correct: false, exact: false, score: 0, best: answers[0] || '', viaAlternative: false };
    var ok = bestD <= allowedEdits(best.length);
    return {
      correct: ok,
      exact: bestD === 0,
      score: similarity(u, best),
      best: best,
      viaAlternative: ok && !mainSet[best]
    };
  }

  /*
   * wordDiff(user, target) —— 词级 LCS 对比，用于反馈：
   * 返回 [{w, t:'same'|'miss'|'extra'}]，miss=你漏掉/写错的标准词，extra=你多写的词
   */
  function wordDiff(user, target) {
    var a = normalize(user).split(' ').filter(Boolean);
    var b = normalize(target).split(' ').filter(Boolean);
    var n = a.length, m = b.length, i, j;
    var dp = [];
    for (i = 0; i <= n; i++) { dp[i] = []; for (j = 0; j <= m; j++) dp[i][j] = 0; }
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var out = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push({ w: b[j], t: 'same' }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ w: a[i], t: 'extra' }); i++; }
      else { out.push({ w: b[j], t: 'miss' }); j++; }
    }
    while (i < n) out.push({ w: a[i++], t: 'extra' });
    while (j < m) out.push({ w: b[j++], t: 'miss' });
    return out;
  }

  /* ---------- 4. 词形宽松匹配（用于在句子里找到表达） ---------- */
  var BE = { be: 1, is: 1, are: 1, was: 1, were: 1, been: 1, being: 1, am: 1, "'s": 1 };
  var IRREGULAR = {
    lead: ['led'], hold: ['held'], take: ['took', 'taken', 'takes', 'taking'], give: ['gave', 'given'],
    make: ['made'], bring: ['brought'], find: ['found'], show: ['shown'], draw: ['drew', 'drawn'],
    lend: ['lent'], come: ['came'], go: ['went', 'gone'], have: ['has', 'had'], do: ['does', 'did', 'done'],
    a: ['an'], an: ['a'], grow: ['grew', 'grown'], rise: ['rose', 'risen'], fall: ['fell', 'fallen'],
    say: ['said'], think: ['thought'], seek: ['sought'], spend: ['spent'], keep: ['kept'], run: ['ran'],
    begin: ['began', 'begun'], undergo: ['underwent', 'undergone'], arise: ['arose', 'arisen'],
    outweigh: ['outweighs', 'outweighed'], pay: ['paid'], lie: ['lay', 'lain'], fuel: ['fuelled', 'fueled', 'fuels', 'fuelling']
  };
  function stem(w) {
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (w.length > 4 && /ied$/.test(w)) return w.slice(0, -3) + 'y';
    if (w.length > 5 && /ing$/.test(w)) return w.slice(0, -3);
    if (w.length > 4 && /ed$/.test(w)) return w.slice(0, -2);
    if (w.length > 4 && /es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  /* a = 表达里的词（标准形式），b = 句子里的词 */
  function wordEq(a, b) {
    if (a === b) return true;
    if (a === 'be') return !!BE[b];
    if (IRREGULAR[a] && IRREGULAR[a].indexOf(b) >= 0) return true;
    if (a.length < 3) return false;
    var sa = stem(a), sb = stem(b);
    if (sa === sb) return true;
    // 前缀容错：result→results, attribute→attributed, highlight→highlights, give→given
    if (a.length >= 3 && b.indexOf(a) === 0 && b.length - a.length <= 3) return true;
    if (sa.length >= 4 && b.indexOf(sa) === 0 && b.length - sa.length <= 4) return true;
    return false;
  }

  function wordTokens(text) {
    var re = /[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g, m, out = [];
    while ((m = re.exec(text))) out.push({ w: m[0].toLowerCase().replace('’', "'"), s: m.index, e: m.index + m[0].length });
    return out;
  }
  /* 把一个展开后的形式按 … 切成若干段，每段是词数组 */
  function formSegments(form) {
    return form.split(/…|\.{2,}/).map(function (seg) {
      return wordTokens(seg).map(function (t) { return t.w; });
    }).filter(function (seg) { return seg.length; });
  }

  /*
   * locate(form, tokens) —— 在句子词序列里按顺序找每一段（段内词必须相邻）。
   * 成功返回 [{from, to}]（token 下标），失败返回 null。
   */
  function locate(segments, tokens, startAt) {
    var spans = [], cursor = startAt || 0, endTok = 0;
    for (var si = 0; si < segments.length; si++) {
      var seg = segments[si], found = -1;
      for (var i = cursor; i + seg.length <= tokens.length; i++) {
        // 段内词需相邻；≥3 词的段允许中间多出 1 个词（如 are partly offset by、pose a serious threat to）
        var k = 0, j = i, skipped = seg.length >= 3 ? 0 : 1;
        while (k < seg.length && j < tokens.length) {
          if (wordEq(seg[k], tokens[j].w)) { k++; j++; }
          else if (k > 0 && !skipped) { skipped = 1; j++; }
          else break;
        }
        if (k === seg.length) { found = i; var endTok = j - 1; break; }
      }
      if (found < 0) return null;
      spans.push({ from: found, to: endTok });
      cursor = endTok + 1;
    }
    return spans;
  }

  /*
   * findExpression(item, text) —— 找出 text 中这条表达（或其展开形式）出现的位置。
   * 试所有展开形式，取覆盖词数最多的匹配。返回 {spans:[{s,e}] 字符区间, words:覆盖词数} 或 null。
   */
  function findExpression(item, text, opts) {
    opts = opts || {};
    var tokens = wordTokens(text);
    var forms = expandForms(item.expression);
    if (opts.withAlternatives) (item.alternatives || []).forEach(function (a) { forms = forms.concat(expandForms(a)); });
    var best = null;
    forms.forEach(function (f) {
      var segs = formSegments(f);
      if (!segs.length) return;
      var spans = locate(segs, tokens, 0);
      if (!spans) return;
      var words = segs.reduce(function (n, s) { return n + s.length; }, 0);
      if (!best || words > best.words) {
        best = {
          words: words,
          spans: spans.map(function (sp) { return { s: tokens[sp.from].s, e: tokens[sp.to].e }; })
        };
      }
    });
    return best;
  }

  /*
   * makeCloze(item, sentence) —— 把例句里本条表达的核心词挖空。
   * 模板中的 … 是"自由内容"，保留在句子里；只挖掉表达的固定部分（可能有多处空）。
   * 返回 { parts:[{text, blank, n}], answer:'挖掉的原文（多处用 … 连接）', blanks:数量 } 或 null。
   */
  function makeCloze(item, sentence) {
    var hit = findExpression(item, sentence);
    if (!hit) return null;
    var parts = [], pos = 0, answers = [];
    hit.spans.forEach(function (sp, i) {
      if (sp.s > pos) parts.push({ text: sentence.slice(pos, sp.s), blank: false });
      var ans = sentence.slice(sp.s, sp.e);
      answers.push(ans);
      parts.push({ text: ans, blank: true, n: i + 1 });
      pos = sp.e;
    });
    if (pos < sentence.length) parts.push({ text: sentence.slice(pos), blank: false });
    return { parts: parts, answer: answers.join(' … '), answers: answers, blanks: answers.length, sentence: sentence };
  }

  /* 判断填空答案：与挖掉的原文比较（也接受表达的标准形式，如写 result in 而原文是 results in） */
  function judgeCloze(input, item, cloze) {
    return judge(input, { expression: cloze.answer, alternatives: [] }, acceptedAnswers(item, false));
  }

  /* 词数统计（PTE 口径：按空格分隔的英文单词，连字符/缩写算 1 个词） */
  function countWords(text) {
    var m = String(text || '').match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g);
    return m ? m.length : 0;
  }
  /* 句子数：按 . ! ? 结尾计；忽略常见缩写影响不大，作为 SWT 提醒足够 */
  function countSentences(text) {
    var t = String(text || '').trim();
    if (!t) return 0;
    var m = t.match(/[^.!?]+(?:[.!?]+|$)/g) || [];
    return m.filter(function (s) { return /[A-Za-z]/.test(s); }).length;
  }

  global.PTEMatch = {
    normalize: normalize, expandForms: expandForms, levenshtein: levenshtein, similarity: similarity,
    acceptedAnswers: acceptedAnswers, judge: judge, wordDiff: wordDiff, findExpression: findExpression,
    makeCloze: makeCloze, judgeCloze: judgeCloze, countWords: countWords, countSentences: countSentences,
    wordTokens: wordTokens
  };
})(typeof window !== 'undefined' ? window : globalThis);
