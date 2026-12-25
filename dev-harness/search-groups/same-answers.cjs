'use strict';
// Does a changed conversation search still give the same answers? Invented libraries and invented questions, one program with the
// server file of before, one with the present one, without time limits; every answer has to be the same to the letter.
//
//   git show <commit>:ruyi-workbench/app/server.js > <old server.js>
//   node dev-harness/search-groups/same-answers.cjs <old server.js> [first seed] [how many seeds]
//
// Every seed is one library and forty questions of the kinds that the program gets: the steward, a conversation, and the page
// (without the place where a search goes on: without time limits none arises). The old program gets them one after another, the new one up to eight at a time, so that searches share
// what they read. Between two rounds conversations are written, deleted and added, the same ones for both; in the third round three
// are being written all the time, so that the search goes round them in groups. Each second seed has data protection on. "cold"
// questions are the first ones of a program that has just started. No model takes part, nothing leaves the computer.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const PLACE = 'E:\\invented\\place', TITLE_ONLY = 'harbour';
const VOCABULARY = ['蓝海', '蓝海项目', '报价单', '交付周期', '验收日期', '供应商', '违约金', '付款节点', '尾款', '瓷砖', '装修预算', '首付比例', '发票抬头', '负责人', '会议纪要', '搬家', '合同', '周期',
  'lighthouse', 'quotation', 'deadline', 'cat', 'concat', 'category', 'to', 'v2', 'API', 'café', 'ＦＵＬＬ', 'k8s-prod-1', 'k8s-prod-12', 'AB-1204', 'AB-120', 'src/app/main.js', '45', '450', '10%'];
const FILLER = '我们明天再看一遍这件事情然后告诉大家结果怎么样 the plan is still open and nobody has answered yet 请把表格发给我 it depends on the weather 先这样吧'.split(' ');

