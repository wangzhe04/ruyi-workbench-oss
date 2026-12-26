'use strict';
// Three review fixes: protected attachment name in compact summaries, " @" in a second folder path given to Claude Code,
// and DST-day named-zone nextFireAt speed. Compiles app/src directly so it tests src without needing a rebuilt server.js.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-small-fixes-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')),
  { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });

const app = path.resolve(__dirname, '../../ruyi-workbench/app');
const manifest = JSON.parse(fs.readFileSync(path.join(app, 'src/manifest.json'), 'utf8'));
const source = manifest.modules.map(m => fs.readFileSync(path.join(app, 'src', typeof m === 'string' ? m : m.file), 'utf8')).join('\n');
const NAMES = ['compactHistoryFromSession', 'buildAttachmentPrompt', 'SecondFolder', 'openThread', 'readProjectMemory', 'secondNotes', 'secondNotesFor',
  'buildVolatileParts', 'flushWorkbenchLogs', 'nextFireAt', 'parseCronExpr', 'schedulerParseHhMm', 'schedulerParseYmd',
  'schedulerDaysInMonth', 'schedulerCronDayMatches', 'SCHEDULER_CRON_DAY_SCAN', 'schedulerZoneQuarters'];
const mod = new Module(path.join(app, 'server.js'), module);
mod.filename = path.join(app, 'server.js'); mod.paths = Module._nodeModulePaths(app);
mod._compile(source + '\nmodule.exports.__probe = { ' + NAMES.join(', ') + ' };', mod.filename);
const S = mod.exports.__probe;
after(async () => { await S.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('compact summary calls a protected image protected.png only; ordinary attachment keeps its path', () => {
  const secretDir = path.join(root, 'uploads', 'patient-identity-dir'), secretName = '张三-diagnosis-original.png';
  const secretPath = path.join(secretDir, secretName), normalPath = path.join(root, 'uploads', 'notes-final.txt');
  const session = { messages: [
    { role: 'user', content: '看看这两份', attachments: [
      { id: 'a1', name: secretName, filename: secretName, path: secretPath, kind: 'image', protectedImage: { reference: 'ref-protected-1' } },
      { id: 'a2', name: 'notes-final.txt', path: normalPath, kind: 'file' },
    ] },
    { role: 'assistant', content: '收到' },
  ] };
  const history = S.compactHistoryFromSession(session);
  assert.equal(history[0].content, '看看这两份\n\n[本轮附件]\nprotected.png\n' + normalPath);
  const all = history.map(row => row.content).join('\n');
  assert.ok(!all.includes(secretName) && !all.includes(secretDir) && !all.includes('patient-identity-dir') && !all.includes('张三'), all);
  assert.ok(all.includes('protected.png') && all.includes(normalPath), all);
});

test('a picture that was covered keeps its name withheld in every later request, also with protection off', () => {
  const covered = { id: 'a1', name: '张三-original.png', path: path.join(root, 'uploads', 'abc-张三-original.png'), kind: 'image', protectedImage: { reference: 'ref-1' } }, plain = { id: 'a2', name: 'chart.png', path: path.join(root, 'uploads', 'chart.png'), kind: 'image' };
  for (const names of [false, true]) {
    const said = S.buildAttachmentPrompt([covered, plain], { past: true, names });
    assert.ok(said.includes('protected.png') && !said.includes('张三') && said.includes('chart.png'), said);
  }
});

test('Claude Code second-folder notes: the paths are exact, and no @ of the text names a file', async () => {
  const main = path.join(root, 'main-at'), second = path.join(root, 'Kunden @home'), guidePath = path.join(second, 'CLAUDE.md');
  fs.mkdirSync(main, { recursive: true }); fs.mkdirSync(second, { recursive: true });
  const config = { defaultWorkspace: main, workspaces: [], recentWorkspaces: [], locale: 'en-US' };
  const session = await S.openThread({ by: 'user', title: 'At folder', cwd: main });
  await S.SecondFolder.add(session.id, second);
  try {
    const bareMention = /(^|[\s\u3002\u3001\uff1f\uff01])@(?!\u200b)/m, withoutPaths = text => text.split(second).join('');   // what Claude Code 2.1.201 looks for
    fs.writeFileSync(guidePath, 'First run @x here; mail@example.org stays. 见下。@a.txt、@b.txt！@c.txt？@d.txt（@e.txt）@"f g.txt"');
    const said = await S.secondNotesFor(session, config, main);
    assert.ok(said.includes(' @\u200bx') && !said.includes(' @x') && said.includes('mail@example.org'), said);
    assert.ok(said.includes(second), 'the folder is named as it is: ' + said.slice(0, 300));
    assert.ok(!bareMention.test(withoutPaths(said)) && 'abcde'.split('').every(name => said.includes(`@\u200b${name}.txt`)) && said.includes('@\u200b"f g.txt"'), withoutPaths(said));
    // Ruyi's own engine reads no mentions: its text is as written.
    const own = S.secondNotes(await S.readProjectMemory(main, second), config);
    assert.ok(own.includes(second) && own.includes(' @x') && !own.includes('\u200b'), own);

    // Overflow branch emits the explicit file path line at the end (": <file>").
    fs.writeFileSync(path.join(main, 'CLAUDE.md'), 'a'.repeat(30000));
    const overflow = await S.secondNotesFor(session, config, main);
    assert.ok(overflow.split('\n').at(-1).includes(guidePath), overflow.split('\n').at(-1));
    assert.ok(!bareMention.test(withoutPaths(overflow)), withoutPaths(overflow));
  } finally { await S.SecondFolder.remove(session.id); }
});

// Verbatim pre-fix reference (old slow wall conversion + zoned next-fire loop) so tests do not depend on rebuilt server.js.
function refZoneParts(schedMs, schedZone, schedFormatter = null) {
  const fields = (schedFormatter || new Intl.DateTimeFormat('en-US', { timeZone: schedZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })).formatToParts(schedMs);
  return Object.fromEntries(fields.filter(item => item.type !== 'literal').map(item => [item.type, Number(item.value)]));
}
function refZoneWallMs(schedDate, schedHour, schedMinute, schedZone, schedFormatter, schedOffsets) {
  const wall = Date.UTC(schedDate.getUTCFullYear(), schedDate.getUTCMonth(), schedDate.getUTCDate(), schedHour, schedMinute);
  if (schedOffsets.size === 1) return wall - [...schedOffsets][0];
  const candidates = [...schedOffsets].map(offset => {
    const ms = wall - offset, parts = refZoneParts(ms, schedZone, schedFormatter);
    return { ms, shift: Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - wall };
  });
  const exact = candidates.filter(row => row.shift === 0).sort((a, b) => a.ms - b.ms);
  if (exact.length) return exact[0].ms;
  const forward = candidates.filter(row => row.shift > 0).sort((a, b) => a.shift - b.shift);
  return forward.length ? forward[0].ms : null;
}
function makeRefZonedNextFireAt(H) {
  const { parseCronExpr, schedulerParseHhMm, schedulerParseYmd, schedulerDaysInMonth, schedulerCronDayMatches, SCHEDULER_CRON_DAY_SCAN } = H;
  const schedulerZoneParts = refZoneParts, schedulerZoneWallMs = refZoneWallMs;
  return function schedulerZonedNextFireAt(schedPlan, schedFrom) {
    try {
      const formatter = new Intl.DateTimeFormat('en-US', { timeZone: schedPlan.tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
      const parts = schedulerZoneParts(schedFrom, schedPlan.tz, formatter);
      const parsed = schedPlan.kind === 'cron' ? parseCronExpr(schedPlan.expr) : null;
      const clock = parsed ? null : schedulerParseHhMm(schedPlan.at);
      if (parsed ? !parsed.ok : !clock) return null;
      const once = schedPlan.kind === 'once' ? schedulerParseYmd(schedPlan.date) : null;
      if (schedPlan.kind === 'once' && !once) return null;
      for (let index = 0; index < (once ? 1 : SCHEDULER_CRON_DAY_SCAN); index++) {
        const date = once ? new Date(Date.UTC(once.year, once.month, once.day)) : new Date(Date.UTC(parts.year, parts.month - 1, parts.day + index));
        const year = date.getUTCFullYear(), month = date.getUTCMonth(), day = date.getUTCDate();
        const kind = schedPlan.kind;
        if (kind === 'once' && schedPlan.date !== date.toISOString().slice(0, 10)) continue;
        if (kind === 'weekly' && !(schedPlan.days || []).includes(date.getUTCDay())) continue;
        if (kind === 'monthly' && day !== Math.min(schedPlan.dayOfMonth, schedulerDaysInMonth(year, month))) continue;
        if (parsed && !schedulerCronDayMatches(parsed, year, month, day)) continue;
        if (!['once', 'daily', 'weekly', 'monthly', 'cron'].includes(kind)) return null;
        const offsets = new Set();
        for (const delta of [-36, -12, 0, 12, 36]) {
          const probe = date.getTime() + delta * 3600000, zoned = schedulerZoneParts(probe, schedPlan.tz, formatter);
          offsets.add(Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute) - probe);
        }
        let nextCandidate = null;
        for (const hour of (parsed ? parsed.hour : [clock.hour])) for (const minute of (parsed ? parsed.minute : [clock.minute])) {
          const candidate = schedulerZoneWallMs(date, hour, minute, schedPlan.tz, formatter, offsets);
          if (candidate != null && candidate > schedFrom && (nextCandidate == null || candidate < nextCandidate)) nextCandidate = candidate;
        }
        if (nextCandidate != null) return nextCandidate;
        if (kind === 'once' && schedPlan.date <= date.toISOString().slice(0, 10)) return null;
      }
    } catch { /* invalid zone or calendar */ }
    return null;
  };
}

test('named-zone nextFireAt matches old algorithm minute-for-minute around DST changes (every-minute and daily)', () => {
  const refNext = makeRefZonedNextFireAt(S), HOUR = 3600000, DAY = 24 * HOUR;
  const zones = [
    ['America/New_York', ['2026-03-08', '2026-11-01']],
    ['Europe/Berlin', ['2026-03-29', '2026-10-25']],
    ['Australia/Lord_Howe', ['2026-04-05', '2026-10-04']],
    ['America/Sao_Paulo', ['2018-02-18', '2018-11-04']],
    ['Asia/Shanghai', ['1991-04-14', '1991-09-15', '2026-06-15']],
    ['Africa/Monrovia', ['1972-01-07']],   // changed by 44 min 30 s in the middle of a quarter of an hour
  ];
  const everyMinute = '* * * * *';
  for (const [tz, dates] of zones) for (const ymd of dates) {
    const center = Date.parse(ymd + 'T00:00:00Z');
    for (let delta = -3; delta <= 3; delta++) {
      const dayUtc = center + delta * DAY;
      for (const offsetHours of [-10, -4, 2, 8, 14]) {
        const from = dayUtc + offsetHours * HOUR, plan = { kind: 'cron', expr: everyMinute, tz };
        assert.equal(S.nextFireAt(plan, from), refNext(plan, from), `cron ${tz} ${ymd} delta=${delta} from=${new Date(from).toISOString()}`);
      }
      for (const at of ['00:30', '01:30', '02:15', '02:30']) for (const offsetHours of [-12, 6]) {
        const from = dayUtc + offsetHours * HOUR, plan = { kind: 'daily', at, tz };
        assert.equal(S.nextFireAt(plan, from), refNext(plan, from), `daily ${at} ${tz} ${ymd} delta=${delta}`);
      }
    }
  }
});

test('DST change night of an every-minute task costs < 1/4 the Intl formatToParts calls of the old algorithm', () => {
  const tz = 'America/New_York', plan = { kind: 'cron', expr: '* * * * *', tz }, refNext = makeRefZonedNextFireAt(S);
  const start = Date.parse('2026-11-01T04:30:00Z'), steps = 180;   // 00:30 EDT through the 01:00 fold into standard time
  S.schedulerZoneQuarters.clear();   // what is remembered has to be asked for once, too
  const proto = Intl.DateTimeFormat.prototype, realFormatToParts = proto.formatToParts;
  let calls = 0, newCalls = 0, oldCalls = 0; const seqNew = [], seqOld = [];
  proto.formatToParts = function (...args) { calls++; return realFormatToParts.apply(this, args); };
  try {
    let at = start;
    for (let i = 0; i < steps; i++) { at = S.nextFireAt(plan, at); seqNew.push(at); }
    newCalls = calls; calls = 0;
    at = start;
    for (let i = 0; i < steps; i++) { at = refNext(plan, at); seqOld.push(at); }
    oldCalls = calls;
  } finally { proto.formatToParts = realFormatToParts; }
  assert.deepEqual(seqNew, seqOld, 'every step over the change night lands on the exact same minute');
  assert.ok(newCalls * 4 <= oldCalls, `Intl formatToParts calls: new ${newCalls} vs old ${oldCalls}`);
});
