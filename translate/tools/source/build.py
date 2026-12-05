# -*- coding: utf-8 -*-
"""把 deck_*.py 里的手写句子 + lex*.txt 词典 + CMUdict(音标) 合成 data/sentences.json"""
import json, os, re, sys, unicodedata
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cmudict
from parse import load_decks, parse_en, strip_word

OUT = os.path.join(HERE, '..', '..', 'data', 'sentences.json')
BANK = os.path.join(HERE, '..', '..', '..', 'data', 'expressions.json')   # 主站的万能表达库
POS = {'n': '名词', 'v': '动词', 'adj': '形容词', 'adv': '副词', 'pron': '代词', 'prep': '介词', 'conj': '连词',
       'aux': '助动词', 'modal': '情态动词', 'det': '限定词', 'a1': '不定冠词', 'a2': '定冠词', 'num': '数词',
       'be': '系动词', 'inf': '不定式符号', 'int': '感叹词'}
POS_ZH = set(POS.values())
LABELS = {'主语', '谓语', '宾语', '状语', '定语', '补语', '表语', '同位语', '插入语', '连词', '分句', '宾语从句', '状语从句',
          '定语从句', '表语从句', '同位语从句', '形式主语', '真正主语', '形式宾语', '真正宾语', '间接宾语', '直接宾语', '主语从句'}

CMU = cmudict.dict()
ARPA = {'AA': 'ɑ', 'AE': 'æ', 'AH': 'ʌ', 'AO': 'ɔ', 'AW': 'aʊ', 'AY': 'aɪ', 'B': 'b', 'CH': 'tʃ', 'D': 'd', 'DH': 'ð',
        'EH': 'ɛ', 'ER': 'ɝ', 'EY': 'eɪ', 'F': 'f', 'G': 'ɡ', 'HH': 'h', 'IH': 'ɪ', 'IY': 'i', 'JH': 'dʒ', 'K': 'k',
        'L': 'l', 'M': 'm', 'N': 'n', 'NG': 'ŋ', 'OW': 'oʊ', 'OY': 'ɔɪ', 'P': 'p', 'R': 'r', 'S': 's', 'SH': 'ʃ',
        'T': 't', 'TH': 'θ', 'UH': 'ʊ', 'UW': 'u', 'V': 'v', 'W': 'w', 'Y': 'j', 'Z': 'z', 'ZH': 'ʒ'}
ONSETS = set('p b t d k g f v θ ð s z ʃ ʒ h m n l r w j tʃ dʒ pl bl kl gl fl sl pr br tr dr kr gr fr θr ʃr sp st sk sm sn sw '
             'tw kw gw spl spr str skr skw'.split())
SPELL = [(r'isation$', 'ization'), (r'ise$', 'ize'), (r'ised$', 'ized'), (r'ising$', 'izing'), (r'ours?$', lambda m: 'or' + ('s' if m.group().endswith('s') else '')),
         (r'lled$', 'led'), (r'lling$', 'ling'), (r'eing$', 'ing'), (r'ceptical$', 'keptical')]
SPECIAL = {'2050': 'twenty fifty', '2040': 'twenty forty', '2030': 'twenty thirty', '2020': 'twenty twenty', '1950': 'nineteen fifty'}


def vowel(p):
    return p[-1].isdigit()


def phones_to_ipa(ph):
    """ARPAbet(带重音数字) → IPA；重音符号放在音节起始（最大辅音起首原则）"""
    syl = []  # [(onset, nucleus, coda)] 先找元音位置
    idx = [i for i, p in enumerate(ph) if vowel(p)]
    out = []
    for p in ph:
        base = p.rstrip('012')
        s = ARPA[base]
        if vowel(p):
            st = p[-1]
            if base == 'AH':
                s = 'ə' if st == '0' else 'ʌ'
            elif base == 'ER':
                s = 'ɚ' if st == '0' else 'ɝ'
        out.append(s)
    marks = {}
    for k, vi in enumerate(idx):
        st = ph[vi][-1]
        if st not in '12':
            continue
        # 辅音簇：上一个元音之后到本元音之前
        lo = idx[k - 1] + 1 if k else 0
        cl = list(range(lo, vi))
        start = vi
        # 取最长的合法起首
        for n in range(len(cl), 0, -1):
            seg = ''.join(out[j] for j in cl[-n:])
            if k == 0 or seg in ONSETS:
                start = cl[-n]
                break
        marks[start] = 'ˈ' if st == '1' else 'ˌ'
    return ''.join(marks.get(i, '') + s for i, s in enumerate(out))


