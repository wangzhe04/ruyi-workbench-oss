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
  let rt = null, check = null, holder = null;
  try {
    for (const d of [path.join(place.user, 'Documents'), path.join(place.user, 'Desktop'), place.usual]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(place.usual, 'config.json'), JSON.stringify({ permissionMode: 'auto', toolLoadingMode: 'auto', desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false }));
    const made = pack({ out: path.join(dir, 'out'), version: '9.9.9', soundSeconds: 5 });
    ok(made.entries.includes('RuyiCheck/node/node.exe') && made.entries.includes('RuyiCheck/开始验收.cmd') && made.entries.includes('RuyiCheck/samples/验收样例-录音.wav'), 'A1 the ZIP holds Node, the start file and the samples');
    zips.extract(made.file, dir);
    const folder = path.join(dir, 'RuyiCheck');
    // Slim and Full of Ruyi beside it. The Full one is extracted, and its ZIP names one file more than the folder has.
    const { zipWrite } = require('./lib/server-internals').loadServerInternals(['zipWrite']);
    const slim = { 'app/server.js': fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'server.js')), 'Start-Workbench.cmd': Buffer.from('@echo off\r\n') };
    const parts = { ...slim, 'runtime/a.txt': Buffer.from('a'), 'runtime/b.txt': Buffer.from('bb'), 'left-out.txt': Buffer.from('not extracted') };
    const zipOf = (name, files) => { const file = path.join(dir, name); fs.writeFileSync(file, zipWrite(Object.entries(files).map(([n, data]) => ({ name: 'Ruyi/' + n, data })))); return file; };
    const ruyiZips = [zipOf('Ruyi-v9.9.9-slim.zip', slim), zipOf('Ruyi-v9.9.9-full.zip', parts)];
    for (const [name, data] of Object.entries(parts)) if (name !== 'left-out.txt') { const file = path.join(dir, 'Ruyi', name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); }

    // The questions to Windows are asked as on a computer whose policy forbids scripts.
    const env = { ...releaseEnvironment(place.user, place.usual), RUYI_CHECK_POLL_MS: '500', RUYI_CHECK_SAMPLE_MS: '2000', RUYI_CHECK_PS_POLICY: 'Restricted' };
    delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME;
    const startRuyi = () => serve(place, { env: { RUYI_DISABLE_SEMANTIC: '1' } });
    const recordFolder = path.join(folder, 'record');
    const record = computer => { const name = fs.readdirSync(recordFolder).filter(n => n.startsWith(`ruyi-check-${computer}-`) && n.endsWith('.json')).sort().pop(); return { file: path.join(recordFolder, name), value: JSON.parse(fs.readFileSync(path.join(recordFolder, name), 'utf8')) }; };
    const key = async k => { check.key(k); await sleep(150); };
    const begin = async (computer, resume) => {
      check = runCheck(folder, env);
      await check.see(/1 中文 {3}2 English >/); await key('1');
      await check.see(/这是哪台电脑/); await key(computer);
      if (resume) { await check.see(/上次没有做完/); await key('1'); }
    };
    let sessionId = '', modelUrl = '';
    const send = async (message, fresh = false) => {
      const config = (await rt.call('GET', '/api/status')).value.config;
      if (fresh || !sessionId) sessionId = (await rt.call('POST', '/api/sessions', { title: 't', cwd: config.defaultWorkspace })).value.session.id;
      const sent = await rt.call('POST', '/api/chat/stream', { sessionId, message, cwd: config.defaultWorkspace, token: rt.token });
      ok(sent.status === 200, 'B the person sends a message: ' + sent.status);
    };
    const shown = () => modelUrl = [...check.output().matchAll(/练习模型的地址：(http:\/\/127\.0\.0\.1:\d+)/g)].pop()?.[1] || '';
    const saveProvider = async () => {
      const provider = { id: 'practice', label: 'Practice', type: 'openai-compat', baseUrl: modelUrl, apiKey: '', model: 'ruyi-check-practice', models: [{ id: 'ruyi-check-practice' }], contextWindow: 200000 };
      await rt.call('POST', '/api/provider/test', { provider });
      const saved = await rt.call('POST', '/api/config', { providers: [provider], activeProvider: 'practice' });
      ok(saved.status === 200, 'B the address of the practice model is saved');
    };
    const work = async dedicated => { await rt.call('POST', '/api/config', { workspaces: [{ path: dedicated }], defaultWorkspace: dedicated }); };
    const sentences = id => (STEPS.steps.find(s => s.id === id).send || []).map(x => x.zh);
    // One step: read it, do it (act), press the result, answer the questions, confirm.
    const walk = async (id, { act, result = '1', reason } = {}) => {
      const step = STEPS.steps.find(s => s.id === id);
      await check.see(new RegExp(`\\[${id}\\] `)); await check.see(/按键：/);
      if (act) await act();
      await sleep(600);
      await key(result);
      if (reason) { await check.see(/哪里不对/); await key(reason); }
      if (result !== '0') for (let i = 0; i < step.ask.length; i++) { await check.see(/\n\? /); await key('1'); }
      await check.see(/按回车/); await key('\r');
    };
    const closeAndStart = async () => { await rt.stop(); await check.see(/可以了。现在/); rt = await startRuyi(); await sleep(3000); };

    // ── computer A ──
    await begin('1', false);
    // Keys that send a sequence do not answer; 1 pressed three times answers one step only; 9 does it again.
    await check.see(/\[1\] /); await check.see(/按键：/);
    for (const stray of ['\x1b[3~', '\x1b[1~', '\x1b[24~']) await key(stray);
    ok(!/记下了/.test(check.output()), 'C1 Delete, Home and F12 answer nothing');
    await key('1'); check.key('1'); check.key('1');
    await check.see(/按回车/); await sleep(800);
    ok(!/\[2\] /.test(check.output()), 'C2 pressing 1 three times leaves the next step open');
    await key('9');
    await walk('1');
    await walk('2');
    await walk('3', { act: async () => { rt = await startRuyi(); await sleep(8000); } });
    // Interrupted in step 4: the next run goes on there.
    await check.see(/\[4\] /); await check.see(/按键：/);
    const before = shown(); ok(Boolean(before), 'C3 the address is shown');
    check.child.stdin.end(); await check.closed;
    ok(/停在这里了/.test(check.output()), 'C4 an interrupted run says so');
    await begin('1', true);
    await walk('4', { act: async () => { ok(shown() === before && !/\[1\] |\[2\] |\[3\] /.test(check.output()), 'C5 it goes on at step 4 with the same address'); await saveProvider(); } });
    await walk('5', { act: async () => { const got = await rt.call('POST', '/api/workspace/dedicated', {}); await work(got.value.path); ok(got.value.path?.startsWith(place.user), 'B the dedicated folder is below the invented home: ' + got.status); } });
    await walk('6', { act: () => send(sentences('6')[0]) });
    await walk('7', { act: () => send(sentences('7')[0]) });
    // Step 8 while another program holds the record.
    await walk('8', { act: async () => {
      holder = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f=[IO.File]::Open($env:HELD,'Open','Read','Read'); 'held'; Start-Sleep -Seconds 5; $f.Close()"], { env: { ...process.env, HELD: record('A').file }, windowsHide: true });
      await new Promise(resolve => holder.stdout.once('data', resolve));
    } });
    await walk('9');
    await walk('10', { act: closeAndStart });
    await walk('11', { act: async () => { const job = await rt.call('POST', '/api/data-backup/jobs', { kind: 'backup', directory: path.join(dir, '备份') }); ok(job.status === 202, 'B the backup starts: ' + job.status); await sleep(5000); } });
    for (const id of STEPS.order.A.slice(11)) await walk(id, id === 'A5' ? { act: () => send(sentences('A5')[0]) } : id === 'A8' ? { result: '2', reason: '3' } : id === 'A9' ? { result: '0' } : {});
    await check.see(/记录文件在这里/);
    await check.see(/1 删掉 {2}2 留着/); await key('1');
    await check.see(/还留在这台电脑上的/); await key('1'); await check.closed;

    const tables = new Set(require('./real-machine/pack.cjs').buildCodes());
    const valid = value => { try { report.validate(value, report.RECORD, { codes: tables }); return true; } catch (e) { return e.message; } };
    const { file, value } = record('A'), text = fs.readFileSync(file, 'utf8'), m = id => value.steps.find(s => s.id === id)?.measure || {};
    ok(valid(value) === true, 'D1 every field of the record is a declared one: ' + valid(value));
    ok(value.finished === true && value.computer === 'A' && value.steps.length === STEPS.order.A.length, 'D2 finished with all steps of computer A: ' + value.steps.length);
    ok(value.totals.right === STEPS.order.A.length - 2 && value.totals.wrong === 1 && value.totals.skip === 1 && value.steps.find(s => s.id === 'A8').reason === 'slow', 'D3 right, not right and skip with its reason: ' + JSON.stringify(value.totals));
    ok(value.system.build > 10000 && value.hardware.memoryMb > 1000 && typeof value.runtime.vcruntime140 === 'boolean' && value.places.fileSystem === 'NTFS' && value.factsAvailable === true && typeof value.rights.administratorAccount === 'boolean', 'D4 facts of this computer, with scripts forbidden: ' + JSON.stringify(value.system));
    const sha = crypto.createHash('sha256').update(fs.readFileSync(ruyiZips[1])).digest('hex');
    ok(m('2').zipSha256 === sha && m('2').files === 5 && m('2').missing === 1 && m('2').wrongSize === 0 && m('2').packageFound === true && value.packages[0].kind === 'full' && value.ruyi.serverSha256.length === 64, 'D5 the extracted folder against its own ZIP, Full beside Slim: ' + JSON.stringify([m('2'), value.packages]));
    ok(value.steps.find(s => s.id === '2').contradicted === true && value.totals.contradicted >= 1, 'D5b a missing file is marked although the key said right');
    ok(m('3').answerSeconds >= 0 && m('3').health?.length > 3 && m('3').shell === 'browser' && value.ruyi.version !== 'unknown', 'D6 the start: ' + JSON.stringify({ ...m('3'), health: m('3').health?.length }));
    ok(m('4').modelRequests > 0 && m('5').dedicatedInDocuments === true, 'D7 provider and dedicated folder: ' + JSON.stringify([m('4'), m('5')]));
    ok(m('6').toolOk === true && m('6').fileBytesRight === true, 'D8 the file is written, byte for byte: ' + JSON.stringify(m('6')));
    ok(m('7').wordRead === 'read' && m('7').excelRead === 'read' && m('7').pdfRead === 'read', 'D9 Word, Excel and PDF are read: ' + JSON.stringify(m('7')));
    ok(m('10').processesLeft === 0 && m('10').secondStartSeconds >= 0 && m('10').threadsBefore === 1 && m('10').threadsAfter === 1, 'D10 closed, started again, the thread is there: ' + JSON.stringify(m('10')));
    ok(m('11').backupState === 'done' && m('11').backupBytes > 0, 'D11 the backup is seen: ' + JSON.stringify(m('11')));
    ok(['told', 'silent'].includes(m('A5').screenRead), 'D12 without desktop control the screen is not read: ' + JSON.stringify(m('A5')));
    ok(value.steps.some(s => s.samples.some(x => x.freeMemoryMb > 0)) && value.steps.every(s => typeof s.online === 'boolean'), 'D13 memory is sampled while a step runs, and each step says whether the computer was online');
    ok(!value.steps.some(s => s.measure.refused), 'D14 no measure was refused: ' + value.steps.filter(s => s.measure.refused).map(s => s.id));
    const marks = [dir, place.user, os.userInfo().username, os.hostname(), rt.token, '请写一个文件', '蓝色灯塔', 'ruyi 验', modelUrl, '如意验收-练习', '127.0.0.1'];
    const leaked = marks.filter(mark => String(mark).length >= 3 && (text.includes(mark) || text.includes(JSON.stringify(mark).slice(1, -1))));
    ok(!leaked.length && !/[A-Za-z]:\\/.test(text), 'D15 no path, name, key or words of the run stand in the record: ' + leaked.length);
    ok(check.output().includes(file), 'D16 it says where the record lies');
    const dedicated = path.join(place.user, 'Documents', '如意工作区');
    ok(!fs.readdirSync(dedicated).some(n => n.startsWith('验收样例') || n.startsWith('如意验收')), 'D17 at the end the files the check made are removed: ' + fs.readdirSync(dedicated));

    // ── computers B and C, each walked once with the sentences of the practice model ──
    const got = (await rt.call('GET', '/api/status')).value.config.defaultWorkspace;
    const sent = async (id, list = sentences(id)) => { for (const [i, sentence] of list.entries()) await send(sentence, i === 0); };
    const rest = async (order, acts) => {
      for (const id of order) await walk(id, acts[id] ? { act: acts[id] } : { result: '0' });
      await check.see(/1 删掉 {2}2 留着/); await key('1');
      await check.see(/还留在这台电脑上的/); await key('1'); await check.closed;
    };
    // Every file of the threads: the newest turns of one stand in its journal beside it.
    const said = () => fs.readdirSync(path.join(rt.data, 'sessions'), { recursive: true }).map(n => path.join(rt.data, 'sessions', n)).filter(p => fs.statSync(p).isFile()).map(p => fs.readFileSync(p, 'utf8')).join('\n');

    await begin('2', false);
    await rest(STEPS.order.B, {
      2: async () => {}, 4: async () => { shown(); await saveProvider(); }, 6: () => sent('6'), 10: closeAndStart, B2: closeAndStart,
      B4: async () => { shown(); await saveProvider(); await sent('B4'); }, B6: () => sent('B6'), B7: () => sent('B7'), B10: async () => {},
    });
    const b = record('B').value, bm = id => b.steps.find(s => s.id === id)?.measure || {};
    ok(valid(b) === true && b.finished === true && b.steps.length === STEPS.order.B.length, 'E1 computer B to the end: ' + valid(b));
    ok(bm('6').toolOk === true && bm('6').fileBytesRight === true && bm('B2').processesLeft === 0 && bm('B2').secondStartSeconds >= 0 && bm('B10').scalePercent > 0, 'E2 write, close and start again, scaling: ' + JSON.stringify([bm('6'), bm('B2'), bm('B10')]));
    const spoken = said();
    ok(spoken.includes('云上.docx 读到了') && spoken.includes('动作没有做成。原因'), 'E3 the cloud file is read, and without an engine the reason is given: ' + (spoken.match(/(云上[^\\"]{0,300}|动作[^\\"]{0,200})/g) || []).slice(0, 6).join(' | '));

    // C: the ZIPs are not beside the check, so none is named.
    for (const zip of ruyiZips) fs.renameSync(zip, zip + '.away');
    await begin('3', false);
    let deep = '';
    await rest(STEPS.order.C, {
      1: async () => {}, 4: async () => { shown(); await saveProvider(); }, 6: () => sent('6'), 2: async () => {}, 3: async () => {},
      C9: async () => { shown(); },
      C4: async () => {
        shown(); await saveProvider();
        deep = /\n {2}(\S.*ruyi-check-long.*)\r?\n/.exec(check.output().slice(check.output().lastIndexOf('[C4] ')))?.[1]?.trim() || '';
        await work(deep); await sent('C4', sentences('C4').slice(0, 2));
        ok(fs.readFileSync(path.join(deep, 'note.txt'), 'utf8').includes('改过了'), 'E4 the file in the very deep folder is read and changed: ' + deep.length);
        await send(sentences('C4')[2]); await work(got);
      },
      C8: async () => { shown(); await saveProvider(); await sent('C8'); },
    });
    const c = record('C').value, cm = id => c.steps.find(s => s.id === id)?.measure || {};
    ok(valid(c) === true && c.finished === true && c.steps.length === STEPS.order.C.length, 'E5 computer C to the end: ' + valid(c));
    ok(cm('2').packageFound === false && /没找到如意的 ZIP/.test(check.output()) && c.ruyi.zipSha256 === 'unknown' && c.ruyi.serverSha256.length === 64, 'E6 without a ZIP it says so and names none: ' + JSON.stringify(cm('2')));
    ok(cm('C9').threadsBefore >= 1 && cm('C9').threadsAfter >= cm('C9').threadsBefore, 'E7 what step 6 saw is compared after the upgrade: ' + JSON.stringify(cm('C9')));
    ok(cm('C4').pathLength >= 299 && cm('C8').fileBytesRight === true && !fs.existsSync(path.join(place.user, 'ruyi-check-long')), 'E8 the long folders are made, C8 writes its own file, and the folders are removed at the end: ' + JSON.stringify([cm('C4'), cm('C8')]));
  } catch (error) { t.fail('fatal: ' + (error?.stack || error) + (rt ? rt.output().slice(-800) : '')); }
  if (check && check.child.exitCode === null) { killOwnTree(check.child); await check.closed; }
  if (holder && holder.exitCode === null) holder.kill();
  if (rt && rt.child.exitCode === null) await rt.stop().catch(() => {});
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* left in TEMP */ }
  t.done({ exit: true });
})();