function chance(seed) { let state = seed * 7919 + 17; const random = () => (state = state * 48271 % 2147483647) / 2147483647; return { random, below: n => Math.floor(random() * n), one: list => list[Math.floor(random() * list.length)] }; }
function text({ random, below, one }, words, length) {
  const out = []; let size = 0;
  while (size < length) { const next = random() < words ? one(VOCABULARY) : one(FILLER); out.push(next); size += next.length + 1; if (random() < 0.05) out.push('\n'); }
  return out.join(random() < 0.3 ? '' : ' ').slice(0, length + below(20));
}
function message(dice, m, long) {
  const content = text(dice, dice.random() ** 2 * 0.06, long ? 9000 + dice.below(60000) : 20 + dice.below(900)), row = { id: 'm' + m, role: m % 2 ? 'assistant' : 'user', turnSeq: (m >> 1) + 1, createdAt: '2026-10-01T00:00:00.000Z', content };
  if (dice.random() < 0.05) row.content = [{ type: 'text', text: content }, text(dice, 0.2, 60)];
  if (dice.random() < 0.05) row.segments = [{ type: 'text', text: text(dice, 0.3, 80) }];
  if (dice.random() < 0.01) row.attachments = [{ id: 'file_' + String(m).padStart(16, '0'), name: 'note.png', size: 5, textPreview: text(dice, 0.3, 90) }];
  return row;
}
function thread(dice, n) {
  const id = 'sess_sa' + String(n).padStart(6, '0'), size = dice.random() < 0.05 ? 0 : 1 + dice.below(dice.random() < 0.15 ? 70 : 9), rows = Array.from({ length: size }, (_, m) => message(dice, m, dice.random() < 0.006));
  const when = new Date(Date.UTC(2026, 9, 1) + Math.floor(dice.below(400) / 3) * 3600e3).toISOString(), kind = dice.random();
  return { id, rows, head: { schemaVersion: 4, storageVersion: 2, id, missionId: id, kind: kind < 0.03 ? 'steward' : kind < 0.3 ? 'mission' : 'quick_ask', title: dice.random() < 0.1 ? TITLE_ONLY + ' ' + dice.one(VOCABULARY) : text(dice, 0.1, 24), titleSource: dice.random() < 0.3 ? 'user' : 'auto',
    summary: text(dice, 0.05, 120), ...(dice.random() < 0.3 ? { threadBrief: { title: text(dice, 0.3, 16), gist: text(dice, 0.2, 60) } } : {}), cwd: dice.random() < 0.5 ? PLACE : PLACE + '\\' + dice.one(['lighthouse', 'home', '蓝海']),
    ...(kind >= 0.3 && kind < 0.36 ? { stewardQuick: { at: when, closedAt: when } } : {}), pinned: false, createdAt: when, updatedAt: when, turnSeq: (rows.length + 1) >> 1, messageCount: rows.length, providerHistoryCount: 0, mission: null } };
}
// Everything that a seed does, decided beforehand: the library, the questions, and what changes between the rounds.
function story(seed) {
  const dice = chance(seed), threads = Array.from({ length: 70 + dice.below(60) }, (_, n) => thread(dice, n)), used = [];
  const question = () => {
    const words = Array.from({ length: 1 + dice.below(5) }, () => dice.one(VOCABULARY)), kind = dice.random(), again = used.length && dice.random() < 0.15;
    const q = again ? dice.one(used) : kind < 0.1 ? TITLE_ONLY + ' ' + words[0] : kind < 0.25 ? words.join('') + '是多少' : kind < 0.3 ? words[0].slice(0, 1) : words.join(dice.one([' ', ' ', '，', ' 和 '])); used.push(q);
    return { q, by: dice.one(['steward', 'steward', 'thread', 'page']), ...(dice.random() < 0.3 ? { limit: 1 + dice.below(12) } : {}), ...(dice.random() < 0.2 ? { includeClosed: true } : {}) };
  };
  const rounds = Array.from({ length: 4 }, (_, n) => ({ questions: Array.from({ length: 10 }, question), change: n === 3 ? [] : [['delete', dice.one(threads).id], ['write', thread(dice, dice.below(threads.length))], ['write', thread(dice, 1000 + n)]] }));
  const gone = new Set(rounds.flatMap(round => round.change).filter(([what]) => what === 'delete').map(([, id]) => id)); rounds[2].writing = threads.filter(one => !gone.has(one.id) && one.id !== threads[3].id).slice(10, 13).map(one => one.id);
  return { seed, protection: seed % 2 ? 'off' : 'enhanced', threads, rounds, cold: question().q + ' ' + dice.one(VOCABULARY) };
}
function put(sessions, { id, rows, head }) {
  fs.writeFileSync(path.join(sessions, id + '.messages.ndjson'), rows.map(row => JSON.stringify(row) + '\n').join('')); fs.writeFileSync(path.join(sessions, id + '.provider.ndjson'), '');
  fs.writeFileSync(path.join(sessions, id + '.json'), JSON.stringify(head));
}

