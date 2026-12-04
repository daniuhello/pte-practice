#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 data/sentences.json：词拼起来等于整句、成分覆盖全部词且不重叠、无重复、字段齐全。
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
    for k in ('id', 'deck', 'zh', 'en', 'tokens', 'groups', 'note', 'difficulty'):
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
for d in data['decks']:
    if counts.get(d['id']) != d['count']: errs.append('牌组 %s 计数不符' % d['id'])
print('句子 %d，牌组 %s' % (len(data['sentences']), {d['id']: counts.get(d['id']) for d in data['decks']}))
if errs:
    print('发现 %d 个问题：' % len(errs))
    for e in errs: print(' -', e)
    sys.exit(1)
print('校验通过 ✓')
