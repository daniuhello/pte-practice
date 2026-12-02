#!/usr/bin/env node
/* Node 版（可选）：功能同 json2js.py。用法：node tools/json2js.js */
'use strict';
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data');
const TARGETS = [
  ['expressions.json', 'expressions.js', 'EXPRESSIONS_DATA'],
  ['prompts.json', 'prompts.js', 'PROMPTS_DATA'],
];
let ok = true;
for (const [jsonName, jsName, varName] of TARGETS) {
  const src = path.join(DATA, jsonName);
  if (!fs.existsSync(src)) { console.log('跳过：找不到 ' + src); continue; }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    console.log('✗ ' + jsonName + ' 不是合法 JSON：' + e.message); ok = false; continue;
  }
  if (!Array.isArray(data)) { console.log('✗ ' + jsonName + ' 顶层必须是数组'); ok = false; continue; }
  const js = '/* 自动生成：请勿手改。改 data/' + jsonName + ' 后运行 python3 tools/json2js.py */\n' +
    'window.' + varName + ' = ' + JSON.stringify(data, null, 1) + ';\n';
  fs.writeFileSync(path.join(DATA, jsName), js, 'utf8');
  console.log('✓ ' + jsonName + ' → ' + jsName + '（' + data.length + ' 条）');
}
process.exit(ok ? 0 : 1);