def lookup(w):
    if w in CMU:
        return CMU[w][0]
    for pat, rep in SPELL:
        w2 = re.sub(pat, rep, w)
        if w2 != w and w2 in CMU:
            return CMU[w2][0]
    # 比较级 -ier：lonely → lonelier（词干音素 + ER0）
    if w.endswith('ier') and (w[:-3] + 'y') in CMU:
        return CMU[w[:-3] + 'y'][0] + ['ER0']
    # 复合词：两段都在 CMUdict 里（motorways = motor + ways）
    for k in range(3, len(w) - 2):
        a, b = w[:k], w[k:]
        if a in CMU and b in CMU:
            pb = [p[:-1] + '2' if p.endswith('1') else p for p in CMU[b][0]]
            return CMU[a][0] + pb
    return None


def word_ipa(w):
    w = unicodedata.normalize('NFKD', w).encode('ascii', 'ignore').decode()
    if w in SPECIAL:
        return ' '.join(word_ipa(x) for x in SPECIAL[w].split())
    if '-' in w:
        return '‧'.join(word_ipa(x) for x in w.split('-'))
    ph = lookup(w)
    if ph:
        return phones_to_ipa(ph)
    m = re.match(r"^(.+?)'s$", w)  # 's 所有格
    if m:
        ph = lookup(m.group(1))
        if ph:
            last = ph[-1].rstrip('012')
            suf = ['IH0', 'Z'] if last in ('S', 'Z', 'SH', 'ZH', 'CH', 'JH') else (['S'] if last in ('P', 'T', 'K', 'F', 'TH') else ['Z'])
            return phones_to_ipa(ph + suf)
    m = re.match(r"^(.+?)s'$", w)  # 复数所有格 users'
    if m:
        ph = lookup(m.group(1) + 's')
        if ph:
            return phones_to_ipa(ph)
    return None


PART = {'been', 'made', 'begun', 'fallen', 'sent', 'grown', 'led', 'become', 'put', 'given', 'gone', 'taken', 'chosen', 'known',
        'bought', 'held', 'said', 'thought', 'considered'}
VERBISH = {'answer', 'progress', 'study', 'change', 'increase', 'drink', 'book', 'plan', 'use', 'support', 'help', 'work',
           'need', 'rest', 'focus', 'access', 'watch', 'look', 'order', 'file', 'balance', 'search', 'share', 'show', 'try', 'turn'}
ADVS = {'long', 'already', 'just', 'never', 'not', 'also', 'still', 'ever', 'recently'}


def sense(lex, w, pos):
    for p, g in lex.get(w, []):
        if p == pos:
            return p, g
    return None


def is_part(w):
    return w.endswith('ed') or w in PART


