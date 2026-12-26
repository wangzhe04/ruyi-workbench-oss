#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// A second folder for a thread (plan 171, 多1), at the interface of a real service: who can give it, and what reaches Claude Code and the helpers.
// Only the folder window of Windows is played (lib/pick-folder-preload.js).
//   W  Without the token of the page nothing happens. With it a path in the request counts for nothing: the window opens, and what is picked there counts.
//      One window at a time. A thread that does not exist, and the steward, get none.
//   I  An import that brings the field along, and a thread that a model or a person opens with it, have no second folder.
//   H  A helper of the thread may write there and is told, and a thread that lives in the folder hears of it.
//   G  Its CLAUDE.md and its skills reach a Ruyi thread, marked with the folder; a thread without it hears nothing of them.
//   C  Claude Code is started with --add-dir for it; read only as a rule for its file tools; and it is told so. Its notes come from Ruyi, not from
//      Claude Code's switch for every added folder; a skill there whose name the own folder has too reaches it when switched on; a helper gets the notes.
//   R  It is kept beside the threads, and a deleted thread leaves nothing. (What a real 3.3 does with the file was tried by hand.)
// The rules themselves: unit/second-folder.test.js. The page: second-folder.browser.e2e.js.
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness'), { openLab } = require('./lib/one-folder-lab');
const t = createRunner('SECOND FOLDER'), { ok } = t, ROUTE = '/api/session/second-folder';

