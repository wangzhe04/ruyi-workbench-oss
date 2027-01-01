#!/usr/bin/env node
'use strict';
// The list of everything that leaves this computer: docs/architecture/privacy-egress-inventory.{json,md}.
//
//   node dev-harness/egress-inventory.js           make both files again
//   node dev-harness/egress-inventory.js --check   only compare
//
// It reads the source (ruyi-workbench and mcp) and finds every call that can open a connection: fetch, WebSocket, http.request,
// net.connect and so on, and the functions of Ruyi that stand before them. lib/egress-places.js says by hand who is at the other end,
// what they get and when. privacy-egress-inventory.static.e2e.js is red when the code has a call that nobody has described, when a
// described one is gone, or when the two files are old. Nothing else in the source matters, so an ordinary change does not touch this.
//
// A program that Ruyi starts (Claude Code, an MCP server over stdio, a command, the browser) makes its own connections. They are not seen here.
const fs = require('fs'), path = require('path');
const { tokenize } = require('./module-dependency-graph.js');
const { RECEIVERS } = require('./lib/egress-places.js');
const ROOT = path.resolve(__dirname, '..');
const JSON_PATH = path.join(ROOT, 'docs', 'architecture', 'privacy-egress-inventory.json'), MD_PATH = JSON_PATH.replace(/json$/, 'md');

const SKIP = new Set(['vendor', 'node_modules', '__pycache__', '.venv', 'venv', 'tests', 'test', 'dist', 'build', 'build_offline', 'bin', 'obj', 'site-packages', 'python_embed', 'locales']);
const PRODUCT = 'ruyi-workbench/app/server.js';   // made from app/src
function sourceFiles(root) {
  const walk = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(one => {
    const name = dir + '/' + one.name;
    if (one.isDirectory()) return SKIP.has(one.name) ? [] : walk(name);
    return /\.(?:js|mjs|cjs|html|py|cs|ps1|cmd|bat|sh)$/.test(name) && name !== PRODUCT ? [name] : [];
  });
  return ['ruyi-workbench', 'mcp'].filter(dir => fs.existsSync(path.join(root, dir))).flatMap(walk).sort();
}

// What opens a connection by itself, the functions of a module for connections, and the functions of Ruyi that stand before them.
const OPENS = new Set(['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource', 'sendBeacon']);
const MODULE = 'https?|http2|net|tls|dns|dgram|undici|axios|ws', OF_MODULE = new Set(['request', 'get', 'connect', 'createConnection', 'lookup', 'resolve', 'resolve4', 'resolve6', 'createSocket']);
const OF_RUYI = new Set(['providerFetch', 'providerModelPostOnce', 'providerPostJsonOnce', 'providerRawCompletion', 'providerFixCompletion', 'providerSummaryCall', 'singleSummaryCall', 'openAiStreamOnce', 'fetchOpenAiModels',
  'providerUploadVideo', 'sendRecording', 'toolboxSend', 'httpRequest', 'openHttpRequest', 'httpGetGuarded']);
