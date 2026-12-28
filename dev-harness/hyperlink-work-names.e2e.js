'use strict';
// What the page of works knows about a work beside its files (3.5): its name, what is different about it, what the person
// said, what is still being made, why something did not work out, and its small picture.
//   A  a name comes with the call, stays here and never reaches the component; the person's own name is never written over
//   B  records hold the numbers of the thread and the round and no word of the person; the search finds the words all the same
//   C  works from before that get a name from what was said, without a model
//   D  work in progress and failures stand on the page, a failure with its cause as a code
//   E  without the engine works, names and pictures stay
//   F  sounds and pictures: the name of the file, and what a sound says
//   G  works asked for with the buttons of the page, several works out of one sentence, and that the page and the model mean the
//      same work by the same title, including records without names
require('./lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { createRunner } = require('./lib/harness');
const { audio } = require('./lib/reference-media-fixtures');
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const suite = createRunner('HYPERLINK WORK NAMES'), { ok } = suite;
const hash = v => crypto.createHash('sha256').update(v).digest('hex'), short = v => hash(v).slice(0, 32);
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-names-'));
const [home, cwd, registry, engine] = ['home', 'work', 'components', 'engine'].map(f => path.join(root, f));
for (const d of [home, cwd, registry, engine]) fs.mkdirSync(d);
Object.assign(process.env, releaseEnvironment(path.join(root, 'profile'), home), { RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK: '1', RUYI_HYPERLINK_JOB_CHECK_MS: '3600000' });
const registration = path.join(registry, 'kimodo.json');
const register = () => fs.writeFileSync(registration, JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.3.2', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
register();
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ privacyModeV1: 'off', toolbox: { autoDiscover: true }, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, externalMcpServers: [], stewardEnabledV1: false,
  schedulerEnabledV1: false, defaultWorkspace: cwd, permissionMode: 'default' }));
const app = loadServerInternals(['handleApi', 'RUNTIME', 'createSession', 'loadSession', 'saveSession', 'readConfig', 'RuyiHyperLink', 'resolveExternalMcpServers', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'mcpClients',
  'invalidateToolboxCache', 'flushWorkbenchLogs']);
const server = http.createServer((req, res) => app.handleApi(req, res, req.url).catch(() => { res.writeHead(500); res.end(); }));
const ledger = path.join(home, 'hyperlink', hash(fs.realpathSync(cwd)));
const receipts = () => fs.readdirSync(ledger).filter(name => /^[a-f0-9]{32}\.json$/.test(name)).map(name => JSON.parse(fs.readFileSync(path.join(ledger, name), 'utf8')));
const jobOf = key => short('ruyi.hyperlink.v1/motion/' + key), keyOf = label => short('names/' + label);

