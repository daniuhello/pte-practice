# PTE 写作「万能表达」练习网站

纯静态网站（HTML + CSS + 原生 JavaScript），无框架、无后端、无需构建。
**双击 `index.html` 就能用**，也可以直接部署到 GitHub Pages / Netlify。

功能：学习模式 · 闪卡复习（Leitner 间隔重复）· 测验（中译英 / 句子填空 / 选择题）· 写作练习（Essay + SWT）· 错题本 · 学习进度 · 每日任务 · 导出/导入进度 · 深色模式 · 例句朗读。

> 另有 **[听写练习](translate/index.html)**：中文翻译成英文，逐词听写（609 句，含「写作句型 300」，带音标、词性、句子成分和解析）。说明见 [translate/README.md](translate/README.md)。

---

## 1. 怎么打开

- **电脑**：解压后双击 `index.html`，用 Chrome / Edge / Safari / Firefox 打开即可。
- **手机**：建议部署到 GitHub Pages 或 Netlify（见第 4 节），然后用手机浏览器打开网址，可「添加到主屏幕」当 App 用。
- 学习进度保存在**当前浏览器**里（localStorage）。换浏览器 / 换设备请用「导出 / 导入进度」（见第 5 节）。

> 小提示：双击打开时，页面读取的是 `data/expressions.js`；放到网上（或本地服务器）时读取的是 `data/expressions.json`。原因见下一节。

---

## 2. 怎么新增 / 修改内容

所有表达都在 **`data/expressions.json`**，你只需要改这个文件。每条长这样：

```json
{
  "id": "opinion-001",
  "category": "表达观点",
  "expression": "I firmly believe that…",
  "meaning_cn": "我坚信…；直接、明确地亮出立场。场景：Essay 开头段末句（thesis）或结尾段重申立场。SWT：不宜（避免第一人称）",
  "example1": "I firmly believe that online learning should complement, rather than replace, face-to-face teaching.",
  "example2": "I firmly believe that governments must invest more in renewable energy to cut carbon emissions.",
  "alternatives": ["I strongly believe that…", "I am certain that…"],
  "pitfall": "一句只用一个观点词：✗ In my opinion, I firmly believe that… → ✓ I firmly believe that…",
  "level": "★"
}
```

| 字段 | 含义 | 说明 |
|---|---|---|
| `id` | 唯一编号 | 学习进度按 id 记录，**改了 id 这条的进度就会丢**；新增时随便起一个不重复的（如 `opinion-019`），留空也行（网站会自动生成） |
| `category` | 功能分类 | 分类按 JSON 里**首次出现的顺序**自动生成，新建分类直接写新名字即可 |
| `expression` | 英文表达 | 用 `…` 表示可替换的内容；`A / B` 表示二选一；`(xxx)` 表示可省略。测验会自动理解这些写法 |
| `meaning_cn` | 中文含义 | 格式：`中文意思。场景：……。SWT：可用 / 句中可用 / 不宜（原因）`。第一个句号前的部分用作闪卡正面；`SWT：` 后面决定写作页 SWT 题是否推荐它 |
| `example1` / `example2` | 两个例句 | 例句里要**真的用到这个表达**（句子填空靠它挖空） |
| `alternatives` | 同功能替换表达 | 数组；测验「中译英」写替换表达也算对 |
| `pitfall` | 易错提醒 | 任意文字 |
| `level` | 等级 | `★`（必背）或 `☆`（进阶） |

### 改完之后

- **放在网上（GitHub Pages / Netlify）**：直接上传新的 `expressions.json` 就生效，不用做别的。
- **双击打开的本地版**：还要运行一次同步脚本，把 JSON 生成到 `data/expressions.js`：

  ```bash
  python3 tools/json2js.py      # 或：node tools/json2js.js
  ```

  脚本会检查 JSON 格式，出错时告诉你第几行（常见错误：最后一项后多了逗号、字符串里有未转义的英文双引号）。

> 为什么要两份？Chrome 出于安全原因，禁止 `file://` 页面用 fetch 读取本地 JSON。所以网站在 http(s) 下读 JSON，在双击打开时改为加载同内容的 `.js` 文件。

### 写作题目

写作题在 `data/prompts.json`（Essay 9 道 + SWT 3 道），字段：`id, type("essay"|"swt"), title, topic, prompt, passage(SWT 原文), keywords(用于推荐相关表达), sample(SWT 参考答案，可选)`。改完同样运行 `python3 tools/json2js.py`。

### 从表达库批量导入

如果你有 CSV（表头 `category,expression,meaning_cn,example1,example2,alternatives,pitfall,level`，替换表达用 `; ` 分隔）或 JSON 表达库：

