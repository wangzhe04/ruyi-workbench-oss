'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: threads in one folder hear which files another one has just changed (plan 171, 说1). Real service, scripted model.
//   N  A thread that is running hears it with its next request, behind the last message; only the path, and not the writer himself. There the line stays:
//      every later request has it at the same place, so that it begins like the one before.
//   T  A thread that rests hears it with the next message of the person; nobody is woken by it.
//   X  With the setting off no request says anything of the kind.
const { createRunner } = require('./lib/harness');
const { openLab } = require('./lib/one-folder-lab');
const t = createRunner('FOLDER NEWS');
const { ok } = t;
const NEWS = /other conversations have just changed in this folder/, CONTENT = 'ONLY-THE-WRITER-KNOWS-THIS';

async function main() {
  const lab = await openLab(), read = { call: ['file_read', { path: 'a.txt' }] };
  // The requests of a thread, known by its mark.
  const sent = mark => lab.fake.requests.filter(request => request.tools?.length && (request.messages || []).some(message => message.role === 'user' && JSON.stringify(message.content).includes('MARK ' + mark)));
  const saysNews = request => request.messages.filter(message => NEWS.test(typeof message.content === 'string' ? message.content : JSON.stringify(message.content || '')));
  try {
    const cwd = lab.project('news');
    lab.plan.reader = [read, { ...read, after: () => lab.there('reader-go') }, read];
    lab.plan.writer = [{ call: ['file_write', { path: 'src/new.js', content: CONTENT }], after: () => lab.steps.reader?.[1] || lab.steps.reader?.[0]?.answeredAt }];
    const reader = lab.turn(cwd, 'reader', 'reads'), writer = lab.turn(cwd, 'writer', 'writes'); await writer.done; lab.raise('reader-go'); await reader.done;
    const all = sent('reader'), from = all.findIndex(request => saysNews(request).length), heard = all.slice(from).map(saysNews);
    ok(from > 0 && heard.every(rows => rows.length === 1 && rows[0].content === heard[0][0].content), 'N from one request of the reading thread on each has the line once: ' + JSON.stringify([from, all.length, ...new Set(heard.map(rows => rows.map(row => row.content.slice(-200)).join(' | ')))]));
    ok(from > 0 && heard[0][0] === all[from].messages.at(-1) && /src\/new\.js/.test(heard[0][0].content), 'N first behind the last message, with the path');
    ok(from > 0 && all.length > from + 1 && JSON.stringify(all[from + 1].messages.slice(1, all[from].messages.length)) === JSON.stringify(all[from].messages.slice(1)), 'N the next request begins like this one');
    ok(sent('reader').every(request => !JSON.stringify(request.messages).includes(CONTENT)), 'N and without the content'); ok(sent('writer').every(request => !saysNews(request).length), 'N the writer hears nothing of himself');

    const before = lab.fake.requests.length;
    lab.plan.again = [{ call: ['file_write', { path: 'later.js', content: CONTENT }] }]; const again = lab.turn(cwd, 'again', 'writes later'); await again.done; await lab.wait(1500);
    ok(lab.fake.requests.slice(before).every(request => !JSON.stringify(request.messages).includes('MARK reader')), 'T the resting thread is not woken');
    lab.plan.goon = [null, null, null, read];   // behind the three answers that the thread has already
    const response = await fetch(lab.address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': lab.token() }, body: JSON.stringify({ sessionId: reader.id, cwd, message: 'MARK goon' }), signal: AbortSignal.timeout(60000) }); await response.text();
    const about = request => saysNews(request).filter(message => /later\.js/.test(JSON.stringify(message.content))).length, goon = sent('goon'); ok(goon.length > 1 && about(goon[0]) === 1 && /later\.js/.test(JSON.stringify(goon[0].messages.at(-1).content)), 'T it hears it with the next message'); ok(goon.every(request => about(request) === 1), 'T once');

    const config = await lab.api('/api/config', { folderNewsV1: false }); ok(config.status === 200, 'X the setting is saved');
    const quiet = lab.project('quiet'), sofar = lab.fake.requests.length;
    lab.plan.r2 = [read, { ...read, after: () => lab.there('r2-go') }]; lab.plan.w2 = [{ call: ['file_write', { path: 'q.js', content: CONTENT }], after: () => lab.steps.r2?.[0]?.answeredAt }];
    const r2 = lab.turn(quiet, 'r2', 'reads'), w2 = lab.turn(quiet, 'w2', 'writes'); await w2.done; lab.raise('r2-go'); await r2.done;
    ok(lab.fake.requests.slice(sofar).every(request => !NEWS.test(JSON.stringify(request.messages))), 'X nobody hears anything');
    ok(!lab.errors.length && !lab.fake.errors.length, 'the script of the model ran through: ' + [...lab.errors, ...lab.fake.errors.map(error => error.message)].join('; '));
  } finally { await lab.close(); }
}
main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
