// ============================================================================
// When the person was last here, and when the steward stood still (plan 170-7 and 170-9).
//
// Only this counts as being here: the person says something to the steward or presses one of its buttons, or its page is in front of them and they move
// (public/js/steward-away.js watchStewardHere). A round every half hour used to count too, so nobody was ever "away" and nobody was told about the night.
//
// <data>/steward/visit-v1.json holds times, numbers of inbox rows and reasons, no words of anybody:
//   seenAt / inboxSeq   the last time the person was here, and how far the inbox was then
//   startedAt           where the present visit begins: older talk is behind "Show earlier talk"
//   away                the absence before this visit { from, to, seq, upTo }. It stays for the whole visit, so the report comes back after a reload
//   alive               the last sign of life of the program: a gap before the next start means that Ruyi was not running
//   still               from when to when the steward could not work, and why (closed, asleep, model, hourly, stopped)
// 3.3 does not know the file and leaves it alone. When 3.3 has run in between (the cursor of the inbox has lost its field "start", as for
// handled-v1.json), what stands here is no longer true: then only the later of seenAt and the last words of the person counts.
// Without a file it is the same. A file that cannot be read this moment is read again at the next occasion; until then nothing is written over it.
// The report itself is put together in 13h1-steward-away.js.
// ============================================================================
const STEWARD_SEEN_FILE = 'visit-v1.json';
const STEWARD_BEAT_MS = 60 * 1000;
const STEWARD_SEEN_SAVE_MS = 60 * 1000;                    // somebody who stays at the page is written down once a minute at most
const STEWARD_ALIVE_SAVE_MS = 5 * 60 * 1000;
const STEWARD_GAP_MS = 10 * 60 * 1000;                     // Ruyi closed or the computer asleep for less than this: not worth a line
const STEWARD_STILL_MIN_MS = 5 * 60 * 1000;                // the same for a model that does not answer
const STEWARD_STILL_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const STEWARD_STILL_MAX = 200;
const stewardIso = ms => new Date(ms).toISOString();
const stewardSeenStore = DurableJsonStore.create({
  id: 'steward-visit', file: () => path.join(stewardDir(), STEWARD_SEEN_FILE), schemaVersion: 1,
  strictRead: true, cache: false, quarantine: false,
  defaultValue: () => ({ schema: 1, seenAt: '', startedAt: '', inboxSeq: 0, away: null, alive: '', still: [] }),
  validate: value => ['seenAt', 'startedAt', 'alive'].every(key => typeof value[key] === 'string') && Number.isSafeInteger(value.inboxSeq)
    && (value.away === null || (typeof value.away === 'object' && Number.isFinite(Date.parse(value.away.from)) && Number.isFinite(Date.parse(value.away.to))
      && Number.isSafeInteger(value.away.seq) && Number.isSafeInteger(value.away.upTo)))
    && Array.isArray(value.still) && value.still.every(row => row && typeof row.why === 'string' && Number.isFinite(Date.parse(row.from)) && typeof row.to === 'string'),
});
const stewardSeen = {
  opening: null, opened: false,
  firstLook: null,     // while the program starts (14 startWorkbenchServe): ends when the inbox has been looked at for the first time
  startedAt: '', lastActivityAt: '', inboxSeq: -1, away: null,
  archiveDue: false,   // a visit has begun, and the talk before it has not been looked at for the archive (setting) yet
  still: [],           // [{ why, from, to, more }], to = '' while it lasts
  beatAt: 0, savedAt: 0, runningSince: 0, timer: null,
};

