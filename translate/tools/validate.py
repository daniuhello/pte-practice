#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 data/sentences.json：词拼起来等于整句、成分覆盖全部词且不重叠、无重复、字段齐全；每句有 hint_core 和 2–4 条 hint_words，且英文出现在原句中。
用法：python3 tools/validate.py            （在 translate/ 目录下）"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
path = os.path.join(HERE, '..', 'data', 'sentences.json')
data = json.load(open(path, encoding='utf-8'))
errs = []
ids, ens, zhs = set(), {}, {}
deck_ids = {d['id'] for d in data['decks']}
POS = {'名词', '动词', '形容词', '副词', '代词', '介词', '连词', '助动词', '情态动词', '限定词', '不定冠词', '定冠词', '数词', '系动词', '不定式符号', '感叹词'}
counts = {}
for s in data['sentences']:
    sid = s.get('id')
    for k in ('id', 'deck', 'zh', 'en', 'tokens', 'groups', 'note', 'difficulty', 'hint_core', 'hint_words'):
        if k not in s or s[k] in ('', None, []):
            errs.append('%s 缺字段 %s' % (sid, k))
    if sid in ids: errs.append('%s id 重复' % sid)
    ids.add(sid)
    if s['deck'] not in deck_ids: errs.append('%s 牌组不存在 %s' % (sid, s['deck']))
    counts[s['deck']] = counts.get(s['deck'], 0) + 1
    key = re.sub(r'\W+', ' ', s['en'].lower()).strip()
    if key in ens: errs.append('%s 与 %s 英文重复' % (sid, ens[key]))
    ens[key] = sid
    if s['zh'] in zhs: errs.append('%s 与 %s 中文重复' % (sid, zhs[s['zh']]))
    zhs[s['zh']] = sid
    toks = s['tokens']
    if ' '.join(t['w'] for t in toks) != s['en']: errs.append('%s 词拼接 ≠ en' % sid)
    for i, t in enumerate(toks):
        if not t.get('ipa'): errs.append('%s 第%d词缺音标 %s' % (sid, i, t['w']))
        if t.get('pos') not in POS: errs.append('%s 第%d词词性无效 %s' % (sid, i, t.get('pos')))
        if not t.get('gloss_zh') or t['gloss_zh'] == '?': errs.append('%s 第%d词缺释义 %s' % (sid, i, t['w']))
        if ' ' in t['w'] or not t['w']: errs.append('%s 第%d词含空格或为空' % (sid, i))
    nxt = 0
    for g in s['groups']:
        if g['from'] != nxt or g['to'] < g['from']: errs.append('%s 成分 %s 不连续（应从 %d 开始）' % (sid, g['label'], nxt))
        nxt = g['to'] + 1
    if nxt != len(toks): errs.append('%s 成分没有覆盖全部词（%d/%d）' % (sid, nxt, len(toks)))
    if s['difficulty'] not in (1, 2, 3): errs.append('%s 难度无效' % sid)
    if not re.search(r'[\u4e00-\u9fff]', s['zh']): errs.append('%s zh 不含中文' % sid)
    if not s['en'][0].isupper(): errs.append('%s 句首未大写' % sid)
    if not re.search(r'[.?!]$', s['en']): errs.append('%s 句末无标点' % sid)
    # 提示：主干 + 2–4 个重要词汇；英文必须在原句中连续出现
    if not re.search(r'[\u4e00-\u9fff]', s.get('hint_core') or ''):
        errs.append('%s hint_core 无中文' % sid)
    hw = s.get('hint_words') or []
    if not (2 <= len(hw) <= 4):
        errs.append('%s hint_words 应为 2–4 条，实际 %d' % (sid, len(hw)))
    def _nt(w):
        return re.sub(r"[^a-z0-9'-]", '', w.lower().replace('’', "'"))
    tks = [_nt(t['w']) for t in toks if _nt(t['w'])]
    hzhs, hens = [], []
    for w in hw:
        zh, en = (w or {}).get('zh', ''), (w or {}).get('en', '')
        if not zh or not en or not re.search(r'[\u4e00-\u9fff]', zh):
            errs.append('%s hint_words 字段不完整 %s' % (sid, w))
            continue
        parts = [_nt(p) for p in en.split() if _nt(p)]
        ok = any(tks[i:i+len(parts)] == parts for i in range(len(tks)-len(parts)+1)) if parts else False
        if not ok:
            errs.append('%s 提示英文不在原句中：%s' % (sid, en))
        hzhs.append(zh); hens.append(en.lower())
    if len(set(hzhs)) != len(hzhs): errs.append('%s 提示中文重复' % sid)
    if len(set(hens)) != len(hens): errs.append('%s 提示英文重复' % sid)
    if s.get('hint_core') in hzhs: errs.append('%s 主干与某条词汇中文重复' % sid)
for d in data['decks']:
    if counts.get(d['id']) != d['count']: errs.append('牌组 %s 计数不符' % d['id'])

# ---- 写作句型 300（deck = pat）：总数 300、子类计数、句型不重复、例句不与其他牌组重复 ----
pats = [s for s in data['sentences'] if s['deck'] == 'pat']
sub_counts = {}
if pats:
    if len(pats) != 300: errs.append('写作句型应为 300 条，实际 %d' % len(pats))
    pdeck = next(d for d in data['decks'] if d['id'] == 'pat')
    seen_pat = {}
    def _pnorm(p):   # 规范化后比较：只去掉标点、省略号、加号和大小写差异
        p = re.sub(r"[（）()/+…,.;:!?，、“”]+", " ", p.lower())
        return ' '.join(p.split())
    for s in pats:
        sid = s['id']
        for k in ('pattern', 'pattern_zh', 'subgroup'):
            if not s.get(k): errs.append('%s 缺字段 %s' % (sid, k))
        if not re.search(r'[A-Za-z]', s.get('pattern', '')): errs.append('%s 句型不含英文' % sid)
        sub_counts[s.get('subgroup')] = sub_counts.get(s.get('subgroup'), 0) + 1
        key = _pnorm(s.get('pattern', ''))
        if key in seen_pat: errs.append('%s 句型与 %s 规范化后相同：%s' % (sid, seen_pat[key], key))
        seen_pat[key] = sid
    exp = {g['name']: g['count'] for g in pdeck.get('subgroups', [])}
    if exp != sub_counts: errs.append('子类计数与 decks.subgroups 不符 %s / %s' % (exp, sub_counts))
    if not (14 <= len(sub_counts) <= 16): errs.append('子类数量应约 15，实际 %d' % len(sub_counts))
    for g, n in sub_counts.items():
        if not (15 <= n <= 25): errs.append('子类 %s 数量 %d 不在 15–25' % (g, n))
print('句子 %d，牌组 %s' % (len(data['sentences']), {d['id']: counts.get(d['id']) for d in data['decks']}))
if sub_counts: print('写作句型子类：', '，'.join('%s %d' % kv for kv in sub_counts.items()))
if errs:
    print('发现 %d 个问题：' % len(errs))
    for e in errs: print(' -', e)
    sys.exit(1)
print('校验通过 ✓')
