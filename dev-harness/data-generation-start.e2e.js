'use strict';
// Who switched the encryption of 3.1 off has plain data in .work-data/generations/<id>; a short list beside it names the
// folder that counts, and older data still lies around it. Whoever passes over that list shows the user old chats. The
// real program on such a folder, made by hand: it shows the present chats, lets no second Ruyi in and moves everything to
// the usual place. What it does when the list cannot be followed is in encrypted-data-stop.e2e.js.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness'), { home, serve, job, SERVER } = require('./lib/data-backup-server'), { releaseEnvironment } = require('./lib/release-checks'), { getFreePort } = require('./free-port'), Seal = require('./lib/sealed-data-maker');
const t = createRunner('DATA GENERATION START'), { ok } = t, ID = 'c3'.repeat(24), CHAT = 'mein echtes Gespräch', OLD = 'ein altes Gespräch';
// Exactly these five fields, as every 3.1 version wrote them.
const LIST = JSON.stringify({ schema: 1, generation: 2, id: ID, mode: 'plain', activeRoot: 'generations/' + ID }) + '\n';

const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }, settings = root => JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
const conf = name => JSON.stringify({ locale: 'zh-CN', providers: [{ id: name, name, baseUrl: 'https://' + name + '.invalid/v1', apiKey: 'test-' + name, model: 'm' }] });
const chat = (root, id, title) => {
  const now = new Date().toISOString(), row = JSON.stringify({ role: 'user', content: 'Inhalt von ' + title, createdAt: now }) + '\n', file = end => path.join(root, 'sessions', id + end);
  put(file('.json'), JSON.stringify({ schemaVersion: 1, storageVersion: 2, id, title, createdAt: now, updatedAt: now, cwd: '', engineType: 'openai', messageCount: 1, providerHistoryCount: 1 })); for (const end of ['.messages.ndjson', '.provider.ndjson']) put(file(end), row);
};
const titles = async rt => (await rt.call('GET', '/api/sessions')).value.sessions.map(row => row.title).sort(), page = async rt => (await rt.call('GET', '/api/data-backup/status')).value.place;
// Everything below a folder with its times: a file that was made and removed again still shows in the time of its folder.
const census = (root, skip) => { const rows = new Map(), walk = rel => { for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) { const name = path.join(rel, entry.name), file = path.join(root, name), { mtimeMs } = fs.statSync(file); if (skip.includes(name)) continue; rows.set(name, mtimeMs + (entry.isDirectory() ? '' : ' ' + crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'))); if (entry.isDirectory()) walk(name); } }; walk(''); return rows; };
const changes = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(name => a.get(name) !== b.get(name));
// `serve` fails in the same way for a program that refuses and for one that hangs. Here a code only comes from a program
// that ended by itself; one that still runs after a minute is stopped and has another code.
const refusal = async place => {
  const env = releaseEnvironment(place.user, place.usual); delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME;
  const run = cp.spawnSync(process.execPath, [SERVER, 'serve', '--host', '127.0.0.1', '--port', String(await getFreePort())], { cwd: path.dirname(SERVER), env, encoding: 'utf8', windowsHide: true, timeout: 60000 }); return { code: run.status, said: run.stdout + run.stderr };
};

(async () => {
  const places = [], servers = [], up = async place => { const rt = await serve(place); servers.push(rt); return rt; };
  const make = () => {
    const place = home('ruyi 旧版 e2e-'); place.dir = fs.realpathSync.native(place.dir); place.user = path.join(place.dir, 'user'); place.usual = path.join(place.user, '.ruyi-workbench'); places.push(place);
    place.list = path.join(place.usual, '.work-data', 'active-v1.json'); place.active = path.join(place.usual, '.work-data', 'generations', ID); put(place.list, LIST);
    put(path.join(place.usual, 'config.json'), conf('alt')); chat(place.usual, 'sess_alt', OLD); put(path.join(place.active, 'config.json'), conf('neu')); chat(place.active, 'sess_neu', CHAT); put(path.join(place.usual + '-components', 'neu.wav'), 'new'); return place;
  };
  try {
    const place = make(), around = census(place.usual, ['.work-data']); let rt = await up(place);
    ok(fs.realpathSync.native(rt.data) === place.active && (await titles(rt)).join() === CHAT && (await rt.call('GET', '/api/sessions/sess_neu')).value.session?.messages?.[0]?.content === 'Inhalt von ' + CHAT, 'A1 the program works in the folder that the list names, with its chats and without the older ones: ' + rt.data + ' ' + await titles(rt));
    const saved = await rt.call('POST', '/api/config', { agentAutoWake: false }), made = (await rt.call('POST', '/api/sessions', { title: 'danach' })).value, now = settings(place.active), names = now.providers.map(row => row.id);
    ok(saved.status === 200 && now.agentAutoWake === false && names.includes('neu') && !names.includes('alt') && fs.existsSync(path.join(place.active, 'sessions', made.session?.id + '.json')), 'A2 its settings are in use, and what is changed or new is saved there: ' + saved.status + ' ' + names);
    // Other programs of this user look for the running Ruyi in the outer folder.
    const touched = changes(around, census(place.usual, ['.work-data', 'runtime.json', 'mcp-host-v1.json'])); ok(!touched.length, 'A3 the older data around it is left alone: ' + touched);

    const second = await refusal(place); ok(second.code === 1 && /正在使用|already/.test(second.said) && ![place.usual, place.active].some(root => fs.existsSync(path.join(root, 'last-start-error.json'))) && (await titles(rt)).length === 2, 'B1 a second start on this data is refused and ends, and the first one works on: ' + second.code + ' ' + second.said.slice(0, 300));

    // 3.1 ended in the middle of leaving the encryption, or somebody copied the folder to another disk: the earlier versions of
    // skills cannot be opened then. Nothing else is wrong, so the chats must be there, and what was left is not touched.
    const half = make(), rest = ['maintenance-v1.json', path.join('skill-backups', 'catalog-v1.sealed')].map(name => path.join(half.usual, '.work-data', name)); for (const file of rest) put(file, '{"schema":1,"half":true}'); put(path.join(half.active, 'work-data-key-v1.json'), '{"instanceId":""}'); put(path.join(half.active, 'config.json'), JSON.stringify({ ...JSON.parse(conf('neu')), workDataEncryptionV1: true }));
    const still = await up(half); ok((await titles(still)).join() === CHAT && (await still.call('POST', '/api/sessions', { title: 'danach' })).status === 200 && rest.every(file => fs.readFileSync(file, 'utf8') === '{"schema":1,"half":true}'), 'B2 an unfinished job of 3.1 and damaged earlier versions of skills do not keep the program from starting: ' + still.output().split('\n').filter(line => /earlier versions/.test(line))); await still.stop();
    const fresh = fs.readdirSync(path.join(half.active, 'sessions')).filter(name => /^sess_.*\.json$/.test(name) && name !== 'sess_neu.json').map(name => fs.readFileSync(path.join(half.active, 'sessions', name), 'utf8')); ok(fresh.length === 1 && /"danach"/.test(fresh[0]), 'B3 and the switch that was left on seals nothing: ' + String(fresh[0]).slice(0, 80));

    // What the settings page goes by (data-backup-settings.js, needHome): "Move back", or with the key file "Turn into normal data".
    let where = await page(rt); ok(where.active === place.active && where.mode === 'plain' && !where.atHome && !where.leftovers && !where.unfinished && where.obstacle === null, 'C1 the page offers to move the data back: ' + JSON.stringify(where)); await rt.stop();
    // 3.1 left its key file behind. This one holds no key.
    put(path.join(place.active, 'work-data-key-v1.json'), '{"instanceId":""}'); rt = await up(place); where = await page(rt); ok(where.leftovers && where.mode === 'plain' && where.obstacle === null, 'C2 with the key file of 3.1 it offers to turn it into normal data: ' + JSON.stringify(where));
    const moved = await job(rt, { kind: 'home' }); if (moved.state !== 'done') throw Error('move: ' + JSON.stringify(moved.error)); await rt.call('POST', '/api/data-backup/exit', {}); await rt.closed;
    rt = await up(place); where = await page(rt); ok(rt.data === place.usual && (await titles(rt)).join() === 'danach,' + CHAT && settings(place.usual).agentAutoWake === false && fs.existsSync(path.join(place.usual + '-components', 'neu.wav')) && where.atHome && !where.leftovers, 'D1 after that the present chats, settings and works are in the usual place, and nothing is offered any more: ' + rt.data + ' ' + await titles(rt) + ' ' + JSON.stringify(where));
    const aside = path.join(place.user, fs.readdirSync(place.user).find(name => /^\.ruyi-workbench-old-[\d-]+$/.test(name)) || 'none'); ok([path.join('sessions', 'sess_alt.json'), path.relative(place.usual, path.join(place.active, 'sessions', 'sess_neu.json'))].every(name => fs.existsSync(path.join(aside, name))), 'D2 the former folder is kept beside it, older chats included: ' + path.basename(aside)); await rt.stop();

    // The list got lost, and the folder it named is encrypted: the older plain data around it opens, as in 3.2. The log says that something lies
    // there, and no file of it changes. A sealed file in the plain data itself: deleting it is refused with the reason, not "there is no such".
    const lost = make(), beside = 'a1'.repeat(24), kept = path.join(lost.usual, '.work-data', 'generations', beside); fs.rmSync(lost.list); fs.rmSync(lost.active, { recursive: true }); Seal.sealedFolder(lost.usual); fs.rmSync(lost.list);
    const locked = ['eigen', 'archive-by-content'].map(id => path.join(lost.usual, 'playbooks', id + '.json')); for (const file of locked) put(file, Seal.whole('{"a":1}', { purpose: 'workflow', scopeId: 'user', recordId: 'playbook:' + Seal.sha(path.basename(file)) }));
    const bytes = locked.map(file => fs.readFileSync(file, 'utf8')), inside = census(kept, []); rt = await up(lost); let told = [];
    for (const until = Date.now() + 20000; !told.length && Date.now() < until; await new Promise(resolve => setTimeout(resolve, 200))) told = ((await rt.call('GET', '/api/audit?limit=200&source=workbench')).value.entries || []).filter(row => row.type === 'sealed_files_skipped' && row.detail.place === '.work-data/generations');
    ok((await titles(rt)).join() === OLD && told.length === 1 && told[0].detail.files.join() === beside.slice(0, 12) + '…', 'E1 without its list the encrypted data beside the older chats is named in the log: ' + await titles(rt) + ' ' + JSON.stringify(told));
    const gone = [], saves = []; for (const id of ['eigen', 'archive-by-content']) { gone.push(await rt.call('DELETE', '/api/playbooks/' + id)); saves.push(await rt.call('POST', '/api/playbooks', { id, title: id, promptTemplate: 'x' })); } const none = await rt.call('DELETE', '/api/playbooks/nirgends'), code = answer => answer.value?.error?.code || answer.value?.error;
    ok(gone.every((answer, n) => answer.status === saves[n].status && code(answer) === code(saves[n]) && /^work_data_/.test(code(answer))) && none.status === 404 && locked.every((file, n) => fs.readFileSync(file, 'utf8') === bytes[n]), 'E2 deleting a sealed playbook is refused as saving over it is, and the file stays: ' + JSON.stringify([...gone, ...saves, none].map(answer => [answer.status, code(answer)]))); await rt.stop();
    const inner = changes(inside, census(kept, [])); ok(!inner.length, 'E3 nothing in the encrypted data was changed: ' + inner);

  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  for (const rt of servers) if (rt.child.exitCode === null) await rt.stop().catch(() => {});
  for (const place of places) fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