// ── one program ──
async function answers({ plan, data, together, cold }) {
  const limits = [['Math.min(30000,Number(host.searchBudgetMs)||(cap.threadSearch?15000:2500))', '120000'], ['took > 3000', 'false', true], ['Date.now() - began > 6000', 'false', true]];
  const s = require('../lib/server-internals').loadServerInternals(['SessionFullTextHooks', 'StewardHooks', 'PrivacyCore', 'RUNTIME', 'mutateConfig', 'searchSessionsByContent', 'sessionWriteChains'], { withEval: true, transform: source => limits.reduce((all, [from, to, before]) => { if (!all.includes(from) && !before) throw Error('not found: ' + from); return all.replace(from, to); }, source) });
  setInterval(() => {}, 1000);   // the timers of the background do not keep a program alive, in the real one its server does
  const hooks = s.SessionFullTextHooks, { vault } = require('../lib/privacy-test-fixture').fixture(), sessions = path.join(data, 'sessions'), { EventEmitter } = require('node:events');
  s.PrivacyCore.configHooks.sealLocal = vault.sealLocal; s.PrivacyCore.configHooks.openLocal = vault.openLocal; s.RUNTIME.token ||= 'invented';
  await s.mutateConfig(config => Object.assign(config, { privacyModeV1: plan.protection, privacyRulesV1: plan.protection === 'off' ? [] : [{ id: 'r1', kind: 'literal', value: '违约金', category: 'INTERNAL' }, { id: 'r2', kind: 'literal', value: 'quotation', category: 'INTERNAL' }], privacyTechnicalV1: false, credentialEncryptionV1: plan.protection !== 'off' }));
  const page = async (q, limit, from) => { const req = Object.assign(new EventEmitter(), { headers: { host: s.RUNTIME.host + ':' + s.RUNTIME.port, 'x-wcw-token': s.RUNTIME.token }, socket: {} }), res = Object.assign(new EventEmitter(), {});
    return hooks.settled((limits, work) => hooks.withUI(req, res, null, work, limits), async () => hooks.emitUI(await hooks.withSearchTotals(() => s.searchSessionsByContent(q, limit, { from })), value => value), q, {}); };
  // Every conversation is in the index, also those that were written a moment ago.
  const ready = async () => { hooks.semanticDisabled(); while (!s.__eval('sessionFullTextOwner.backgroundStatus().complete') || (await page('nowhere at all')).coverage.pendingSessions) await new Promise(resolve => setTimeout(resolve, 20)); };
  const ask = async ({ q, by, ...more }) => {
    const id = by === 'thread' ? plan.threads[3].id : 'steward', session = { id, kind: by === 'thread' ? 'quick_ask' : 'steward', messages: [], providerHistory: [], turnSeq: 1 }, ctx = { session, sessionId: id, turnSeq: 1, mainTurn: true, trigger: 'user' };
    try { return by === 'page' ? await page(q, more.limit) : await (by === 'thread' ? s.StewardHooks.threadHistorySearch : s.StewardHooks.threadsSearch)({ q, ...more }, ctx); }
    catch (error) { return { threw: String(error.code || error.message) }; }
  };
  // What the background is doing at the moment is not part of the answer.
  const plain = value => JSON.parse(JSON.stringify(value, (key, inner) => key === 'background' ? undefined : key === 'phase' && inner === 'building' ? 'idle' : inner));
  if (cold) return [plain(await ask({ q: plan.cold, by: 'steward' }))];
  const out = [];
  for (const { questions, change, writing = [] } of plan.rounds) {
    await ready(); for (const id of writing) s.sessionWriteChains.set(id, Promise.resolve());
    for (let n = 0; n < questions.length;) { const some = questions.slice(n, n + (together ? 1 + (n * 5 + plan.seed) % 8 : 1)); n += some.length; for (const answer of await Promise.all(some.map(ask))) out.push(plain(answer)); }
    for (const id of writing) { s.sessionWriteChains.delete(id); await hooks.retireSession(id); }   // else the background looks at them again only after a minute
    for (const [what, which] of change) {
      if (what === 'write') { put(sessions, which); await hooks.retireSession(which.id); continue; }
      for (const end of ['.json', '.messages.ndjson', '.provider.ndjson']) fs.rmSync(path.join(sessions, which + end), { force: true }); await hooks.retireSession(which);
    }
  }
  return out;
}

