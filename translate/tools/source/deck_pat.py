# -*- coding: utf-8 -*-
"""写作句型 300：15 个子类，每条 = 一个句型 + 一个例句（例句即听写目标）。
内容分在 pat_01.py … pat_06.py，每项为
(子类, 句型, 句型说明, 中文, 带成分标注的例句, 用法说明, 难度, 句子主干, "中=英;中=英", 万能表达 id 或 None)
"""
from pat_01 import ITEMS as A
from pat_02 import ITEMS as B
from pat_03 import ITEMS as C
from pat_04 import ITEMS as D
from pat_05 import ITEMS as E
from pat_06 import ITEMS as F

SUBGROUPS = ['开头引入', '表达观点', '让步与转折', '因果', '举例', '对比', '递进', '强调', '条件与假设', '比较结构',
             '从句与非谓语', '趋势与数据', '建议与解决', '总结结论', '委婉表达']


def _item(t):
    sub, pat, pat_zh, zh, marked, note, diff, core, words, bank = t
    hw = []
    for pair in words.split(';'):
        z, e = pair.split('=', 1)
        hw.append({'zh': z.strip(), 'en': e.strip()})
    return {'subgroup': sub, 'pattern': pat, 'pattern_zh': pat_zh, 'zh': zh, 'marked': marked, 'note': note,
            'diff': diff, 'hint_core': core, 'hint_words': hw, 'bank': bank}


_all = [_item(t) for t in A + B + C + D + E + F]
# 按子类顺序排列（同一子类内保持书写顺序）
ITEMS = sorted(_all, key=lambda x: SUBGROUPS.index(x['subgroup']))
DECK = ('pat', '写作句型 300', '最实用的 300 个写作句型，分 15 个子类；每条一个句型 + 一个例句，Essay 和 SWT 直接套用', ITEMS)


