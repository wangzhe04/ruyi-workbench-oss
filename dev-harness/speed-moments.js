#!/usr/bin/env node
'use strict';
// The six moments in which a person feels whether Ruyi is quick (3.5, 快0). A measuring program, not a test: it is not part of
// run-all, and it says how long things take, not whether that is good.
//
//   node dev-harness/speed-moments.js [--old <folder>] [--new <folder>] [--samples 20] [--rounds 4] [--only start,open,...]
//        [--threads 0,200,2000] [--messages 100,1600,5000] [--drawn 0,120,400] [--day-minutes 480] [--out report.json]
//   node dev-harness/speed-moments.js --once          one short pass to see that everything can be measured; its numbers mean nothing
//
//   start  the server is started -> the list can be used, the last thread is there, the settings are there (per number of threads)
//   open   a click on a thread -> its last message is drawn, the first time (per number of messages)
//   back   the same click again, coming from another thread
//   word   Enter -> the model has the question; the first piece of the answer leaves the model -> it is on the screen;
//          and the time the server itself noted (turn_first_word in its log)
//   key    a key is pressed -> the letter is drawn, with so many messages on the screen
//   day    a day in one thread: turns and switches; memory of the server and the page, number of drawn elements, every 5 minutes
//
// <folder> is a workbench: packaged (with runtime/node) or the folder ruyi-workbench of a checkout. Without --old both sides are the
// new one: old against old. DO THAT FIRST. If the middle values of the two sides differ by more than 10 percent, or the computer
// is busy before the start, the program says that the numbers do not count.
// Old and new take turns: every round starts both afresh, and the one that begins changes.
//
// Not in here: the window of the desktop program itself (from the click on the icon to the start of the server; the page here runs
// in Edge or Chrome without a window), the two command line engines, and how long it takes to put a stored answer in the place of a
// streamed one (画10 has to add that when the function exists).
// Everything runs in folders of its own with a made-up model on 127.0.0.1. Only processes started here are ended.
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startBrowserFixture, sleep, WB } = require('./lib/browser-fixture');

const MOMENTS = ['start', 'open', 'back', 'word', 'key', 'day'];
const BUSY_PERCENT = 20, SPREAD_PERCENT = 10;
function options(argv) {
  const value = (name, fallback) => { const at = argv.indexOf('--' + name); return at < 0 ? fallback : String(argv[at + 1] || ''); };
  const numbers = (name, fallback) => value(name, fallback).split(',').map(Number).filter(n => Number.isInteger(n) && n >= 0);
  const once = argv.includes('--once'), only = value('only', MOMENTS.join(',')).split(',').filter(Boolean);
  const unknown = only.filter(name => !MOMENTS.includes(name)); if (unknown.length) throw new Error('no such moment: ' + unknown.join(', '));
  const fresh = path.resolve(value('new', WB));
  return { once, only, out: value('out', ''), sides: [{ name: 'old', root: path.resolve(value('old', fresh)) }, { name: 'new', root: fresh }].slice(once ? 1 : 0),
    samples: once ? 1 : Number(value('samples', 20)), rounds: once ? 1 : Number(value('rounds', 4)),
    threads: numbers('threads', once ? '3' : '0,200,2000'), messages: numbers('messages', once ? '40' : '100,1600,5000'), drawn: numbers('drawn', once ? '0,40' : '0,120,400'),
    dayMinutes: once ? 0 : Number(value('day-minutes', 480)) };
}

