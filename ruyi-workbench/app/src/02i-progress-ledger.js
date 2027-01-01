// 02i-progress-ledger.js - who may write what a thread works through: its task (session.mission) and the steps of its plan (session.todos).
//
// Several hands hold a copy of one conversation at a time. A turn holds its own for hours; a command of the person, the MCP child, the scheduler
// and the driver of the task read theirs in between. Whoever saved last used to win with the whole copy, also with what it had only carried along.
// There is one rule now, and it is applied inside the write chain (02 saveSession), where nobody writes between the reading and the writing:
//
//   1. A copy remembers what the file said when it was last read or written. What differs from that, this hand has changed; where the file
//      differs from it, somebody else has. What only one side changed, counts.
//   2. Two tasks are the same one when they began at the same moment (createdAt). Of two different ones the later stands, whole: nobody brings
//      an older task back, and nothing that was meant for it reaches the newer one.
//   3. The same task, changed on both sides, is put together field by field and milestone by milestone. What one side finished stays finished,
//      and whoever closed the task first has closed it: a turn that knew nothing of the person's stop does not take it back. An end that is new
//      is made true of the milestones as they are put together: what it counts, and "complete" only if all of them are done.
//   4. The steps are one piece with when they were written and for which milestone. Written on both sides, the later list stands.
//
// A copy is changed in place: the driver of a task (06e) holds on to its objects over many turns.
const MISSION_MAX_MILESTONES = 16;
// What the end of a task says of its milestones (02 buildMissionResult).
function missionTally(milestones) {
  const count = status => milestones.filter(one => one?.status === status).length, done = count('done'), blocked = count('blocked');
  return { acceptance: { total: milestones.length, done, blocked, pending: milestones.length - done - blocked },
    unfinished: milestones.filter(one => one?.status !== 'done').map(one => ({ id: one?.id, desc: String(one?.desc || '').slice(0, 200), status: one?.status || 'pending' })) };
}
const missionAllDone = mission => mission.milestones?.length > 0 && mission.milestones.every(one => one?.status === 'done');
const ProgressLedger = (() => {
  const seen = new WeakMap();   // copy of a conversation -> what the file said, as texts, and its write number then (02 sessionDiskWriteSeq)
  const text = value => JSON.stringify(value ?? null), same = (a, b) => text(a) === text(b), later = (a, b) => (String(a || '') > String(b || '') ? a : b);
  const began = task => String(task?.createdAt || '');
  const plan = one => ({ todos: one?.todos?.length ? one.todos : [], todosAt: String(one?.todosAt || ''), todosFor: String(one?.todosFor || '') });
  const look = one => ({ mission: text(one?.mission), todos: text(plan(one)), kind: one?.kind, began: began(one?.mission) });

  // Key by key: what I changed since `was` is mine, all else is theirs. both(key): changed by either.
  function fields(was, mine, theirs, both) {
    const out = { ...theirs };
    for (const key of new Set([...Object.keys(was), ...Object.keys(mine)])) {
      if (same(mine[key], was[key]) || same(mine[key], theirs[key])) continue;
      const value = same(theirs[key], was[key]) ? mine[key] : both(key);
      if (value === undefined) delete out[key]; else out[key] = value;
    }
    return out;
  }
  // A machine check is only ever set by the person: beside one, "none" is what a milestone without it has.
  const checks = one => one?.check?.type && one.check.type !== 'none';
  // One side ran the check it had, and the other has put another one in its place since: what was found says nothing about that one.
  const found = (was, one, other) => (same(one.lastCheck, was.lastCheck) || same(other.check, was.check) || same(other.check, one.check) ? one
    : { ...one, lastCheck: was.lastCheck, ...(one.lastCheck?.pass ? { status: was.status || 'pending', evidence: was.evidence || '' } : {}) });
  function milestones(was, mine, theirs) {
    const byId = list => new Map((list || []).filter(Boolean).map(one => [one.id, one])), before = byId(was), own = byId(mine), there = byId(theirs);
    const out = [...there].map(([id, now]) => {
      if (!own.has(id)) return now;
      const old = before.get(id) || {}, my = found(old, own.get(id), now), one = found(old, now, own.get(id)), finished = one.status === 'done' && my.status !== 'done' ? one : my;
      return fields(old, my, one, key => (key !== 'check' ? finished : checks(my) ? my : one)[key]);
    });
    return [...out, ...[...own].filter(([id]) => !there.has(id)).map(([, one]) => one)].slice(0, MISSION_MAX_MILESTONES);
  }
  const rounds = (mine, theirs) => [...(theirs || []), ...(mine || []).filter(one => !(theirs || []).some(other => same(one, other)))]
    .sort((a, b) => String(a?.finishedAt || '').localeCompare(String(b?.finishedAt || ''))).slice(-10);
  // Three readings of the task: as it was, as I have it, as the file has it.
  function task(was, mine, theirs) {
    if (same(mine, was) || same(mine, theirs)) return theirs;
    if (same(theirs, was)) return mine;
    if (!mine || !theirs) return theirs || mine;
    if (began(mine) !== began(theirs)) return began(mine) > began(theirs) ? mine : theirs;
    const old = began(was) === began(mine) ? was : {};
    const both = { milestones, resultHistory: (_, a, b) => rounds(a, b), updatedAt: (_, a, b) => later(a, b), changeSeq: (_, a, b) => Math.max(Number(a) || 0, Number(b) || 0) };
    const out = fields(old, mine, theirs, key => (both[key] ? both[key](old[key], mine[key], theirs[key]) : mine[key]));
    const news = [theirs.result, mine.result].filter(one => one && !same(one, old.result));
    const end = news.find(one => one.status === 'stopped' || missionAllDone(out));
    if (end) return { ...out, result: { ...end, ...(end.acceptance ? missionTally(out.milestones || []) : {}) }, ...(end.status === 'stopped' ? { autoMode: 'off' } : {}) };
    // No end, or one that was taken back there. If I thought that there was one, the "off" that came with it goes as well. Not the other way
    // round: whoever wrote an end there has gone by now, and without somebody who goes on "until-done" would show the task as running for good.
    const result = news.length ? null : out.result ?? null;
    return { ...out, result, ...(mine.result && !result ? { autoMode: theirs.autoMode } : {}) };
  }
  const steps = (was, mine, theirs) => (same(mine, was) || same(mine, theirs) ? theirs : same(theirs, was) || mine.todosAt >= theirs.todosAt ? mine : theirs);

  const put = (target, source) => { for (const key of Object.keys(target)) if (!(key in source)) delete target[key]; return Object.assign(target, source); };
  function inPlace(mine, next) {
    if (!mine || !next || mine === next || began(mine) !== began(next)) return next;
    const own = new Map((mine.milestones || []).filter(Boolean).map(one => [one.id, one]));
    return put(mine, { ...next, milestones: (next.milestones || []).map(one => (own.has(one?.id) ? put(own.get(one.id), one) : one)) });
  }

  // What the file says now, told to a copy. Only from inside the write chain: `now` is then the newest there is.
  function take(copy, now, at) {
    const was = seen.get(copy);
    if (!was) return;
    if (now.mission !== was.mission) copy.mission = inPlace(copy.mission, task(JSON.parse(was.mission), copy.mission ?? null, JSON.parse(now.mission)));
    if (now.todos !== was.todos) { const mine = plan(copy), next = steps(JSON.parse(was.todos), mine, JSON.parse(now.todos)); if (!same(next, mine)) Object.assign(copy, next); }
    if (now.kind === 'mission' && was.kind !== now.kind) copy.kind = now.kind;
    // The same as before: the note stays the same object, and saveSession sees by it that its text is still good.
    seen.set(copy, now.mission === was.mission && now.todos === was.todos && now.kind === was.kind ? Object.assign(was, { at }) : { ...now, at });
  }
  return {
    look, take,
    note: (copy, now, at) => { seen.set(copy, { ...now, at }); },
    noted: copy => seen.get(copy),
    // For looking at only (13d view=live): a turn and the head of the file, which was read when `at` was its write number.
    view(copy, head, at) {
      const was = seen.get(copy);
      if (!was || !(at > was.at)) return { ...plan(copy), mission: copy.mission };
      return { ...steps(JSON.parse(was.todos), plan(copy), plan(head)), mission: task(JSON.parse(was.mission), copy.mission, head.mission) };
    },
    // What was changed in one copy, put onto another that was read later. false: another task stands there by now, and nothing was put.
    carry(from, to) {
      if (to.mission && began(to.mission) !== began(from.mission)) return false;
      to.mission = task(JSON.parse(seen.get(from)?.mission || 'null'), from.mission, to.mission);
      return true;
    },
  };
})();
