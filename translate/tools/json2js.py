#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 data/sentences.json 同步成 data/sentences.js（双击 index.html 的 file:// 模式用）。改完 JSON 后运行一次。"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(HERE, '..', 'data', 'sentences.json')
dst = os.path.join(HERE, '..', 'data', 'sentences.js')
data = json.load(open(src, encoding='utf-8'))  # 同时检查 JSON 格式
with open(dst, 'w', encoding='utf-8') as f:
    f.write('/* 自动生成：请改 sentences.json 后运行 tools/json2js.py，不要手改本文件 */\n')
    f.write('window.TRANSLATE_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
print('已生成', os.path.normpath(dst), len(data['sentences']), '句')
