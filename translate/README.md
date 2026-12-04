# 听写练习（中译英逐词听写）

纯静态页面（HTML + CSS + 原生 JavaScript），和主站一样：**双击 `index.html` 就能用**，也能放在 GitHub Pages 上，手机直接打开。

在线地址：<https://daniuhello.github.io/pte-practice/translate/>　主站：[`../index.html`](../index.html)

## 怎么练

1. 看上方的中文句子，在下面的横线里写英文——**一个词一格**，横线长度对应单词长度（含句末标点，标点可以不写）。
2. **空格键**跳到下一格，**Backspace**（当前格为空时）回到上一格，**Enter** 提交。
3. 提交后看答案：每个词有音标、词性、中文释义，词按“主语 / 谓语 / 宾语 / 状语 …”分块；下面是译文、可展开的「句子解析」、朗读波形条。错词标红，并显示你写的内容。
4. 底部有 重新听写 / 随机题 / 收藏 / 完成该题。

判分：不分大小写、忽略标点；`don't` 与 `do not`、`it's` 与 `it is`、`colour` 与 `color`、`organise` 与 `organize`、连字符词拆开写 都算对。

## 内容（309 句）

| 牌组 | 句数 | 内容 |
|---|---|---|
| 口语常用表达 | 72 | 表达观点、同意与反对、委婉说法、举例、过渡 |
| PTE 写作高分句 | 109 | 每句都用到主站「万能表达」库里的一个表达（题卡上有 📚 标记） |
| 学术话题 | 65 | 教育 / 科技 / 环境 / 健康 / 社会 |
| 日常生活 | 63 | 购物、出行、饮食、工作、社交 |

另有三个“虚拟牌组”：**全部题目**、**错题**（答错自动加入，之后连续答对 2 次移出）、**收藏**。

## 功能

顶栏：设置 · 深色 · 全屏 · 答案弹窗（答案显示在弹窗里）· 美音 / 英音（朗读用 en-US / en-GB）· 中文（显示或隐藏释义和译文）。
另有：进度条与用时、上一句 ✓/✗ 回顾、已答对 / 已答错 / 实时正确率、顺序 / 随机出题（随机时优先抽没练过或上次答错的）、难度筛选、语速、提交后自动朗读、音标开关、导出 / 导入进度、续学位置。

快捷键见「设置」里的列表（空格 / Backspace / Enter / Alt+←→ / Alt+L / R N F / Esc）。

手机：每个空格都是真正的输入框（字号 18px，iOS 不会放大页面），可直接用系统键盘；手机键盘上的空格键同样会跳到下一格，也可以一次粘贴一整句。

## 数据与进度

- 进度存在浏览器的 `localStorage`，key 为 `pte-translate-progress-v1`（与主站的 key 不同）：每句的答题次数 / 答对次数、收藏、错题、各牌组的续学位置、设置。**只在当前浏览器里**，换设备请用 设置 → 导出 / 导入。
- 题库在 `data/sentences.json`。放在网上时读取 JSON；双击打开（`file://`）时浏览器不允许 fetch 本地文件，改为加载同内容的 `data/sentences.js`。改完 JSON 后运行：

  ```bash
  python3 tools/validate.py     # 校验数据
  python3 tools/json2js.py      # 同步 sentences.js
  ```

- 每句的数据结构：`zh`、`en`、`tokens [{w, ipa, pos, gloss_zh}]`、`groups [{label, from, to}]`、`note`、`difficulty`（1 入门 / 2 进阶 / 3 挑战）、可选 `bank` / `bank_expr`。
- 想新增句子：见 `tools/source/README.md`（手写源文件 + 词典 + 生成脚本）。

## 文件结构

```
translate/
├── index.html
├── css/translate.css
├── js/tmatch.js      判分（对齐、缩写、英美拼写）
├── js/tstore.js      localStorage、导入导出
├── js/tapp.js        界面、出题、朗读、快捷键
├── data/sentences.json / sentences.js
└── tools/validate.py  json2js.py  source/（句子源文件与生成脚本）
```

## 已知限制

- 音标来自 CMU 发音词典（**美式**），英音朗读时音标仍显示美式；词典里没有的词（少数复合词）用词干拼合。
- 词性 / 中文释义是“词典 + 上下文规则”生成的，个别多义词可能不够贴切，发现了可以在 `tools/source` 里改。
- 朗读依赖浏览器自带的语音：不同设备的音色、是否有英音语音各不相同；波形条只是播放进度的示意，不是真实音频波形。
- iPhone 的 Safari 不支持网页全屏，所以那里“全屏”按钮不显示。
