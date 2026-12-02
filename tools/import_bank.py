#!/usr/bin/env python3
"""
import_bank.py —— 把"万能表达库"（CSV 或 JSON）导入网站的 data/expressions.json + data/expressions.js

用法：
  python3 tools/import_bank.py 路径/expressions.json
  python3 tools/import_bank.py 路径/expressions.csv
  python3 tools/import_bank.py            # 不带参数：依次尝试 ../pte-expressions/expressions.json、.csv

输入格式：
  JSON：数组，每项 {id?, category, expression, meaning_cn, example1, example2, alternatives, pitfall, level}
        alternatives 可以是数组，也可以是用 "; " 分隔的字符串
  CSV ：表头 category,expression,meaning_cn,example1,example2,alternatives,pitfall,level（可带 UTF-8 BOM）

id 规则（保证学习进度不丢）：
  1. 源数据里有 id → 直接用；
  2. 否则若网站现有 data/expressions.json 里有同一表达 → 沿用旧 id；
  3. 否则用表达文本生成稳定的哈希 id（ex-xxxxxxxx），同样的表达每次生成同样的 id。
"""
import csv
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
FIELDS = ["id", "category", "expression", "meaning_cn", "example1", "example2",
          "alternatives", "pitfall", "level"]
DEFAULT_SOURCES = [ROOT.parent / "pte-expressions" / "expressions.json",
                   ROOT.parent / "pte-expressions" / "expressions.csv"]


def norm_key(expr):
    s = expr.lower().replace("…", " ").replace("...", " ")
    return re.sub(r"[^a-z0-9/()]+", " ", s).strip()


def stable_id(expr):
    return "ex-" + hashlib.sha1(norm_key(expr).encode("utf-8")).hexdigest()[:8]


def load(path):
    if path.suffix.lower() == ".json":
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        if isinstance(data, dict):  # 容错：{ "expressions": [...] }
            data = data.get("expressions") or data.get("items") or []
        return data
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def clean(rows):
    old_ids = {}
    old = DATA / "expressions.json"
    if old.exists():
        try:
            for r in json.loads(old.read_text(encoding="utf-8")):
                if r.get("id") and r.get("expression"):
                    old_ids[norm_key(r["expression"])] = r["id"]
        except Exception:
            pass
    out, seen_ids, seen_expr, warnings = [], set(), set(), []
    for i, r in enumerate(rows, 1):
        expr = str(r.get("expression", "")).strip()
        if not expr:
            warnings.append(f"第 {i} 行缺少 expression，已跳过")
            continue
        key = norm_key(expr)
        if key in seen_expr:
            warnings.append(f"重复表达已跳过：{expr}")
            continue
        seen_expr.add(key)
        alts = r.get("alternatives", [])
        if isinstance(alts, str):
            alts = [a.strip() for a in re.split(r";\s*|；", alts) if a.strip()]
        level = "★" if "★" in str(r.get("level", "")) else "☆"
        rid = str(r.get("id") or "").strip() or old_ids.get(key) or stable_id(expr)
        if rid in seen_ids:
            rid = stable_id(expr + "#" + str(i))
        seen_ids.add(rid)
        item = {
            "id": rid,
            "category": str(r.get("category", "")).strip() or "未分类",
            "expression": expr,
            "meaning_cn": str(r.get("meaning_cn", "")).strip(),
            "example1": str(r.get("example1", "")).strip(),
            "example2": str(r.get("example2", "")).strip(),
            "alternatives": alts,
            "pitfall": str(r.get("pitfall", "")).strip(),
            "level": level,
        }
        out.append(item)
    return out, warnings


def main():
    if len(sys.argv) > 1:
        src = Path(sys.argv[1]).expanduser().resolve()
    else:
        src = next((p for p in DEFAULT_SOURCES if p.exists()), None)
        if src is None:
            sys.exit("找不到表达库，请指定文件路径：python3 tools/import_bank.py 路径/expressions.json")
    rows = load(src)
    items, warnings = clean(rows)
    DATA.mkdir(exist_ok=True)
    (DATA / "expressions.json").write_text(
        json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    cats = []
    for it in items:
        if it["category"] not in cats:
            cats.append(it["category"])
    print(f"✓ 从 {src} 导入 {len(items)} 条，{len(cats)} 个分类：{'、'.join(cats)}", flush=True)
    for w in warnings:
        print("  ! " + w, flush=True)
    # 顺便生成 .js 版本（双击打开用）
    subprocess.run([sys.executable, str(Path(__file__).parent / "json2js.py")], check=True)


if __name__ == "__main__":
    main()
