'use strict';
// Reading on in the background (13bs) on a real server: a thread searches a folder with documents, the program is started again, the
// thread is opened, and its documents are read before anybody asks. What is read and when not: unit/document-reading.test.js.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness'), { home, serve, sleep } = require('./lib/data-backup-server'), { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const t = createRunner('DOCUMENT READING'), { ok } = t;

(async () => {
  const python = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'python3'].filter(Boolean).find(exe => cp.spawnSync(exe, ['-I', '-B', '-c', 'import zipfile'], { windowsHide: true, timeout: 20000 }).status === 0);
  if (!python) { console.log('SKIP no Python'); t.done({ exit: true }); return; }
  const place = home('ruyi 接着读 e2e-'), work = path.join(place.dir, 'w'), W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'; let rt = null;
  const fake = await startFakeProvider({ handler: req => (req.messages.at(-1).role === 'tool' ? textFrames('done') : toolCallFrames('file_search', { pattern: '违约金' }, 'call_' + req.index)) });
  try {
    fs.mkdirSync(work); fs.mkdirSync(place.usual, { recursive: true });
    const { zipWrite } = require('./lib/server-internals').loadServerInternals(['zipWrite']);
    for (let i = 0; i < 9; i += 1) fs.writeFileSync(path.join(work, `scan ${i}.docx`), zipWrite([{ name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>违约金 ${i}</w:t></w:r></w:p></w:body></w:document>`) }]));
    // The computer of a test run is busy, and then nothing is read ahead: this server sees an idle one.
    const idle = path.join(place.dir, 'idle.js'); fs.writeFileSync(idle, "require('node:os').cpus = () => [{ times: { user: 0, nice: 0, sys: 0, idle: Date.now(), irq: 0 } }];");
    fs.writeFileSync(path.join(place.usual, 'config.json'), JSON.stringify({ permissionMode: 'default', defaultWorkspace: work, toolLoadingMode: 'full', desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false,
      activeProvider: 'fake', providers: [{ id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 200000 }] }));
    const env = { NODE_OPTIONS: '--require ' + JSON.stringify(idle.replace(/\\/g, '/')) }, start = () => serve(place, { env });
    const logged = () => fs.readdirSync(path.join(place.usual, 'logs')).filter(name => name.endsWith('.ndjson')).flatMap(name => fs.readFileSync(path.join(place.usual, 'logs', name), 'utf8').split('\n')).filter(line => line.includes('documents_read_ahead')).map(line => JSON.parse(line));
    rt = await start(); const sessionId = (await rt.call('POST', '/api/sessions', { title: 't', cwd: work })).value.session.id, open = async () => (await rt.call('GET', '/api/sessions/' + sessionId)).value.session;
    const sent = await rt.call('POST', '/api/chat/stream', { sessionId, message: 'search', cwd: work, token: rt.token }); const calls = () => open().then(s => s.messages.flatMap(m => m.toolCalls || []));
    ok(sent.status === 200 && (await calls()).some(call => call.name === 'file_search' && call.result?.documentsSearched === 9), 'A1 the thread searches a folder with documents: ' + sent.status);
    await sleep(2500); ok(logged().length === 0, 'A2 everything was read in time, so nothing is left for the background');
    await rt.stop(); rt = await start(); await sleep(2500); ok(logged().length === 0, 'B1 a start alone reads nothing');
    await open(); for (const end = Date.now() + 60000; Date.now() < end && !logged().length;) await sleep(200);
    const [row] = logged(); ok(row?.end === 'done' && row.files === 9 && row.left === 0, 'B2 the thread is opened and its documents are read: ' + JSON.stringify(row)); ok(row && !JSON.stringify(row).includes('scan'), 'B3 the log names no file');
    await open(); await sleep(2500); ok(logged().length === 1, 'B4 only once');
  } catch (error) { t.fail('fatal: ' + (error?.stack || error) + (rt ? rt.output().slice(-800) : '')); }
  if (rt && rt.child.exitCode === null) await rt.stop().catch(() => {}); await fake.close();
  fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
