#!/usr/bin/env python3
"""
json2js.py —— 把 data/*.json 同步成 data/*.js（给"双击 index.html"的 file:// 模式用）

为什么需要它：
  浏览器（尤其 Chrome）在 file:// 下禁止 fetch 读取本地 JSON。
  所以网站会先尝试 fetch('data/expressions.json')（GitHub Pages / Netlify / 本地服务器都能成功）；
  失败时再加载 data/expressions.js（里面是 window.EXPRESSIONS_DATA = [...]）。
  你只需要编辑 JSON，然后运行本脚本，两份内容就一致了。

用法（在网站根目录或任意目录运行都可以）：
  python3 tools/json2js.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

# (JSON 文件, JS 文件, 全局变量名)
TARGETS = [
    ("expressions.json", "expressions.js", "EXPRESSIONS_DATA"),
    ("prompts.json", "prompts.js", "PROMPTS_DATA"),
]


def convert(json_name, js_name, var_name):
    src = DATA / json_name
    if not src.exists():
        print(f"跳过：找不到 {src}")
        return True
    text = src.read_text(encoding="utf-8-sig")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        print(f"✗ {json_name} 不是合法 JSON：第 {e.lineno} 行第 {e.colno} 列附近 —— {e.msg}")
        print("  常见原因：最后一项后面多了逗号、字符串里有未转义的英文双引号、少了逗号。")
        return False
    if not isinstance(data, list):
        print(f"✗ {json_name} 顶层必须是数组 [ ... ]")
        return False
    body = json.dumps(data, ensure_ascii=False, indent=1)
    js = (
        f"/* 自动生成：请勿手改。改 data/{json_name} 后运行 python3 tools/json2js.py */\n"
        f"window.{var_name} = {body};\n"
    )
    (DATA / js_name).write_text(js, encoding="utf-8")
    print(f"✓ {json_name} → {js_name}（{len(data)} 条）")
    return True


if __name__ == "__main__":
    ok = all(convert(*t) for t in TARGETS)
    sys.exit(0 if ok else 1)