def refine(lex, ws, i, pos, gloss, groups):
    """按上下文调整多义词的词性和释义（简单规则；个别例外在句子里用 word@词性=释义 覆盖）"""
    w = ws[i]
    prev = ws[i - 1] if i else ''
    nxt = ws[i + 1] if i + 1 < len(ws) else ''
    nxt_pos = lex.get(nxt, [('', '')])[0][0]

    def to(p):
        r = sense(lex, w, p)
        return r if r else (pos, gloss)
    if pos == '名词' and prev in ('to', 'will', 'can', 'could', 'should', 'must', 'would', 'may', 'might') and sense(lex, w, '动词'):
        return sense(lex, w, '动词')
    if w == 'more' and (nxt == 'and' or prev == 'and'):
        return '限定词', '越来越（more and more）'
    if w == 'online' and nxt_pos == '名词':
        return '形容词', '在线的'
    if w == 'to':
        nv = any(p in ('动词', '系动词') for p, g in lex.get(nxt, [])) or nxt in VERBISH
        if (nv and not re.search(r"(ing|ed)$", nxt)) or nxt in ('be', 'have'):
            return '不定式符号', '要…（to do）'
    elif w in ('is', 'are', 'am', 'was', 'were', 'be', 'been'):
        nl = lex.get(nxt, [('', '')])[0][0]
        if nl == '动词' and nxt.endswith('ing') and nxt not in ('during',):
            return '助动词', '正在（进行时）'
        if nl == '动词' and is_part(nxt):
            return '助动词', '被（被动语态）'
    elif w in ('have', 'has', 'had'):
        nl = lex.get(nxt, [('', '')])[0][0]
        if w == 'had' and nxt == 'better':
            return '助动词', '最好（had better）'
        if (nl in ('动词', '系动词') and is_part(nxt)) or nxt in ADVS:
            return '助动词', {'have': '已经（完成时）', 'has': '已经（完成时）', 'had': '已经（过去完成时）'}[w]
        return to('动词')
    elif w == 'do' and nxt in ('not', 'you', 'we', 'i'):
        return '助动词', '（助动词，构成否定或疑问）'
    elif w in ('more', 'most', 'less', 'much', 'little', 'enough'):
        if nxt_pos in ('形容词', '副词') and w != 'enough':
            return {'more': ('副词', '更'), 'most': ('副词', '最'), 'less': ('副词', '更不'), 'much': ('副词', '得多'),
                    'little': ('副词', '一点')}[w]
        if nxt_pos == '名词' or lex.get(nxt, [('', '')])[0][0] == '名词':
            if w == 'enough':
                return '限定词', '足够的'
            return to('限定词') if w != 'much' else ('限定词', '很多')
        if w in ('more', 'most', 'less', 'much'):
            return to('代词')
    elif w == 'long' and nxt_pos == '名词':
        return to('形容词')
    elif w == 'first' and nxt_pos == '名词':
        return to('形容词')
    elif w == 'use':
        return to('动词') if prev in ('to', 'will', 'can', 'could', 'should') else to('名词')
    elif w == 'help':
        return to('名词') if prev in ('any', 'your', 'need', 'the', 'more') else to('动词')
    elif w == 'work':
        return to('名词') if prev in ('after', 'heavy', 'remote') else to('动词')
    elif w == 'plan':
        return to('动词') if prev in ('i', 'we', 'they') else to('名词')
    elif w == 'support':
        return to('动词') if prev in ('fully', 'to', 'will', 'can') else to('名词')
    elif w == 'need':
        return to('名词') if prev in ('no', 'the') else to('动词')
    elif w == 'causes':
        return to('名词') if prev in ('leading', 'main', 'major') else ('动词', '导致')
    elif w == 'hand':
        return to('动词') if nxt == 'in' else to('名词')
    elif w == 'turn':
        return to('名词') if prev == 'in' else to('动词')
    elif w == 'like':
        return to('介词') if prev in ('sounds',) else (pos, gloss)
    elif w in ('rich', 'poor') and prev == 'the':
        return to('名词')
    elif w == 'right' and prev == 'the':
        return to('名词')
    elif w == 'one':
        return to('代词') if prev in ('which', 'cheaper', 'smaller') else to('数词')
    elif w == 'there' and nxt in ('is', 'are', 'has', 'was'):
        return to('代词')
    # 形式主语 / 形式宾语
    if w == 'it':
        for lab, a, b in groups:
            if a <= i <= b and lab in ('形式主语', '形式宾语'):
                return '代词', '它（%s）' % lab
    return pos, gloss