/* ── numbers ── */
const rank = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * share) - 1))];
function summary(values) { const sorted = values.slice().sort((a, b) => a - b); return { n: sorted.length, middle: Math.round(rank(sorted, 0.5) * 10) / 10, p95: Math.round(rank(sorted, 0.95) * 10) / 10 }; }
class Report {
  constructor() { this.rows = new Map(); }
  add(side, moment, value) { if (!Number.isFinite(value)) throw new Error(`${moment}: nothing was measured`); if (!this.rows.has(moment)) this.rows.set(moment, {}); (this.rows.get(moment)[side] ||= []).push(value); }
  table() {
    return [...this.rows].map(([moment, sides]) => {
      const row = { moment }; for (const [side, values] of Object.entries(sides)) row[side] = summary(values);
      if (row.old && row.new) row.changePercent = Math.round((row.new.middle / (row.old.middle || 1) - 1) * 1000) / 10;
      return row;
    });
  }
}
async function busyPercent(ms = 3000) {
  const look = () => os.cpus().reduce((sum, { times }) => ({ idle: sum.idle + times.idle, all: sum.all + Object.values(times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 });
  const from = look(); await sleep(ms); const to = look();
  return Math.round((1 - (to.idle - from.idle) / Math.max(1, to.all - from.all)) * 100);
}

/* ── threads that are already there when the server starts ── */
const lastWords = name => `the last words of ${name}`;
const idOf = name => 'sess_' + name.replace(/-/g, '_');   // only such an id gets a line in the column on the left
function seedThread(home, work, name, count, minutesAgo) {
  const id = idOf(name), folder = path.join(home, 'sessions'), at = new Date(Date.now() - minutesAgo * 60000).toISOString(); fs.mkdirSync(folder, { recursive: true });
  const messages = Array.from({ length: count }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', turnSeq: 1 + (i >> 1), createdAt: at,
    content: i === count - 1 ? lastWords(name) : `Message ${i}. ` + (i % 2 ? '- a point with `code` and **weight**\n'.repeat(8) : 'What about this? ') }));
  const history = messages.map(({ role, content }) => ({ role, content: content + ' what a tool gave back'.repeat(60) }));
  fs.writeFileSync(path.join(folder, id + '.json'), JSON.stringify({ id, title: name, cwd: work, engineRoute: { engine: 'openai', providerId: 'fake', model: 'fake-model' }, storageVersion: 2,
    createdAt: at, updatedAt: at, turnSeq: count >> 1, messageCount: count, providerHistoryCount: count, messages: [], providerHistory: [] }));
  for (const [suffix, rows] of [['messages', messages], ['provider', history]]) fs.writeFileSync(path.join(folder, `${id}.${suffix}.ndjson`), rows.map(row => JSON.stringify(row) + '\n').join(''));
}

/* ── one workbench with its page ── */
const model = { turn: 0, question: '', askedAt: 0, saidAt: 0 };   // of the turn that is measured; the server asks for titles and the like as well
async function answer(ctx) {   // the made-up model: the first piece after 30 ms, then one every 10 ms
  const mine = model.question && !model.askedAt && ctx.body.stream !== false && JSON.stringify(ctx.messages.at(-1) || '').includes(model.question);
  if (mine) model.askedAt = Date.now(); await sleep(30); if (mine) model.saidAt = Date.now();
  ctx.text(mine ? `word-${model.turn}. ` : 'aside. '); for (let i = 0; i < 20; i++) { await sleep(10); ctx.text('and more '); }
  ctx.stop();
}
async function open(root, seed) {
  const node = path.join(root, 'runtime', 'node', 'node.exe');
  const fx = await startBrowserFixture({ prefix: 'ruyi-speed-', workbenchRoot: root, nodeExe: fs.existsSync(node) ? node : process.execPath, provider: answer,
    config: { newLook: false, stewardEnabledV1: false, permissionMode: 'bypass', desktopMcp: { enabled: false, autodetect: false } }, beforeServe: ({ home, work }) => seed(home, work) });
  try { await fx.setLens('classic'); } catch (error) { await fx.close(); throw error; }
  return fx;
}
const rowOf = name => `document.querySelector('#railList [data-session-id="${idOf(name)}"]')`;
// Resolves in the page, with its own clock, one frame after the thing is there.
const timed = (act, seen, limit = 60000) => `new Promise((resolve, reject) => {
  const from = performance.now(), look = () => { if (${seen}) return requestAnimationFrame(() => resolve(performance.now() - from));
    if (performance.now() - from > ${limit}) return reject(new Error('not seen: ' + ${JSON.stringify(seen.slice(0, 120))})); requestAnimationFrame(look); };
  ${act}; look(); })`;
