#!/usr/bin/env node
'use strict';
// 超长函数的上限：300 行以上的函数都登记在 function-size-caps.json，只减不增；新函数不许超过 300 行。
//   node dev-harness/function-size.js            列出超过上限的函数和登记值
//   node dev-harness/function-size.js --write    变短了就把登记值降下来，消失的删掉。从不抬高，也不登记新的
// 只数写了代码的行：空行和注释行不计，免得有人为了过关删掉说明。包住整个模块的立即执行函数不算函数。
// 急修确实要变长时，在同一个提交里手改登记值，并在提交说明里写明理由。
const fs = require('fs');
const path = require('path');
const { tokenize } = require('./module-dependency-graph.js');

const ROOT = path.resolve(__dirname, '..');
const CAPS = path.join(__dirname, 'function-size-caps.json');
const LIMIT = 300;
const SLACK = 40;   // 变短了这么多还没降登记值，就提醒去降
const NOT_A_NAME = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'function', 'return', 'await', 'typeof', 'new', 'else', 'do']);

function sources() {
  const src = path.join(ROOT, 'ruyi-workbench/app/src'), pub = path.join(ROOT, 'ruyi-workbench/app/public');
  const js = (dir, prefix) => fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort().map(f => ({ key: prefix + f, file: path.join(dir, f) }));
  return [...js(src, 'src/'), ...js(pub, 'public/'), ...js(path.join(pub, 'js'), 'public/js/')];
}
// 每一行有没有代码：注释和空行为 false。模板字符串里的内容算代码。
function codeLines(text, tokens) {
  const has = new Set(tokens.map(t => t.line));
  return text.split('\n').map((line, i) => has.has(i + 1) || !/^\s*(?:$|\/\/|\/\*|\*)/.test(line));
}
function functionsOf(text) {
  const tokens = tokenize(text), code = codeLines(text, tokens), before = [0];
  code.forEach((yes, i) => before.push(before[i] + (yes ? 1 : 0)));
  const partner = new Map(), open = [];
  tokens.forEach((t, i) => {
    if (t.type !== 'punct') return;
    if ('([{'.includes(t.value)) open.push(i);
    else if (')]}'.includes(t.value)) { const at = open.pop(); if (at !== undefined) { partner.set(at, i); partner.set(i, at); } }
  });
  const val = i => tokens[i]?.value, out = [];
  // `start` 是函数开头的那个词。往前看它被起了什么名字：const x = 、x: 、a.b = 。
  const nameBefore = start => {
    let i = start - 1;
    while (['async', 'export', 'default'].includes(val(i))) i--;
    if (val(i) === '(') return { called: true, name: nameBefore(i).name };
    if ((val(i) === '=' || val(i) === ':') && tokens[i - 1]?.type === 'id') return { name: val(i - 1) };
    return { name: '' };
  };
  const add = (name, first, bodyOpen) => {
    const end = partner.get(bodyOpen); if (end === undefined) return;
    out.push({ name, from: tokens[first].line, to: tokens[end].line, lines: before[tokens[end].line] - before[tokens[first].line - 1], bodyOpen, end });
  };
  const invoked = end => val(end + 1) === '(' || val(end + 1) === ')' && val(end + 2) === '(';
  tokens.forEach((t, i) => {
    if (t.type === 'id' && t.value === 'function') {
      let at = i + 1; if (val(at) === '*') at++;
      const own = tokens[at]?.type === 'id' ? val(at++) : '';
      const body = partner.get(at) + 1;
      if (val(at) !== '(' || val(body) !== '{') return;
      const given = nameBefore(i);
      if (given.called && invoked(partner.get(body))) return;
      add(own || given.name || 'anonymous', i, body);
    } else if (t.value === '=>' && val(i + 1) === '{') {
      const start = val(i - 1) === ')' ? partner.get(i - 1) : i - 1, given = nameBefore(start);
      if (given.called && invoked(partner.get(i + 1))) return;
      add(given.name || 'anonymous', start, i + 1);
    } else if (t.type === 'id' && !NOT_A_NAME.has(t.value) && val(i + 1) === '(' && val(i - 1) !== 'function' && val(i - 1) !== '.') {
      const body = partner.get(i + 1) + 1;   // 方法：name(…) {
      if (val(body) === '{') add(t.value, i, body);
    }
  });
  return out;
}
function measure() {
  const big = {};
  for (const { key, file } of sources()) {
    for (const f of functionsOf(fs.readFileSync(file, 'utf8'))) {
      if (f.lines <= LIMIT) continue;
      let name = key + '#' + f.name;
      for (let n = 2; name in big; n++) name = key + '#' + f.name + ':' + n;
      big[name] = f.lines;
    }
  }
  return big;
}
const readCaps = () => JSON.parse(fs.readFileSync(CAPS, 'utf8')).functions;
function writeCaps(functions) {
  const sorted = Object.fromEntries(Object.entries(functions).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  fs.writeFileSync(CAPS, JSON.stringify({ _comment: '超过 300 行的函数，只减不增。说明见 function-size.js。', functions: sorted }, null, 2) + '\n');
}
function problems(now, caps) {
  const out = [];
  for (const [name, lines] of Object.entries(now)) {
    if (!(name in caps)) out.push(`${name} 有 ${lines} 行：新函数不许超过 ${LIMIT} 行，拆开它`);
    else if (lines > caps[name]) out.push(`${name} 从 ${caps[name]} 行涨到 ${lines} 行：只减不增，把新加的部分放到别的函数里`);
    else if (caps[name] - lines > SLACK) out.push(`${name} 已经降到 ${lines} 行：跑 node dev-harness/function-size.js --write 降低登记值`);
  }
  for (const name of Object.keys(caps)) if (!(name in now)) out.push(`${name} 已经不超过 ${LIMIT} 行或不在了：跑 node dev-harness/function-size.js --write 去掉登记`);
  return out;
}
if (require.main === module) {
  const now = measure(), caps = fs.existsSync(CAPS) ? readCaps() : null;
  if (process.argv.includes('--write')) {
    writeCaps(caps ? Object.fromEntries(Object.entries(caps).filter(([n]) => n in now).map(([n, c]) => [n, Math.min(c, now[n])])) : now);
    console.log('written');
  } else for (const [name, lines] of Object.entries(now).sort((a, b) => b[1] - a[1])) console.log(String(lines).padStart(6) + (caps ? String(caps[name] ?? '-').padStart(7) : '') + '  ' + name);
}
module.exports = { LIMIT, SLACK, functionsOf, measure, readCaps, problems };