(async () => {
  try {
    const config = await app.readConfig(), serverId = 'toolbox-kimodo', entry = app.resolveExternalMcpServers(config).find(s => s.id === serverId), sent = [], jobs = new Map();
    const done = (id, takes) => { const files = Array.from({ length: takes }, (_, i) => { const file = 'jobs/' + id + '/0' + (i + 1) + '/motion.npz', bytes = Buffer.from('npz ' + id + i), at = path.join(engine, 'studio', file);
      fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, bytes); return { path: file, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, candidate: i + 1, bytes: bytes.length, sha256: hash(bytes) }; });
      return { ok: true, id, state: 'done', files: files.map(f => f.path), rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts: files } }; };
    const client = { id: serverId, toolboxKimodo: true, tools: [{ name: 'kimodo_status' }, { name: 'kimodo_generate', inputSchema: { type: 'object', properties: { idempotencyKey: { type: 'string' }, samples: { type: 'number' } } } }],
      callTool: async (name, args) => { sent.push({ name, args }); if (name === 'kimodo_generate') { const id = jobOf(args.idempotencyKey); return jobs.get(id) || { ok: true, id, state: 'running', stage: 'queued' }; } return jobs.get(args.id) || { ok: true, id: args.id, state: 'running', stage: 'diffusion 46/100', progress: .46 }; } };
    app.mcpClients.set(serverId, client); app.mcpClientFingerprints.set(serverId, app.mcpEntryFingerprint(entry));
    app.RUNTIME.token = crypto.randomBytes(18).toString('hex');
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const ask = async (sessionId, body) => { const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/hyperlink/project', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': app.RUNTIME.token }, body: JSON.stringify({ sessionId, ...body }) }); return { status: res.status, ...await res.json() }; };
    // One round of a thread: the person says something, the model calls the engine, the turn ends with its summary.
    const round = async (id, words, label, { takes = 1, end, work, summary = true } = {}) => {
      let session = await app.loadSession(id); session.turnSeq = (session.turnSeq || 0) + 1;
      session.messages.push({ role: 'user', content: words, turnSeq: session.turnSeq, createdAt: new Date().toISOString() });
      await app.saveSession(session);
      const key = keyOf(label), job = jobOf(key);
      if (end !== null) jobs.set(job, end ? { ok: true, id: job, state: 'failed', ...end } : done(job, takes));
      const told = await app.RuyiHyperLink.call(client, { serverId, toolName: 'kimodo_generate' }, { idempotencyKey: key, samples: takes, rlinkWait: 0, ...(work === undefined ? {} : { rlinkWork: work }) }, { session, config, workingDir: cwd, canPoll: () => true });
      const run = told.rlink?.run; session = await app.loadSession(id);
      session.messages.push({ role: 'assistant', content: '好了。', turnSeq: session.turnSeq, turnSummary: { turnSeq: session.turnSeq, filesChanged: [], artifacts: [], works: summary && run ? [{ run, component: 'motion', state: end ? 'failed' : 'done', title: 'kimodo_generate' }] : [] } });
      await app.saveSession(session);
      await new Promise(r => setTimeout(r, 5));   // works are told apart by when they were made
      return { run, job, told };
    };
    const mine = (await app.createSession({ title: '小游戏的动作', cwd })).id, library = more => ask(mine, { action: 'library', ...more }), byRun = async run => (await library({ run })).items[0];

    /* ── A: a name that comes with the call ── */
    const wave = await round(mine, '帮我的小游戏做一套动作。先来一个挥手打招呼', 'wave', { work: { name: '挥手', change: '手举过肩' } });
    const item = await byRun(wave.run);
    ok(item?.work?.name === '挥手' && item.work.change === '手举过肩' && item.work.by === 'model', `A1 the work has the name of the call (got ${JSON.stringify(item?.work)})`);
    ok(sent.length > 0 && !JSON.stringify(sent).includes('挥手') && !JSON.stringify(sent).includes('rlinkWork'), 'A2 the engine never sees it');
    ok(!fs.readdirSync(ledger).filter(name => /^[a-f0-9]{32}\.json$/.test(name)).some(name => fs.readFileSync(path.join(ledger, name), 'utf8').includes('挥手')) && fs.readdirSync(ledger).some(name => name.startsWith('catalog-')), 'A3 it stands with the labels and not in the record');
    const renamed = await ask(mine, { action: 'select', track: 'library', ref: item.ref, run: item.run, digest: item.digest, expectedRevision: item.catalog.revision, work: { name: '招手，打招呼：欢迎！' } });
    ok(renamed.ok && renamed.work?.by === 'user' && (await byRun(wave.run)).work.name === '招手，打招呼：欢迎！', `A4 the person changes it, with any punctuation, also in a thread that asks before every step (got ${renamed.status} ${JSON.stringify(renamed.error || renamed.work)})`);
    const session = await app.loadSession(mine), asModel = body => app.RuyiHyperLink.inspect(body, { session, config, workingDir: cwd }, config, body.track !== undefined);
    const again = await asModel({ track: 'library', ref: item.ref, run: item.run, digest: item.digest, expectedRevision: 1, catalog: { name: '挥手' } });
    ok(again.ok === false && again.code === 'rlink.named' && (await byRun(wave.run)).work.name === '招手，打招呼：欢迎！', 'A5 a model cannot write over the name of the person');
    const labelled = await asModel({ track: 'library', ref: item.ref, run: item.run, digest: item.digest, expectedRevision: 1, catalog: { category: '打招呼', tags: [], favorite: true } });
    ok(labelled.ok && (await byRun(wave.run)).work.name === '招手，打招呼：欢迎！' && (await byRun(wave.run)).catalog.category === '打招呼', 'A6 other labels leave the name alone');
    const plainWalk = await round(mine, '还要一个', 'plain'), walked = await byRun(plainWalk.run);
    const called = await asModel({ track: 'library', ref: walked.ref, run: walked.run, digest: walked.digest, expectedRevision: walked.catalog.revision, catalog: { name: '散步', change: '慢慢走' } });
    ok(called.ok && called.work?.by === 'model' && (await byRun(plainWalk.run)).work.name === '散步' && (await byRun(plainWalk.run)).work.change === '慢慢走', `A6b a model can name a work later, when the person asks for it (got ${JSON.stringify(called).slice(0, 200)})`);
    await round(mine, '再问一次', 'wave', { work: { name: '跳舞' }, summary: false });
    ok((await byRun(wave.run)).work.name === '招手，打招呼：欢迎！', 'A7 asking about the same job again names nothing anew');
    for (const [name, why] of [['候选 1', 'a number'], ['kimodo_generate', 'the name of a tool'], ['Motion', 'the name of a component'], ['', 'nothing'], [{}, 'no text']]) {
      const bad = await round(mine, '再来一个走路', 'bad ' + why, { work: { name } });
      ok((await byRun(bad.run)).work?.name === '走路', `A8 ${why} is no name: the words of the person count (got ${JSON.stringify((await byRun(bad.run)).work)})`);
    }
    const three = await round(mine, '鞠躬给我三种看看', 'three', { takes: 3, work: { name: '鞠躬' } }), bows = (await library({ run: three.run })).items.sort((a, b) => a.candidate - b.candidate);
    ok(bows.map(b => b.work.n || 1).join() === '1,2,3', `A9 the second and third of the same name have a number (got ${bows.map(b => b.work.n)})`);
    const [bow,otherBow] = bows, edition = { action: 'join', ref: otherBow.ref };
    const filing = async () => (await library({ series: true })).series.find(v => v.ref === bow.ref).filing;
    const fileBow = (expectedRevision, edit, expectedFiling, ref = bow.ref) => ask(mine, { action: 'select', track: 'library', ref, run: bow.run, digest: bow.digest, expectedRevision, expectedFiling, work: { edition: edit } });
    const oldRevision = bow.catalog.revision;
    ok((await fileBow(oldRevision, edition, await filing())).ok && (await fileBow(oldRevision, { action: 'use' }, await filing())).status === 409, 'filing checks the catalog revision');
    const beforeTake = await filing();
    ok((await fileBow(oldRevision + 1, { action: 'take', file: 'Bow-v2.glb' }, beforeTake)).ok && (await fileBow(oldRevision + 2, { action: 'take', file: '../away' }, await filing())).status === 400, 'only a file name is recorded');
    ok((await fileBow(otherBow.catalog.revision, { action: 'use' }, beforeTake, otherBow.ref)).status === 409, 'another window cannot replace a choice through a different version');
    const index = await library({ series: true, limit: 1 }), member = index.series?.find(v => v.ref === bow.ref);
    ok(index.items.length === 1 && member?.here && member.edits.map(e => e.action).join() === 'join,take' && member.edits[0].ref === otherBow.ref && member.edits[1].file === 'Bow-v2.glb', 'the filing history spans library pages');
    ok((await library({ pieces: [bow.ref] })).items.map(v => v.ref).join() === bow.ref && !(await asModel({ action: 'library', series: true })).series, 'only requested receipts are loaded and the index stays on the page');
    const race = await Promise.all([fileBow(oldRevision + 2, { action: 'clear' }, member.filing),
      fileBow(otherBow.catalog.revision, { action: 'use' }, member.filing, otherBow.ref)]);
    ok(race.map(r => r.status).sort().join() === '200,409', 'two simultaneous choices on different files can only publish one decision');
    const offered = app.RuyiHyperLink.offer(entry, client.tools[1], client.tools, client.tools[1].inputSchema), asked = app.RuyiHyperLink.offer(entry, client.tools[0], client.tools, { type: 'object', properties: {} });
    ok(offered.parameters.properties.rlinkWork?.description.length < 160 && !asked.parameters.properties.rlinkWork, 'A10 only a tool that makes something takes a name, and what is said about it is short');

    /* ── B: numbers in the record, words in the thread ── */
    const row = receipts().find(r => r.run === wave.run);
    ok(row.thread === mine && row.round === 1 && !receipts().some(r => JSON.stringify(r).includes('小游戏')), `B1 the record knows thread and round and no word (got ${row.thread === mine} ${row.round})`);
    ok(!JSON.stringify(wave.told).includes(mine) && wave.told.rlink.round === undefined, 'B2 the answer to the model does not repeat the numbers');
    const find = async query => (await library({ query })).total;
    ok(await find('小游戏') === 1 && await find('三种看看') === 3 && await find('招手') === 1 && await find('手举过肩') === 1 && await find('鞠躬 2') === 1, `B3 the search finds words of the person, names, the difference and the number (got ${[await find('小游戏'), await find('三种看看'), await find('招手'), await find('手举过肩'), await find('鞠躬 2')]})`);
    ok((await library({ query: '候选', titles: { kimodo_generate: '动作生成', candidate: '候选' } })).total > 0 && (await library({ query: '动作生成', titles: { kimodo_generate: '动作生成' } })).total > 0 && await find('没有这个词') === 0, 'B4 what the page calls a kind is found, too, and nonsense is not');
    const model = await asModel({ action: 'library', query: '小游戏' }), all = await asModel({ action: 'library' });
    ok(model.total === 0 && !JSON.stringify(all).includes('小游戏') && all.items.some(i => i.work?.name === '鞠躬'), 'B5 a model gets the names and not what somebody said');
    const other = (await app.createSession({ title: '另一条', cwd })).id, theirs = await round(other, '来个后空翻，要高', 'flip');
    ok((await byRun(theirs.run)).work?.name === '后空翻' && await find('要高') === 1, 'B6 a work of another thread in this folder has its name and words here, too');

    const again2 = await round(other, '再来一个走路', 'their walk');
    ok((await byRun(again2.run)).work.name === '走路' && (await byRun(again2.run)).work.n === undefined, 'B7 the numbers of equal names count within one thread');
    const changedThread = await app.loadSession(other);
    changedThread.title = '另一个标题';
    await app.saveSession(changedThread);
    ok((await byRun(theirs.run)).work.elsewhere === changedThread.title, 'B8 the next look uses the current thread title');

    /* ── C: from before ── */
    const old = await round(mine, '我还想要一个很累的走路', 'old'), oldFile = path.join(ledger, old.run + '.json'), before = JSON.parse(fs.readFileSync(oldFile, 'utf8'));
    const far = await round(other, '从背后拔剑，砍一下', 'old elsewhere'), farFile = path.join(ledger, far.run + '.json'), beforeFar = JSON.parse(fs.readFileSync(farFile, 'utf8'));
    for (const [file, value] of [[oldFile, before], [farFile, beforeFar]]) { delete value.thread; delete value.round; fs.writeFileSync(file, JSON.stringify(value)); }
    ok((await byRun(old.run)).work?.name === '很累的走路' && (await byRun(old.run)).work.by === 'said', `C1 the summary of its turn leads to the words (got ${JSON.stringify((await byRun(old.run)).work)})`);
    ok((await byRun(far.run)).work?.name === '从背后拔剑', 'C2 also when another thread of the folder made it');
    ok(JSON.stringify(JSON.parse(fs.readFileSync(oldFile, 'utf8'))) === JSON.stringify(before), 'C3 nothing is written into the old record');

    /* ── D: in progress and failed ── */
    const card = await round(mine, '来个倒立', 'card', { end: { error: 'GPU preflight: 1800 MiB free, 2048 + 512 MiB required. Close other GPU apps or request device=cpu.' } });
    const ladder = await round(mine, '爬梯子', 'ladder', { end: { error: 'Motion did not meet the numerical thresholds within the requested budget.', quality: { mode: 'strict', passed: false, limits: {}, attempts: [1, 2, 3, 4].map(seed => ({ passed: false, seed, metrics: [] })) } } });
    const lost = await round(mine, '翻个跟头', 'lost', { end: { error: 'secret words of the request in C:\\Users\\me' } }), told = await round(mine, '吃饭', 'told', { end: { error: 'x', cause: { code: 'disk_full', value: 3, unit: 'MB', more: 'no' } } });
    const going = await round(mine, '最后做一个两个人握手', 'going', { end: null, work: { name: '握手' } });   // it holds the card, so it comes last
    const shelf = await library(), failed = run => shelf.failed?.find(f => f.run === run);
    const beside = { action: 'library', series: true, threadOnly: true, limit: 1 };
    const local = await library(beside), elsewhere = await ask(other, beside);
    ok(local.canStartMotion === true, 'The thread with motion enabled can start from a sample');
    const stoppable = async () => (await ask(mine, { action:'works', runs:[going.run] })).works?.[0]?.canStop;
    ok(!local.making?.[0]?.canStop && !await stoppable(), 'No stop request without a cancellation tool');
    client.tools.push({ name:'kimodo_cancel' });
    ok((await library(beside)).making?.[0]?.canStop && await stoppable(), 'Both views can request cancellation for this job');
    client.dead = true;
    ok(!await stoppable(), 'A disconnected component cannot stop a job');
    delete client.dead;
    client.tools.pop();
    ok(local.series?.some(v => v.ref === item.ref) && local.series.every(v => v.here) &&
      local.making?.some(v => v.run === going.run) && local.failed?.some(v => v.run === card.run) &&
      elsewhere.series?.some(v => v.ref.includes(theirs.run)) && !elsewhere.series.some(v => v.ref === item.ref) &&
      !elsewhere.making?.length && !elsewhere.failed?.length, 'One folder, separate finished, running and failed works beside each thread');
    ok(shelf.making?.length === 1 && shelf.making[0].run === going.run && shelf.making[0].work?.name === '握手' && shelf.making[0].kind === 'running' && shelf.unfinished?.running === 1, `D1 the work in progress stands there by its name (got ${JSON.stringify(shelf.making)})`);
    ok(shelf.failed?.length === 4 && failed(card.run)?.work.name === '倒立' && JSON.stringify(failed(card.run).cause) === '{"code":"gpu_memory","value":1800,"limit":2560,"unit":"MiB"}', `D2 a failure stands there with its cause and numbers (got ${JSON.stringify(failed(card.run))})`);
    ok(failed(ladder.run).cause?.code === 'quality_rejected' && failed(ladder.run).cause.value === 4, 'D3 how often it was tried is known');
    ok(!failed(lost.run).cause && !receipts().some(r => JSON.stringify(r).includes('secret words')), 'D4 a sentence that nobody knows is not kept, and nobody pretends to know');
    ok(JSON.stringify(failed(told.run).cause) === '{"code":"disk_full","value":3,"unit":"MB"}' && receipts().find(r => r.run === told.run).cause.code === 'disk_full', 'D5 a cause that the engine names itself is taken over, and stored with the record');
    jobs.set(lost.job, { ok: true, id: lost.job, state: 'failed', error: 'GPU busy. Retry later or request CPU.' });
    await app.RuyiHyperLink.call(client, { serverId, toolName: 'kimodo_status' }, { id: lost.job }, { session: await app.loadSession(mine), config, workingDir: cwd, canPoll: () => true });
    ok((await library()).failed.find(f => f.run === lost.run)?.cause?.code === 'gpu_busy' && receipts().find(r => r.run === lost.run).round > 0, 'D5b a record from before learns the cause when somebody asks again');
    const away = await ask(mine, { action: 'select', track: 'library', run: lost.run, putAway: true });
    ok(away.ok && !(await library()).failed.some(f => f.run === lost.run) && (await ask(mine, { action: 'inspect', run: lost.run })).ok, `D6 a failure that was seen goes from the page, the record stays (got ${away.status})`);
    ok(!(await ask(mine, { action: 'select', track: 'library', run: going.run, putAway: true })).ok && !(await ask(mine, { action: 'select', track: 'library', run: wave.run, putAway: true })).ok, 'D7 only a failure can be put away');
    jobs.set(going.job, done(going.job, 1)); await app.RuyiHyperLink.call(client, { serverId, toolName: 'kimodo_status' }, { id: going.job }, { session: await app.loadSession(mine), config, workingDir: cwd, canPoll: () => true });
    ok((await byRun(going.run)).work.name === '握手' && !(await library()).making, 'D7b when it is done it keeps the name it had while it was made');
    await round(mine, '再试一次', 'ladder again', { work: { name: '爬梯子' } });
    ok(!(await library()).failed.some(f => f.run === ladder.run), 'D8 once it worked out the failure of that name is gone');
    const records = await ask(mine, { action: 'list' });
    ok(records.items.some(i => i.run === card.run && i.work?.name === '倒立' && i.cause?.code === 'gpu_memory') && (await ask(mine, { action: 'inspect', run: going.run })).receipt.work?.name === '握手', 'D9 the records are called the same');

    /* ── E: pictures, and without the engine ── */
    const png = (w, h, size = 200) => { const b = Buffer.alloc(size); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
    const keep = (ref, data, face = 'light') => ask(mine, { action: 'cover', ref, face, image: Buffer.from(data).toString('base64') });
    ok((await keep(item.ref, png(192, 144))).ok && !(await keep(item.ref, Buffer.from('<svg onload=alert(1)>'.repeat(9)))).ok && !(await keep(item.ref, png(4000, 3000))).ok && !(await keep(item.ref, png(192, 144, 60000))).ok && !(await keep('rlink:' + '9'.repeat(32) + ':0', png(192, 144))).ok, 'E1 a small PNG of a visible work is kept, anything else is not');
    const covers = await ask(mine, { action: 'covers', refs: [item.ref, bows[0].ref], face: 'dark' });
    ok(Object.keys(covers.covers).length === 1 && covers.covers[item.ref].face === 'light' && covers.covers[item.ref].image.startsWith('data:image/png;base64,'), 'E2 it is read again, for the other theme as well');
    const cut = await round(mine, '再慢一点', 'cut', { work: { name: '挥手', change: '慢了', from: item.ref } });
    ok((await byRun(cut.run)).work.from?.ref === item.ref && (await byRun(cut.run)).work.from.name === '招手，打招呼：欢迎！', 'E2b a work says what it was made from, by its name of now');
    const turn = await ask(mine, { action: 'works', runs: [wave.run, card.run, going.run, '9'.repeat(32), 'x'], face: 'light' }), one = run => turn.works.find(w => w.run === run);
    ok(turn.works.length === 3 && one(wave.run).work.name === '招手，打招呼：欢迎！' && one(wave.run).cover?.image && one(wave.run).main.ref === item.ref && one(card.run).cause.code === 'gpu_memory' && one(card.run).state === 'failed' && !JSON.stringify(turn).includes('digest'), 'E2c the card of a turn gets names, states, reasons and pictures in one answer');
    const total = (await library()).total;
    fs.rmSync(registration); app.invalidateToolboxCache();
    const without = await library(), table = (await ask(mine, { action: 'modules' })).modules.find(m => m.id === 'motion');
    ok((await library(beside)).canStartMotion === false, 'No motion samples when only the records remain');
    ok(without.total === total && without.away === true && without.items.find(i => i.run === wave.run)?.work.name === '招手，打招呼：欢迎！' && table.available === false && table.away === true, `E3 the engine was removed: all works and names are there (got ${without.total}/${total} ${without.away})`);
    ok(Object.keys((await ask(mine, { action: 'covers', refs: [item.ref] })).covers).length === 1, 'E4 and their pictures');
    const card2 = without.items.find(i => i.run === wave.run);
    ok((await ask(mine, { action: 'select', track: 'library', ref: card2.ref, run: card2.run, digest: card2.digest, expectedRevision: card2.catalog.revision, work: { name: '招手' } })).ok && (await byRun(wave.run)).work.name === '招手', 'E5 a name can be changed without it, too');
    ok((await asModel({ action: 'library' })).total !== total || !(await asModel({ action: 'library' })).items?.some(i => i.profile === 'motion' || i.type === 'motion.clip'), 'E6 a model sees nothing of a component that is not there');
    ok((await ask(mine, { action: 'select', ref: card2.ref, run: card2.run, digest: card2.digest, expectedRevision: 0, track: 'walk', layers: [{ ref: card2.ref, atMs: 0 }] })).status === 403, 'E7 nothing else can be chosen');
    register(); app.invalidateToolboxCache();
    ok((await library()).away === undefined && (await library()).total === total, 'E8 it is back, and everything is as before');

    /* ── F: sounds and pictures ── */
    const make = async (file, bytes, asked) => { const at = path.join(cwd, file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, bytes); const live = await app.loadSession(mine); return app.RuyiHyperLink.generated(at, { session: live, workingDir: cwd }, config, asked); };
    const voice = await make('配音/快跟我来.mp3', Buffer.concat([audio, Buffer.from('1')]), { kind: 'speech', prompt: '快跟我来！别走丢了' }), village = await make('背景/村口.png', image), third = await make('背景/image_1.png', Buffer.concat([image, Buffer.from('2')]), { kind: 'image', prompt: 'x', work: { name: '草图', change: '更亮' } });
    const media = (await ask(mine, { action: 'library', profile: 'generated' })).items, of = run => media.find(m => m.run === run);
    ok(of(voice.run).work.name === '快跟我来' && of(voice.run).name === '快跟我来.mp3' && of(village.run).work.name === '村口' && of(village.run).work.by === 'file', `F1 a file goes by its label or its own name (got ${JSON.stringify(media.map(m => m.work?.name))})`);
    ok(of(third.run).work.name === '草图' && of(third.run).work.change === '更亮' && receipts().find(r => r.run === village.run).artifacts[0].name === '村口.png' && !JSON.stringify(receipts()).includes('背景/'), 'F2 the call can name it, and the record holds the name of the file without its folder');
    ok((await ask(mine, { action: 'library', profile: 'generated', query: '村口' })).total === 1 && (await ask(mine, { action: 'library', profile: 'generated', query: '图片', titles: { image: '图片', audio: '声音' } })).total === 2, 'F3 the search finds the file and what the page calls its kind');
    const twin = await make('背景/河边.png', image, { kind: 'image' }), original = of(village.run);
    const rename = { action: 'select', track: 'library', run: original.run, ref: original.ref, digest: original.digest, expectedRevision: 0, work: { name: '大门' } };
    ok((await ask(mine, { ...rename, layers: [] })).error?.code === 'rlink.range', 'F4 a rename cannot also change the timeline');
    const competing = await Promise.all([ask(mine, rename), ask(mine, rename)]);
    ok(competing.map(r => r.status).sort().join() === '200,409', 'F5 only one simultaneous rename can save the same revision');
    const named = (await ask(mine, { action: 'works', runs: [village.run, twin.run] })).works;
    ok(named.find(w => w.run === village.run)?.work.name === '大门' && named.find(w => w.run === twin.run)?.work.name === '河边', 'F6 files with the same bytes keep distinct names');

    /* ── G: titles on the page and in tool results ── */
    const texts = JSON.parse(fs.readFileSync(path.join(__dirname, '../ruyi-workbench/app/public/locales/zh-CN.json'), 'utf8')), say = (key, values) => texts[key].replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
    const start = async title => (await app.createSession({ title, cwd })).id, itemsOf = async (id, more) => (await ask(id, { action: 'library', limit: 40, ...more })).items, itemOf = async (id, run) => (await itemsOf(id, { run }))[0];
    const titled = item => item.work?.name ? item.work.name + (item.work.n > 1 ? ' ' + item.work.n : '') : '', told2 = async (id, body) => app.RuyiHyperLink.concise(body, await app.RuyiHyperLink.inspect(body, { session: await app.loadSession(id), config, workingDir: cwd }, config));
    const buttons = await start('用按钮做的'), door = await round(buttons, say('hl.ask.draft', { what: '拉开车门，坐进驾驶座' }) + '\n' + say('hl.ask.draftLength', { n: 5 }), 'g door'), sword = await round(buttons, say('hl.ask.draft', { what: '从背后拔剑，劈砍两下' }), 'g sword');
    const doorItem = await itemOf(buttons, door.run), edited = await round(buttons, say('hl.look.editDraft', { ref: doorItem.ref, startFrame: 3, endFrame: 9 }) + '手再高一点', 'g edit'), mended = await round(buttons, say('hl.findings.fixDraft', { ref: doorItem.ref, place: '（左脚）', what: '脚踩着地，却在滑' }), 'g fix');
    const made = Object.fromEntries((await itemsOf(buttons)).map(item => [item.run, item]));
    ok([door, sword, edited, mended].map(r => titled(made[r.run])).join() === '拉开车门,从背后拔剑,拉开车门 2,拉开车门 3', `G1 what is asked for with a button of the page goes by the words of the person, and a change like its work (got ${[door, sword, edited, mended].map(r => titled(made[r.run]))})`);
    ok(made[door.run].work.said === '拉开车门，坐进驾驶座' && made[edited.run].work.change === '手再高一点' && made[edited.run].work.from?.ref === doorItem.ref && made[mended.run].work.said === '脚踩着地，却在滑' && !made[mended.run].work.change && made[mended.run].work.by !== 'said', `G2 and says what was to change (got ${JSON.stringify([made[door.run].work, made[edited.run].work])})`);
    const flop = await round(buttons, '来个倒立', 'g flop', { end: { error: 'GPU busy. Retry later or request CPU.' } }), stands = async run => (await ask(buttons, { action: 'library' })).failed?.some(f => f.run === run);
    const stood = await stands(flop.run); await round(buttons, say('hl.making.againDraft', { name: '倒立', job: flop.job, said: say('hl.making.againSaid', { said: '来个倒立' }) }), 'g flop again', { work: { name: '手倒立' } });
    ok(stood && !await stands(flop.run), 'G3 a failure that was tried again is gone, whatever the new work is called');
    const several = await start('一轮三件'), live = await app.loadSession(several); live.turnSeq = 1; live.messages.push({ role: 'user', content: '帮我做一个挥手、一个鞠躬和一个跑步', turnSeq: 1 }); await app.saveSession(live);
    const three2 = []; for (const label of ['g a', 'g b', 'g c', 'g d']) { jobs.set(jobOf(keyOf(label)), done(jobOf(keyOf(label)), 1)); three2.push(async () => (await app.RuyiHyperLink.call(client, { serverId, toolName: 'kimodo_generate' }, { idempotencyKey: keyOf(label), samples: 1, rlinkWait: 0 }, { session: await app.loadSession(several), config, workingDir: cwd, canPoll: () => true })).rlink.run); }
    const runs = []; for (const go of three2.slice(0, 3)) { runs.push(await go()); await new Promise(r => setTimeout(r, 5)); }
    const names3 = async () => { const all = await itemsOf(several, { query: '' }); return runs.map(run => titled(all.find(i => i.run === run))).join(); }, listed = await names3(); runs.push(await three2[3]());
    ok(listed === '挥手,鞠躬,跑步' && await names3() === ',,,' && (await itemOf(several, runs[1])).work.said.includes('一个鞠躬'), `G4 three works out of one sentence have three names, and none where the numbers do not agree (got ${listed} / ${await names3()})`);
    // The names of this thread come from everywhere: words, the call, the person.
    const both = await start('边做边改'), waves = [await round(both, '来个挥手', 'g w1'), await round(both, '再来一个挥手', 'g w2'), await round(both, '还要一个', 'g w3', { work: { name: '挥手' } })], shownAs = Object.fromEntries((await itemsOf(both)).map(i => [i.ref, titled(i)]));
    const heardAs = (await told2(both, { action: 'library', limit: 40 })).items, second = await told2(both, { action: 'library', query: '挥手 2' });
    ok(waves.every(({ run }) => { const row = heardAs.find(i => i.run === run); return row?.name && row.name === shownAs[row.ref]; }) && second.items.length === 1 && second.items[0].run === waves[1].run && second.items[0].name === '挥手 2', `G5 the page and the model call every work of the thread the same, and "挥手 2" is one work (got ${JSON.stringify(waves.map(({ run }) => [heardAs.find(i => i.run === run)?.name, shownAs[heardAs.find(i => i.run === run)?.ref]]))} ${second.items.map(i => i.name)})`);
    ok((await told2(both, { action: 'library', run: waves[1].run })).items[0].work.name === '挥手 2' && !/来个挥手|再来一个/.test(JSON.stringify(heardAs)), 'G6 also in the long rows of one job, and never the sentence itself');
    const stranger = (await told2(other, { action: 'library', limit: 40 })).items, theirWave = stranger.find(i => i.run === waves[2].run);
    ok(stranger.filter(i => [waves[0].run, waves[1].run].includes(i.run)).every(i => i.name === undefined) && theirWave?.name === '挥手 3' && theirWave.elsewhere === true && (await told2(other, { action: 'library', query: '挥手 2' })).items.every(i => i.run !== waves[1].run), `G7 a model in another thread gets no name out of words, and the number is right all the same (got ${JSON.stringify(theirWave?.name)})`);
    ok((await itemOf(other, waves[2].run)).work.elsewhere === '边做边改' && (await itemOf(both, waves[2].run)).work.elsewhere === undefined, 'G8 the page says which conversation made a work of another one');
    const far2 = await round(both, '背景说明，这个游戏讲的是一个小镇上的邮差。'.repeat(9) + '现在请做一个后空翻落地', 'g long');
    ok((await itemsOf(both, { query: '现在请做一个后空翻' })).some(i => i.run === far2.run) && (await itemOf(both, far2.run)).work.name === '后空翻落地' && !JSON.stringify(await itemsOf(both, { run: far2.run })).includes('现在请做'), 'G9 the search knows a long message to its end, and the answer does not carry it');

    const mark = async (run, body) => { const item = await itemOf(both, run); return ask(both, { action: 'select', track: 'library', ref: item.ref, run, digest: item.digest, expectedRevision: item.catalog.revision, ...body }); };
    const tagged = await round(both, '打一拳', 'g punch'); await mark(tagged.run, { catalog: { category: '战斗', tags: ['老板选的', '重'], favorite: false } }).catch(() => {});
    const marked = await app.RuyiHyperLink.inspect({ track: 'library', ref: (await itemOf(both, tagged.run)).ref, run: tagged.run, digest: (await itemOf(both, tagged.run)).digest, expectedRevision: (await itemOf(both, tagged.run)).catalog.revision, catalog: { category: '战斗', tags: ['老板选的', '重'], favorite: false } }, { session: await app.loadSession(both), config, workingDir: cwd }, config, true);
    ok((await itemOf(both, tagged.run)).work.name === '老板选的', `G10 a label that the person wrote in an older version is the name (got ${JSON.stringify((await itemOf(both, tagged.run)).work)} ${marked.ok})`);
    await mark(waves[0].run, { work: { name: '老板要的那个挥手' } });
    // A favorite flag was saved without a work field.
    const mineFile = fs.readdirSync(ledger).filter(n => /^catalog-[a-f0-9]{64}-1\.json$/.test(n)).find(n => fs.readFileSync(path.join(ledger, n), 'utf8').includes('老板要的那个挥手')), first1 = JSON.parse(fs.readFileSync(path.join(ledger, mineFile), 'utf8')); delete first1.work;
    fs.writeFileSync(path.join(ledger, mineFile.replace(/-1\.json$/, '-2.json')), JSON.stringify({ ...first1, revision: 2, catalog: { ...first1.catalog, favorite: true } }));
    const back = await itemOf(both, waves[0].run); await mark(waves[0].run, { work: { change: '更高' } }); const after = await itemOf(both, waves[0].run);
    ok(back.work.name === '老板要的那个挥手' && back.work.by === 'user' && back.catalog.favorite && after.work.name === '老板要的那个挥手' && after.work.change === '更高' && after.catalog.revision === 3, `G11 a name survives a label-only revision (got ${JSON.stringify([back.work, after.work])})`);
    const sunk = await round(both, '翻墙', 'g sunk', { end: { error: 'nobody knows this sentence' } }), sunkFile = path.join(ledger, sunk.run + '.json'), sunkRow = JSON.parse(fs.readFileSync(sunkFile, 'utf8')), visible = (await ask(both, { action: 'library' })).failed?.some(f => f.run === sunk.run);
    delete sunkRow.thread; delete sunkRow.round; fs.writeFileSync(sunkFile, JSON.stringify(sunkRow));
    ok(visible && !(await ask(both, { action: 'library' })).failed?.some(f => f.run === sunk.run) && (await ask(both, { action: 'list' })).items.some(i => i.run === sunk.run), 'G12 failures with no thread or cause stay in the records only');
    await mark(waves[0].run, { work: { name: '招呼' } });
    const oldTitle = await itemsOf(both, { query: '老板要的那个挥手' });
    ok(oldTitle.length === 1 && oldTitle[0].run === waves[0].run && oldTitle[0].work.name === '招呼' && !JSON.stringify(oldTitle).includes('老板要的那个挥手'), 'G13 an old title finds the current work without returning its history');
    const across = [];
    for (let i = 0; i < 25; i++) across.push((await round(await start('旋转 ' + i), '来一个旋转。分组查找' + i, 'spin-' + i)).run);
    const found = await itemsOf(mine, { query: '分组查找' });
    ok(found.length === across.length && across.every(run => found.some(row => row.run === run)), 'G14 search includes the words from all 25 threads');
    const long = await round(both, '来一个侧翻。' + '背景说明。'.repeat(410) + '雪松林地', 'long turn'), continued = await app.loadSession(both);
    continued.messages.splice(-1, 0, { role: 'user', turnSeq: continued.turnSeq, content: '落地时扬起金色尘土' });
    await app.saveSession(continued);
    const tail = await itemsOf(mine, { query: '雪松林地 金色尘土' });
    ok(tail.length === 1 && tail[0].run === long.run && tail[0].work.name === '侧翻' && !/雪松林地|金色尘土/.test(JSON.stringify(tail)), 'G15 search reaches the end of a long request and a later instruction without exposing them');
  } catch (e) { suite.fail(e.stack || e.message); }
  finally {
    server.closeAllConnections(); server.close();
    app.mcpClients.clear(); app.mcpClientFingerprints.clear();
    await app.flushWorkbenchLogs();
    if (path.dirname(root) === temp && path.basename(root).startsWith('ruyi-rlink-names-')) fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
    suite.done();
  }
})();