async function stewardReadSeen() {                         // null = damaged; held by another program: thrown, the next occasion reads it again
  for (let attempt = 0; ; attempt++) {
    try { return await stewardSeenStore.read(); }
    catch (error) {
      if (!STORAGE_READ_TRANSIENT.has(String(error && error.code))) return null;
      if (attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
}
function stewardSaveSeen() {
  const seen = stewardSeen, now = Date.now();
  if (!seen.opened) return Promise.resolve(false);
  seen.savedAt = now;
  seen.still = seen.still.filter(row => !row.to || Date.parse(row.to) >= now - STEWARD_STILL_KEEP_MS).slice(-STEWARD_STILL_MAX);
  return stewardSeenStore.write({ schema: 1, seenAt: seen.lastActivityAt, startedAt: seen.startedAt, inboxSeq: seen.inboxSeq, away: seen.away, alive: stewardIso(now), still: seen.still })
    .then(() => true, error => { logEvent({ kind: 'steward_visit_not_saved', code: String((error && error.code) || (error && error.message) || '').slice(0, 100) }); return false; });
}
async function stewardLastWordsAt() {                      // when the person last said something to the steward, as far as the stored talk goes
  const session = await loadSession(STEWARD_SESSION_ID, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null);
  const said = (Array.isArray(session && session.messages) ? session.messages : []).findLast(compactionSaidByPerson);
  return said && Number.isFinite(Date.parse(said.createdAt)) ? String(said.createdAt) : '';
}
const stewardInboxNow = () => (stewardRuntime.loaded ? stewardRuntime.inboxSeq : -1);   // -1 = not known: the report then goes by the times of the rows
function stewardOpenSeen() {
  return stewardSeen.opening ??= (async () => {
    const seen = stewardSeen;
    await stewardLoadState().catch(() => {});
    const saved = await stewardReadSeen(), known = Boolean(saved && saved.seenAt && stewardRuntime.cameFrom);
    if (known) {
      seen.lastActivityAt = saved.seenAt; seen.startedAt = saved.startedAt; seen.away = saved.away;
      seen.inboxSeq = Math.min(saved.inboxSeq, stewardInboxNow());         // an older copy of the inbox was put back: its later numbers come again
      seen.still = stewardCloseGaps(saved.still, Date.parse(saved.alive)).concat(seen.still);
    } else {
      const words = await stewardLastWordsAt(), stored = String((saved && saved.seenAt) || '');
      seen.lastActivityAt = words > stored ? words : stored;
    }
    seen.opened = true;
    seen.beatAt = Date.now();
    seen.timer ??= setInterval(stewardBeat, STEWARD_BEAT_MS);
    if (typeof seen.timer.unref === 'function') seen.timer.unref();
    void stewardSaveSeen();
  })().catch(error => { stewardSeen.opening = null; throw error; });
}
// Before the person is noted as being here. The page can ask before the first look at the inbox after a start is over; what that look finds happened
// while nobody was here and belongs to the absence. Five seconds at most.
async function stewardSeenReady() {
  if (stewardSeen.firstLook) await Promise.race([stewardSeen.firstLook, new Promise(resolve => setTimeout(resolve, 5000).unref())]);
  await stewardOpenSeen().catch(() => {});
}
// The first look after a start: what was going on when the program ended, ended with it at the latest; then nobody worked until the start.
function stewardCloseGaps(before, alive) {
  const now = Date.now(), began = now - process.uptime() * 1000, since = stewardSeen.runningSince, off = before.some(row => row.why === 'stopped' && !row.to);
  const still = before.map(row => (row.to ? row : { ...row, to: stewardIso(row.why === 'stopped' ? since || now : Math.max(Date.parse(row.from), alive || 0)) }));
  if (off || !Number.isFinite(alive)) return still;        // it had been stopped by hand: that says it, whether Ruyi ran or not
  if (began - alive >= STEWARD_GAP_MS) still.push({ why: 'closed', from: stewardIso(alive), to: stewardIso(began), more: '' });
  const from = Math.max(began, alive);
  if (since - from >= STEWARD_GAP_MS) still.push({ why: 'stopped', from: stewardIso(from), to: stewardIso(since), more: '' });
  return still;
}
// Once a minute. A minute that took more than ten: the computer was asleep.
function stewardBeat() {
  const seen = stewardSeen, now = Date.now();
  if (seen.beatAt && now - seen.beatAt >= STEWARD_GAP_MS) seen.still.push({ why: 'asleep', from: stewardIso(seen.beatAt), to: stewardIso(now), more: '' });
  seen.beatAt = now;
  if (stewardRuntime.running && now - seen.savedAt >= STEWARD_ALIVE_SAVE_MS) void stewardSaveSeen();
}
// The steward cannot work from now on. why: model | hourly | stopped; more: which error, which limit.
function stewardStandsStill(why, more = '') {
  const open = stewardSeen.still.find(row => row.why === why && !row.to);
  if (open) { open.more = String(more); return; }
  stewardSeen.still.push({ why, from: nowIso(), to: '', more: String(more) });
  if (why === 'stopped') void stewardSaveSeen();
}
function stewardWorksAgain(why) {
  const seen = stewardSeen, open = seen.still.find(row => row.why === why && !row.to);
  if (!open) return;
  if (Date.now() - Date.parse(open.from) < STEWARD_STILL_MIN_MS) seen.still = seen.still.filter(row => row !== open);
  else open.to = nowIso();
  void stewardSaveSeen();
}

// They had been away for longer than the setting says (stewardVisitIdleMinutes): the next time they are here begins a new visit.
function stewardVisitWouldBegin(config) {
  const limit = Math.max(1, Math.round(Number(config && config.stewardVisitIdleMinutes) || 60)) * 60 * 1000;
  return !stewardSeen.startedAt || !(Date.now() - Date.parse(stewardSeen.lastActivityAt) <= limit);
}
// A visit that begins now, with the absence before it. keep: it is the present one from here on.
function stewardNextVisit(keep) {
  const seen = stewardSeen, now = nowIso();
  const next = { startedAt: now, away: seen.lastActivityAt ? { from: seen.lastActivityAt, to: now, seq: seen.inboxSeq, upTo: stewardInboxNow() } : null };
  if (keep) Object.assign(seen, next, { archiveDue: true });
  return next;
}
// The person is here now. True when that begins a new visit.
function stewardPersonHere(config, { force = false } = {}) {
  const seen = stewardSeen, begins = force || stewardVisitWouldBegin(config);
  if (begins) stewardNextVisit(true);
  seen.lastActivityAt = nowIso();
  seen.inboxSeq = stewardInboxNow();
  if (begins || Date.now() - seen.savedAt >= STEWARD_SEEN_SAVE_MS) void stewardSaveSeen();
  return begins;
}