def load_lex():
    lex = {}
    for fn in ('lex1.txt', 'lex2.txt', 'lex3.txt'):
        try:
            for line in open(os.path.join(HERE, fn), encoding='utf-8'):
                line = line.rstrip('\n')
                if not line or line.startswith('#'):
                    continue
                w, p, g = line.split('|')
                lex.setdefault(w, []).append((POS[p], g))
        except FileNotFoundError:
            pass
    return lex



HINT_FILE = os.path.join(HERE, 'hints.json')
HINT_MAP = {}
if os.path.exists(HINT_FILE):
    HINT_MAP = json.load(open(HINT_FILE, encoding='utf-8'))

def main(write=True):
    lex = load_lex()
    bank = {x['id']: x for x in json.load(open(BANK, encoding='utf-8'))}
    decks_out, sents, missing_ipa, missing_lex = [], [], set(), set()
    for did, name, desc, items in load_decks():
        dk = {'id': did, 'name': name, 'desc': desc, 'count': len(items)}
        if items and isinstance(items[0], dict):
            subs = []
            for it in items:
                if it['subgroup'] not in subs:
                    subs.append(it['subgroup'])
            dk['subgroups'] = [{'name': x, 'count': sum(1 for it in items if it['subgroup'] == x)} for x in subs]
        decks_out.append(dk)
        for n, it in enumerate(items, 1):
            extra = {}
            if isinstance(it, dict):   # 写作句型：带 pattern / subgroup / 自带提示
                zh, marked, note, diff, bank_id = it['zh'], it['marked'], it['note'], it['diff'], it.get('bank')
                extra = {'subgroup': it['subgroup'], 'pattern': it['pattern'], 'pattern_zh': it['pattern_zh'],
                         'hint_core': it['hint_core'], 'hint_words': it['hint_words']}
            else:
                zh, marked, note, diff = it[:4]
                bank_id = it[4] if len(it) > 4 else None
            toks, groups, ov = parse_en(marked)
            if isinstance(it, dict):
                ov.update(it.get('ovr', {}))
            tokens = []
            for i, raw in enumerate(toks):
                w = strip_word(raw)
                opos, ogloss = ov.get(i, (None, None))
                senses = lex.get(w)
                if not senses:
                    missing_lex.add(w)
                    senses = [('名词', '?')]
                pos, gloss = senses[0]
                if opos:
                    opos = POS.get(opos, opos)
                    assert opos in POS_ZH, (opos, raw)
                    for s in senses:
                        if s[0] == opos:
                            pos, gloss = s
                            break
                    else:
                        pos = opos
                if ogloss:
                    gloss = ogloss
                if not opos:
                    pos, gloss = refine(lex, [strip_word(x) for x in toks], i, pos, gloss, groups)
                elif opos == '不定式符号' and not ogloss:
                    gloss = '要…（to do）'
                ipa = word_ipa(w)
                if ipa is None:
                    missing_ipa.add(w)
                    ipa = ''
                tokens.append({'w': raw, 'ipa': ipa, 'pos': pos, 'gloss_zh': gloss})
            en = ' '.join(toks)
            for lab, a, b in groups:
                assert lab in LABELS, (lab, marked)
            s = {'id': '%s-%03d' % (did, n), 'deck': did, 'zh': zh, 'en': en, 'tokens': tokens,
                 'groups': [{'label': l, 'from': a, 'to': b} for l, a, b in groups], 'note': note, 'difficulty': diff}
            if bank_id:
                assert bank_id in bank, bank_id
                s['bank'] = bank_id
                s['bank_expr'] = bank[bank_id]['expression']
            if s['id'] in HINT_MAP:
                s.update(HINT_MAP[s['id']])
            s.update(extra)
            sents.append(s)
    if missing_ipa or missing_lex:
        print('缺音标:', sorted(missing_ipa)); print('缺词典:', sorted(missing_lex))
    data = {'version': 1, 'ipa_source': 'CMU Pronouncing Dictionary（美式，经 ARPAbet→IPA 转换）', 'decks': decks_out, 'sentences': sents}
    if write:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        json.dump(data, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('写入', OUT, len(sents), '句')
    return data

if __name__ == '__main__':
    main()
