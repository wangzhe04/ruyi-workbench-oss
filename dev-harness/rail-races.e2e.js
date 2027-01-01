'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: two requests at one moment, as two windows send them (4.0, the list on the left). Real service, scripted model: a round runs until it is told to go on.
//   D  Delete several: a thread that began to run is not stopped and not deleted, whenever the two requests meet. Either the round has begun and the thread
//      stays, or the thread is gone and no round begins. Who presses delete on a running thread itself means it.
//   M  Move a thread that runs, and take it back at once: it holds now, and nothing of it comes back when the round ends. Two moves at once leave the thread
//      and the lists of both tasks saying the same.
//   A  Put away while another window pins the thread, and while it begins to run: neither takes the other back, and what runs is in the list.
// RUYI_TEST_SERVER_JS (lib/one-folder-lab.js): the server from before, where D, M and the last of A fail. (The moments of A that the
// clock seldom meets are held still in unit/thread-archive.test.js.)
const { createRunner } = require('./lib/harness');
const { openLab } = require('./lib/one-folder-lab');
const t = createRunner('RAIL RACES');
const { ok } = t;
const MOMENTS = [0, 4, 12, 30, 90], ROUNDS = 3;

async function main() {
  const lab = await openLab({ prefix: 'ruyi-rail-races-' });
  try {
    const cwd = lab.project('races'), say = (got, want) => JSON.stringify(got) === JSON.stringify(want);
    let made = 0;
    const thread = async title => (await lab.api('/api/sessions', { title, cwd })).session.id;
    const there = async id => (await lab.api('/api/sessions/' + id)).session;
    const remove = (id, more = { resting: true }) => lab.api('/api/sessions/' + id, more, 'DELETE');
    // A round in this thread. It asks for a file and goes on only when it is told to; began says whether the service took it on.
    function round(id) {
      const mark = 'r' + (made += 1); lab.plan[mark] = [{ call: ['file_read', { path: 'a.txt' }], after: () => lab.there(mark + '-go') }];
      const row = { began: false, over: null, refused: '', mark, go: () => lab.raise(mark + '-go') };
      row.over = (async () => {
        const response = await fetch(lab.address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': lab.token() }, body: JSON.stringify({ sessionId: id, cwd, message: 'MARK ' + mark }), signal: AbortSignal.timeout(90000) });
        let text = ''; const words = new TextDecoder(); for await (const part of response.body) { text += words.decode(part, { stream: true }); if (/"type":"session"/.test(text)) row.began = true; }
        if (!row.began) row.refused = text.slice(0, 300); row.text = text;
      })();
      row.over.catch(() => {});
      return row;
    }

    // ── D ──
    const seen = { kept: 0, gone: 0 }, wrong = [];
    for (const first of ['round', 'delete']) for (const moment of MOMENTS) for (let n = 0; n < ROUNDS; n += 1) {
      const id = await thread('resting ' + moment); let run, answer;
      if (first === 'round') { run = round(id); await lab.wait(moment); answer = await remove(id); } else { const gone = remove(id); await lab.wait(moment / 6); run = round(id); answer = await gone; }
      const name = [first, moment, n, answer.status, answer.error?.code || answer.code || ''].join(' ');
      if (answer.status === 409) {
        await lab.until('the round begins', () => run.began); run.go(); await run.over; const now = await there(id);
        if (!now || !now.messages.some(one => one.role === 'assistant' && /finished/.test(one.content)) || !/session\.at_work/.test(JSON.stringify(answer))) wrong.push(name + ': kept, but not whole'); else seen.kept += 1;
      } else {
        run.go(); await run.over;
        if (run.began || await there(id)) wrong.push(name + ': a round that had begun was stopped, or the thread is still there'); else seen.gone += 1;
      }
    }
    ok(!wrong.length, 'D a round that has begun is never deleted with its thread: ' + JSON.stringify([seen, wrong.slice(0, 4), wrong.length]));
    ok(seen.kept > 2 && seen.gone > 2, 'D both orders came up: ' + JSON.stringify(seen));

    const went = await thread('went on'); let more = round(went); more.go(); await more.over;
    const late = await remove(went, { resting: true, turnSeq: 0 }); ok(late.status === 409 && /session\.went_on/.test(JSON.stringify(late)) && (await there(went))?.turnSeq === 1, 'D a round that ran from beginning to end since the page looked: the thread stays: ' + JSON.stringify(late).slice(0, 200));
    ok((await remove(went, { resting: true, turnSeq: 1 })).status === 200 && !await there(went), 'D known to the page and resting: it is deleted');
    const meant = await thread('meant'); more = round(meant); await lab.until('it runs', () => more.began);
    ok((await remove(meant, {})).status === 200 && !await there(meant), 'D deleted on purpose while it runs: as ever'); await more.over;

    // ── M ──
    const task = async title => (await lab.api('/api/missions', { title, cwd })).mission.missionId, belongs = (mission, body) => lab.api('/api/missions/' + mission + '/threads', body);
    const a = await task('task A'), b = await task('task B'), moving = await thread('moving'); more = round(moving); await lab.until('it runs', () => more.began);
    const into = await belongs(b, { action: 'attach', sessionId: moving }), now = await there(moving), back = await belongs(b, { action: 'detach', sessionId: moving });
    ok(into.changed === true && into.previousMissionId === moving && now.missionId === b, 'M it is moved at once, while it runs, and says where it was: ' + JSON.stringify([into.changed, into.previousMissionId === moving, now.missionId === b]));
    more.go(); await more.over; await lab.wait(600); const after = await there(moving);
    ok(back.changed === true && after.missionId === moving && say(back.mission.sessionIds, []), 'M taken back at once, and it stays so when the round is over: ' + JSON.stringify([back.changed, after.missionId === moving, back.mission?.sessionIds]));
    const apart = [];
    for (let n = 0; n < 6; n += 1) {
      const id = await thread('two at once ' + n); await Promise.all([belongs(a, { action: 'attach', sessionId: id }), belongs(b, { action: 'attach', sessionId: id }), ...(n % 2 ? [belongs(a, { action: 'detach', sessionId: id })] : [])]);
      const head = (await there(id)).missionId, [inA, inB] = await Promise.all([a, b].map(async mission => (await belongs(mission, { action: 'detach', sessionId: 'sess_nobody_here' })).status === 404 && (await lab.api('/api/missions/' + mission, {}, 'PATCH')).mission.sessionIds.includes(id)));
      if (inA !== (head === a) || inB !== (head === b)) apart.push([n, head, inA, inB]);
    }
    ok(!apart.length, 'M two moves at once: the thread and the lists of both tasks say the same: ' + JSON.stringify(apart));
    const other = await thread('somebody else moved it'); await belongs(b, { action: 'attach', sessionId: other }); await belongs(a, { action: 'attach', sessionId: other });
    ok((await belongs(b, { action: 'detach', sessionId: other })).changed === false && (await belongs(b, { action: 'attach', sessionId: other, from: b })).changed === false && (await there(other)).missionId === a, 'M taking back a move does not undo what another window did since');
    const empty = await task('made for a move'), full = await belongs(a, { action: 'dissolve' }); ok(full.dissolved === false && (await belongs(empty, { action: 'dissolve' })).dissolved === true && (await belongs(empty, { action: 'detach', sessionId: other })).status === 404, 'M a new task that stayed empty goes again, one with a thread in it does not');

    // A task is taken apart while a thread comes into it; a thread is deleted on its way from one task to another.
    const nowhere = [], ghosts = [];
    for (let n = 0; n < 12; n += 1) {
      const id = await thread('comes ' + n), fresh = await task('taken apart ' + n), pair = [() => belongs(fresh, { action: 'attach', sessionId: id }), () => belongs(fresh, { action: 'dissolve' })]; if (n % 2) pair.reverse();
      const first = pair[0](); await lab.wait(n % 4); await Promise.all([first, pair[1]()]); const head = (await there(id)).missionId, exists = (await belongs(fresh, { action: 'detach', sessionId: id })).status !== 404;
      if (head === fresh && !exists) nowhere.push(n);
    }
    ok(!nowhere.length, 'M a thread never goes into a task that is not there any more: ' + JSON.stringify(nowhere));
    for (let n = 0; n < 12; n += 1) {
      const id = await thread('leaves ' + n); await belongs(a, { action: 'attach', sessionId: id }); const moved = belongs(b, { action: 'attach', sessionId: id }); await lab.wait(n * 1.5); await Promise.all([moved, remove(id, {})]);
    }
    for (const mission of [a, b]) { const { sessionIds } = (await lab.api('/api/missions/' + mission, {}, 'PATCH')).mission; for (const id of sessionIds) if (!await there(id)) ghosts.push(id); }
    ok(!ghosts.length, 'M a thread that was deleted on its way is in the list of no task: ' + JSON.stringify(ghosts));
    const named = await task('made and named'); await lab.api('/api/missions/' + named, { title: 'a name of its own' }, 'PATCH');
    ok((await belongs(named, { action: 'dissolve', title: 'made and named' })).dissolved === false && (await belongs(named, { action: 'dissolve', title: 'a name of its own' })).dissolved === true, 'M a task that got another name since stays');

    // ── A ──
    const put = (ids, archived = true) => lab.api('/api/session/archive', { sessionIds: ids, archived }), list = async () => (await lab.api('/api/missions?limit=200&archived=apart')).missions.map(row => row.sessionId), lost = [];
    for (let n = 0; n < 12; n += 1) {
      const id = await thread('pinned in another window ' + n), pin = () => lab.api('/api/sessions/' + id, { pinned: true }, 'PATCH'), both = n % 2 ? [pin(), put([id])] : [put([id]), pin()]; await Promise.all(both);
      const head = await there(id); if (!head.pinned || !Number.isSafeInteger(head.archivedTurnSeq) || (await list()).includes(id)) lost.push([n, head.pinned, head.archivedTurnSeq]);
    }
    ok(!lost.length, 'A put away and pinned at one moment: both hold: ' + JSON.stringify(lost));
    const unseen = [];
    for (const moment of MOMENTS) for (const first of ['round', 'archive']) {
      const id = await thread('begins ' + moment), early = first === 'archive' ? put([id]) : null; const run = round(id); await lab.wait(moment); const answer = await (early || put([id]));
      await lab.until('the round begins', () => run.began); if (!(await list()).includes(id)) unseen.push([first, moment, 'while it runs', answer.done, answer.left]);
      run.go(); await run.over; if (!(await list()).includes(id)) unseen.push([first, moment, 'afterwards', answer.done, answer.left]);
    }
    ok(!unseen.length, 'A a thread that begins to run is in the list, whatever came first: ' + JSON.stringify(unseen));
    const mine = await thread('mine'), theirs = await thread('theirs'); await put([theirs]); const two = await put([theirs, mine]);
    ok(say([two.done, two.same, two.left], [[mine], [theirs], []]), 'A what another window had put away is not among what this one did: ' + JSON.stringify([two.done, two.same, two.left]));
    ok(!lab.errors.length && !lab.fake.errors.length, 'the script of the model ran through: ' + [...lab.errors, ...lab.fake.errors.map(error => error.message)].join('; '));
  } finally { await lab.close(); }
}
main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
