/* =========================================================
   进度存储（localStorage）—— 与主站的 key 不同：pte-translate-progress-v1
   结构：
   {
     v: 1,
     settings: { theme, voice:'us'|'gb', showZh, popup, mode:'seq'|'rand', diff:0|1|2|3, autoSpeak, showIpa, rate, liveCheck },
     hints:  { [sentenceId]: 1 },             // 用过提示的句子
     items: { [sentenceId]: { a: 提交次数, c: 答对次数, last: true|false, ts: 最近时间 } },
     fav:   { [sentenceId]: 1 },
     wrong: { [sentenceId]: 连续答对次数 }   // 答错进入；连续答对 2 次移出
     pos:   { [deckId]: sentenceId },        // 每个牌组的续学位置
     deck:  当前牌组 id,
     last:  { id, ok },                      // 上一题
     seconds: 累计练习秒数
   }
   对外：window.TStore
   ========================================================= */
(function () {
  'use strict';
  var KEY = 'pte-translate-progress-v1';
  var MAIN_KEY = 'pte-wanneng-progress'; // 主站的 key，只读取其中的深色模式设置作为初始值
  var WRONG_CLEAR = 2;                   // 连续答对几次后移出错题

  function defaults() {
    return {
      v: 1,
      settings: { theme: null, voice: 'us', showZh: true, popup: false, mode: 'seq', diff: 0, autoSpeak: false, showIpa: true, rate: 1, liveCheck: true, showPattern: true, patSub: '' },
      items: {}, fav: {}, wrong: {}, pos: {}, hints: {}, deck: 'kou', last: null, seconds: 0
    };
  }

  var state = defaults();
  var memoryOnly = false; // localStorage 不可用（隐私模式）时仅保存在内存里

  function merge(base, src) {
    if (!src || typeof src !== 'object') return base;
    base.settings = Object.assign(base.settings, src.settings || {});
    ['items', 'fav', 'wrong', 'pos', 'hints'].forEach(function (k) { if (src[k] && typeof src[k] === 'object') base[k] = src[k]; });
    if (typeof src.deck === 'string') base.deck = src.deck;
    if (src.last && typeof src.last === 'object') base.last = src.last;
    if (typeof src.seconds === 'number') base.seconds = src.seconds;
    return base;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) state = merge(defaults(), JSON.parse(raw));
      else {
        // 第一次打开：沿用主站的深色/浅色设置
        var m = JSON.parse(localStorage.getItem(MAIN_KEY) || '{}');
        if (m.settings && (m.settings.theme === 'dark' || m.settings.theme === 'light')) state.settings.theme = m.settings.theme;
      }
    } catch (e) { memoryOnly = true; }
    return state;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); memoryOnly = false; } catch (e) { memoryOnly = true; }
  }

  /** 记录一次提交 */
  function record(id, ok) {
    var it = state.items[id] || (state.items[id] = { a: 0, c: 0, last: false, ts: 0 });
    it.a++; if (ok) it.c++;
    it.last = !!ok; it.ts = Date.now();
    if (!ok) state.wrong[id] = 0;
    else if (id in state.wrong) {
      state.wrong[id]++;
      if (state.wrong[id] >= WRONG_CLEAR) delete state.wrong[id];
    }
    state.last = { id: id, ok: !!ok };
    save();
  }

  function toggleFav(id) {
    if (state.fav[id]) delete state.fav[id]; else state.fav[id] = 1;
    save();
    return !!state.fav[id];
  }

  function exportJSON() { return JSON.stringify(state, null, 1); }

  /** 导入：校验后整体替换；失败抛出 Error */
  function importJSON(text) {
    var o = JSON.parse(text);
    if (!o || o.v !== 1 || typeof o.items !== 'object') throw new Error('不是有效的听写进度文件');
    state = merge(defaults(), o); save();
  }

  function reset() { state = defaults(); save(); }
  /** 只清除某些句子的统计 */
  function resetItems(ids) { ids.forEach(function (id) { delete state.items[id]; delete state.wrong[id]; delete state.hints[id]; }); save(); }

  /** 记录本题用过提示；不计入对错分 */
  function useHint(id) {
    if (!id) return;
    state.hints[id] = 1;
    save();
  }

  window.TStore = {
    KEY: KEY, WRONG_CLEAR: WRONG_CLEAR,
    load: load, save: save, get: function () { return state; }, record: record, useHint: useHint, toggleFav: toggleFav,
    exportJSON: exportJSON, importJSON: importJSON, reset: reset, resetItems: resetItems,
    isMemoryOnly: function () { return memoryOnly; }
  };
})();
