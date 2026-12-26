'use strict';
// How long does the steward's thread search take when several run at once? The steward often asks three to six in one answer, and
// the reads of one batch run at the same time, in the one process of the program. Each search has 15 s of its own.
//
//   node dev-harness/search-groups/searches-at-once.cjs <folder> [threads]          all processors
//   cmd /c start /b /wait /affinity 3 node dev-harness/search-groups/searches-at-once.cjs <folder> [threads]     two processors
//
// The library is invented (text from the public documents of this repository) and its homes are invented; nothing leaves the
// computer. The search by meaning is off (no model in the source tree), so only the search for words is timed.
// cold: the first searches of a program that has just started (the index is on disk, nothing is in memory; the files are in the
// cache of the operating system). warm: the same searches again, after the background work has finished.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..');
const DAY = 86400e3, ROUNDS = 3, AT_ONCE = [1, 4, 6];
// Several words, few or no conversations that hold them all in one message: then the tool searches again for every word.
const QUERIES = ['蓝海项目 报价单 交付周期', '蓝海 验收日期 负责人', '供应商 违约金 付款节点', 'lighthouse quotation deadline', '装修预算 瓷砖 尾款', '报价单 首付比例 发票抬头'];

// ── the library ──
function corpus() {
  const files = cp.execFileSync('git', ['-C', ROOT, 'ls-files', 'docs'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter(file => file.endsWith('.md') && !/blind|evidence|semantic|defects|152-|153-/i.test(file)).sort();
  return files.map(file => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r/g, '').replace(/https?:\/\/\S+/g, '').replace(/\n{2,}/g, '\n')).join('\n');
}
// Sizes of a busy user: most conversations are short, a few are long. A question of 40 to 300 characters, an answer of 300 to 3,000.
function seed(data, work, threads) {
  const text = corpus(), folder = path.join(data, 'sessions'); fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(work, { recursive: true });
  let state = 20261225, at = 0; const random = () => (state = state * 48271 % 2147483647) / 2147483647;
  const piece = length => { if (at + length >= text.length) at = Math.floor(random() * 5000); const out = text.slice(at, at + length); at += length; return out; };
  let messages = 0, characters = 0;
  for (let n = 0; n < threads; n++) {
    const long = random(), turns = long < 0.6 ? 1 + Math.floor(random() * 6) : long < 0.92 ? 7 + Math.floor(random() * 14) : 25 + Math.floor(random() * 50);
    const when = new Date(Date.now() - (threads - n) * 0.45 * DAY - DAY).toISOString(), id = 'sess_ao' + String(n).padStart(6, '0'), rows = [];
    for (let turn = 0; turn < turns; turn++) rows.push(piece(40 + Math.floor(random() ** 2 * 260)), piece(300 + Math.floor(random() ** 2 * 2700)));
    // What the questions are about stands in a few conversations, in parts: never all words of a question in one message.
    if (n % 97 === 3) rows[0] += '\n蓝海项目的报价单下周要给客户。';
    if (n % 131 === 5) rows[rows.length - 1] += '\n蓝海的交付周期和验收日期还没有定。';
    if (n % 113 === 7) rows[0] += '\n供应商合同里的违约金要再看一遍。';
    if (n % 151 === 9) rows[rows.length - 1] += '\nThe lighthouse quotation is waiting; the deadline is not fixed.';
    messages += rows.length; characters += rows.reduce((sum, row) => sum + row.length, 0);
    const file = path.join(folder, id + '.json');
    fs.writeFileSync(path.join(folder, id + '.messages.ndjson'), rows.map((content, m) => JSON.stringify({ id: 'm' + m, role: m % 2 ? 'assistant' : 'user', turnSeq: (m >> 1) + 1, createdAt: when, content })).join('\n') + '\n');
    fs.writeFileSync(path.join(folder, id + '.provider.ndjson'), '');
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 4, storageVersion: 2, id, missionId: id, kind: 'quick_ask', title: rows[0].slice(0, 40).replace(/\s+/g, ' '), summary: rows.at(-1).slice(0, 200), cwd: work, pinned: false, createdAt: when, updatedAt: when, turnSeq: turns, messageCount: rows.length, providerHistoryCount: 0, mission: null }));
    fs.utimesSync(file, Date.parse(when) / 1000, Date.parse(when) / 1000);
  }
  const provider = { id: 'none', label: 'none', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', apiKey: 'placeholder', model: 'none', models: [{ id: 'none' }] };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ providers: [provider], activeProvider: 'none', stewardProviderId: 'none', stewardModel: 'none', stewardEnabledV1: true, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, permissionMode: 'default', locale: 'zh-CN', defaultWorkspace: work, workspaces: [{ path: work }] }));
  return { threads, messages, characters };
}

