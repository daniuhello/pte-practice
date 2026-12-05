# tools/source —— 句子库的“源文件”

`../../data/sentences.json` 是由这里的手写源文件生成的：

| 文件 | 内容 |
|---|---|
| `deck_kou.py` / `deck_xie.py` / `deck_xue.py` / `deck_ri.py` | 四个牌组。每句 `(中文, 带成分标注的英文, 句子解析, 难度[, 万能表达 id])` |
| `deck_pat.py` + `pat_01.py` … `pat_06.py` | 写作句型 300。每项 `(子类, 句型, 句型说明, 中文, 带成分标注的例句, 用法说明, 难度, 句子主干, "中=英;中=英", 万能表达 id 或 None)`；`deck_pat.py` 里的 `OVR` 按例句片段覆盖个别词的词性 / 释义 |
| `lex1.txt` / `lex2.txt` / `lex3.txt` | 词典：`词|词性缩写|中文释义`。同一个词可以有多行（不同词性）；`lex2` 放第二义项，`lex3` 是写作句型新增的词 |
| `parse.py` | 解析 `[成分|英文片段]` 标注、`word@词性=释义` 覆盖 |
| `build.py` | 合成 JSON：音标来自 CMU 发音词典（`pip install cmudict`），词性/释义来自词典 + 上下文规则，并并入 `hints.json` |
| `hints.json` / `hints.tsv` | 每句手写的提示：`hint_core`（句子中文主干）和 2–4 个 `hint_words`（中文 → 英文，英文必须出现在原句中） |

## 新增一句

在对应牌组文件的列表末尾加一行，例如：

```python
("我们应该多喝水。", "[主语|We] [谓语|should drink] [宾语|more water.]", "should 后接动词原形。more water 中 more 修饰不可数名词。", 1),
```

- 成分标注：`[标签|英文片段]`，片段按顺序连起来就是整句；标签可用 主语/谓语/宾语/状语/定语/补语/表语/同位语/插入语/连词/分句/…从句/形式主语/真正主语 等
- 标点跟着词走（`water.`），判分时标点会被忽略
- 个别词需要覆盖默认词性或释义：`drink@动词`、`means@名词=手段，方式`
- 词典里缺词时 `build.py` 会提示，补到 `lex1.txt` 里（词性缩写：n v adj adv pron prep conj aux modal det a1(不定冠词) a2(定冠词) num be inf）

## 生成

```bash
pip install cmudict
python3 tools/source/build.py     # 写出 data/sentences.json（需要先把新增的词补进词典）
python3 tools/validate.py         # 校验：词拼接=整句、成分覆盖、无重复、字段齐全；写作句型总数 300、子类计数、句型规范化后不重复
python3 tools/json2js.py          # 同步 data/sentences.js（双击打开的 file:// 模式用）
```

> 这些源文件只用于生成数据，网站运行时不会加载它们。
