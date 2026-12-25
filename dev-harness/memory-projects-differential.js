#!/usr/bin/env node
'use strict';
// One random script of everything the program does with notes, once with an older server.js and once with this one. As long as nobody has
// joined a folder (3.4), every answer and every file has to be the same. Only the new slip folder.json may lie there in addition.
//   git show v3.2.1:ruyi-workbench/app/server.js > old.js
//   node dev-harness/memory-projects-differential.js old.js [steps=600] [seed=1] [sealed]
// sealed: now and then a note, the links or the address of a project turn into the form of the withdrawn encryption, which nobody can read
// (only against 3.3 and later, which treat such a file like this).
// Not compared: links of a note that is taken to another project by hand; since 3.4 they go along (memory-projects.test.js).
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');

async function run(steps, seed, places, sealed) {
  const later = { n: 0 }, turn = { n: 0 }, RealDate = Date, start = RealDate.now();
  global.Date = class extends RealDate { constructor(...args) { if (args.length) super(...args); else super(global.Date.now()); } static now() { return start + (++later.n) * 7; } };
  const NAMES = ['paths', 'saveMemory', 'readMemoryItem', 'deleteMemory', 'migrateMemory', 'moveMemoryScope', 'patchMemoryMetadata', 'loadMemoryRegistry', 'projectKeyForCwd', 'listMemoryProjectGroups', 'touchMemoryUsage', 'readMemoryUsageState',
    'proposeMemoryRelation', 'confirmMemoryRelation', 'deleteMemoryRelation', 'readMemoryRelations', 'listMemoryRelations', 'analyzeMemoryMaintenance', 'buildMemoryConflictMap', 'eligibleMemoryEntries', 'resolveMemoryPreflight', 'commitToolMemoryProposal',
    'applyMemoryRelationProposal', 'replayPendingMemoryProposal', 'createSession', 'mutateSession', 'readConfig', 'stewardMemoryScopeOf', 'stewardMemoryScopeMatches', 'flushWorkbenchLogs'];
  const api = require('./lib/server-internals').loadServerInternals(NAMES, { withEval: true }); for (const name of ['detectClaudePath', 'detectKimiPath']) api.__eval(name + " = () => ''");
  fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: places[0], semanticRetrievalV1: false }));
  let state = seed >>> 0; const random = n => { state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return state % n; }, pick = list => list[random(list.length)];
  const words = ['发布', '测试', 'Rechnung', 'deploy', 'Kunde', '接口', 'Farbe', 'branch', '回归', 'Termin'], text = n => Array.from({ length: n }, () => pick(words)).join(' '), config = await api.readConfig(), linked = new Set();
  let made = 0; api.__eval('next => { makeId = next }')(prefix => prefix + '_' + String(++made).padStart(8, '0'));   // ids of chance would only change the order
  const sessions = []; for (const cwd of places) sessions.push(await api.createSession({ title: 't', cwd }));
  const log = [], id = () => 'note' + random(14), scope = () => pick(['project', 'project', 'project', 'global']);
  const step = {
    save: () => { const cwd = pick(places); return api.saveMemory({ id: id(), scope: scope(), name: text(2), description: text(4), body: text(9), type: pick(['lesson', 'convention', 'preference', 'reference']), ...(random(3) ? {} : { core: true }) }, cwd); },
    patch: () => api.patchMemoryMetadata(id(), scope(), pick(places), pick([{ core: true }, { importance: 'important' }, { expiresAt: '2020-01-01' }, { expiresAt: '' }])),
    read: () => api.readMemoryItem(id(), scope(), pick(places)), remove: () => api.deleteMemory(id(), scope(), pick(places)), use: () => api.touchMemoryUsage([{ id: id(), scope: scope() }], pick(places)),
    move: async () => { const cwd = pick(places), from = scope(), item = await api.readMemoryItem(id(), from, cwd); return item.ok ? api.moveMemoryScope({ ...item.memory, scope: from === 'global' ? 'project' : 'global' }, from, cwd) : 'none'; },
    migrate: () => { const note = id(); return linked.has(note) ? 'linked' : api.migrateMemory(note, api.projectKeyForCwd(pick(places)), pick(places)); },
    link: async () => { const cwd = pick(places), from = id(), to = id(), made = await api.proposeMemoryRelation({ type: pick(['supersedes', 'contradicts', 'supports']), from, to, scope: scope() }, cwd); if (made.ok) { linked.add(from).add(to); await api.confirmMemoryRelation(made.relation.id, cwd); } return made; },
    unlink: async () => { const cwd = pick(places), all = await api.readMemoryRelations('project', cwd); return all.length ? api.deleteMemoryRelation(pick(all).id, cwd) : 'none'; },
    list: async () => { const cwd = pick(places); return [await api.loadMemoryRegistry(cwd), await api.listMemoryProjectGroups(api.projectKeyForCwd(cwd)), await api.listMemoryRelations(cwd, scope(), { includePending: true }), await api.analyzeMemoryMaintenance(cwd, scope(), { now: '2027-01-01' })]; },
    send: async () => { const cwd = pick(places), key = api.projectKeyForCwd(pick(places)), session = pick([{ cwd }, { cwd, memoryExclusions: [{ id: id(), scope: 'project', projectKey: key }, { id: id(), scope: 'global' }] }, { cwd, memoriesExplicit: true, memories: [{ id: id(), scope: 'project', projectKey: key }, { id: id(), scope: 'project' }] }]);
      const missed = [], conflicts = await api.buildMemoryConflictMap(cwd), got = await api.resolveMemoryPreflight(session, cwd, text(3), (...args) => missed.push(args), config); return [got, missed, [...conflicts].map(([a, b]) => [a, [...b]]), [...conflicts.supersededBy].map(([a, b]) => [a, [...b]])]; },
    card: async () => { const at = random(places.length), made = await api.commitToolMemoryProposal(sessions[at].id, ++turn.n * 5, places[at], { kind: 'memory_batch', items: [{ name: text(2), description: text(3), body: text(5), type: 'lesson', scope: 'project', status: 'pending' }] }, 'k' + turn.n, text(2));
      return [made, await api.replayPendingMemoryProposal(sessions[at].id), await api.applyMemoryRelationProposal(sessions[at].id, String(made.proposalId), places[random(4) ? at : random(places.length)], { accept: [0] })]; },
    steward: () => { const mine = api.stewardMemoryScopeOf(pick(places)); return [mine, places.map(cwd => api.stewardMemoryScopeMatches({ scope: mine }, api.stewardMemoryScopeOf(cwd)))]; },
  };
  if (sealed) step.seal = () => {
    const key = pick([...places.map(cwd => 'project:' + api.projectKeyForCwd(cwd)), 'global']), dir = path.join(api.paths.memory, ...key.split(':')), name = pick(['_relations.json', 'meta.json', ...Array.from({ length: 6 }, () => id() + '.md')]), file = path.join(dir, name);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8').includes('"workData"')) return 'none';
    const maker = require('./lib/sealed-data-maker'), note = name.endsWith('.md'); fs.writeFileSync(file, (note ? maker.chunked : maker.whole)(fs.readFileSync(file, 'utf8'), { purpose: 'memory', scopeId: key, recordId: note ? 'memory:' + name.slice(0, -3) : name === 'meta.json' ? 'memory-meta' : 'memory-relations' })); return name;
  };
  const names = Object.keys(step).concat('save', 'save', 'save', 'send', 'send', 'link');
  for (let n = 0; n < steps; n++) { const name = pick(names); let answer; try { answer = await step[name](); } catch (error) { answer = { threw: String(error && (error.code || error.message)) }; } log.push([n, name, answer]); }
  const files = {}, walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else if (entry.name !== 'folder.json') files[path.relative(api.paths.memory, file)] = fs.readFileSync(file, 'utf8').replace(/^\{\s*"workData"[\s\S]*/, '<sealed>'); } };
  walk(api.paths.memory); log.push(['files', '', files]); await api.flushWorkbenchLogs({ allowFailure: true });
  // The hour, the ids made of chance and the place of the data differ between two runs; their order does not.
  const seen = new Map(), number = value => { if (!seen.has(value)) seen.set(value, '#' + seen.size); return seen.get(value); };
  return log.map(row => JSON.stringify(row).split(JSON.stringify(path.dirname(api.paths.memory)).slice(1, -1)).join('DATA').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>').replace(/"memoryVersion":"[^"]*"/g, '"memoryVersion":""')
    .replace(/\b(?:rel|proposal|mem|sess|cluster|suggestion)[-_][\w-]+/g, number).replace(/"(?:hash|semanticKey|revision|checkedAt|elapsedMs)":(?:"[^"]*"|\d+)/g, '""'));
}

if (process.argv[2] === '--run') {
  run(Number(process.argv[3]), Number(process.argv[4]), JSON.parse(process.argv[5]), process.argv[7] === 'sealed').then(rows => { fs.writeFileSync(process.argv[6], rows.join('\n')); process.exit(0); }, error => { console.error(error); process.exit(1); });
} else {
  const old = path.resolve(process.argv[2] || ''), steps = process.argv[3] || '600', seed = process.argv[4] || '1', here = path.join(__dirname, '..', 'ruyi-workbench', 'app', 'server.js');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-memory-diff-'))), folders = ['eins', 'eins/unten', 'zwei', 'EINS Kopie', '项目', 'weg'].map(name => path.join(root, 'work', name));
  for (const folder of folders.slice(0, -1)) fs.mkdirSync(folder, { recursive: true });   // the last one does not exist
  fs.mkdirSync(path.join(folders[0], '.git')); fs.mkdirSync(path.join(folders[3], '.git'));
  try {
    const [before, now] = [old, here].map((server, n) => {
      const home = path.join(root, 'home' + n), out = path.join(root, 'out' + n), env = { ...process.env, ...require('./lib/release-checks').releaseEnvironment(home, path.join(home, 'data')), RUYI_TEST_SERVER_JS: server };
      const done = spawnSync(process.execPath, [__filename, '--run', steps, seed, JSON.stringify(folders), out, process.argv[5] || ''], { env, stdio: ['ignore', 'ignore', 'inherit'] });
      if (done.status !== 0) throw Error('the run with ' + server + ' failed'); return fs.readFileSync(out, 'utf8').split('\n');
    });
    const kinds = new Map(); let ok = 0; for (const row of now) { const [, name, answer] = JSON.parse(row); kinds.set(name, (kinds.get(name) || 0) + 1); if (/"ok":true/.test(row) || Array.isArray(answer)) ok++; }
    const different = now.map((row, n) => (row === before[n] ? -1 : n)).filter(n => n >= 0);
    for (const n of different.slice(0, 3)) { let at = 0; while (before[n]?.[at] === now[n][at]) at++; console.log(`#${n} differs at ${at}\n  before ${before[n]?.slice(Math.max(0, at - 200), at + 200)}\n  now    ${now[n].slice(Math.max(0, at - 200), at + 200)}`); }
    console.log(`${now.length} answers (${ok} with content; ${[...kinds].map(([name, count]) => name + ' ' + count).join(', ')}), ${different.length} different`);
    process.exitCode = different.length || before.length !== now.length ? 1 : 0;
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
}
