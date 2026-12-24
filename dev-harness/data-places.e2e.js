'use strict';
// What chats, records and works name by its place must still be found after the data has moved: first by a restore on
// "another computer" (the former folders are gone), then by moving back to the usual place and removing the old copy.
// Once with an ordinary profile, once with one that is reached through a link: what is stored has the name as it was typed.
// Three starts of the real program (its own functions, stand-ins for the voice component and the model).
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), crypto = require('node:crypto');
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), start = process.argv[2];
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

if (!start) (async () => {
  const { createRunner } = require('./lib/harness'), t = createRunner('DATA PLACES'), { releaseEnvironment } = require('./lib/release-checks');
  await Promise.all(['', 'link: '].map(async kind => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 位置 e2e-'))), user = path.join(root, 'user'), usual = path.join(user, '.ruyi-workbench'), project = path.join(root, 'projekt');
  if (kind) { fs.mkdirSync(path.join(root, 'platte', 'user'), { recursive: true }); fs.symlinkSync(path.join(root, 'platte', 'user'), user, 'junction'); }
  for (const dir of [usual, project]) fs.mkdirSync(dir, { recursive: true });
  const git = (...args) => cp.execFileSync('git', ['-C', project, ...args], { stdio: 'pipe', windowsHide: true }); git('init', '-q'); fs.writeFileSync(path.join(project, 'a.txt'), 'eins\n'); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x');
  const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider'), model = await startFakeProvider({ handler: request => { fs.appendFileSync(path.join(root, 'asked.txt'), JSON.stringify(request.body ?? request) + '\n'); return textFrames('fertig'); } });
  fs.writeFileSync(path.join(usual, 'config.json'), JSON.stringify({ privacyModeV1: 'off', activeProvider: 'p', providers: [{ id: 'p', label: 'p', type: 'openai-compat', baseUrl: model.url, apiKey: 'k', model: 'm', vision: true, models: [{ id: 'm', vision: true }] }], defaultWorkspace: project, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false }));
  const env = { ...releaseEnvironment(user, usual), RUYI_BUNDLED_COMPONENTS: path.resolve(__dirname, '../ruyi-workbench/components'), RUYI_HYPERLINK: '1' }; delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME;
  // No real agent program of this computer may answer instead of the stand-in.
  const PATH = Object.keys(env).find(name => name.toUpperCase() === 'PATH'); env[PATH] = env[PATH].split(path.delimiter).filter(dir => !['claude', 'claude.cmd', 'claude.exe', 'kimi', 'kimi.cmd', 'kimi.exe'].some(name => fs.existsSync(path.join(dir, name)))).join(path.delimiter);
  for (const name of ['1', '2', '3']) {
    const child = cp.spawn(process.execPath, [__filename, name, root], { env, windowsHide: true, timeout: 180000 }), run = { stdout: '', stderr: '' }; let rows = 0;
    for (const end of ['stdout', 'stderr']) child[end].setEncoding('utf8').on('data', part => { run[end] += part; }); run.status = await new Promise(resolve => child.once('close', resolve));
    for (const line of run.stdout.split('\n')) { const row = /^(PASS|FAIL) (.*)/.exec(line); if (row) { rows++; t.ok(row[1] === 'PASS', kind + name + ' ' + row[2]); } }
    if (run.status || !rows) { t.fail(kind + 'start ' + name + ' ended with ' + run.status + ': ' + (run.stdout + run.stderr).slice(-2500)); break; }
    // Another computer: nothing of the first one is there.
    if (name === '1') for (const end of ['', '-components']) fs.rmSync(usual + end, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  await model.close(); if (kind) fs.rmdirSync(user); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  })); t.done({ exit: true });
})(); else program();

function program() {
const root = process.argv[3], user = path.join(root, 'user'), project = path.join(root, 'projekt'), target = path.join(root, 'andere daten'), note = path.join(root, 'note.json');
const ok = (value, text) => console.log((value ? 'PASS ' : 'FAIL ') + text), job = { signal: new AbortController().signal, phase() {}, total() {}, progress() {}, set() {} };
const app = require('./lib/server-internals').loadServerInternals(['RuyiHyperLink', 'resolveExternalMcpServers', 'mcpClients', 'mcpClientFingerprints', 'mcpEntryFingerprint', 'readConfig', 'flushWorkbenchLogs', 'DataBackupHost', 'DataBackupHooks', 'dataRoot', 'componentWorkRoot',
  'guardFileToolPath', 'paths', 'TOOL_HANDLERS', 'previewTarget', 'createSession', 'loadSession', 'saveSession', 'runSessionTurn', 'SubWorkspaceHooks', 'subwsOpen', 'saveAgentRun', 'readAgentRunSnapshot', 'ensureDirs']);

(async () => {
  const home = app.DataBackupHost.home; await home.finishAtStart(); await home.tidyAtStart(); await app.ensureDirs();
  const config = await app.readConfig(), at = start === '1' ? {} : JSON.parse(fs.readFileSync(note, 'utf8'));
  // One work of the voice component, made or asked for again.
  async function voice(key, ctx) {
    const id = sha('ruyi.hyperlink.v1/voice/' + key).slice(0, 32), file = path.join(app.componentWorkRoot(), 'voice', 'studio', 'jobs', id, 'out', 'speech.wav');
    if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.concat([Buffer.from('RIFF' + key), Buffer.alloc(4000, 1)])); fs.writeFileSync(path.join(path.dirname(file), '..', 'request.json'), '{}'); }
    const bytes = fs.readFileSync(file), done = { ok: true, id, state: 'done', rlink: { schema: 'ruyi.hyperlink.v1', profile: 'voice', operation: 'voice_generate', artifacts: [{ path: 'jobs/' + id + '/out/speech.wav', sha256: sha(bytes), bytes: bytes.length, role: 'master', type: 'audio.speech', durationMs: 1000 }], checks: [{ name: 'artifact_integrity', status: 'passed' }] } };
    const entry = app.resolveExternalMcpServers(config).find(row => row.id === 'toolbox-voice'); if (!entry) throw Error('the voice component is not offered');
    const client = { id: 'toolbox-voice', tools: ['voice_generate', 'voice_status', 'voice_cancel', 'voice_voices'].map(name => ({ name, inputSchema: { type: 'object', properties: { idempotencyKey: { type: 'string' } } } })), callTool: async () => structuredClone(done) };
    app.mcpClients.set('toolbox-voice', client); app.mcpClientFingerprints.set('toolbox-voice', app.mcpEntryFingerprint(entry));
    const answer = await app.RuyiHyperLink.call(client, { serverId: 'toolbox-voice', toolName: 'voice_generate' }, { idempotencyKey: key, lines: [{ text: 'hi' }] }, ctx); return { id, file, run: answer.rlink?.run || answer.run };
  }
  const works = async (ctx, rows, text) => {
    const list = await app.RuyiHyperLink.inspect({ action: 'list' }, ctx, config), shelf = await app.RuyiHyperLink.inspect({ action: 'library', profile: 'voice' }, ctx, config), one = await Promise.all(rows.map(row => app.RuyiHyperLink.inspect({ action: 'inspect', run: row.run }, ctx, config)));
    ok(list.items?.length === rows.length && shelf.items?.length === rows.length && one.every(row => row.ok), text + ': ' + list.items?.length + ' ' + shelf.items?.length + ' ' + one.map(row => row.ok || row.error?.code || row.code));
    for (const row of rows) { const now = await app.DataBackupHooks.current(row.file) || row.file, guard = await app.guardFileToolPath(now, ctx, { write: false, tool: 'file_read' }); ok(fs.existsSync(now) && guard.ok, text + ', and the thread may read its own sound by the place it knows'); }
    return list;
  };
  const helper = async (sessionId, nodeId, file) => { const iso = await app.subwsOpen({ cwd: project, auto: false, sessionId, runId: 'run_' + nodeId, nodeId, encrypted: false }); fs.writeFileSync(path.join(iso.path, file), 'viele Stunden\n'); Object.assign(iso, { status: 'ready', changed: 1 });
    await app.saveAgentRun({ id: 'run_' + nodeId, sessionId, status: 'succeeded', cwd: project, nodes: [{ id: nodeId, status: 'succeeded', isolation: iso }] }); };
  const merge = async (nodeId, file) => {
    const waiting = app.SubWorkspaceHooks.waiting((await app.readAgentRunSnapshot(at.session, 'run_' + nodeId)).nodes[0].isolation), session = await app.loadSession(at.session);
    const result = await app.SubWorkspaceHooks.action({ sessionId: at.session, runId: 'run_' + nodeId, nodeId, action: 'merge', session, config, byUser: true });
    ok(waiting && result.ok && result.status === 'merged' && fs.existsSync(path.join(project, file)), 'the waiting work of a helper can be merged: ' + waiting + ' ' + JSON.stringify(result).slice(0, 200));
    const left = cp.execFileSync('git', ['-C', project, 'worktree', 'list', '--porcelain'], { encoding: 'utf8', windowsHide: true }); return left.split('\n').filter(line => line.startsWith('worktree ')).length;
  };

  if (start === '1') {
    const session = await app.createSession({ title: 'alt', cwd: project }), ctx = { session, config, workingDir: project, canPoll: () => true }; at.session = session.id;
    at.picture = path.join(app.paths.uploads, 'file_pic1', 'bild.png'); at.text = path.join(app.paths.uploads, 'file_doc1', 'notiz.txt');
    for (const [file, body] of [[at.picture, PICTURE], [at.text, 'Seite eins\n']]) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }
    session.messages.push({ role: 'user', content: 'schau', turnSeq: 1, attachments: [{ id: 'file_pic1', name: 'bild.png', path: at.picture, kind: 'image', size: PICTURE.length }, { id: 'file_doc1', name: 'notiz.txt', path: at.text, size: 11 }], createdAt: new Date().toISOString() }, { role: 'assistant', content: 'gut', turnSeq: 1, createdAt: new Date().toISOString() });
    // Chats from before 3.0 name the folder by its name of that time.
    at.text = path.join(user, '.win-claude-workbench', 'uploads', 'file_doc1', 'notiz.txt'); session.messages[0].attachments[1].path = at.text;
    await app.saveSession(session); at.works = [await voice('abcdefgh12345678', ctx)]; await works(ctx, at.works, 'a sound is made');
    await helper(session.id, 'n1', 'eins.txt'); await helper(session.id, 'n2', 'zwei.txt');
    const made = await app.DataBackupHost.backup.run({ directory: path.join(root, 'sicherung'), include: ['agent-worktrees'] }, job), back = await app.DataBackupHost.restore.run({ file: made.file, target }, job);
    ok(made.complete && back.complete, 'backed up and restored'); await home.switchTo({ target }, job);
  } else {
    const session = await app.loadSession(at.session), ctx = { session, config, workingDir: project, canPoll: () => true };
    ok(app.dataRoot() === (start === '2' ? target : path.join(user, '.ruyi-workbench')) && !fs.existsSync(at.picture) === (start === '2'), 'the data is in another place now');
    const list = await works(ctx, at.works, 'the works are shown'); void list;
    // The same request again: the record of the job goes on, no second one appears.
    const again = await voice('abcdefgh12345678', ctx); ok(again.run === at.works[0].run && (await app.RuyiHyperLink.inspect({ action: 'list' }, ctx, config)).items?.length === at.works.length, 'an old job keeps its record when it is asked for again: ' + again.run + ' ' + at.works[0].run);
    const read = await app.TOOL_HANDLERS.file_read.handler({ path: at.text }, { session, sessionId: session.id, config, workingDir: project }); ok(read.ok && read.content === 'Seite eins\n', 'the model can read an old attachment by the path in the chat: ' + (read.code || 'ok'));
    const write = start === '3' ? { ok: false } : await app.TOOL_HANDLERS.file_write.handler({ path: at.text, content: 'x' }, { session, sessionId: session.id, config, workingDir: project }).catch(error => ({ ok: false, code: error.code })); if (start === '2') ok(!write.ok && !fs.existsSync(at.text) && fs.readFileSync(path.join(app.paths.uploads, 'file_doc1', 'notiz.txt'), 'utf8') === 'Seite eins\n', 'writing there stays refused');
    if (start === '2') {
      const events = []; await app.runSessionTurn({ sessionId: at.session, message: 'noch einmal', attachments: session.messages[0].attachments, cwd: project, source: 'http', onEvent: event => events.push(event.type + ':' + String(event.message || event.error || '').slice(0, 200)) });
      const sent = fs.existsSync(path.join(root, 'asked.txt')) && fs.readFileSync(path.join(root, 'asked.txt'), 'utf8').split('\n').find(text => text.includes('noch einmal')) || ''; ok(sent.includes(PICTURE.toString('base64')) && !sent.includes('图片读取失败'), 'sent again, the picture reaches the model: ' + (sent ? sent.length : events.join(' ')));
      const kept = (await app.loadSession(at.session)).messages.filter(row => row.role === 'user').at(-1); ok(kept.attachments.every(row => fs.existsSync(row.path)), 'and the new message names the present place');
      ok(await merge('n1', 'eins.txt') === 2, 'the project no longer lists the folder of that helper'); at.works.push(await voice('zweite1234567890', { ...ctx, session: await app.loadSession(at.session) }));
      await app.flushWorkbenchLogs(); const moved = await home.bringHome({}, job); ok(moved.report.complete, 'moved back to the usual place');
    } else {
      const old = (await home.oldCopies({ measure: true })).filter(row => row.removable).map(row => row.path); await home.removeOld({ paths: old }, job); ok(old.some(dir => dir === target) && !fs.existsSync(target), 'the old copy is removed: ' + old.length);
      await works(ctx, at.works, 'the works of both places are shown'); ok(await merge('n2', 'zwei.txt') === 1, 'the project lists no folder of a helper any more');
    }
  }
  fs.writeFileSync(note, JSON.stringify(at)); await app.flushWorkbenchLogs(); process.exit(0);
})().catch(error => { console.log('FAIL fatal: ' + (error?.stack || error)); process.exit(1); });
}
