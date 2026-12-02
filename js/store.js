/*
 * store.js —— 学习进度的存储、Leitner 间隔重复、错题本、每日任务、连续天数
 * 全部进度保存在 localStorage 的一个键里（带版本号），挂在 window.PTEStore。
 */
(function (global) {
  'use strict';

  var KEY = 'pte-wanneng-progress';      // 唯一的 localStorage 键
  var BACKUP_KEY = 'pte-wanneng-progress-backup';
  var VERSION = 1;

  /* Leitner 盒子 → 复习间隔（天）。下标 = 盒子号；0 号表示"还没学"。 */
  var INTERVALS = [0, 1, 3, 7, 14];
  var MAX_BOX = 4;
  /* 错题本：连续答对多少次后自动移出 */
  var MISTAKE_CLEAR_STREAK = 2;

  /* ---------- 日期工具（全部用本地日期 YYYY-MM-DD，避免时区问题） ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var _todayOverride = null;                 // 仅供测试：PTEStore._setToday('2026-12-10')
  function today() { return _todayOverride || fmt(new Date()); }
  function parse(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return fmt(d); }
  function daysBetween(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }

  /* ---------- 默认结构 ---------- */
  function defaults() {
    return {
      version: VERSION,
      items: {},        // id → { box, due, mastered, flagged, seen, last, introduced }
      mistakes: {},     // id → { count, streak, last }
      days: {},         // 'YYYY-MM-DD' → 当天学习动作次数（用于连续天数和日历）
      stats: { reviews: 0, quizAnswered: 0, quizCorrect: 0 },
      daily: null,      // { date, newIds, reviewIds, done }
      settings: { dailyNew: 15, theme: 'auto', voiceURI: '', rate: 0.95 },
      drafts: {},       // 写作草稿 promptId → text
      createdAt: new Date().toISOString()
    };
  }

  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }

  /*
   * migrate(raw) —— 版本迁移/容错：任何旧版本或残缺数据都补齐为当前结构。
   * 未知字段原样保留；类型不对的字段回退为默认值。以后升级版本时在这里加迁移步骤。
   */
  function migrate(raw) {
    var d = defaults();
    if (!isObj(raw)) return d;
    var out = {};
    Object.keys(raw).forEach(function (k) { out[k] = raw[k]; });
    ['items', 'mistakes', 'days', 'drafts'].forEach(function (k) { if (!isObj(out[k])) out[k] = d[k]; });
    out.stats = Object.assign({}, d.stats, isObj(out.stats) ? out.stats : {});
    out.settings = Object.assign({}, d.settings, isObj(out.settings) ? out.settings : {});
    if (!isObj(out.daily) || !Array.isArray(out.daily.newIds)) out.daily = null;
    // 逐条修正 item 状态
    Object.keys(out.items).forEach(function (id) {
      var it = out.items[id];
      if (!isObj(it)) { delete out.items[id]; return; }
      it.box = Math.min(MAX_BOX, Math.max(0, parseInt(it.box, 10) || 0));
      it.seen = parseInt(it.seen, 10) || 0;
      it.mastered = !!it.mastered;
      it.flagged = !!it.flagged;
      if (it.due && !/^\d{4}-\d{2}-\d{2}$/.test(it.due)) it.due = null;
    });
    Object.keys(out.mistakes).forEach(function (id) {
      var m = out.mistakes[id];
      if (!isObj(m)) { delete out.mistakes[id]; return; }
      m.count = parseInt(m.count, 10) || 1;
      m.streak = parseInt(m.streak, 10) || 0;
    });
    var n = parseInt(out.settings.dailyNew, 10);
    out.settings.dailyNew = isNaN(n) ? 15 : Math.min(60, Math.max(0, n));
    if ((out.version || 0) > VERSION) console.warn('进度文件来自更新版本，已尽量兼容读取');
    out.version = VERSION;
    return out;
  }

  /* ---------- 读写 localStorage（不可用时退回内存，并提示） ---------- */
  var storageOK = (function () {
    try { var k = '__pte_test__'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; }
    catch (e) { return false; }
  })();
  var state = load();

  function load() {
    if (!storageOK) return defaults();
    var txt = null;
    try { txt = localStorage.getItem(KEY); } catch (e) { return defaults(); }
    if (!txt) return defaults();
    try { return migrate(JSON.parse(txt)); }
    catch (e) {
      // 数据损坏：先备份原文再重置，避免静默丢失
      try { localStorage.setItem(BACKUP_KEY, txt); } catch (e2) { /* ignore */ }
      console.warn('进度数据损坏，已备份到 ' + BACKUP_KEY + ' 并重置');
      return defaults();
    }
  }
  function save() {
    if (!storageOK) return false;
    try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
    catch (e) { console.warn('保存失败', e); return false; }
  }

  /* ---------- 条目状态 ---------- */
  function itemState(id) {
    if (!state.items[id]) state.items[id] = { box: 0, due: null, mastered: false, flagged: false, seen: 0 };
    return state.items[id];
  }
  function peek(id) { return state.items[id] || null; }
  /* 'new' 未学 / 'learning' 学习中 / 'mastered' 已掌握 */
  function status(id) {
    var it = state.items[id];
    if (!it) return 'new';
    if (it.mastered) return 'mastered';
    if (it.box > 0 || it.seen > 0 || it.flagged) return 'learning';
    return 'new';
  }
  function isDue(id, t) {
    var it = state.items[id];
    if (!it || it.mastered) return false;
    if (it.flagged) return true;
    return it.box > 0 && !!it.due && it.due <= (t || today());
  }

  /* 记录"今天学习过"——用于连续天数 */
  function markStudy() {
    var t = today();
    state.days[t] = (state.days[t] || 0) + 1;
    // 只保留最近 400 天
    var keys = Object.keys(state.days).sort();
    while (keys.length > 400) delete state.days[keys.shift()];
  }

  /*
   * rate(id, rating) —— Leitner 间隔重复核心逻辑（闪卡打分）
   *   'good' 记得：进入下一个盒子（新词→1 号盒）；下次复习 = 今天 + 该盒间隔（1/3/7/14 天）。
   *                已经在 4 号盒（14 天）又记得 → 标记"已掌握"，退出复习轮换。
   *   'hard' 模糊：留在当前盒子（新词进 1 号盒），但间隔重新从 1 天算 —— 明天再看一次。
   *   'again' 忘了：退回 1 号盒，明天复习，并加入错题本。
   *   对已在错题本的词：记得算一次答对（连续答对 2 次移出），模糊/忘了把连续次数清零。
   */
  function rate(id, rating) {
    var it = itemState(id), t = today();
    it.seen += 1;
    it.last = t;
    if (!it.introduced) it.introduced = t;
    if (rating === 'good') {
      if (it.box >= MAX_BOX) {
        it.mastered = true; it.due = null;
      } else {
        it.box += 1;
        it.due = addDays(t, INTERVALS[it.box]);
      }
      it.flagged = false;
      mistakeCorrect(id);
    } else if (rating === 'hard') {
      it.box = Math.max(1, it.box);
      it.due = addDays(t, 1);
      it.flagged = false;
      if (state.mistakes[id]) state.mistakes[id].streak = 0;
    } else {
      it.box = 1;
      it.mastered = false;
      it.due = addDays(t, 1);
      it.flagged = false;
      addMistake(id);
    }
    state.stats.reviews += 1;
    markDailyDone(id);
    markStudy();
    save();
    return it;
  }

  /* 学习模式手动标记 */
  function setMastered(id, on) {
    var it = itemState(id);
    it.mastered = !!on;
    if (on) { it.flagged = false; it.due = null; it.box = MAX_BOX; if (!it.introduced) it.introduced = today(); }
    else { it.box = Math.max(1, Math.min(it.box, 3)); it.due = today(); }
    markStudy(); save();
  }
  /* "待复习"：放进 1 号盒以上，并今天到期 */
  function setFlagged(id, on) {
    var it = itemState(id);
    it.flagged = !!on;
    if (on) { it.mastered = false; it.box = Math.max(1, it.box); it.due = today(); if (!it.introduced) it.introduced = today(); }
    save();
  }

  /* ---------- 错题本 ---------- */
  function addMistake(id) {
    var m = state.mistakes[id] || { count: 0, streak: 0 };
    m.count += 1; m.streak = 0; m.last = today();
    state.mistakes[id] = m;
    // 答错的词也安排明天复习（若还没学过则放进 1 号盒）
    var it = itemState(id);
    if (it.mastered) it.mastered = false;
    if (!it.box) { it.box = 1; it.due = addDays(today(), 1); }
    if (!it.introduced) it.introduced = today();
  }
  /* 答对一次：连续答对达到阈值就移出错题本。返回 true 表示已移出 */
  function mistakeCorrect(id) {
    var m = state.mistakes[id];
    if (!m) return false;
    m.streak += 1;
    if (m.streak >= MISTAKE_CLEAR_STREAK) { delete state.mistakes[id]; return true; }
    return false;
  }
  function removeMistake(id) { delete state.mistakes[id]; save(); }
  function clearMistakes() { state.mistakes = {}; save(); }

  /* 测验答题结果 */
  function recordQuiz(id, correct) {
    state.stats.quizAnswered += 1;
    var removed = false;
    if (correct) { state.stats.quizCorrect += 1; removed = mistakeCorrect(id); }
    else addMistake(id);
    markStudy(); save();
    return removed;
  }

  /* ---------- 每日任务 ----------
   * ensureDaily(allItems)：每天第一次打开时生成当天计划并保存（当天内保持稳定）：
   *   新学：dailyNew 条"未学"的条目，★必背优先，再按数据顺序；
   *   复习：所有到期条目（错题本里的排最前，其次按到期日期从早到晚）。
   * 当天之后新到期/新加入错题本的条目会追加进复习列表；修改每日新学数会即时增减未完成的新学条目。
   */
  function ensureDaily(allItems) {
    var t = today();
    var d = state.daily;
    if (!d || d.date !== t) d = state.daily = { date: t, newIds: [], reviewIds: [], done: [] };
    var exists = {};
    allItems.forEach(function (x) { exists[x.id] = 1; });
    // 清理数据里已删除的条目
    d.newIds = d.newIds.filter(function (id) { return exists[id]; });
    d.reviewIds = d.reviewIds.filter(function (id) { return exists[id]; });
    var doneSet = {};
    d.done.forEach(function (id) { doneSet[id] = 1; });
    // 当天手动标为"已掌握"的条目：若还没做，就从计划里拿掉（新学会自动补足）
    var keepIt = function (id) { return doneSet[id] || status(id) !== 'mastered'; };
    d.newIds = d.newIds.filter(keepIt);
    d.reviewIds = d.reviewIds.filter(keepIt);

    // 新学：补足或裁剪到 dailyNew
    var want = state.settings.dailyNew + (d.bonus || 0);   // bonus：今日完成后点「再学 5 条」追加
    var inPlan = {};
    d.newIds.concat(d.reviewIds).forEach(function (id) { inPlan[id] = 1; });
    if (d.newIds.length > want) {
      var keep = d.newIds.filter(function (id) { return doneSet[id]; });
      d.newIds.filter(function (id) { return !doneSet[id]; }).forEach(function (id) { if (keep.length < want) keep.push(id); });
      d.newIds = keep;
    }
    if (d.newIds.length < want) {
      var fresh = allItems.filter(function (x) { return status(x.id) === 'new' && !inPlan[x.id]; });
      fresh.sort(function (a, b) { return (a.level === '★' ? 0 : 1) - (b.level === '★' ? 0 : 1) || a._order - b._order; });
      for (var i = 0; i < fresh.length && d.newIds.length < want; i++) d.newIds.push(fresh[i].id);
    }

    // 复习：追加今天到期但不在列表里的
    var newSet = {};
    d.newIds.forEach(function (id) { newSet[id] = 1; });
    allItems.forEach(function (x) {
      if (isDue(x.id, t) && d.reviewIds.indexOf(x.id) < 0 && !newSet[x.id]) d.reviewIds.push(x.id);
    });
    save();
    return d;
  }
  /* 复习排序：错题在前（错得多的更靠前），然后到期早的在前 */
  function sortReviews(ids) {
    return ids.slice().sort(function (a, b) {
      var ma = state.mistakes[a] ? state.mistakes[a].count : 0, mb = state.mistakes[b] ? state.mistakes[b].count : 0;
      if ((ma > 0) !== (mb > 0)) return mb > 0 ? 1 : -1;
      if (ma !== mb) return mb - ma;
      var da = (state.items[a] && state.items[a].due) || '', db = (state.items[b] && state.items[b].due) || '';
      return da < db ? -1 : da > db ? 1 : 0;
    });
  }
  function markDailyDone(id) {
    var d = state.daily;
    if (!d || d.date !== today()) return;
    if ((d.newIds.indexOf(id) >= 0 || d.reviewIds.indexOf(id) >= 0) && d.done.indexOf(id) < 0) d.done.push(id);
  }
  /* 今日剩余队列：复习（错题优先）→ 新学 */
  function dailyQueue() {
    var d = state.daily;
    if (!d) return [];
    var done = {};
    d.done.forEach(function (id) { done[id] = 1; });
    var rev = sortReviews(d.reviewIds.filter(function (id) { return !done[id]; }));
    return rev.concat(d.newIds.filter(function (id) { return !done[id]; }));
  }

  /* ---------- 统计 ---------- */
  /* 连续学习天数：从今天（今天还没学则从昨天）往前数连续有记录的天数 */
  function streak() {
    var t = today();
    var d = state.days[t] ? t : addDays(t, -1);
    var n = 0;
    while (state.days[d]) { n++; d = addDays(d, -1); }
    return n;
  }
  function dueIds(allItems) {
    var t = today();
    return allItems.filter(function (x) { return isDue(x.id, t); }).map(function (x) { return x.id; });
  }

  /* ---------- 导出 / 导入 / 重置 ---------- */
  function exportData() {
    return { app: 'pte-wanneng', version: VERSION, exportedAt: new Date().toISOString(), progress: state };
  }
  /* 校验并导入。成功返回 {ok:true, summary}，失败返回 {ok:false, error} */
  function importData(obj) {
    var p = null;
    if (isObj(obj) && obj.app === 'pte-wanneng' && isObj(obj.progress)) p = obj.progress;
    else if (isObj(obj) && isObj(obj.items) && 'version' in obj) p = obj;          // 也接受裸进度对象
    if (!p) return { ok: false, error: '不是本网站导出的进度文件（缺少 app / progress 字段）' };
    if (!isObj(p.items)) return { ok: false, error: '进度文件缺少 items' };
    var bad = Object.keys(p.items).some(function (k) { return !isObj(p.items[k]); });
    if (bad) return { ok: false, error: 'items 格式不正确' };
    try { if (storageOK) localStorage.setItem(BACKUP_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    state = migrate(JSON.parse(JSON.stringify(p)));
    save();
    return { ok: true, summary: { items: Object.keys(state.items).length, mistakes: Object.keys(state.mistakes).length } };
  }
  function reset() {
    try { if (storageOK) localStorage.setItem(BACKUP_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    var keep = state.settings;
    state = defaults();
    state.settings = keep;   // 重置进度但保留设置（主题、每日数量）
    save();
  }

  global.PTEStore = {
    INTERVALS: INTERVALS, MAX_BOX: MAX_BOX, MISTAKE_CLEAR_STREAK: MISTAKE_CLEAR_STREAK, KEY: KEY,
    get state() { return state; },
    storageOK: storageOK,
    today: today, addDays: addDays, daysBetween: daysBetween,
    save: save, migrate: migrate, peek: peek, status: status, isDue: isDue,
    rate: rate, setMastered: setMastered, setFlagged: setFlagged,
    addMistake: function (id) { addMistake(id); markStudy(); save(); },
    removeMistake: removeMistake, clearMistakes: clearMistakes, recordQuiz: recordQuiz,
    ensureDaily: ensureDaily,
    addBonus: function (n, allItems) { if (state.daily) { state.daily.bonus = (state.daily.bonus || 0) + n; } return ensureDaily(allItems); }, dailyQueue: dailyQueue, sortReviews: sortReviews,
    streak: streak, dueIds: dueIds, markStudy: function () { markStudy(); save(); },
    exportData: exportData, importData: importData, reset: reset,
    _setToday: function (s) { _todayOverride = s || null; }
  };
})(window);