const drawn = name => `window.state.currentSession?.id === '${idOf(name)}' && document.getElementById('messages').textContent.includes(${JSON.stringify(lastWords(name))})`;
const click = (fx, name) => fx.evaluate(timed(`${rowOf(name)}.click()`, drawn(name)));

/* ── the moments ── */
async function measureStart(report, side, root, threads, times) {
  const fx = await open(root, (home, work) => { for (let i = 0; i < threads; i++) seedThread(home, work, 'thread-' + i, 20, i + 1); });
  try {
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__seen = {}; (function look() {
      const seen = window.__seen, note = (name, there) => { if (there && !seen[name]) seen[name] = Date.now(); };
      try { note('list', document.querySelector('#railList [data-session-id]')); note('thread', window.state?.currentSession?.id && document.querySelector('#messages [data-message-key]')); note('settings', window.state?.config?.configSchema); } catch { }
      requestAnimationFrame(look); })()` });
    for (let i = 0; i < times; i++) {
      let from = 0; if (!await fx.restart(async () => { from = Date.now(); })) throw new Error('the server did not come back');
      await fx.cdp.send('Page.navigate', { url: `http://127.0.0.1:${fx.appPort}/?again=${i}` });
      const wanted = threads ? ['list', 'thread', 'settings'] : ['settings'];
      const seen = await fx.waitForEval(`(() => { const s = window.__seen; return location.search === '?again=${i}' && s && ${wanted.map(name => 's.' + name).join(' && ')} ? s : null; })()`, 1500);
      if (!seen) throw new Error('the page did not get ready: ' + await fx.evaluate(`JSON.stringify({ seen: window.__seen, at: location.href, column: document.getElementById('railList')?.textContent.slice(0, 200), failure: document.querySelector('.boot-failure-diag-pre')?.textContent })`) + ' ' + fx.exceptions.join(' | '));
      for (const name of wanted) report.add(side, `start, ${threads} threads: ${name}`, seen[name] - from);
    }
  } finally { await fx.close(); }
}
async function measureThreads(report, side, root, opts, times) {
  const ids = opts.messages.map(count => ({ id: 'long-' + count, count }));
  const fx = await open(root, (home, work) => { seedThread(home, work, 'short', 4, 1); ids.forEach(({ id, count }, i) => seedThread(home, work, id, count, i + 2)); });
  try {
    if (!await fx.waitForEval(drawn('short'))) throw new Error('the short thread is not there');
    for (let i = 0; i < times; i++) for (const { id, count } of ids) {
      if (opts.only.includes('open')) {   // the first time: neither the page nor the server has it in memory
        if (i && !await fx.restart()) throw new Error('the server did not come back');
        await fx.reload(); await fx.waitForEval(rowOf(id) + ' ? 1 : null'); await click(fx, 'short').catch(() => {});
        report.add(side, `open, ${count} messages`, await click(fx, id));
      } else await click(fx, id);
      if (!opts.only.includes('back')) continue;
      await click(fx, 'short'); report.add(side, `back, ${count} messages`, await click(fx, id));
    }
  } finally { await fx.close(); }
}
const SEND = text => `(() => { const box = document.getElementById('promptInput'); box.focus(); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;
async function turn(fx, text) {
  await fx.evaluate(SEND(text)); Object.assign(model, { turn: model.turn + 1, question: text, askedAt: 0, saidAt: 0 });
  // The clock of the page and of this program is the same computer clock.
  await fx.evaluate(`window.__word = 0; (function look() { if (([...document.querySelectorAll('#messages > *')].at(-1)?.textContent || '').includes('word-${model.turn}.')) { window.__word = Date.now(); return; } requestAnimationFrame(look); })(); true`);
  const from = Date.now(); await fx.enter();
  const shown = await fx.waitForEval('window.__word || null', 1500); if (!shown || !model.askedAt) throw new Error('no answer came');
  if (!await fx.waitForEval('window.state.streaming ? null : 1', 1500)) throw new Error('the turn did not end');
  return { request: model.askedAt - from, word: shown - model.saidAt };
}
function notedWords(home) {
  const folder = path.join(home, 'logs'), noted = [];
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) for (const line of fs.readFileSync(path.join(folder, name), 'utf8').split('\n')) {
    if (line.includes('"turn_first_word"')) { try { noted.push(JSON.parse(line).ms); } catch { /* a line that is still being written */ } }
  }
  return noted;
}
async function measureWord(report, side, root, opts, times) {
  for (const count of opts.messages) {
    const id = 'long-' + count, fx = await open(root, (home, work) => seedThread(home, work, id, count, 1));
    try {
      if (!await fx.waitForEval(drawn(id))) throw new Error('the thread is not there');
      await turn(fx, 'warm up');
      for (let i = 0; i < times; i++) { const got = await turn(fx, 'question ' + i); report.add(side, `word, ${count} messages: Enter to request`, got.request); report.add(side, `word, ${count} messages: first piece to screen`, got.word); }
      await sleep(500); for (const ms of notedWords(fx.home).slice(1)) report.add(side, `word, ${count} messages: noted by the server`, ms);
    } finally { await fx.close(); }
  }
}
async function measureKeys(report, side, root, opts, times) {
  for (const count of opts.drawn) {
    const id = 'drawn-' + count, fx = await open(root, (home, work) => { if (count) seedThread(home, work, id, count, 1); });
    try {
      if (count && !await fx.waitForEval(drawn(id))) throw new Error('the thread is not there');
      // More than the page draws by itself: as if "load earlier" had been pressed until everything is there.
      const shown = await fx.evaluate(`(async () => { for (let i = 0; i < 40; i++) { const more = document.querySelector('#messages .load-earlier, #messages [data-load-earlier]'); if (!more || document.querySelectorAll('#messages [data-message-key]').length >= ${count}) break; (more.querySelector('button') || more).click(); await new Promise(go => setTimeout(go, 200)); } return document.querySelectorAll('#messages [data-message-key]').length; })()`);
      await fx.evaluate(`window.__keys = []; document.getElementById('promptInput').focus(); addEventListener('keydown', event => { const from = event.timeStamp; requestAnimationFrame(() => setTimeout(() => window.__keys.push(performance.now() - from), 0)); }, true); true`);
      for (let i = 0; i < Math.max(5, times * 5); i++) { await fx.key('a', { code: 'KeyA', keyCode: 65, text: 'a' }); await sleep(60); }
      const keys = await fx.evaluate('window.__keys'); if (!keys.length) throw new Error('no key was seen');
      for (const ms of keys) report.add(side, `key, ${shown} messages drawn`, ms);
    } finally { await fx.close(); }
  }
}
// The memory of one process as Windows counts it (KiB with thousands separators), or null.
function memoryMiB(pid) {
  if (process.platform !== 'win32') { try { return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch { return null; } }
  const row = String(cp.spawnSync('tasklist.exe', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout || '');
  const kib = /","([\d.,\s]+)[^"]*"\s*$/.exec(row.trim()); return kib ? Number(kib[1].replace(/\D/g, '')) / 1024 : null;
}
async function measureDay(side, root, minutes) {
  const fx = await open(root, (home, work) => { seedThread(home, work, 'today', 20, 1); seedThread(home, work, 'other', 200, 2); }), samples = [];
  try {
    if (!await fx.waitForEval(drawn('today'))) throw new Error('the thread is not there');
    const from = Date.now(), look = async turns => samples.push({ minute: Math.round((Date.now() - from) / 60000), turns, serverMiB: Math.round(memoryMiB(fx.server.pid)),
      ...await fx.evaluate('({ pageMiB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576), elements: document.querySelectorAll("*").length })') });
    await look(0); let turns = 0, next = from + 300000;
    do {   // a turn about every five minutes, every third one after a look into another thread
      if (turns % 3 === 2) { await fx.evaluate(`${rowOf('other')}.click(), true`); await fx.waitForEval(drawn('other')); await fx.evaluate(`${rowOf('today')}.click(), true`); await fx.waitForEval(`window.state.currentSession?.id === '${idOf('today')}' ? 1 : null`); }
      await turn(fx, 'a question of the day ' + turns); turns += 1;
      while (Date.now() < Math.min(next, from + minutes * 60000)) await sleep(1000);
      await look(turns); next += 300000;
    } while (Date.now() - from < minutes * 60000);
    return { side, samples };
  } finally { await fx.close(); }
}

async function main() {
  const opts = options(process.argv.slice(2)), report = new Report(), days = [];
  const busy = await busyPercent(), sameFolder = opts.sides.length === 2 && opts.sides[0].root === opts.sides[1].root;
  if (busy > BUSY_PERCENT && !opts.once) throw new Error(`the computer is ${busy} percent busy before anything started: let it calm down first`);
  const perRound = Math.max(1, Math.ceil(opts.samples / opts.rounds)), wants = name => opts.only.includes(name);
  for (let round = 0; round < opts.rounds; round++) for (const { name, root } of round % 2 ? opts.sides.slice().reverse() : opts.sides) {
    const say = what => console.log(`round ${round + 1} of ${opts.rounds}, ${name}: ${what}`);
    if (wants('start')) for (const threads of opts.threads) { say(`start with ${threads} threads`); await measureStart(report, name, root, threads, perRound); }
    if (wants('open') || wants('back')) { say('open and back'); await measureThreads(report, name, root, opts, perRound); }
    if (wants('word')) { say('first word'); await measureWord(report, name, root, opts, perRound); }
    if (wants('key')) { say('keys'); await measureKeys(report, name, root, opts, perRound); }
  }
  if (wants('day')) for (const { name, root } of sameFolder ? opts.sides.slice(1) : opts.sides) { console.log('a day, ' + name); days.push(await measureDay(name, root, opts.dayMinutes)); }
  const rows = report.table(), wide = rows.filter(row => sameFolder && Math.abs(row.changePercent) > SPREAD_PERCENT).map(row => row.moment);
  const counts = !opts.once && !wide.length;
  const result = { at: new Date().toISOString(), counts, busyPercent: busy, cpu: os.cpus()[0]?.model || '', memoryGiB: Math.round(os.totalmem() / 2 ** 30), oldAgainstOld: sameFolder, samples: opts.samples, tooWide: wide, moments: rows, days };
  const cell = value => (value ? `${value.middle} / ${value.p95}` : '-').padStart(20);
  console.log('\nmiddle / 95 percent, in ms'.padEnd(64) + 'old'.padStart(20) + 'new'.padStart(20) + 'change'.padStart(10));
  for (const row of rows) console.log(row.moment.padEnd(63) + cell(row.old) + cell(row.new) + (row.changePercent === undefined ? '' : row.changePercent + '%').padStart(10));
  for (const day of days) for (const sample of day.samples) console.log(`day, ${day.side}: ${JSON.stringify(sample)}`);
  if (opts.once) console.log('\nOne pass only: this shows that it can be measured, the numbers do not count.');
  else if (wide.length) console.log(`\nThese numbers do not count: the same program differs from itself by more than ${SPREAD_PERCENT} percent in ${wide.join('; ')}.`);
  if (opts.out) fs.writeFileSync(path.resolve(opts.out), JSON.stringify(result, null, 2));
}
if (require.main === module) main().catch(error => { console.error('speed-moments: ' + (error?.stack || error)); process.exitCode = 1; });
module.exports = { options, summary, Report };