// ── the run ──
function differences(x, y, where = '') {
  if (JSON.stringify(x) === JSON.stringify(y)) return [];
  if (x && y && typeof x === 'object' && typeof y === 'object') return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap(key => differences(x[key], y[key], where + '.' + key));
  return [(where + ' was ' + JSON.stringify(x) + ', is ' + JSON.stringify(y)).slice(0, 300)];
}
function program(server, folder, job) {
  const home = path.join(folder, 'user'), local = path.join(home, 'AppData', 'Local'), roaming = path.join(home, 'AppData', 'Roaming'), out = path.join(folder, 'answers.json'); for (const one of [local, roaming]) fs.mkdirSync(one, { recursive: true });
  fs.writeFileSync(path.join(folder, 'job.json'), JSON.stringify(job));
  const env = { ...process.env, RUYI_REAL_HOME: os.homedir(), USERPROFILE: home, HOME: home, LOCALAPPDATA: local, APPDATA: roaming, RUYI_HOME: job.data, WIN_CLAUDE_WORKBENCH_HOME: job.data, RUYI_TOOLBOX_HOME: path.join(folder, 'toolbox'), RUYI_BUNDLED_COMPONENTS: '0', RUYI_DISABLE_SEMANTIC: '1', ...(server ? { RUYI_TEST_SERVER_JS: server } : {}) };
  return new Promise((resolve, reject) => { let said = ''; const child = cp.spawn(process.execPath, [__filename, '--program', folder], { env, stdio: ['ignore', 'ignore', 'pipe'] }); child.stderr.on('data', part => { said += part; });
    child.on('exit', code => code === 0 ? resolve(JSON.parse(fs.readFileSync(out, 'utf8'))) : reject(Error('a program failed: ' + said.slice(-1500)))); });
}
async function main(old, first, seeds) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-same-answers-')), kinds = {}; let different = 0, compared = 0;
  const count = name => { kinds[name] = (kinds[name] || 0) + 1; };
  try {
    for (let seed = first; seed < first + seeds; seed++) {
      const plan = story(seed), folders = ['old', 'new'].map(name => path.join(root, seed + name));
      for (const folder of folders) {
        const sessions = path.join(folder, 'data', 'sessions'); fs.mkdirSync(sessions, { recursive: true }); for (const one of plan.threads) put(sessions, one);
        const provider = { id: 'none', label: 'none', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', apiKey: 'placeholder', model: 'none', models: [{ id: 'none' }] };
        fs.writeFileSync(path.join(folder, 'data', 'config.json'), JSON.stringify({ providers: [provider], activeProvider: 'none', stewardProviderId: 'none', stewardModel: 'none', stewardEnabledV1: true, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, permissionMode: 'default', locale: 'zh-CN', defaultWorkspace: PLACE, workspaces: [{ path: PLACE }] }));
      }
      const asked = [...plan.rounds.flatMap(round => round.questions), { q: plan.cold, by: 'cold' }];
      const [before, now] = await Promise.all(folders.map(async (folder, n) => { const job = { plan, data: path.join(folder, 'data'), together: n === 1 || !!process.env.OLD_TOGETHER }; return [...await program(n ? '' : path.resolve(old), folder, job), ...await program(n ? '' : path.resolve(old), folder, { ...job, cold: true })]; }));
      let bad = 0;
      asked.forEach((question, n) => {
        compared++; const x = before[n], y = now[n]; if (x.skippedActive) count('went round'); count(x.threw ? 'refused' : x.someWordsOnly ? 'words only' : x.wordsFoundNowhere ? 'a word nowhere' : x.results?.some(row => row.matchedWords) ? 'whole and words' : x.results?.length ? 'whole' : x.ok === false ? 'not finished' : 'nothing');
        if (JSON.stringify(x) === JSON.stringify(y)) return;
        if (bad++ < 3) console.log('DIFFERENT seed ' + seed + ' question ' + n + ' ' + JSON.stringify(question) + differences(x, y).slice(0, 8).map(line => '\n  ' + line).join(''));
      });
      different += bad; console.log('seed ' + seed + ' (' + plan.threads.length + ' conversations, protection ' + plan.protection + '): ' + asked.length + ' answers, ' + bad + ' different');
      for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  console.log(compared + ' answers compared, ' + different + ' different; kinds ' + JSON.stringify(kinds)); process.exitCode = different ? 1 : 0;
}
const [given, second, third] = process.argv.slice(2);
if (given === '--program') { const job = JSON.parse(fs.readFileSync(path.join(second, 'job.json'), 'utf8')); answers(job).then(value => { fs.writeFileSync(path.join(second, 'answers.json'), JSON.stringify(value)); process.exit(0); }, error => { console.error(error.stack || error); process.exit(1); }); }
else if (given) main(given, Number(second) || 1, Number(third) || 6);
else { console.error('see the head of this file'); process.exit(1); }
