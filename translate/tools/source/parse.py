# -*- coding: utf-8 -*-
import os, re, sys, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
DECKS = ['kou', 'xie', 'xue', 'ri', 'pat']
GRP = re.compile(r'\[([^|\]]+)\|([^\]]+)\]')

def load_decks():
    out = []
    for d in DECKS:
        m = importlib.import_module('deck_' + d)
        out.append(m.DECK)
    return out

def strip_word(t):
    """去掉首尾标点，保留词内的 ' 和 -，返回小写词"""
    w = t.strip('.,;:!?"()“”‘’')
    w = w.replace('’', "'")
    return w.lower()

def parse_en(marked):
    """返回 tokens(原文词), groups [(label, from, to)], overrides {idx:(pos,gloss)}"""
    pos_i = 0
    toks, groups, ov = [], [], {}
    rest = marked.strip()
    last = 0
    for m in GRP.finditer(rest):
        between = rest[last:m.start()].strip()
        if between:
            raise ValueError('未标注成分的片段: %r in %r' % (between, marked))
        label, text = m.group(1), m.group(2).strip()
        start = len(toks)
        for raw in text.split():
            pos = gloss = None
            if '@' in raw:
                raw, spec = raw.split('@', 1)
                tail = re.search(r'[.,;:!?]+$', spec)
                if tail:
                    spec, raw_tail = spec[:tail.start()], tail.group()
                    raw = raw + raw_tail
                if '=' in spec:
                    pos, gloss = spec.split('=', 1)
                else:
                    pos = spec
            ov[len(toks)] = (pos, gloss)
            toks.append(raw)
        groups.append((label, start, len(toks) - 1))
        last = m.end()
    if rest[last:].strip():
        raise ValueError('尾部未标注: %r' % rest[last:])
    return toks, groups, ov

if __name__ == '__main__':
    n = 0; words = {}
    for did, name, desc, items in load_decks():
        for it in items:
            toks, g, ov = parse_en(it['marked'] if isinstance(it, dict) else it[1])
            n += 1
            for t in toks:
                words.setdefault(strip_word(t), 0); words[strip_word(t)] += 1
    print(n, 'sentences', len(words), 'unique words')