// The other languages: one line at a time.
const ELSEWHERE = /\b(urlopen|urlretrieve|getaddrinfo|create_connection|HTTPS?Connection|requests\.\w+|httpx\.\w+|opener\.open|socket\.socket|HttpClient|WebClient|HttpWebRequest|WebRequest|TcpClient|ClientWebSocket|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|Start-BitsTransfer|bitsadmin|curl(?:\.exe)?|wget)\b(?=\s*[(<\s-])/g;

// The names under which a file has a module for connections: const http = require('http'), import net from 'node:net'.
function modulesIn(source) {
  const whole = new Set(), parts = new Set();
  for (const [, names, name] of source.matchAll(new RegExp(`(?:(?:const|let|var|,)\\s*(?:\\{([^}]*)\\}|([\\w$]+))\\s*=\\s*(?:await\\s+import|require)\\(\\s*['"](?:node:)?(?:${MODULE})(?:/promises)?['"]\\s*\\))`, 'g'))) { if (name) whole.add(name); for (const one of (names || '').split(',')) parts.add(one.split(':').pop().trim()); }
  for (const [, name, names] of source.matchAll(new RegExp(`import\\s+(?:\\*\\s+as\\s+)?([\\w$]+)?\\s*,?\\s*(?:\\{([^}]*)\\})?\\s*from\\s*['"](?:node:)?(?:${MODULE})(?:/promises)?['"]`, 'g'))) { if (name) whole.add(name); for (const one of (names || '').split(',')) parts.add(one.split(/\sas\s/).pop().trim()); }
  for (const [, name] of source.matchAll(new RegExp(`([\\w$]+)\\s*=\\s[^;,\\n]*\\brequire\\(\\s*['"](?:node:)?(?:${MODULE})['"]\\s*\\)\\s*[;:,]`, 'g'))) whole.add(name);   // const lib = secure ? require('https') : require('http')
  parts.delete(''); return { whole, parts };
}

// The functions of a file with where they begin and end, so that a call has a name. An arrow without braces belongs to what is around it.
// null: the brackets do not match, so the reader has taken code for a text somewhere (a pattern right after "if (…)" does that).
function functionsIn(tokens) {
  const close = new Map(), stack = [], spans = [], value = at => tokens[at]?.value; let lost = false;
  tokens.forEach((one, at) => { if ('([{'.includes(one.value)) stack.push(at); else if (')]}'.includes(one.value) && stack.length) { const open = stack.pop(); close.set(open, at); close.set(at, open); lost = lost || value(open) + one.value !== { '(': '()', '[': '[]', '{': '{}' }[value(open)]; } else if (')]}'.includes(one.value)) lost = true; });
  if (lost || stack.length) return null;
  for (let at = 0; at < tokens.length; at++) {
    if (value(at) !== '{' || !close.has(at)) continue;
    let name = '', back = at - 1;
    if (value(back) === '=>') {
      back = value(back - 1) === ')' ? close.get(back - 1) - 1 : back - 2;
      if (value(back) === 'async') back -= 1;
      if ((value(back) === '=' || value(back) === ':') && tokens[back - 1]?.type === 'id') name = value(back - 1);
    } else if (value(back) === ')') {
      back = close.get(back) - 1;
      if (tokens[back]?.type === 'id' && !['if', 'for', 'while', 'switch', 'catch', 'with', 'function'].includes(value(back))) name = value(back);
      else if (value(back) === 'function' && ['=', ':'].includes(value(back - 1)) && tokens[back - 2]?.type === 'id') name = value(back - 2);
    }
    if (name === 'handler') { let open = back; while (open >= 0 && !(value(open) === '{' && close.get(open) > at)) open -= 1; if (value(open - 1) === ':' && tokens[open - 2]?.type === 'id') name = value(open - 2); }   // tools: { web_fetch: { handler } }
    if (name) spans.push({ name, from: at, to: close.get(at) });
  }
  return at => spans.filter(one => one.from < at && at < one.to).sort((a, b) => b.from - a.from)[0]?.name || '';
}

// -> ['function#call', …] of one file. shared: names of modules that the files of app/src have from one another, since they become one file.
function callsIn(file, source, shared = new Set()) {
  if (!/\.(?:js|mjs|cjs|html)$/.test(file)) {
    let inside = ''; const found = [];
    for (const line of (file.endsWith('.py') ? source.replace(/"""[\s\S]*?"""/g, '') : source).split(/\r?\n/)) {
      inside = /^\s*(?:async\s+)?def\s+(\w+)/.exec(line)?.[1] || (/^\S/.test(line) && !/^[)\]#]/.test(line) && file.endsWith('.py') ? '' : inside);
      if (/^\s*(?:#|\/\/|::|rem\b)/i.test(line)) continue;
      for (const [, name] of line.matchAll(ELSEWHERE)) found.push(`${inside}#${name}`);
    }
    return found;
  }
  if (file.endsWith('.html')) source = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(one => one[1]).join('\n;');
  const tokens = tokenize(source.replace(/^#!.*/, '')), value = at => tokens[at]?.value, { whole, parts } = modulesIn(source), inside = functionsIn(tokens), found = [];
  if (!inside) return ['#cannot be read'];
  for (const name of shared) whole.add(name);
  // const lib = secure ? https : http
  for (let at = 0; at < tokens.length; at++) if (value(at) === '=' && tokens[at - 1]?.type === 'id') for (let to = at + 1; to < at + 14 && to < tokens.length && ![';', ',', '=', '{', '=>'].includes(value(to)); to++) if (whole.has(value(to)) && !['.', '?.', '('].includes(value(to + 1)) && value(to - 1) !== '.') { whole.add(value(at - 1)); break; }
  const exports_ = tokens.findIndex((_one, at) => value(at) === 'module' && value(at + 2) === 'exports' && value(at + 4) === '{') + 4, exported = at => { if (exports_ < 4 || at < exports_ || inside(at)) return false; let braces = 0, parens = 0; for (let to = exports_; to < at; to++) { braces += value(to) === '{' ? 1 : value(to) === '}' ? -1 : 0; parens += value(to) === '(' ? 1 : value(to) === ')' ? -1 : 0; if (!braces) return false; } const opens = to => ['{', ','].includes(value(to)); return parens === 0 && (opens(at - 1) || value(at - 1) === ':' && opens(at - 3)); };
  const key = at => value(at + 1) === '=' || value(at + 1) === ':' && ['{', ','].includes(value(at - 1));          // { fetch: … }, not ok ? fetch : other
  tokens.forEach((one, at) => {
    if (one.type !== 'id' || ['function', 'typeof'].includes(value(at - 1))) return;
    const called = value(at + 1) === '(' || value(at + 1) === '?.' && value(at + 2) === '(', member = ['.', '?.'].includes(value(at - 1)), of = value(at - 2);
    const defined = called && !member && (() => { let depth = 0; for (let to = at + 1; to < tokens.length; to++) { if (value(to) === '(') depth += 1; else if (value(to) === ')' && !(depth -= 1)) return value(to + 1) === '{'; } return false; })();
    if (defined) return;
    const counts = OPENS.has(one.value) ? (called ? true : !member && !key(at))           // also when it is handed on: const send = fetch
      : OF_RUYI.has(one.value) ? !member && (called || !key(at) && !exported(at))          // the same: { getAsset: httpGetGuarded }
        : called && OF_MODULE.has(one.value) && (member ? whole.has(of) || /^(?:https?|net|tls|dns)Module$/.test(of) || of === ')' && one.value !== 'get' && one.value !== 'resolve' || of === 'promises' : parts.has(one.value));
    if (counts) found.push(`${inside(at)}#${one.value}`);
  });
  return found;
}

// -> [{ place: 'file#function#call', calls }], in the order of their names.
function places(root = ROOT) {
  const files = sourceFiles(root).map(file => ({ file, source: fs.readFileSync(path.join(root, file), 'utf8') })), found = new Map();
  const ours = one => one.file.startsWith('ruyi-workbench/app/src/'), shared = new Set(files.filter(ours).flatMap(one => [...modulesIn(one.source).whole]));
  for (const one of files) for (const call of callsIn(one.file, one.source, ours(one) ? shared : undefined)) { const place = one.file + '#' + call; found.set(place, (found.get(place) || 0) + 1); }
  return [...found].map(([place, calls]) => ({ place, calls })).sort((a, b) => (a.place < b.place ? -1 : 1));
}

// -> { list, problems }. The places of every receiver, with how many calls there are in each.
function compute(found = places(), receivers = RECEIVERS) {
  const problems = [], calls = new Map(found.map(one => [one.place, one.calls])), described = new Set();
  const list = receivers.map(({ sends, ...receiver }) => ({ ...receiver, sends: sends.map(({ places: named, ...send }) => ({ ...send,
    places: Object.entries(named).flatMap(([file, names]) => names.map(name => {
      const place = `${file}#${name}`;
      if (described.has(place)) problems.push('described twice: ' + place);
      described.add(place);
      if (!calls.has(place)) problems.push('described, but not in the code any more: ' + place);
      return { place, calls: calls.get(place) || 0 };
    })) })) }));
  for (const { place } of found) if (!described.has(place)) problems.push('nobody has said who gets this: ' + place);
  for (const receiver of list) for (const send of receiver.sends) if (!receiver.who || !send.what || receiver.leaves && !send.when) problems.push('who, what or when is missing: ' + receiver.id);
  return { list, problems };
}

const json = list => JSON.stringify({ schema: 2, receivers: list }, null, 1) + '\n';
function markdown(list) {
  const short = place => { const [file, symbol, callee] = place.split('#'); return `\`${path.posix.basename(file)}\` ${symbol ? symbol + ' → ' : ''}${callee}`; };
  const section = receiver => `### ${receiver.who}\n\n${receiver.note ? receiver.note + '\n\n' : ''}` + receiver.sends.map(send => `- **${send.what}**${send.when ? ' ' + send.when : ''}\n  ${send.places.map(one => short(one.place) + (one.calls > 1 ? ` (${one.calls})` : '')).join(', ')}\n`).join('') + '\n';
  const out = list.filter(one => one.leaves), stays = list.filter(one => !one.leaves);
  return '# What leaves this computer\n\n'
    + 'Made by `node dev-harness/egress-inventory.js` from the source and from `dev-harness/lib/egress-places.js`, where a person has written who is at the other end, what they get and when. Do not edit it here. `privacy-egress-inventory.static.e2e.js` is red when a new connection is not described.\n\n'
    + 'After each line: the file, the function and the call. A number in brackets says how many such calls the function has.\n\n'
    + 'What this list cannot see: the connections of programs that Ruyi starts (Claude Code, MCP servers over stdio, commands that a model runs, the browser), and a page that a person opens. A name that leads to a connection by a detour can be missed: this is a tripwire, not a proof.\n\n'
    + '## It leaves this computer\n\n' + out.map(section).join('') + '## It stays on this computer\n\n' + stays.map(section).join('').replace(/\n+$/, '\n');
}

module.exports = { callsIn, places, compute, json, markdown, JSON_PATH, MD_PATH };
if (require.main === module) {
  const { list, problems } = compute(), old = file => { try { return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); } catch { return ''; } };
  for (const problem of problems) console.error(problem);
  if (process.argv.includes('--check')) { for (const [file, text] of [[JSON_PATH, json(list)], [MD_PATH, markdown(list)]]) if (old(file) !== text) problems.push(console.error('old: ' + path.relative(ROOT, file))); }
  else if (!problems.length) { fs.writeFileSync(JSON_PATH, json(list)); fs.writeFileSync(MD_PATH, markdown(list)); console.log('written: privacy-egress-inventory.{json,md}'); }
  if (problems.length) process.exitCode = 1;
}
