'use strict';
// The whole way of a user on a real server: back up while the program runs, restore into a new folder, switch, start
// again, move back to the usual place, start again, remove the old copies. Every file is compared at every station.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness'), { seed, census } = require('./lib/work-data-seed'), { home, serve, job } = require('./lib/data-backup-server');
const t = createRunner('DATA BACKUP'), { ok } = t, PASSWORD = '合成口令 only 2026';
// Files that a running server writes by itself; everything else has to stay byte for byte.
const LIVE = /^(?:config\.json.*|runtime\.json|mcp-host-v1\.json|install-registry\.json|claude-settings-sync\.json|claude-mcp-sync\.json|kimi-mcp-sync\.json|storage-trend\.json|data-origin-v1\.json|proxy-models-cache\.json|logs\/.*|generated\/workbench.*|sessions\/(?:index\.json|_.*|\.pretender.*|sess_one\.json.*|sess_seed1\.json)|webcache\/.*|agent-runs\/sess_one\/run_one.*|agent-worktrees\/.*|.*\.tmp|conversion-report\.txt|not-converted\/.*|steward\/.*|scheduler\/.*|engine-transcripts\.json|memory\/(?:_usage|\.).*|sessions\/sess_one\.interventions\.ndjson)$/;
const kept = root => new Map([...census(root)].filter(([rel]) => !LIVE.test(rel)));
const same = (a, b) => { const x = JSON.stringify([...a].sort()), y = JSON.stringify([...b].sort()); if (x !== y) console.log('  differs:', [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k)).slice(0, 12)); return x === y; };