# ---- 词性 / 释义的上下文覆盖：{例句中独有的片段: {'词' 或 '词#第几次': '词性=释义'}} ----
OVR = {
    'diet matters more': {'more': 'adv=更（多）'},
    'are rising': {'are': 'aux=正在（进行时）', 'rising': 'v=上升（现在分词）'},
    'in public places': {'places': 'n=场所'},
    'reading helps improve': {'reading': 'n=阅读'},
    'as important as reading': {'reading': 'n=阅读'},
    'not the only measure': {'only': 'adj=唯一的'},
    'To my mind': {'mind': 'n=想法；看法'},
    'benefit students more': {'more': 'adv=更多'},
    'young people lack patience': {'lack': 'v=缺乏'},
    'relying too much': {'much': 'adv=过多地'},
    'house prices have risen': {'have': 'aux=已经（完成时）'},
    'That said, many readers': {'That': 'pron=那；这（That said）', 'said': 'v=说（That said 话虽如此）'},
    'the train had left': {'had': 'aux=已经（过去完成时）'},
    'offset by lower': {'lower': 'adj=更低的'},
    'at the same time it': {'same': 'adj=相同的'},
    'leads to lower productivity': {'to': 'prep=导致（lead to）', 'lower': 'adj=更低的'},
    'As a result of heavy rain': {'result': 'n=结果', 'rain': 'n=雨'},
    'that is why students': {'that': 'pron=那；这'},
    'longer than before': {'before': 'adv=以前'},
    'now use tablets': {'use': 'v=使用'},
    'about one hundred calories': {'about': 'adv=大约'},
    'but a few': {'few': 'pron=少数（a few）'},
    'about ten hours': {'about': 'adv=大约'},
    'mostly own their homes': {'own': 'v=拥有'},
    'girls prefer reading': {'reading': 'n=阅读'},
    'young people change jobs': {'change': 'v=换；改变'},
    'When incomes rise': {'rise': 'v=上升', 'fall': 'v=下降', 'more': 'adv=更多'},
    'a lot in common': {'common': 'n=共同之处（in common）'},
    'the body needs food': {'needs': 'v=需要（第三人称单数）', 'needs#2': 'v=需要（第三人称单数）', 'mind': 'n=头脑；大脑'},
    'Reading not only': {'Reading': 'n=阅读'},
    'To make matters worse': {'matters': 'n=事情；情况', 'that': 'det=那'},
    'for a walk': {'walk': 'n=散步'},
    'employees value flexible': {'value': 'v=重视'},
    'Added to this': {'this': 'pron=这', 'use': 'v=使用'},
    "her parents' support": {'her': 'det=她的'},
    'It should be stressed': {'be': 'aux=被（被动语态）', 'stressed': 'v=强调（过去分词）'},
    'What matters most': {'most': 'adv=最'},
    'Only by working together': {'working': 'v=工作（动名词）'},
    'Never before have': {'have': 'aux=已经（完成时）', 'access': 'n=获取；使用权', 'so': 'adv=如此'},
    'Above all, a good': {'all': 'pron=一切（above all）'},
    'read a little every day': {'little': 'pron=一点（a little）'},
    'will keep rising': {'rising': 'v=上升（动名词）'},
    'Had I known': {'Had': 'aux=已经（过去完成时）', 'have': 'aux=已经（完成时）'},
    'please use the stairs': {'use': 'v=使用'},
    'company provided a guarantee': {'provided': 'v=提供（过去式）'},
    'new bridge will open': {'open': 'v=开放；通车'},
    'I had learnt': {'had': 'aux=已经（过去完成时）'},
    'The more you practise': {'more': 'adv=越（the more … the more）', 'more#2': 'adv=越'},
    'No sooner had I': {'had': 'aux=已经（过去完成时）', 'home': 'adv=到家'},
    'Hardly had he': {'had': 'aux=已经（过去完成时）'},
    'not so much a lack': {'much': 'adv=（not so much … as）与其说', 'planning': 'n=规划'},
    'as the old one.': {'one': 'pron=一个（代替前文名词）'},
    'This book is more interesting': {'book': 'n=书', 'book#2': 'n=书', 'have': 'aux=已经（完成时）', 'read': 'v=读（过去分词）'},
    'Working in teams': {'Working': 'v=工作（动名词）', 'working': 'v=工作（动名词）'},
    'students in the past': {'past': 'n=过去'},
    'costs the same as': {'costs': 'v=花费（第三人称单数）', 'one': 'pron=一个（代替前文名词）'},
    'no more a fish': {'more': 'adv=（no more … than）同……一样不'},
    'the second largest': {'second': 'num=第二'},
    'who exercise regularly': {'exercise': 'v=锻炼', 'to': 'inf=要…（to do）', 'sleep': 'v=睡觉', 'better': 'adv=更好'},
    'the book has been translated': {'book': 'n=书'},
    'migrants to find work': {'work': 'n=工作'},
    'can walk to work': {'work': 'n=上班；工作', 'to#2': 'prep=去；到'},
    'The book was so well': {'book': 'n=书', 'so': 'adv=如此'},
    'such a moving film': {'moving': 'adj=感人的'},
    'students can study': {'study': 'v=学习'},
    'Long working hours': {'Long': 'adj=长的'},
    'should invest more': {'more': 'adv=更多'},
    'policies to bring down': {'to': 'inf=要…（to do）'},
    'Companies that pollute': {'that': 'pron=（关系代词）……的'},
    'In light of the above': {'above': 'n=上述内容'},
    'free healthcare benefits': {'benefits': 'v=有益于（第三人称单数）'},
    'As discussed above': {'above': 'adv=在上面'},
    'With this in mind': {'mind': 'n=心里（in mind）', 'this': 'pron=这'},
    'willing to try': {'try': 'v=尝试'},
    'are likely to keep rising': {'rising': 'v=上升（动名词）'},
    'a cold clears up': {'cold': 'n=感冒'},
    'need more practical': {'more': 'det=更多的'},
    'hard work leads': {'work': 'n=工作'},
    'Where possible, use': {'use': 'v=使用'},
    'There seems to be': {'There': 'pron=（there be 结构）'},
    'has no place': {'place': 'n=位置；一席之地'},
}


def _apply_ovr():
    from parse import parse_en, strip_word
    used = set()
    for it in ITEMS:
        toks, _, _ = parse_en(it['marked'])
        plain = ' '.join(toks)
        ov = {}
        for key, spec in OVR.items():
            if key not in plain:
                continue
            used.add(key)
            for w, ps in spec.items():
                word, _, nth = w.partition('#')
                nth = int(nth or 1)
                hits = [i for i, t in enumerate(toks) if strip_word(t) == word.lower()]
                assert len(hits) >= nth, (key, w, plain)
                p, g = ps.split('=', 1)
                ov[hits[nth - 1]] = (p, g)
        it['ovr'] = ov
    missing = set(OVR) - used
    assert not missing, missing


_apply_ovr()
