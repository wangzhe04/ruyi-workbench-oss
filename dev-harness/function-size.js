#!/usr/bin/env node
'use strict';
// 超长函数的上限：300 行以上的函数都登记在 function-size-caps.json，只减不增；新函数不许超过 300 行。
//   node dev-harness/function-size.js            列出超过上限的函数和登记值
//   node dev-harness/function-size.js --write    变短了就把登记值降下来，消失的删掉。从不抬高，也不登记新的
// 只数写了代码的行：空行和注释行不计，免得有人为了过关删掉说明。包住整个模块的立即执行函数不算函数。
// 急修确实要变长时，在同一个提交里手改登记值，并在提交说明里写明理由。
// 拆回合函数（09 runOpenAiTurn）时另外数两样，登记在同一个文件的 turn 里，也只减不增：
//   lets     它自己那一层的 let 有几个
//   writers  三个共用小对象（said、end、route）的每个字段有几个函数在写。写的人越多，越没人说得清它此刻是什么
const fs = require('fs');
const path = require('path');
const { tokenize } = require('./module-dependency-graph.js');
const { turnFileList } = require('./lib/turn-source.js');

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
// 回合函数和它搬出去的几块（lib/turn-source.js 的名单）。
const TURN = 'runOpenAiTurn', SHARED = new Set(['said', 'end', 'route']), WRITES = new Set(['=', '+=', '||=', '&&=', '??=', '++', '--']);
// 每个函数自己那一层的 let：a = 1, b, { c, d } = x 算四个。
function letsOf(tokens, { bodyOpen, end }) {
  let depth = 0, found = 0;
  const step = value => { if ('([{'.includes(value)) depth++; else if (')]}'.includes(value)) depth--; };
  for (let i = bodyOpen + 1; i < end; i++) {
    step(tokens[i].value);
    if (depth || tokens[i].value !== 'let' || tokens[i].type !== 'id') continue;
    let value = false;   // 在等号后面
    for (i++; i < end; i++) {
      const t = tokens[i];
      if (!depth && t.value === ';') break;
      if (!depth && t.value === ',') value = false;
      else if (!depth && t.value === '=') value = true;
      else if (!value && t.type === 'id' && tokens[i + 1]?.value !== ':') found++;
      step(t.value);
    }
  }
  return found;
}
// { 'said.text': Map(函数名 -> 行号) }。said.step.text = … 也算在写 said.step。
function writersOf(tokens, functions) {
  const out = {};
  tokens.forEach((t, i) => {
    if (t.type !== 'id' || !SHARED.has(t.value) || ['.', '?.'].includes(tokens[i - 1]?.value) || tokens[i + 1]?.value !== '.') return;
    let at = i + 2; while (tokens[at + 1]?.value === '.') at += 2;
    if (!WRITES.has(tokens[at + 1]?.value)) return;
    const inner = functions.filter(f => f.bodyOpen < i && i < f.end && f.name !== 'anonymous').sort((a, b) => b.bodyOpen - a.bodyOpen)[0];
    if (inner) (out[`${t.value}.${tokens[i + 2].value}`] ||= new Map()).set(inner.name, t.line);
  });
  return out;
}
function measureTurn(files = turnFileList()) {
  const writers = {}; let lets = 0;
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8'), tokens = tokenize(text), all = functionsOf(text), turn = all.find(f => f.name === TURN);
    if (turn) lets = letsOf(tokens, turn);
    // 09 里别的函数也有叫 end 的变量：只看回合函数。搬出去的文件整份都是它的。
    const mine = turn ? all.filter(f => f.bodyOpen >= turn.bodyOpen && f.end <= turn.end) : all;
    for (const [field, by] of Object.entries(writersOf(tokens, mine))) for (const [name, line] of by) (writers[field] ||= []).push(`${name} (${path.basename(file)}:${line})`);
  }
  return { lets, writers };
}
const readFile = () => JSON.parse(fs.readFileSync(CAPS, 'utf8')), readCaps = () => readFile().functions, readTurnCaps = () => readFile().turn;
const countsOf = turn => ({ lets: turn.lets, writers: Object.fromEntries(Object.entries(turn.writers).sort(([a], [b]) => a < b ? -1 : 1).map(([field, by]) => [field, by.length])) });
function writeCaps(functions, turn) {
  const sorted = Object.fromEntries(Object.entries(functions).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  fs.writeFileSync(CAPS, JSON.stringify({ _comment: '超过 300 行的函数，只减不增。说明见 function-size.js。', functions: sorted, turn }, null, 2) + '\n');
}
function turnProblems(now, caps) {
  const out = now.lets > caps.lets ? [`${TURN} 自己那一层的 let 从 ${caps.lets} 个涨到 ${now.lets} 个：放进用它的那一块`] : [];
  for (const [field, by] of Object.entries(now.writers)) if (by.length > (caps.writers[field] || 0)) out.push(`${field} 从 ${caps.writers[field] || 0} 个函数在写涨到 ${by.length} 个：${by.join('、')}`);
  return out;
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
  const now = measure(), caps = fs.existsSync(CAPS) ? readCaps() : null, turn = measureTurn(), counts = countsOf(turn), turnCaps = caps && readTurnCaps();
  if (process.argv.includes('--write')) {
    const lower = (n, cap) => Math.min(n, cap ?? n);
    writeCaps(caps ? Object.fromEntries(Object.entries(caps).filter(([n]) => n in now).map(([n, c]) => [n, Math.min(c, now[n])])) : now,
      turnCaps ? { lets: lower(counts.lets, turnCaps.lets), writers: Object.fromEntries(Object.entries(turnCaps.writers).filter(([f]) => f in counts.writers).map(([f, c]) => [f, lower(counts.writers[f], c)])) } : counts);
    console.log('written');
  } else {
    for (const [name, lines] of Object.entries(now).sort((a, b) => b[1] - a[1])) console.log(String(lines).padStart(6) + (caps ? String(caps[name] ?? '-').padStart(7) : '') + '  ' + name);
    console.log(`\n${TURN}: ${counts.lets} let${turnCaps ? ` (${turnCaps.lets})` : ''}`);
    for (const [field, by] of Object.entries(turn.writers)) console.log(`  ${field.padEnd(16)} ${by.join(', ')}`);
  }
}
module.exports = { LIMIT, SLACK, functionsOf, measure, readCaps, problems, letsOf, writersOf, measureTurn, readTurnCaps, turnProblems };