async function main() {
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-second-folder-e2e-')), pick = path.join(own, 'pick.json'), argv = path.join(own, 'argv.json'), said = path.join(own, 'stdin.txt'), envs = path.join(own, 'env.json');
  const picks = (at, wait = 0) => fs.writeFileSync(pick, JSON.stringify({ pick: at, wait })), windows = () => (fs.existsSync(pick + '.log') ? fs.readFileSync(pick + '.log', 'utf8').trim().split('\n').length : 0);
  const preload = '--require=' + JSON.stringify(path.join(__dirname, 'lib', 'pick-folder-preload.js').replace(/\\/g, '/'));
  const lab = await openLab({ env: { RUYI_TEST_PICK_FILE: pick, NODE_OPTIONS: preload, WCW_FAKE_CLAUDE: path.join(__dirname, '..', 'ruyi-workbench', 'tools', 'fake-claude.js'), WCW_FAKE_ARGV_CAPTURE: argv, WCW_FAKE_STDIN_CAPTURE: said, WCW_FAKE_ENV_CAPTURE: envs } });
  try {
    const main = lab.project('main'), more = lab.project('more'), other = lab.project('other'), open = async (title, more = {}) => (await lab.api('/api/sessions', { title, cwd: main, ...more })).session.id;
    const say = (sessionId, action, more = {}) => lab.api(ROUTE, { sessionId, action, ...more }), look = sessionId => lab.api(ROUTE + '?sessionId=' + sessionId), one = await open('one');
    picks(more);
    for (const [name, headers] of [['no token', {}], ['a wrong token', { 'x-wcw-token': '0'.repeat(64) }], ['another page', { origin: 'http://example.com', 'sec-fetch-site': 'cross-site' }]]) for (const method of ['GET', 'POST']) {
      const answer = await fetch(lab.address + ROUTE + (method === 'GET' ? '?sessionId=' + one : ''), { method, headers: { 'content-type': 'application/json', ...headers }, ...(method === 'POST' ? { body: JSON.stringify({ sessionId: one, action: 'add', token: '' }) } : {}) });
      ok(answer.status === 403, `W ${name}, ${method}: ${answer.status}`);
    }
    ok(windows() === 0 && (await look(one)).folder === null, 'W no window opened, nothing was given');
    const patched = await lab.api('/api/sessions/' + one, { secondFolder: { path: other, real: other, edit: true }, second: other }, 'PATCH'); ok(patched.status === 200 && (await look(one)).folder === null, 'W changing the thread does not bring one');
    const first = await say(one, 'add', { path: other, folder: other, pick: other, real: other }); ok(first.folder?.path === more && first.folder.edit === true && windows() === 1 && !JSON.stringify(first).includes('"real"'), 'W the path of the request does not count, the pick does: ' + JSON.stringify(first));
    picks(other, 1500); const slow = say(one, 'add'); await lab.until('the window is open', () => windows() === 2); const second = await say(one, 'add'); ok(second.status === 409 && second.error?.code === 'second_folder.window_open' && windows() === 2, 'W one window at a time'); ok((await slow).folder?.path === other, 'W another one takes the place of the first');
    picks(null); ok((await say(one, 'add')).cancelled === true && (await look(one)).folder.path === other, 'W closed without a choice: as before');
    picks(path.parse(main).root); const drive = await say(one, 'add'); ok(drive.status === 409 && drive.error?.code === 'second_folder.drive' && (await look(one)).folder.path === other, 'W a whole drive is refused, and the one before stays');
    const count = windows(); ok((await say('sess_0000000000000000', 'add')).status === 404 && (await say('steward', 'add')).status === 404 && (await say('../config', 'add')).status === 400 && (await say(one, 'edit')).status === 400 && windows() === count, 'W no thread, the steward, an odd name, an unknown action: no window');
    picks(more); await say(one, 'add');

    const field = { path: other, real: other, edit: true }, imported = await open('imported', { messages: [{ role: 'user', content: 'hi' }], secondFolder: field, id: one }), plain = await open('plain', { secondFolder: field });
    ok((await look(imported)).folder === null && (await look(plain)).folder === null && imported !== one, 'I neither an import nor a new thread brings one along');
    lab.plan.tries = [{ call: ['file_write', { path: path.join(more, 'by-another.txt'), content: 'x' }] }]; const default_ = await lab.api('/api/config', { permissionMode: 'acceptEdits' }); ok(default_.status === 200, 'I files without asking, commands not');
    const stranger = lab.turn(main, 'tries', 'tries'); await stranger.done; ok(!fs.existsSync(path.join(more, 'by-another.txt')) && lab.steps.tries?.[0]?.result?.ok === false, 'I another thread in the same folder may not write there');

    lab.plan.lives = [{ call: ['file_read', { path: 'a.txt' }] }, { call: ['file_read', { path: 'a.txt' }], after: () => lab.there('helper-done') }, { call: ['file_read', { path: 'a.txt' }] }]; lab.plan.helps = [{ call: ['file_write', { path: path.join(more, 'by-helper.txt'), content: 'helper' }], after: () => lab.steps.lives?.[0]?.answeredAt }];
    const lives = lab.turn(more, 'lives', 'lives'); await fetch(lab.address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': lab.token() }, body: JSON.stringify({ sessionId: one, cwd: main, message: 'CREW ' + JSON.stringify({ nodes: [{ id: 'helps', task: 'MARK helps', toolTier: 'edit' }] }) }) }).then(answer => answer.text());
    ok(fs.existsSync(path.join(more, 'by-helper.txt')), 'H a helper of the thread writes there: ' + JSON.stringify(lab.steps.helps)); lab.raise('helper-done'); await lives.done;
    const asked = mark => lab.fake.requests.filter(request => request.tools?.length && JSON.stringify(request.messages).includes('MARK ' + mark) && !JSON.stringify(request.messages).includes('CREW ')).map(request => JSON.stringify(request.messages));
    ok(asked('helps').some(text => text.includes('第二个文件夹：')), 'H the helper is told of it'); ok(asked('lives').some(text => /other conversations have just changed/.test(text) && text.includes('by-helper.txt')), 'H the thread that lives there hears of the file');
    ok(!asked('lives').some(text => text.includes('第二个文件夹：')), 'H and is told nothing of folders that are not its own');

    fs.writeFileSync(path.join(more, 'CLAUDE.md'), 'NOTES-OF-MORE @./a.txt'); fs.mkdirSync(path.join(more, '.ruyi', 'skills', 'theirs'), { recursive: true });
    fs.writeFileSync(path.join(more, '.ruyi', 'skills', 'theirs', 'SKILL.md'), '---\nname: theirs\ndescription: SKILL-OF-MORE\n---\nDO-IT-THEIR-WAY\n');
    const library = async sessionId => (await lab.api('/api/skills?cwd=' + encodeURIComponent(main) + '&sessionId=' + sessionId)).skills.filter(skill => skill.id === 'theirs');
    ok((await library(one))[0]?.source === 'second-folder' && !(await library(plain)).length && !(await library('../x')).length, 'G the library of this thread lists its skill, no other thread');
    ok((await lab.api('/api/session/skills', { sessionId: one, skills: ['theirs'] })).skills?.[0]?.source === 'second-folder', 'G it can be switched on for the thread');
    const sentFor = async (sessionId, mark) => { const from = lab.fake.requests.length; await (await fetch(lab.address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': lab.token() }, body: JSON.stringify({ sessionId, cwd: main, message: 'MARK ' + mark }) })).text(); return JSON.stringify(lab.fake.requests.slice(from).filter(request => request.tools?.length).map(request => request.messages)); };
    let sent = await sentFor(one, 'with-notes'); ok(sent.includes('NOTES-OF-MORE') && sent.includes('DO-IT-THEIR-WAY') && sent.includes(JSON.stringify(more).slice(1, -1)), 'G notes and skill reach the model, with their folder');
    sent = await sentFor(plain, 'no-notes'); ok(sent.length > 2 && !sent.includes('NOTES-OF-MORE') && !sent.includes('DO-IT-THEIR-WAY'), 'G a thread without the folder gets neither');

    for (const [at, body] of [[main, 'BODY-OF-OWN'], [more, 'BODY-OF-THEIRS']]) { fs.mkdirSync(path.join(at, '.claude', 'skills', 'deploy'), { recursive: true }); fs.writeFileSync(path.join(at, '.claude', 'skills', 'deploy', 'SKILL.md'), '---\nname: deploy\ndescription: steps\n---\n' + body + '\n'); }
    const claude = await open('claude', { engineRoute: { engine: 'claude', model: 'fake' } }), runs = async () => { fs.rmSync(argv, { force: true }); fs.rmSync(said, { force: true }); await (await fetch(lab.address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': lab.token() }, body: JSON.stringify({ sessionId: claude, cwd: main, message: 'hello' }) })).text(); const args = JSON.parse(fs.readFileSync(argv, 'utf8')); return { dirs: args.flatMap((arg, i) => arg === '--add-dir' ? [args[i + 1]] : []), denied: args[args.indexOf('--disallowedTools') + 1] || '', guides: JSON.parse(fs.readFileSync(envs, 'utf8')).CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD, told: fs.existsSync(said) ? fs.readFileSync(said, 'utf8').replace(/\\+/g, '\\') : '' }; };
    let seen = await runs(); ok(!seen.dirs.includes(more) && !/第二个文件夹|NOTES-OF-MORE/.test(seen.told) && seen.guides === null, 'C without one nothing is said'); await say(claude, 'add'); seen = await runs(); ok(seen.guides === null && seen.told.includes('NOTES-OF-MORE @\u200b./a.txt') && seen.dirs.includes(main) && seen.dirs.includes(more) && !/Edit\(/.test(seen.denied) && seen.told.includes('第二个文件夹：' + more), 'C it gets the folder and hears of it: ' + JSON.stringify(seen.dirs));
    await lab.api('/api/session/skills', { sessionId: claude, skills: ['deploy-folder2'] }); seen = await runs(); ok(seen.told.includes('BODY-OF-THEIRS') && !seen.told.includes('BODY-OF-OWN'), 'C the skill switched on there reaches it, though the own folder has one of that name');
    const boss = await open('boss'); await say(boss, 'add'); fs.rmSync(said, { force: true }); await (await fetch(lab.address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': lab.token() }, body: JSON.stringify({ sessionId: boss, cwd: main, message: 'CREW ' + JSON.stringify({ nodes: [{ id: 'cli', task: 'HELPER-TASK', engine: 'claude', toolTier: 'read' }] }) }) })).text(); const helper = fs.existsSync(said) ? fs.readFileSync(said, 'utf8') : ''; ok(helper.includes('HELPER-TASK') && helper.includes('NOTES-OF-MORE') && JSON.parse(fs.readFileSync(envs, 'utf8')).CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD === null, 'C a helper run by Claude Code gets the notes: ' + helper.slice(0, 160));
    await say(claude, 'read_only'); seen = await runs(); ok(seen.dirs.includes(more) && /Edit\(\/\/[^)]*\/more\/\*\*\)/.test(seen.denied) && /第二个文件夹：[^\n]*只能看/.test(seen.told), 'C read only: a rule for its file tools: ' + seen.denied.slice(-160)); await say(claude, 'remove'); seen = await runs(); ok(!seen.dirs.includes(more) && seen.guides === null && !/Edit\(/.test(seen.denied), 'C taken away: gone with the next message');

    const file = path.join(lab.data, 'sessions', '_second-folders-v1.json'), kept = JSON.parse(fs.readFileSync(file, 'utf8')); ok(kept.threads[one]?.path === more && !kept.threads[imported], 'R it is kept beside the threads: ' + Object.keys(kept.threads).length);
    ok(!JSON.stringify(await lab.api('/api/sessions')).includes('_second-folders') && !fs.readFileSync(path.join(lab.data, 'sessions', one + '.json'), 'utf8').includes('by-another'), 'R the list of threads does not show it as one');
    const gone = await lab.api('/api/sessions/' + one, undefined, 'DELETE'); ok(gone.status === 200, 'R deleted'); await lab.until('nothing is left of it', () => !JSON.parse(fs.readFileSync(file, 'utf8')).threads[one]); ok((await look(one)).status === 404, 'R a deleted thread leaves nothing');
    ok(!lab.errors.length && !lab.fake.errors.length, 'the script of the model ran through: ' + [...lab.errors, ...lab.fake.errors.map(error => error.message)].join('; '));
  } finally { await lab.close(); fs.rmSync(own, { recursive: true, force: true }); }
}
main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
