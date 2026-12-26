'use strict';
// The check package of the real computers, from its packed ZIP, in a folder with Chinese letters and spaces: the test plays
// the person (keys, and in Ruyi what the person would do) against a real server with an invented home, and reads the record.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), crypto = require('node:crypto');
const { createRunner } = require('./lib/harness'), { serve, sleep } = require('./lib/data-backup-server'), { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { pack } = require('./real-machine/pack.cjs'), zips = require('./real-machine/zip-read.cjs'), report = require('./real-machine/report.cjs');
const STEPS = require('./real-machine/steps.json');
const t = createRunner('REAL MACHINE CHECK'), { ok } = t;

function runCheck(folder, env) {
  const child = cp.spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${path.join(folder, '开始验收.cmd')}""`], { cwd: folder, env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '', from = 0;
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d.toString('utf8'); });
  const closed = new Promise(resolve => child.once('close', resolve));
  return {
    child, closed, output: () => out,
    key: k => child.stdin.write(k),
    // Waits for text after what was already waited for.
    async see(shape, seconds = 120) {
      for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
        const found = shape.exec(out.slice(from));
        if (found) { from += found.index + found[0].length; return found; }
        await sleep(100);
      }
      throw Error('not seen: ' + shape + '\n' + out.slice(-1500));
    },
  };
}

(async () => {
  if (process.platform !== 'win32') { console.log('SKIP the check package is for Windows'); t.done({ exit: true }); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 验 收 e2e-'));
  const place = { dir, user: path.join(dir, 'user') }; place.usual = path.join(place.user, '.ruyi-workbench');
  let rt = null, check = null;
  try {
    for (const d of [path.join(place.user, 'Documents'), place.usual]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(place.usual, 'config.json'), JSON.stringify({ permissionMode: 'auto', toolLoadingMode: 'auto', desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false }));
    const made = pack({ out: path.join(dir, 'out'), version: '9.9.9', soundSeconds: 5 });
    ok(made.entries.includes('RuyiCheck/node/node.exe') && made.entries.includes('RuyiCheck/开始验收.cmd') && made.entries.includes('RuyiCheck/samples/验收样例-录音.wav'), 'A1 the ZIP holds Node, the start file and the samples');
    zips.extract(made.file, dir);
    const folder = path.join(dir, 'RuyiCheck');
    // A package of Ruyi beside it: its ZIP names one file more than the extracted folder has.
    const { zipWrite } = require('./lib/server-internals').loadServerInternals(['zipWrite']);
    const parts = { 'app/server.js': fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'server.js')), 'Start-Workbench.cmd': Buffer.from('@echo off\r\n'), 'left-out.txt': Buffer.from('not extracted') };
    const ruyiZip = path.join(dir, 'Ruyi-v9.9.9-slim.zip');
    fs.writeFileSync(ruyiZip, zipWrite(Object.entries(parts).map(([name, data]) => ({ name: 'Ruyi/' + name, data }))));
    for (const [name, data] of Object.entries(parts)) if (name !== 'left-out.txt') { const file = path.join(dir, 'Ruyi', name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); }

    const env = { ...releaseEnvironment(place.user, place.usual), RUYI_CHECK_POLL_MS: '500', RUYI_CHECK_SAMPLE_MS: '2000' };
    delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME;
    const startRuyi = () => serve(place, { env: { RUYI_DISABLE_SEMANTIC: '1' } });
    const record = () => { const d = path.join(folder, 'record'), name = fs.readdirSync(d).find(n => n.endsWith('.json')); return { file: path.join(d, name), value: JSON.parse(fs.readFileSync(path.join(d, name), 'utf8')) }; };
    const begin = async resume => {
      check = runCheck(folder, env);
      await check.see(/1 中文 {3}2 English >/); check.key('1');
      await check.see(/这是哪台电脑/); check.key('1');
      if (resume) { await check.see(/上次没有做完/); check.key('1'); }
    };
    let sessionId = '', modelUrl = '';
    const send = async message => {
      const config = (await rt.call('GET', '/api/status')).value.config;
      if (!sessionId) sessionId = (await rt.call('POST', '/api/sessions', { title: 't', cwd: config.defaultWorkspace })).value.session.id;
      const sent = await rt.call('POST', '/api/chat/stream', { sessionId, message, cwd: config.defaultWorkspace, token: rt.token });
      ok(sent.status === 200, 'B the person sends a message: ' + sent.status);
    };
    // What the person does in each step, between reading it and pressing the key.
    const acts = {
      3: async () => { rt = await startRuyi(); await sleep(8000); },
      4: async () => {
        const provider = { id: 'practice', label: 'Practice', type: 'openai-compat', baseUrl: modelUrl, apiKey: '', model: 'ruyi-check-practice', models: [{ id: 'ruyi-check-practice' }], contextWindow: 200000 };
        await rt.call('POST', '/api/provider/test', { provider });
        const saved = await rt.call('POST', '/api/config', { providers: [provider], activeProvider: 'practice' });
        ok(saved.status === 200, 'B4 the address of the practice model is saved');
      },
      5: async () => { const made2 = await rt.call('POST', '/api/workspace/dedicated', {}); await rt.call('POST', '/api/config', { workspaces: [{ path: made2.value.path }], defaultWorkspace: made2.value.path }); ok(made2.value.path?.startsWith(place.user), 'B5 the dedicated folder is below the invented home: ' + made2.status); },
      6: () => send('请写一个文件'),
      7: () => send('读一下样例'),
      10: async () => { await rt.stop(); await check.see(/可以了/); rt = await startRuyi(); await sleep(4000); },
      11: async () => { const job = await rt.call('POST', '/api/data-backup/jobs', { kind: 'backup', directory: path.join(dir, '备份') }); ok(job.status === 202, 'B11 the backup starts: ' + job.status); await sleep(5000); },
      A5: () => send('看一下屏幕上的字'),
    };

    await begin(false);
    let resumed = false;
    for (let i = 0; i < STEPS.order.A.length; i++) {
      const id = STEPS.order.A[i], step = STEPS.steps.find(s => s.id === id);
      const header = await check.see(new RegExp(`\\[${id}\\] `));
      const body = await check.see(/(\n\? |按键：)/);
      if (id === '4') { modelUrl = /http:\/\/127\.0\.0\.1:\d+/.exec(check.output().slice(check.output().lastIndexOf('[4] ')))?.[0] || ''; ok(Boolean(modelUrl), 'B4 the address is shown'); }
      if (id === '4' && !resumed) {
        // Interrupted in step 4: the next run goes on there.
        check.child.stdin.end(); await check.closed;
        ok(/停在这里了/.test(check.output()), 'C1 an interrupted run says so');
        resumed = true; const before = modelUrl;
        await begin(true); i--;
        await check.see(/\[4\] /); await check.see(/按键：/);
        modelUrl = /http:\/\/127\.0\.0\.1:\d+/.exec(check.output().slice(check.output().lastIndexOf('[4] ')))?.[0] || '';
        ok(modelUrl === before && !/\[1\] |\[2\] |\[3\] /.test(check.output()), 'C2 it goes on at step 4 with the same address');
        await acts[4](); await sleep(1200); check.key('1'); i++;
        continue;
      }
      void header; void body;
      if (acts[id]) await acts[id]();
      await sleep(1200);
      check.key('1'.repeat(step.ask.length));
      if (id === 'A8') { check.key('2'); check.key('3'); } else check.key(id === 'A9' ? '3' : '1');
    }
    await check.see(/记录文件在这里/);
    check.key('1'); await check.closed;

    const { file, value } = record(), text = fs.readFileSync(file, 'utf8'), m = id => value.steps.find(s => s.id === id)?.measure || {};
    let valid = true; try { report.validate(value, report.RECORD, { codes: new Set(require('./real-machine/pack.cjs').buildCodes()) }); } catch (e) { valid = e.message; }
    ok(valid === true, 'D1 every field of the record is a declared one: ' + valid);
    ok(value.finished === true && value.computer === 'A' && value.steps.length === STEPS.order.A.length, 'D2 finished with all steps of computer A: ' + value.steps.length);
    ok(value.totals.right === STEPS.order.A.length - 2 && value.totals.wrong === 1 && value.totals.skip === 1 && value.steps.find(s => s.id === 'A8').reason === 'slow', 'D3 right, not right and skip with its reason: ' + JSON.stringify(value.totals));
    ok(value.system.build > 10000 && value.hardware.memoryMb > 1000 && typeof value.runtime.vcruntime140 === 'boolean' && value.places.fileSystem === 'NTFS', 'D4 facts of this computer: ' + JSON.stringify(value.system));
    const sha = crypto.createHash('sha256').update(fs.readFileSync(ruyiZip)).digest('hex');
    ok(m('2').zipSha256 === sha && m('2').files === 3 && m('2').missing === 1 && m('2').wrongSize === 0 && value.ruyi.serverSha256.length === 64, 'D5 the extracted folder against the ZIP: ' + JSON.stringify(m('2')));
    ok(m('3').answerSeconds >= 0 && m('3').health?.length > 3 && value.ruyi.version !== 'unknown', 'D6 the start: ' + JSON.stringify({ ...m('3'), health: m('3').health?.length }));
    ok(m('4').modelRequests > 0 && m('5').dedicatedInDocuments === true, 'D7 provider and dedicated folder: ' + JSON.stringify([m('4'), m('5')]));
    ok(m('6').toolOk === true && m('6').fileBytesRight === true, 'D8 the file is written, byte for byte: ' + JSON.stringify(m('6')));
    ok(m('7').wordRead === 'read' && m('7').excelRead === 'read' && m('7').pdfRead === 'read', 'D9 Word, Excel and PDF are read: ' + JSON.stringify(m('7')));
    ok(m('10').processesLeft === 0 && m('10').secondStartSeconds >= 0 && m('10').threadsBefore === 1 && m('10').threadsAfter === 1, 'D10 closed, started again, the thread is there: ' + JSON.stringify(m('10')));
    ok(m('11').backupState === 'done' && m('11').backupBytes > 0, 'D11 the backup is seen: ' + JSON.stringify(m('11')));
    ok(['told', 'silent'].includes(m('A5').screenRead), 'D12 without desktop control the screen is not read: ' + JSON.stringify(m('A5')));
    ok(value.steps.some(s => s.samples.some(x => x.freeMemoryMb > 0)), 'D13 memory is sampled while a step runs');
    ok(!value.steps.some(s => s.measure.refused), 'D14 no measure was refused: ' + value.steps.filter(s => s.measure.refused).map(s => s.id));
    const marks = [dir, place.user, os.userInfo().username, os.hostname(), rt.token, '请写一个文件', '蓝色灯塔', 'ruyi 验', modelUrl, '验收.txt', '127.0.0.1'];
    const leaked = marks.filter(mark => String(mark).length >= 3 && (text.includes(mark) || text.includes(JSON.stringify(mark).slice(1, -1))));
    ok(!leaked.length && !/[A-Za-z]:\\/.test(text), 'D15 no path, name, key or words of the run stand in the record: ' + leaked.length);
    ok(check.output().includes(file), 'D16 it says where the record lies');
  } catch (error) { t.fail('fatal: ' + (error?.stack || error) + (rt ? rt.output().slice(-800) : '')); }
  if (check && check.child.exitCode === null) { killOwnTree(check.child); await check.closed; }
  if (rt && rt.child.exitCode === null) await rt.stop().catch(() => {});
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* left in TEMP */ }
  t.done({ exit: true });
})();