(async () => {
  const place = home(), servers = []; const up = async options => { const rt = await serve(place, options); servers.push(rt); return rt; };
  try {
    seed(place.usual, { lookalike: true }); fs.mkdirSync(path.join(place.usual, 'uploads', 'file_pic'), { recursive: true }); fs.writeFileSync(path.join(place.usual, 'uploads', 'file_pic', '图 1.png'), Buffer.from('89504e470d0a1a0a', 'hex')); const before = kept(place.usual), works = census(place.usual + '-components'), target = path.join(place.user, '恢复 的数据'), backups = path.join(place.dir, 'out');
    let rt = await up(), status = (await rt.call('GET', '/api/data-backup/status')).value;
    ok(status.ok && status.place.atHome === true && status.place.mode === 'plain' && status.job === null && status.restart === null, 'A1 the page knows that the data is in its usual place and not encrypted');
    ok((await rt.call('GET', '/api/data-backup/status')).status === 200 && (await (require('./lib/data-backup-server').call({ port: rt.port }, 'GET', '/api/data-backup/status'))).status === 403, 'A2 the routes want the token');
    const scan = (await rt.call('POST', '/api/data-backup/scan', {})).value; ok(scan.files > 40 && scan.omitted.some(row => row.path === 'data/webcache' && row.bytes > 0), 'A3 what is left out is listed with its size');

    const plainName = status.suggested.plain; fs.mkdirSync(plainName); ok((await rt.call('GET', '/api/data-backup/status')).value.suggested.plain === plainName + '-2', 'A4 a folder name that is taken is not suggested'); fs.rmdirSync(plainName);
    let answers = 0; const made = await job(rt, { kind: 'backup', directory: backups, password: PASSWORD }, { watch: async () => { if ((await rt.call('GET', '/api/sessions')).status === 200) answers++; } });
    if (made.state !== 'done') throw Error('backup: ' + JSON.stringify(made.error));
    ok(made.state === 'done' && fs.existsSync(made.result.file) && made.result.encrypted, 'B1 backup made while the server runs: ' + JSON.stringify(made.error || { files: made.result.files, size: made.result.size, seconds: made.seconds }));
    ok(answers > 0 && (await rt.call('GET', '/api/sessions')).status === 200, 'B2 the program answers during and after the backup');
    ok(same(kept(place.usual), before), 'B3 the data is untouched');
    const about = (await rt.call('POST', '/api/data-backup/inspect', { file: made.result.file, password: PASSWORD })).value; ok(about.ok && about.files === made.result.files || about.files > 40, 'B4 the backup describes itself');
    ok((await rt.call('POST', '/api/data-backup/inspect', { file: made.result.file, password: 'wrong password' })).value.error?.code === 'data_backup.password_wrong', 'B5 a wrong password is called a wrong password');

    const restored = await job(rt, { kind: 'restore', file: made.result.file, password: PASSWORD, target });
    ok(restored.state === 'done' && same(kept(target), before) && same(census(target + '-components'), works), 'C1 restored byte for byte, works included: ' + JSON.stringify(restored.error || restored.result.paused));
    ok((await rt.call('GET', '/api/sessions')).status === 200 && (await rt.call('GET', '/api/data-backup/status')).value.place.atHome, 'C2 nothing is switched yet');
    const switched = await job(rt, { kind: 'switch', target }); status = (await rt.call('GET', '/api/data-backup/status')).value;
    ok(switched.state === 'done' && status.restart?.reason === 'switched', 'C3 switched, restart wanted: ' + JSON.stringify(switched.error || status.restart));
    const box = (await rt.call('GET', '/api/data-backup/status?brief=1')).value; ok(box.maintenance?.accepting === false && box.maintenance.phase !== 'open' && box.restart?.reason === 'switched' && box.restart.target === target && box.restart.desktop === false, 'C3 the message box can say that only opening Ruyi again helps: ' + JSON.stringify(box.restart));
    ok((await rt.call('POST', '/api/sessions', { title: 'zu spät' })).status >= 400, 'C4 after the switch no new work goes into the old data');
    const again = (await rt.call('POST', '/api/data-backup/undo-switch', {})).value.ok && await rt.call('POST', '/api/sessions', { title: 'wieder' }); const opened = (await rt.call('GET', '/api/data-backup/status?brief=1')).value; ok(again.status === 200 && opened.maintenance.accepting === true && !opened.restart && !fs.existsSync(path.join(place.user, '.ruyi', 'boot-root-v1.json')), 'C5 the switch can be taken back and work goes on');
    const chat = again.value.session?.id || again.value.id; await job(rt, { kind: 'switch', target }); await rt.call('POST', '/api/data-backup/exit', {}); ok(await rt.closed === 0, 'C6 the server ends by itself when asked after the switch');

    rt = await up(); status = (await rt.call('GET', '/api/data-backup/status')).value;
    ok(fs.realpathSync.native(status.place.start) === fs.realpathSync.native(target) && !status.place.atHome, 'D1 the next start uses the restored data: ' + rt.data);
    ok((await rt.call('GET', '/api/sessions')).raw.includes('合成会话 1'), 'D2 its chats are there');
    fs.writeFileSync(path.join(place.usual, 'hyperlink', '只在旧数据.json'), '{}');
    const moved = await job(rt, { kind: 'home' }); status = (await rt.call('GET', '/api/data-backup/status')).value;
    ok(moved.state === 'done' && status.restart?.reason === 'moved', 'D3 moved back to the usual place: ' + JSON.stringify(moved.error || status.restart));
    const now = kept(place.usual); ok(now.delete('hyperlink/只在旧数据.json') && same(now, before) && same(census(place.usual + '-components'), works), 'D4 the usual place holds the restored data and the older receipts');
    ok(!fs.existsSync(path.join(place.user, '.ruyi', 'boot-root-v1.json')) && !fs.readdirSync(path.join(place.user, '.ruyi')).some(name => name.startsWith('data-move')), 'D5 no start record and no journal is left');
    await rt.call('POST', '/api/data-backup/exit', {}); await rt.closed;

    rt = await up(); status = (await rt.call('GET', '/api/data-backup/status?measure=1')).value; const alone = status.oldCopies.filter(row => !row.removable), free = status.oldCopies.filter(row => row.removable);
    // The chat of C5 was made after the backup, so only the data from before the switch has it.
    ok(status.place.atHome && free.length === 3 && status.oldCopies.every(row => row.bytes > 0) && alone.length === 1 && alone[0].why === 'only' && alone[0].only === 'sessions/' + chat + '.json', 'E1 the old copies are listed with their size; the one with a chat of its own is not offered for removal: ' + chat + ' ' + status.oldCopies.map(row => [path.basename(row.path), row.bytes, row.why, row.only]).join(' | '));
    ok(same(kept(target), before), 'E2 the restored folder is still untouched');
    ok((await job(rt, { kind: 'remove', paths: [place.usual] })).error?.code === 'data_backup.old_copy_not_removable' && fs.existsSync(path.join(place.usual, 'config.json')), 'E3 the data in use cannot be removed');
    const removed = await job(rt, { kind: 'remove', paths: free.map(row => row.path) }); ok(removed.state === 'done' && fs.existsSync(alone[0].path) && free.every(row => !fs.existsSync(row.path)), 'E4 exactly the old copies are removed: ' + JSON.stringify(removed.error || removed.result.bytes));
    const rest = fs.readdirSync(place.user).filter(name => /ruyi-workbench|恢复/.test(name)).sort(); ok(JSON.stringify(rest) === JSON.stringify(['.ruyi-workbench', '.ruyi-workbench-components', path.basename(alone[0].path)]), 'E5 nothing else is left: ' + rest);
    ok((await rt.call('GET', '/api/sessions')).raw.includes('合成会话 1'), 'E6 the program works on');
    // Chats name a picture by the full path that it had when it was made; that folder is gone now.
    const picture = await rt.call('GET', '/api/file/preview?path=' + encodeURIComponent(path.join(target, 'uploads', 'file_pic', '图 1.png'))), other = await rt.call('GET', '/api/file/preview?path=' + encodeURIComponent(path.join(target, 'config.json')));
    ok(picture.status === 200 && other.value?.ok !== true, 'E7 a picture of an older chat is still found, other files of the old folder are not served: ' + picture.status + ' ' + other.status); await rt.stop();
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  if (t.failures) for (const root of [place.usual, path.join(place.user, '恢复 的数据')]) try { for (const name of fs.readdirSync(path.join(root, 'logs'))) for (const line of fs.readFileSync(path.join(root, 'logs', name), 'utf8').split('\n')) if (/"data_(?:backup|converter)_failed"/.test(line)) console.log('LOG ' + line.slice(0, 700)); } catch { /* no log */ }
  for (const rt of servers) if (rt.child.exitCode === null) await rt.stop().catch(() => {});
  fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