```bash
python3 tools/import_bank.py 路径/expressions.csv     # 或 .json
```

会自动清洗、查重、补 id，并同时生成 `expressions.json` 和 `expressions.js`。

---

## 3. 各功能怎么用

- **今日任务**：每天自动安排「到期复习（错题优先）+ 15 条新学」，点「开始今日任务」进入闪卡。每日新学数量可在「设置」里改。
- **学习模式**：按分类筛选、搜索、只看 ★；每张卡可标「已掌握」或「待复习」（待复习会在今天到期）。🔊 朗读例句（浏览器支持时，优先英式发音）。
- **闪卡复习**：先看中文 → 回忆 → 翻面 → 打分。键盘：空格翻面，1/2/3 打分。
  - 记得：进入下一个盒子，间隔 1 → 3 → 7 → 14 天；在 14 天盒再记得 = 已掌握。
  - 模糊：留在原盒子，明天再看。
  - 忘了：回到 1 号盒（明天），并进入错题本；本轮末尾再出现一次。
- **测验**：中译英（允许小拼写误差，写替换表达也算对，答错会显示逐词对比）、句子填空（可点「给我选项」）、选择题。答错自动进错题本。
- **写作练习**：实时词数（Essay 200–300；SWT 5–75 词且只能一句，多句会提醒）；「查看本篇可用的万能表达」按功能推荐并可一键插入；「检查已用表达」高亮你已经用上的表达。草稿自动保存。
- **错题本**：按错误次数排序，可直接闪卡复习或做错题测验；连续答对 2 次自动移出。
- **进度**：已掌握数、各分类完成度、Leitner 盒子分布、连续学习天数、测验正确率、最近 4 周记录。

---

## 4. 部署到网上

### GitHub Pages
1. 在 GitHub 新建一个仓库（例如 `pte-expressions`），把本文件夹里的**所有文件**上传到仓库根目录（`index.html` 要在最外层）。
2. 仓库 **Settings → Pages**。
3. **Source** 选 *Deploy from a branch*，**Branch** 选 `main`，文件夹选 `/ (root)`，点 Save。
4. 等 1–2 分钟，页面顶部会显示网址：`https://你的用户名.github.io/pte-expressions/`。
5. 以后修改 `data/expressions.json` 并提交，网站自动更新。

### Netlify
- **最简单**：登录 <https://app.netlify.com> → *Add new site* → *Deploy manually*，把整个文件夹拖进去，几秒后得到网址。
- **自动更新**：*Add new site → Import an existing project*，连接上面的 GitHub 仓库；Build command 留空，Publish directory 填 `/`（或留空）。

> 网址不同（本地 / GitHub Pages / Netlify）对浏览器来说是不同网站，学习进度各自独立，用导出/导入同步。

---

## 5. 导出 / 导入进度（换设备）

1. 旧设备：**设置 → 导出进度（JSON）**，得到 `pte-progress-日期.json`。
2. 把文件发到新设备（微信、邮件、网盘都行）。
3. 新设备：**设置 → 导入进度**，选择该文件并确认。导入前会自动备份当前进度一份。

「重置全部学习进度」会清空掌握记录、错题本和连续天数（保留设置），操作前会二次确认。

---

## 6. 文件结构

```
pte-site/
├── index.html              # 页面入口（双击打开）
├── css/style.css           # 样式：手机优先、深色模式
├── js/
│   ├── match.js            # 文本规范化、近似匹配（Levenshtein）、句子挖空
│   ├── store.js            # 进度存储（localStorage，带版本号）、Leitner 调度、错题本、每日任务
│   └── app.js              # 入口：数据加载、路由、各页面渲染与交互
├── data/
│   ├── expressions.json    # ★ 表达库（你只需要改这个）
│   ├── expressions.js      # 由 JSON 生成，供双击打开使用
│   ├── prompts.json        # 写作题目
│   └── prompts.js          # 由 JSON 生成
├── tools/
│   ├── json2js.py          # JSON → JS 同步（Python 3）
│   ├── json2js.js          # 同上（Node 版，可选）
│   └── import_bank.py      # 从 CSV / JSON 表达库批量导入
└── README.md
```

## 7. 常见问题

- **双击打开显示「题库加载失败」**：确认 `data/expressions.js` 存在，运行 `python3 tools/json2js.py` 重新生成。
- **改了 JSON 但双击打开的页面没变化**：忘了运行 `tools/json2js.py`。
- **没有朗读按钮**：浏览器不支持 Web Speech API（或系统没装英文语音），其他功能不受影响。
- **隐私 / 无痕模式**：部分浏览器禁止本地存储，进度不会保存，页面会提示。
