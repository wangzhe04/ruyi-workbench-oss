'use strict';
// Starts the scheduler of the built server on a data folder, in a process of its own with an invented home: the way the
// first starts after a restore go. `now` is the clock; `enable` switches scheduled tasks on in the settings.
// Returns the runs that were recorded and the tasks as they lie on the disk afterwards.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const SERVER = process.env.RUYI_TEST_SERVER_JS ? path.resolve(process.env.RUYI_TEST_SERVER_JS) : path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'server.js');

if (require.main === module) (async () => {
  const srv = require(SERVER), sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  await srv.startScheduler(await srv.readConfig());
  if (process.argv[2] === 'enable') await srv.mutateConfig(config => { config.schedulerEnabledV1 = true; return config; });
  // The timer comes after the recovery of missed runs. Then ticks follow until nothing is waiting any more.
  const now = () => srv.schedulerRuntimeSnapshot(); for (let n = 0; n < 1200 && !now().timerActive; n++) await sleep(25);
  if (!now().timerActive) throw Error('the scheduler did not start');
  for (let calm = 0, before = ''; calm < 40; await sleep(30)) { const state = JSON.stringify([now().fireSeq, now().lateQueued]); calm = state === before && !now().lateQueued ? calm + 1 : 0; before = state; }
  srv.stopScheduler(); process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });

function startTasks(data, { now, enable = false }) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-restored-home-')), clock = path.join(home, 'clock.txt'); fs.writeFileSync(clock, String(now));
  for (const dir of ['AppData/Local', 'AppData/Roaming']) fs.mkdirSync(path.join(home, dir), { recursive: true });
  try {
    const env = { ...process.env, RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), WCW_SCHEDULER_CLOCK_FILE: clock, WCW_SCHEDULER_TICK_MS: '30' };
    delete env.NoDefaultCurrentDirectoryInExePath;
    const out = cp.spawnSync(process.execPath, [__filename, enable ? 'enable' : 'start'], { env, encoding: 'utf8', timeout: 90000 });
    if (out.status !== 0) throw Error('start on ' + data + ': ' + out.status + ' ' + out.stderr.slice(-1500));
    const fires = path.join(data, 'scheduler', 'fires-v1.ndjson'), rows = fs.existsSync(fires) ? fs.readFileSync(fires, 'utf8').trim().split('\n').filter(Boolean).map(row => JSON.parse(row)) : [];
    return { runs: rows.filter(row => row.phase === 'dispatched').map(row => [row.taskId, row.mode, row.dueAt]), tasks: JSON.parse(fs.readFileSync(path.join(data, 'scheduler', 'tasks-v1.json'), 'utf8')).tasks };
  } finally { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); }
}
// A task as the program stores it: a reminder, because that needs no model.
const task = (id, schedule, nextFireAt, more) => ({ schema: 1, id, title: id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', schedule, payload: { kind: 'reminder', text: 'reminder ' + id }, target: { mode: 'new-session' }, policy: {}, state: { enabled: true, nextFireAt: nextFireAt ? new Date(nextFireAt).toISOString() : '', ...more } });
module.exports = { startTasks, task };