// ── one program ──
function program() {
  const s = require('../lib/server-internals').loadServerInternals(['SessionFullTextHooks', 'StewardHooks'], { withEval: true }), hooks = s.SessionFullTextHooks;
  const inner = [], search = hooks.search;
  hooks.search = async (query, ...rest) => { const began = performance.now(), found = await search(query, ...rest); inner.push({ query, ms: Math.round(performance.now() - began), reason: found?.reason }); return found; };
  const ready = async () => { hooks.semanticDisabled(); const began = Date.now(); while (!s.__eval('sessionFullTextOwner.backgroundStatus().complete')) { if (Date.now() - began > 30 * 60e3) throw Error('the index was not finished'); await new Promise(resolve => setTimeout(resolve, 100)); } return Math.round((Date.now() - began) / 1000); };
  const session = { id: 'steward', kind: 'steward', messages: [], providerHistory: [], turnSeq: 1 };
  const together = async queries => {
    inner.length = 0;
    const calls = await Promise.all(queries.map(async q => {
      const began = performance.now(), found = await s.StewardHooks.threadsSearch({ q }, { session, sessionId: 'steward', turnSeq: 1, mainTurn: true, trigger: 'user' });
      return { q, ms: Math.round(performance.now() - began), ok: found?.ok === true, code: found?.code || found?.error, reason: found?.reason, partial: found?.partial === true, rows: found?.results?.length ?? null, skipped: found?.skippedNote };
    }));
    return { calls, searches: inner.length, deadlines: inner.filter(one => one.reason === 'deadline').length, inner: inner.slice() };
  };
  return { ready, together };
}
async function child(job) {
  const { ready, together } = program();
  if (job.mode === 'index') return { seconds: await ready() };
  const cold = await together(job.queries); await ready(); await together(job.queries); const warm = await together(job.queries);
  return { cold, warm };
}

// ── the run ──
const stat = list => { const sorted = list.slice().sort((a, b) => a - b); return sorted.length ? { n: sorted.length, median: sorted[Math.floor((sorted.length - 1) / 2)], max: sorted.at(-1) } : null; };
function main(folder, threads) {
  folder = path.resolve(folder); const home = path.join(folder, 'user'), data = path.join(folder, 'data'), work = path.join(folder, 'work');
  if (fs.existsSync(data)) throw Error('give a folder that does not exist yet, or is empty: ' + data);
  const local = path.join(home, 'AppData', 'Local'), roaming = path.join(home, 'AppData', 'Roaming'); for (const one of [local, roaming]) fs.mkdirSync(one, { recursive: true });
  const env = { ...process.env, RUYI_REAL_HOME: os.homedir(), USERPROFILE: home, HOME: home, LOCALAPPDATA: local, APPDATA: roaming, RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, RUYI_TOOLBOX_HOME: path.join(folder, 'toolbox'), RUYI_BUNDLED_COMPONENTS: '0', RUYI_DISABLE_SEMANTIC: '1' };
  const run = job => { const out = path.join(folder, 'job.json'), done = cp.spawnSync(process.execPath, [__filename, '--child', JSON.stringify({ ...job, out })], { env, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: 40 * 60e3 }); if (done.status !== 0) throw Error('a run failed: ' + String(done.stderr).slice(-1500)); return JSON.parse(fs.readFileSync(out, 'utf8')); };
  const library = seed(data, work, threads), say = line => console.log(new Date().toTimeString().slice(0, 8), line);
  say('processors ' + os.availableParallelism() + ', ' + JSON.stringify(library));
  say('index made in ' + run({ mode: 'index' }).seconds + ' s');
  const result = { at: new Date().toISOString(), computer: os.cpus()[0].model.trim(), processors: os.availableParallelism(), library, queries: QUERIES, rows: [] };
  for (const atOnce of AT_ONCE) for (let round = 1; round <= ROUNDS; round++) {
    // Alone: every question in a program of its own, so that each of them is also timed cold.
    for (const queries of atOnce === 1 ? QUERIES.map(q => [q]) : [QUERIES.slice(0, atOnce)]) {
      const got = run({ mode: 'measure', queries });
      for (const temperature of ['cold', 'warm']) result.rows.push({ atOnce, round, temperature, ...got[temperature] });
      fs.writeFileSync(path.join(folder, 'result.json'), JSON.stringify(result, null, 1) + '\n');
    }
    for (const temperature of ['cold', 'warm']) {
      const rows = result.rows.filter(row => row.atOnce === atOnce && row.round === round && row.temperature === temperature), calls = rows.flatMap(row => row.calls);
      say([atOnce + ' at once', 'round ' + round, temperature, 'ms ' + JSON.stringify(stat(calls.map(call => call.ms))), 'searches inside ' + rows.reduce((sum, row) => sum + row.searches, 0), 'not finished ' + calls.filter(call => !call.ok || call.reason || call.skipped).length + '/' + calls.length, 'inner deadlines ' + rows.reduce((sum, row) => sum + row.deadlines, 0)].join('  '));
    }
  }
}
const [first, second, third] = process.argv.slice(2);
if (first === '--child') { const job = JSON.parse(second); child(job).then(value => { fs.writeFileSync(job.out, JSON.stringify(value)); process.exit(0); }, error => { console.error(error.stack || error); process.exit(1); }); }
else if (first) main(first, Number(second) || 800);
else { console.error('see the head of this file'); process.exit(1); }
