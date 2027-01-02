'use strict';
// Undo in the second folder of a thread (plan 171, multi 3): what a command or Claude Code changed there can be taken back like in the own folder. Who else
// works there costs only the undo there. Each file is recorded once, also when a link leads from one folder into the other. Both folders have one limit of time,
// and the page says what it did not cover. What changed there without a sign that this turn did it can be the work of the person: it is on the list, but an undo of
// the whole turn leaves it alone. Real tool calls, real reservations, the real end of a turn and the real undo; no service and no model.
// The rules of the folder itself: second-folder.test.js. The page with a mouse: second-folder-undo.browser.e2e.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const { openFolderTurns, duringCliCall } = require('../lib/folder-turns');
const lab = openFolderTurns({ more: ['SecondFolder', 'journalReadIndex', 'worksInFolders'] }), { I, folder, raise, until, turn, there, read, write } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(I.__eval('workspaceAttributionOwners').size, 0, 'nobody stays registered'); lab.close(); });
const WINDOWS = { skip: process.platform !== 'win32' && 'PowerShell and the paths of Windows' };
const NAMES = ['a.js', 'b.js', 'c.js'], fill = dir => { for (const name of NAMES) write(dir, name, 'old'); return dir; }, project = name => fill(folder(name));
const git = (dir, ...args) => cp.execFileSync('git', ['-C', dir, '-c', 'user.name=U', '-c', 'user.email=u@example.invalid', '-c', 'core.autocrlf=false', ...args], { windowsHide: true, stdio: 'pipe' });
const commit = dir => { git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'start'); return dir; };
const texts = dir => NAMES.map(name => (fs.existsSync(path.join(dir, name)) ? read(dir, name) : null));
const js = (at, text = 'new') => `fs.writeFileSync(${JSON.stringify(at)},${JSON.stringify(text)})`, all = (...rows) => rows.join(';');
const runs = async (who, name, then) => { const running = who.command(name, then); await until(name, () => there(name)); raise(name + '-go'); assert.equal((await running).ok, true, name); };
// What the page gets, without the places: [folder, name, op, can be taken back]
const rows = (summary, places) => summary.filesChanged.map(row => [Object.keys(places).find(key => path.dirname(row.path) === places[key]) || path.dirname(row.path), path.basename(row.path), row.op, row.revertible]).sort();
const undoOne = async (id, summary, name, dir) => (await I.journalRollback(id, 1, summary.filesChanged.find(row => path.basename(row.path) === name && path.dirname(row.path) === dir).entrySeq)).ok;
// What the stream of Claude Code tells: a call and that it came back. work: what Claude Code does meanwhile.
const hears = I.__eval('typeof cliWorksInSecond === "function" ? cliWorksInSecond : () => () => {}');
async function claude(a, name, input, work, back = {}) {
  const over = hears(a.session, a.config, { name, input });
  if (work) await duringCliCall(work);
  over(back);
}
const later = ms => new Promise(go => setTimeout(go, ms)), unclear = summary => (summary.unclear?.files || []).map(file => path.basename(file)).sort();
const undo = async id => { const { ok, reverted = [], failed = [] } = await I.journalRollback(id, 1); return { ok, back: reverted.length, failed: failed.map(row => path.basename(row.path) + ': ' + row.reason) }; };

test('what a command changed, made and deleted in the second folder can be taken back, with the own folder, each file once', async () => {
  for (const [name, kind] of [['plain', dir => dir], ['git', commit]]) {
    const own = kind(project(name)), more = kind(project(name + '-more')), id = 'sess_two_' + name; let summary;
    await turn(id, own, async a => {
      await runs(a, id, all(js('a.js'), js(path.join(more, 'a.js')), js(path.join(more, 'made.js')), `fs.rmSync(${JSON.stringify(path.join(more, 'b.js'))})`));
      assert.equal((await a.call('file_write', { path: path.join(more, 'c.js'), content: 'by the file tool' })).ok, true);
      summary = await a.sum();
    }, { second: more });
    assert.deepEqual(rows(summary, { own, more }), [['more', 'a.js', 'modify', true], ['more', 'b.js', 'delete', true], ['more', 'c.js', 'modify', true], ['more', 'made.js', 'create', true], ['own', 'a.js', 'modify', true]], name);
    assert.deepEqual([summary.withheld, summary.withheldIn, summary.notOurs, summary.notRecorded], [undefined, undefined, undefined, undefined]);
    assert.deepEqual(await undo(id), { ok: true, back: 5, failed: [] }, name); assert.deepEqual([texts(own), texts(more), fs.existsSync(path.join(more, 'made.js'))], [['old', 'old', 'old'], ['old', 'old', 'old'], false], name);
  }
});

test('without a second folder nothing there is recorded; one that is only for reading neither, also when the person makes it so in the middle', async () => {
  for (const [name, prepare, during] of [['none', null, null], ['read', id => I.SecondFolder.readOnly(id), null], ['middle', null, id => I.SecondFolder.readOnly(id)]]) {
    const own = project(name), more = project(name + '-more'), id = 'sess_only_' + name; let summary;
    if (name !== 'none') { await I.SecondFolder.add(id, more); await prepare?.(id); }
    await turn(id, own, async a => { await runs(a, id, all(js('a.js'), js(path.join(more, 'a.js')))); await during?.(id); summary = await a.sum(); });
    assert.deepEqual(rows(summary, { own, more }), [['own', 'a.js', 'modify', true]], name); assert.deepEqual([(await undo(id)).ok, read(own, 'a.js'), read(more, 'a.js')], [true, 'old', 'new'], name);
  }
  // It lies in the own folder, or a link in the own folder leads there: still only for reading.
  const own = commit(project('around')), within = path.join(own, 'fixed'), beside = project('fixed-beside'); fs.mkdirSync(within); fill(within); fs.symlinkSync(beside, path.join(own, 'lib'), 'junction');
  for (const [n, more] of [within, beside].entries()) {
    const id = 'sess_fixed_' + n; let summary; await I.SecondFolder.add(id, more); await I.SecondFolder.readOnly(id);
    await turn(id, own, async a => { await runs(a, id, all(js('a.js'), js(path.join(more, 'a.js')))); summary = await a.sum(); });
    assert.ok(!summary.filesChanged.some(row => row.revertible && path.dirname(row.path) !== own), JSON.stringify(summary.filesChanged)); await undo(id); assert.deepEqual([read(own, 'a.js'), read(more, 'a.js')], ['old', 'new']);
  }
});

test('another thread works in one of the two folders: only the undo there is withheld, and the page says where', async () => {
  for (const [name, options, does] of [['command', {}, (b, at) => runs(b, 'beside-' + path.basename(at), js('c.js', 'of B'))], ['claude', { unseen: 'program' }, async () => {}]]) for (const busy of ['more', 'own']) {
    const own = project(name + busy), more = project(name + busy + '-more'), places = { own, more }, id = `sess_beside_${name}_${busy}`; let summary;
    await turn(id, own, async a => {
      await turn(id + '_b', places[busy], async b => { await does(b, places[busy]); }, options);
      await runs(a, id, all(js('a.js'), js(path.join(more, 'a.js')))); summary = await a.sum();
    }, { second: more });
    const free = busy === 'more' ? 'own' : 'more', shown = rows(summary, places);
    assert.ok(shown.some(row => row[0] === free && row[1] === 'a.js' && row[3] === true), name + busy + JSON.stringify(shown)); assert.ok(!shown.some(row => row[0] === busy && row[3]), name + busy + JSON.stringify(shown));
    assert.deepEqual(summary.withheldIn, [path.basename(places[busy])]); assert.equal(summary.withheld, busy === 'own' ? 'shared_folder' : undefined);
    await undo(id); assert.deepEqual([read(places[free], 'a.js'), read(places[busy], 'a.js')], ['old', 'new'], name + busy);
    if (name === 'command') assert.equal(read(places[busy], 'c.js'), 'of B');
  }
});

test('a thread that has the same second folder may write there without naming it: nobody takes that for his own', async () => {
  const own = project('first'), more = project('both-more'), beside = project('other'); let first, lives;
  fs.writeFileSync(path.join(beside, 'sync.js'), `const fs=require('fs');const at=fs.readFileSync('where.txt','utf8');fs.writeFileSync(at+'/c.js','of the other one')`); fs.writeFileSync(path.join(beside, 'where.txt'), more);
  await turn('sess_same_a', own, a => turn('sess_same_lives', more, b => turn('sess_same_c', beside, async c => {
    await runs(c, 'same-c', `require(${JSON.stringify(path.join(beside, 'sync.js'))})`); assert.equal(read(more, 'c.js'), 'of the other one');
    await runs(a, 'same-a', js(path.join(more, 'a.js'))); await runs(b, 'same-b', js('b.js')); first = await a.sum(); lives = await b.sum();
  }, { second: more })), { second: more });
  assert.deepEqual([first.withheldIn, first.filesChanged.some(row => row.revertible)], [[path.basename(more)], false]); assert.deepEqual([lives.withheld, lives.filesChanged.some(row => row.revertible)], ['shared_folder', false]);
  await undo('sess_same_a'); await undo('sess_same_lives'); assert.deepEqual(texts(more), ['new', 'new', 'of the other one']);
});

test('nobody loses the undo because a neighbour only has the folder, or reads there; what others store by name is left out and named', async () => {
  const own = project('names'), more = project('names-more'); let summary, lives;
  await turn('sess_names', own, a => turn('sess_names_b', more, async b => {
    assert.notEqual((await b.call('file_read', { path: 'c.js' })).ok, false); assert.equal((await b.call('file_write', { path: 'c.js', content: 'of B' })).ok, true);
    await runs(b, 'names-b', js('b.js', 'of B')); lives = await b.sum();
  }), { second: more });
  assert.deepEqual([lives.withheld, lives.filesChanged.map(row => row.revertible)], [undefined, [true, true]], 'the neighbour did nothing');
  fill(more);
  await turn('sess_named', own, a => turn('sess_named_b', more, async b => {
    assert.notEqual((await b.call('file_read', { path: 'c.js' })).ok, false); assert.equal((await b.call('file_write', { path: 'c.js', content: 'of B' })).ok, true);
    await runs(a, 'named-a', js(path.join(more, 'a.js'))); summary = await a.sum();
  }), { second: more });
  assert.deepEqual(rows(summary, { own, more }), [['more', 'a.js', 'modify', true]]); assert.deepEqual([summary.notOurs, summary.withheldIn], [{ files: [path.basename(more) + '/c.js'] }, undefined]);
  await undo('sess_named'); assert.deepEqual(texts(more), ['old', 'old', 'of B']);
});

test('one folder inside the other, or a link from one into the other: each file is recorded once and comes back', async () => {
  const link = (from, to) => fs.symlinkSync(to, from, 'junction');
  const inside = commit(project('outer')), within = path.join(inside, 'part'); fs.mkdirSync(within); fill(within);
  const linked = commit(project('linked')), beside = project('beside'); link(path.join(linked, 'lib'), beside);   // git goes through it
  const back = project('back'), goes = commit(project('goes')); link(path.join(goes, 'home'), back);
  const whole = commit(project('whole')), nested = path.join(whole, 'its-own-git'), built = path.join(whole, 'dist'); for (const dir of [nested, built]) { fs.mkdirSync(dir); fill(dir); } commit(nested);   // the listing of the own folder leaves both out
  const real = project('real'), away = project('away'), alias = path.join(lab.work, 'alias'); link(alias, real);
  for (const [name, own, more, places] of [['inside', inside, within, { more: within }], ['nested', whole, nested, { more: nested }], ['built', whole, built, { more: built }], ['linked', linked, beside, { more: beside }], ['goes', back, goes, { own: back, more: goes }], ['alias', alias, away, { own: real, more: away }]]) {
    const id = 'sess_once_' + name; let summary;
    await turn(id, own, async a => {
      await runs(a, id, all(...Object.values(places).map(at => js(path.join(at, 'a.js'))))); assert.equal((await a.call('file_write', { path: path.join(own, 'c.js'), content: 'tool' })).ok, true);
      summary = await a.sum();
    }, { second: more });
    const seen = (await I.journalReadIndex(id)).map(row => fs.realpathSync.native(row.path).toLowerCase());
    assert.deepEqual(seen.sort(), [...new Set(seen)], name + ' twice'); for (const at of Object.values(places)) assert.ok(seen.includes(path.join(at, 'a.js').toLowerCase()), name);
    assert.ok(summary.filesChanged.every(row => row.revertible)); const undone = await undo(id); assert.deepEqual(undone.failed, [], name);
    for (const at of [...Object.values(places), own]) assert.deepEqual(texts(at), ['old', 'old', 'old'], name);
  }
});

test('an undo leaves alone what somebody wrote after the turn, and a turn that ran nothing takes nothing of the person for its own', async () => {
  const own = project('later'), more = project('later-more');
  await turn('sess_later', own, async a => { await runs(a, 'later', all(js(path.join(more, 'a.js')), js(path.join(more, 'b.js')))); await a.sum(); }, { second: more });
  write(more, 'a.js', 'of the person, later'); const back = await undo('sess_later'); assert.match(back.failed.join(), /^a\.js: workspace_file_changed/); assert.deepEqual(texts(more), ['of the person, later', 'old', 'old']);
  let quiet;
  await turn('sess_quiet', own, async a => { await a.call('file_read', { path: path.join(more, 'a.js') }); write(more, 'b.js', 'of the person, meanwhile'); quiet = await a.sum(); }, { second: more });
  assert.deepEqual(quiet.filesChanged, []); assert.equal((await undo('sess_quiet')).ok, false); assert.equal(read(more, 'b.js'), 'of the person, meanwhile');
});

test('what the person changes in the second folder while the turn works in its own one stays, for both engines; each file can be taken back by itself', async () => {
  const persons = more => { write(more, 'b.js', 'of the person'); write(more, 'mine.md', 'a page of the person'); fs.rmSync(path.join(more, 'c.js')); };
  for (const [name, kind, unseen] of [['plain', dir => dir, ''], ['git', commit, ''], ['claude', dir => dir, 'program']]) {
    const own = kind(project('meant-' + name)), more = kind(project('meant-' + name + '-more')), id = 'sess_meant_' + name; let summary;
    await turn(id, own, async a => {
      if (unseen) { await claude(a, 'Edit', { file_path: path.join(own, 'a.js') }, () => write(own, 'a.js', 'new')); await claude(a, 'Bash', { command: 'npm test' }); await claude(a, 'Read', { file_path: path.join(more, 'b.js') }); persons(more); }
      else { const running = a.command(id, js('a.js')); await until(id, () => there(id)); persons(more); raise(id + '-go'); assert.equal((await running).ok, true); }
      summary = await a.sum();
    }, { second: more, unseen });
    assert.deepEqual(rows(summary, { own, more }).map(row => row.slice(0, 3)), [['more', 'b.js', 'modify'], ['more', 'c.js', 'delete'], ['more', 'mine.md', 'create'], ['own', 'a.js', 'modify']], name);
    assert.deepEqual([unclear(summary), summary.artifacts.map(row => path.basename(row.path)), summary.withheldIn, summary.notRecorded], [['b.js', 'c.js', 'mine.md'], [], undefined, undefined], name); assert.match(summary.unclear.files[0], /^meant-.*-more\d+\/./);
    const whole = await undo(id); assert.deepEqual([whole.back, whole.failed.length, whole.failed.every(row => /: unclear/.test(row))], [1, 3, true], name);
    assert.deepEqual([read(own, 'a.js'), texts(more), read(more, 'mine.md')], ['old', ['old', 'of the person', null], 'a page of the person'], name);
    assert.equal(await undoOne(id, summary, 'b.js', more), true); assert.equal(await undoOne(id, summary, 'c.js', more), true); assert.deepEqual([texts(more), read(more, 'mine.md')], [['old', 'old', 'old'], 'a page of the person'], name + ' one by one');
  }
});

test('a command that names the second folder worked there while it ran: not before, and not later in the turn', async () => {
  const own = project('while'), more = project('while-more'); let summary;
  await turn('sess_while', own, async a => {
    write(more, 'b.js', 'of the person, before'); await later(200);
    await runs(a, 'while', all(js(path.join(more, 'a.js')), js(path.join(more, 'made.js')))); await later(100); write(more, 'mine.md', 'of the person, after'); write(more, 'made.js', 'the person went on with it');
    summary = await a.sum();
  }, { second: more });
  assert.deepEqual(unclear(summary), ['b.js', 'made.js', 'mine.md']); assert.equal((await undo('sess_while')).back, 1);
  assert.deepEqual([texts(more), read(more, 'mine.md'), read(more, 'made.js')], [['old', 'of the person, before', 'old'], 'of the person, after', 'the person went on with it']);
});

test('a command copies an older file and moves a folder: that comes back; an older file over another one has old times, so it has a button of its own', async () => {
  const own = project('copies'), more = project('copies-more'); let summary; fs.mkdirSync(path.join(more, 'src')); write(more, 'src/deep.js', 'old'); write(own, 'result.js', 'result'); await later(300);
  await turn('sess_copies', own, async a => {
    await runs(a, 'copies', all(`fs.copyFileSync('result.js',${JSON.stringify(path.join(more, 'a.js'))})`, `fs.copyFileSync('result.js',${JSON.stringify(path.join(more, 'made.js'))})`, `fs.renameSync(${JSON.stringify(path.join(more, 'src'))},${JSON.stringify(path.join(more, 'lib'))})`));
    summary = await a.sum();
  }, { second: more });
  // On Windows the copy takes over the times of the older file completely; elsewhere the file says that it was changed.
  const says = fs.statSync(path.join(more, 'a.js')).ctimeMs > fs.statSync(path.join(own, 'result.js')).ctimeMs + 100;
  assert.deepEqual([unclear(summary), summary.filesChanged.length], [says ? [] : ['a.js'], 4]); assert.deepEqual((await undo('sess_copies')).back, says ? 4 : 3);
  assert.deepEqual([texts(more), fs.existsSync(path.join(more, 'made.js')), read(more, 'src/deep.js'), fs.existsSync(path.join(more, 'lib/deep.js'))], [[says ? 'old' : 'result', 'old', 'old'], false, 'old', false]);
  if (!says) assert.equal(await undoOne('sess_copies', summary, 'a.js', more), true); assert.deepEqual(texts(more), ['old', 'old', 'old']);
});

// The person works with the Explorer: what is moved with its folder and what an older file replaces keep old times. A command had only looked there before.
test('a folder that the person moves into the second one, and an older file copied over another: an undo of the whole turn leaves both alone', async () => {
  for (const [name, kind, unseen, then] of [['plain', dir => dir, ''], ['git', commit, ''], ['claude', dir => dir, 'program'], ['used', dir => dir, '', true]]) {
    const own = kind(project('brings-' + name)), more = kind(project('brings-' + name + '-more')), from = folder('desk'), id = 'sess_brings_' + name; let summary;
    fs.mkdirSync(path.join(from, 'Client/src'), { recursive: true }); for (const file of ['Client/brief.md', 'Client/src/index.js', 'older.js']) write(from, file, 'of the person: ' + file); await later(300);
    await turn(id, own, async a => {
      if (unseen) await claude(a, 'Bash', { command: `ls "${more.replace(/\\/g, '/')}"` }); else await runs(a, id, `fs.readdirSync(${JSON.stringify(more)})`);
      await later(1200); fs.renameSync(path.join(from, 'Client'), path.join(more, 'Client')); fs.copyFileSync(path.join(from, 'older.js'), path.join(more, 'b.js'));
      if (then) { await later(200); await runs(a, id + '_2', js(path.join(more, 'Client/made.js'))); }   // a command goes on in the folder that the person brought: now its time is the one of the command
      summary = await a.sum();
    }, { second: more, unseen });
    assert.deepEqual(unclear(summary), ['b.js', 'brief.md', 'index.js'], name); const whole = await undo(id); assert.deepEqual([whole.ok || !then, whole.back], [true, then ? 1 : 0], name);
    assert.deepEqual([texts(more), read(more, 'Client/brief.md'), read(more, 'Client/src/index.js')], [['old', 'of the person: older.js', 'old'], 'of the person: Client/brief.md', 'of the person: Client/src/index.js'], name);
    assert.equal(await undoOne(id, summary, 'b.js', more), true); assert.equal(read(more, 'b.js'), 'old', name + ' one by one');
  }
});

test('what the person deletes or renames after the last command stays as he left it', async () => {
  const own = project('tidies'), more = project('tidies-more'); let summary; fs.mkdirSync(path.join(more, 'texts')); write(more, 'texts/t.md', 'a text'); await later(300);
  await turn('sess_tidies', own, async a => { await runs(a, 'tidies', js(path.join(more, 'a.js'))); await later(1200); fs.renameSync(path.join(more, 'texts'), path.join(more, 'texts-final')); fs.rmSync(path.join(more, 'c.js')); summary = await a.sum(); }, { second: more });
  assert.deepEqual(unclear(summary), ['c.js', 't.md', 't.md']); assert.equal((await undo('sess_tidies')).back, 1);
  assert.deepEqual([texts(more), fs.existsSync(path.join(more, 'texts')), read(more, 'texts-final/t.md')], [['old', 'old', null], false, 'a text']);
});

// What is gone has no time of its own, only its folder has one. That one is explained by a command or by a file tool of the turn, not by any file that came at that moment.
test('what the person deletes or renames, or his other Git branch leaves out, stays gone, also when he writes in that folder at the same time', async () => {
  const saves = (dir, name, text) => { write(dir, '.save', text); fs.renameSync(path.join(dir, '.save'), path.join(dir, name)); };   // as many editors store: beside it, then over it
  for (const [name, does, left] of [
    ['writes', more => { fs.rmSync(path.join(more, 'c.js')); write(more, 'mine.md', 'a page of the person'); }, ['c.js', 'mine.md']],
    ['renames', more => { fs.renameSync(path.join(more, 'texts'), path.join(more, 'texts-final')); write(more, 'mine.md', 'a page of the person'); }, ['mine.md', 't.md', 't.md']],
    ['branch', more => git(more, 'checkout', '-q', 'other'), ['b.js', 'c.js']],
    ['tool', more => { fs.rmSync(path.join(more, 'c.js')); saves(more, 'made.js', 'the person went on with it'); }, ['c.js']],
    ['claude', more => { fs.rmSync(path.join(more, 'c.js')); saves(more, 'made.js', 'the person went on with it'); }, ['c.js', 'made.js']]]) {
    const own = project('leaves-' + name), more = project('leaves-' + name + '-more'), id = 'sess_leaves_' + name; let summary; fs.mkdirSync(path.join(more, 'texts')); write(more, 'texts/t.md', 'a text');
    if (name === 'branch') { commit(more); git(more, 'checkout', '-qb', 'other'); write(more, 'b.js', 'of the branch'); fs.rmSync(path.join(more, 'c.js')); git(more, 'commit', '-qam', 'other'); git(more, 'checkout', '-q', '-'); }
    await later(300);
    await turn(id, own, async a => {
      await runs(a, id, `fs.readdirSync(${JSON.stringify(more)})`);
      if (name === 'tool') assert.equal((await a.call('file_write', { path: path.join(more, 'made.js'), content: 'tool' })).ok, true);
      if (name === 'claude') await claude(a, 'Write', { file_path: path.join(more, 'made.js') }, () => saves(more, 'made.js', 'tool'));
      await later(1200); does(more); summary = await a.sum();
    }, { second: more, unseen: name === 'claude' ? 'program' : '' });
    assert.deepEqual(unclear(summary), left, name); await undo(id);
    assert.deepEqual([fs.existsSync(path.join(more, 'c.js')), fs.existsSync(path.join(more, 'texts/t.md'))], [name === 'renames', name !== 'renames'], name);
    assert.equal(await undoOne(id, summary, name === 'renames' ? 't.md' : 'c.js', name === 'renames' ? path.join(more, 'texts') : more), true, name + ' by itself');
  }
});

test('a command changes a file and the person renames its folder: an undo of the whole turn never leaves the file in neither place', async () => {
  for (const name of ['after', 'before', 'both', 'twin']) {
    const own = project('takes-' + name), more = project('takes-' + name + '-more'), id = 'sess_takes_' + name, at = (...parts) => JSON.stringify(path.join(more, ...parts)), renames = () => fs.renameSync(path.join(more, 'src'), path.join(more, 'lib')); let summary;
    for (const dir of ['src', 'docs']) { fs.mkdirSync(path.join(more, dir)); write(more, dir + '/page.js', 'old ' + dir); } write(more, 'src/other.js', 'other'); await later(300);
    await turn(id, own, async a => {
      if (name === 'before') { renames(); await later(1200); }
      await runs(a, id, all(...(name === 'both' ? [`fs.renameSync(${at('src')},${at('lib')})`] : []), js(path.join(more, name === 'after' || name === 'twin' ? 'src' : 'lib', 'page.js')), ...(name === 'twin' ? [`fs.rmSync(${at('docs/page.js')})`] : [])));
      if (name !== 'before') { await later(1200); if (name !== 'both') renames(); else fs.rmSync(path.join(more, 'docs/page.js')); }
      summary = await a.sum();
    }, { second: more });
    const { failed } = await undo(id), there = file => fs.existsSync(path.join(more, file)) && read(more, file);
    // The turn moved and changed it itself: all of that comes back, although the person deleted another file of the same name.
    if (name === 'both') { assert.deepEqual([unclear(summary), failed.length, there('src/page.js'), there('src/other.js'), there('lib/page.js'), there('docs/page.js')], [['page.js'], 1, 'old src', 'other', false, false]); continue; }
    // The turn deleted another file of the same name: that one comes back, and the file in the renamed folder still stays.
    if (name === 'twin') { assert.deepEqual([there('docs/page.js'), there('lib/page.js'), there('lib/other.js')], ['old docs', 'new', 'other']); continue; }
    // A later rename puts the output at a path the command never named. Both paths need separate confirmation.
    const after = name === 'after';
    assert.deepEqual(unclear(summary), after ? ['other.js', 'other.js', 'page.js', 'page.js'] : ['other.js', 'other.js', 'page.js'], name);
    assert.equal(failed.filter(row => row.startsWith('page.js: unclear')).length, after ? 2 : 1, name);
    if (!after) assert.ok(failed.some(row => row.startsWith('page.js: move_kept')), name);
    assert.deepEqual([there('src/page.js'), there('lib/page.js'), there('lib/other.js')], [false, 'new', 'other'], name);
    assert.equal(await undoOne(id, summary, 'page.js', path.join(more, 'src')), true);
    assert.equal((await undo(id)).back, after ? 0 : 1, name);
    if (after) { assert.equal(there('lib/page.js'), 'new'); assert.equal(await undoOne(id, summary, 'page.js', path.join(more, 'lib')), true); }
    assert.deepEqual([there('src/page.js'), there('lib/page.js')], ['old src', false], name);
  }
});

test('a command deletes and moves files, and later somebody goes on in the same folder: what was moved comes back, what was deleted as well or by its own button, and nothing is in neither place', async () => {
  for (const [name, next, left] of [['tool', async (a, more) => assert.equal((await a.call('file_write', { path: path.join(more, 'new.js'), content: 'tool' })).ok, true), []],
    ['person', async (a, more) => write(more, 'mine.md', 'of the person'), ['b.js', 'mine.md']], ['away', async (a, more) => fs.rmSync(path.join(more, 'c.js')), ['b.js', 'c.js']]]) {
    const own = project('goes-on-' + name), more = project('goes-on-' + name + '-more'), id = 'sess_goes_on_' + name; let summary; fs.mkdirSync(path.join(more, 'src')); write(more, 'src/deep.js', 'deep'); write(more, 'a.js', 'moved'); await later(300);
    await turn(id, own, async a => {
      const at = (...parts) => JSON.stringify(path.join(more, ...parts)); await runs(a, id, all(`fs.rmSync(${at('b.js')})`, `fs.renameSync(${at('src')},${at('lib')})`, `fs.renameSync(${at('a.js')},${at('lib2.js')})`));
      await later(1200); await next(a, more); summary = await a.sum();
    }, { second: more });
    assert.deepEqual(unclear(summary), left, name); await undo(id);   // the person wrote or deleted last, so nobody knows when b.js went; what was moved comes back all the same
    assert.deepEqual([texts(more), read(more, 'src/deep.js'), fs.existsSync(path.join(more, 'lib')) && fs.readdirSync(path.join(more, 'lib')).length > 0, fs.existsSync(path.join(more, 'lib2.js'))], [['moved', name === 'tool' ? 'old' : null, name === 'away' ? null : 'old'], 'deep', false, false], name);
    if (name === 'person') { assert.equal(await undoOne(id, summary, 'b.js', more), true); assert.equal(read(more, 'b.js'), 'old', 'it has a button of its own'); }
  }
});

test('a program of shell_start that keeps running is no sign that the turn made what changes there; one that came to its end is', WINDOWS, async () => {
  for (const name of ['runs', 'stopped', 'ended']) {
    const own = project('serves-' + name), more = project('serves-' + name + '-more'), id = 'sess_serves_' + name, flag = 'serves-' + name; let summary, shell;
    await turn(id, own, async a => {
      const waits = `while(-not (Test-Path '${lab.flag(flag)}')){Start-Sleep -Milliseconds 50}`; shell = await a.call('shell_start', { command: name === 'ended' ? `Set-Content -Path a.js -Value new -NoNewline; ${waits}; Set-Content -Path c.js -Value new -NoNewline` : `Set-Location '${more}'; ${waits}`, ...(name === 'ended' ? { cwd: more } : {}) }); assert.equal(shell.ok, true);
      if (name === 'ended') await until('it writes', () => read(more, 'a.js') === 'new'); await later(1300);
      if (name === 'ended') { raise(flag); assert.equal((await a.call('shell_poll', { shellId: shell.shellId, waitFor: 'exit', waitMs: 20 * 1000 })).running, false); } else { write(more, 'b.js', 'of the person'); write(more, 'mine.md', 'a page of the person'); }
      if (name === 'stopped') await a.call('shell_kill', { shellId: shell.shellId }); summary = await a.sum();
    }, { second: more });
    raise(flag); if (name === 'runs') await I.toolCall('shell_kill', { shellId: shell.shellId }, { sessionId: id });
    assert.deepEqual(unclear(summary), name === 'ended' ? [] : ['b.js', 'mine.md'], name); await undo(id);
    assert.deepEqual(name === 'ended' ? texts(more) : [read(more, 'b.js'), read(more, 'mine.md')], name === 'ended' ? ['old', 'old', 'old'] : ['of the person', 'a page of the person'], name);
  }
});

test('Claude Code asks before a command: what the person wrote before his yes is his own; a command that ran and failed has worked, a refused one has not', async () => {
  const own = project('asks'), more = project('asks-more'), command = 'edit "' + path.join(more, 'a.js') + '"', allowed = I.__eval('typeof cliCommandAllowed === "function" ? cliCommandAllowed : () => {}'); let summary;
  await turn('sess_asks', own, async a => {
    const over = hears(a.session, a.config, { name: 'Bash', input: { command } }); await later(300); write(more, 'b.js', 'of the person'); write(more, 'mine.md', 'a page of the person'); await later(300);
    allowed('sess_asks', { command: 'npm test' }); allowed('sess_asks', { command }); await duringCliCall(() => write(more, 'a.js', 'new')); over({ content: 'done' }); summary = await a.sum();
  }, { second: more, unseen: 'program' });
  assert.deepEqual(unclear(summary), ['b.js', 'mine.md']); await undo('sess_asks'); assert.deepEqual([texts(more), read(more, 'mine.md')], [['old', 'of the person', 'old'], 'a page of the person']);
  for (const [name, content, counts] of [['failed', 'Exit code 1\n1 test failed', true], ['blocks', [{ type: 'text', text: 'Exit code 2' }], true], ['refused', 'The user doesn\'t want to proceed with this tool use. Exit code 1', false], ['edit', 'Exit code 1', false]]) {
    fill(more); const call = name === 'edit' ? ['Edit', { file_path: path.join(more, 'a.js') }] : ['Bash', { command }];
    await turn('sess_asks_' + name, own, async a => { await claude(a, ...call, () => write(more, 'a.js', 'new'), { isError: true, content }); summary = await a.sum(); }, { second: more, unseen: 'program' });
    assert.deepEqual(unclear(summary), counts ? [] : ['a.js'], name);
  }
});

test('a command that is over between two steps of the file clock has changed the file that it names; what was there before the yes has not', async () => {
  const own = project('steps'), more = project('steps-more'), command = 'edit "' + path.join(more, 'a.js') + '"', allowed = I.__eval('cliCommandAllowed'), now = Date.now;
  // Milliseconds from the time of the file to the yes and to the end, as the program reads its clock. The file is written first here, so that its time is known.
  for (const [n, [yes, end, counts]] of [[15, 15, true], [-15, -15, true], [-2, 1, true], [60, 90, false], [-90, -60, false]].entries()) {
    fill(more); let summary; const id = 'sess_steps_' + n;
    await turn(id, own, async a => {
      const over = hears(a.session, a.config, { name: 'Bash', input: { command } }); await later(150); write(more, 'a.js', 'new');
      const at = fs.statSync(path.join(more, 'a.js')).ctimeMs;
      try { Date.now = () => at + yes; allowed(id, { command }); Date.now = () => at + end; over({ content: 'done' }); } finally { Date.now = now; }
      summary = await a.sum();
    }, { second: more, unseen: 'program' });
    assert.deepEqual(unclear(summary), counts ? [] : ['a.js'], `${yes} ${end}`); await undo(id); assert.equal(read(more, 'a.js'), counts ? 'old' : 'new', `${yes} ${end}`);
  }
});

test('Claude Code announces several calls at once and runs them one after the other: a later one begins when the one before it came back', async () => {
  const own = project('queue'), more = project('queue-more'), looks = { name: 'Bash', input: { command: 'edit "' + path.join(more, 'a.js') + '"' } }; let summary;
  await turn('sess_queue', own, async a => {
    const tells = (call, by) => hears(a.session, a.config, call, by), test = tells({ name: 'Bash', input: { command: 'npm test' } }), edit = tells({ name: 'Edit', input: { file_path: path.join(own, 'a.js') } }), first = tells(looks), second = tells(looks);
    write(more, 'b.js', 'of the person'); await later(300); test({}); edit({}); await duringCliCall(() => write(more, 'a.js', 'new')); first({}); second({}); await later(1200);
    // Another one that runs beside it, a helper for example, says nothing about when this command began.
    const beside = tells({ name: 'Read', input: { file_path: path.join(own, 'a.js') } }, 'helper'), builds = tells({ name: 'Bash', input: { command: 'edit "' + path.join(more, 'c.js') + '"' } }); await later(1200); write(more, 'c.js', 'new'); await later(300); beside({}); builds({});
    summary = await a.sum();
  }, { second: more, unseen: 'program' });
  assert.deepEqual(unclear(summary), ['b.js']); await undo('sess_queue'); assert.deepEqual(texts(more), ['old', 'of the person', 'old']);
});

test('a command works in the second folder when it begins there, or names it from the own folder or as Git Bash writes it', WINDOWS, async () => {
  for (const [name, call] of [['cwd', more => ({ command: 'Set-Content -Path a.js -Value new', cwd: more })], ['relative', (more, own) => ({ command: `Set-Content -Path ${path.relative(own, more)}\\a.js -Value new` })]]) {
    const own = project('says-' + name), more = project('says-' + name + '-more'), id = 'sess_says_' + name; let summary;
    await turn(id, own, async a => { const done = await a.call('powershell_run', call(more, own)); assert.equal(done.ok, true, JSON.stringify(done)); summary = await a.sum(); }, { second: more });
    assert.deepEqual([summary.unclear, summary.filesChanged.length], [undefined, 1], name); await undo(id); assert.deepEqual(texts(more), ['old', 'old', 'old'], name);
  }
  // In the own folder it is not named by a folder beside it whose name begins the same way.
  const own = project('near'), more = project('near-more'); let summary; fs.mkdirSync(more + '-old');
  await turn('sess_near', own, async a => { await claude(a, 'Bash', { command: `ls ../${path.basename(more)}-old` }); write(more, 'a.js', 'of the person'); summary = await a.sum(); }, { second: more, unseen: 'program' });
  assert.deepEqual(unclear(summary), ['a.js']);
});

test('two folders whose names begin the same way: the own one beside the second one does not name it', WINDOWS, async () => {
  const beside = folder('twins'), config = await I.readConfig(), bash = at => '/' + at[0].toLowerCase() + at.slice(2).replace(/\\/g, '/'), at = name => path.join(beside, name);
  for (const name of ['app', 'app - Copy', 'app - Copy/part', 'app.old', 'app2']) { fs.mkdirSync(at(name), { recursive: true }); fill(at(name)); }
  for (const [n, [mine, other]] of [['app - Copy', 'app'], ['app - Copy/part', 'app'], ['app.old', 'app'], ['app', 'app2'], ['app', 'app - Copy'], ['app2', 'app']].entries()) {
    const own = at(mine), more = at(other), session = { id: 'sess_twins_' + n, cwd: own }, says = text => !!I.SecondFolder.named(session, config, text), near = path.relative(own, more); await I.SecondFolder.add(session.id, more);
    for (const text of [own, `cd "${own}"; node build.js`, `node "${own}\\build.js"`, `cd "${bash(own)}" && make`, own.replace(/\\/g, '/') + '/x.js', JSON.stringify(own), `ls "${path.join(near, '..', mine.split('/')[0])}"`]) assert.equal(says(text), false, `${mine} beside ${other}: ${text}`);
    for (const text of [more, `copy "${own}\\a.js" "${more}\\a.js"`, `cp '${bash(own)}/a.js' '${bash(more)}'`, `cd "${near}"; dir`, `robocopy "${more}" "${own}" /E`]) assert.equal(says(text), true, `${mine} beside ${other}: ${text}`);
  }
  let summary; const own = at('app - Copy'), more = at('app');
  await turn('sess_twins', own, async a => { const running = a.command('twins', `/* ${own.replace(/\\/g, '/')} */ ${js('a.js')}`); await until('twins', () => there('twins')); write(more, 'b.js', 'of the person'); raise('twins-go'); assert.equal((await running).ok, true); summary = await a.sum(); }, { second: more });
  assert.deepEqual(unclear(summary), ['b.js']); await undo('sess_twins'); assert.deepEqual([texts(own), texts(more)], [['old', 'old', 'old'], ['old', 'of the person', 'old']]);
});

test('CLI attribution requires an accepted write to the file', async () => {
  const own = project('told'), more = project('told-more'), id = 'sess_told'; let summary;
  await turn(id, own, async a => {
    hears(a.session, a.config, { name: 'Bash', input: { command: `rm ${more}/c.js` } });   // the person said no: it never comes back without an error
    await claude(a, 'Write', { file_path: path.join(more, 'made.js') }, () => write(more, 'made.js', 'new')); await claude(a, 'Edit', { file_path: path.join(more, 'a.js') }, () => write(more, 'a.js', 'new'));
    write(more, 'b.js', 'of the person'); await later(1200); write(more, 'a.js', 'the person went on with it'); summary = await a.sum();
  }, { second: more, unseen: 'program' });
  assert.deepEqual(unclear(summary), ['a.js', 'b.js']); assert.equal((await undo(id)).back, 1); assert.deepEqual([texts(more), fs.existsSync(path.join(more, 'made.js'))], [['the person went on with it', 'of the person', 'old'], false]);
  fill(more);
  await turn(id + '_bash', own, async a => { await claude(a, 'Bash', { command: 'edit a.js; rm b.js', cwd: more }, () => { write(more, 'a.js', 'new'); fs.rmSync(path.join(more, 'b.js')); }); summary = await a.sum(); }, { second: more, unseen: 'program' });
  assert.deepEqual([summary.unclear, summary.filesChanged.length], [undefined, 2]); await undo(id + '_bash'); assert.deepEqual(texts(more), ['old', 'old', 'old']);
});

test('a second folder that lies in the own one is part of it: no command has to name it', async () => {
  const own = project('part-of'), more = path.join(own, 'part'); let summary; fs.mkdirSync(more); fill(more);
  await turn('sess_part', own, async a => { await runs(a, 'part', js('part/a.js')); summary = await a.sum(); }, { second: more });
  assert.deepEqual([summary.unclear, rows(summary, { more })], [undefined, [['more', 'a.js', 'modify', true]]]); await undo('sess_part'); assert.deepEqual(texts(more), ['old', 'old', 'old']);
});

test('the neighbour has the folder only for reading, and a script of his writes there without naming it: nobody takes that for his own', async () => {
  const own = project('reads'), more = project('reads-more'), beside = project('reads-other'); let summary;
  fs.writeFileSync(path.join(beside, 'sync.js'), `const fs=require('fs');fs.writeFileSync(fs.readFileSync('where.txt','utf8')+'/c.js','of the other one')`); fs.writeFileSync(path.join(beside, 'where.txt'), more);
  await I.SecondFolder.add('sess_reads_b', more); await I.SecondFolder.readOnly('sess_reads_b');
  await turn('sess_reads', own, a => turn('sess_reads_b', beside, async b => {
    await runs(b, 'reads-b', `require(${JSON.stringify(path.join(beside, 'sync.js'))})`); assert.equal(read(more, 'c.js'), 'of the other one');
    await runs(a, 'reads-a', js(path.join(more, 'a.js'))); summary = await a.sum(); assert.deepEqual((await b.sum()).filesChanged, []);
  }), { second: more });
  assert.deepEqual([summary.withheldIn, summary.filesChanged], [[path.basename(more)], []]); await undo('sess_reads'); assert.deepEqual(texts(more), ['new', 'old', 'of the other one']);
});

test('the own folder on a share that does not answer: nobody asks it where it really is, and who works there is still known', WINDOWS, async () => {
  const real = fs.realpathSync.native, asked = [], share = '\\\\192.0.2.1\\work\\proj', more = project('share-more');
  fs.realpathSync.native = function (at, ...rest) { if (/^[\\/]{2}/.test(String(at))) { asked.push(String(at)); throw Object.assign(Error('no answer'), { code: 'ENOENT' }); } return real.call(this, at, ...rest); };
  try {
    const row = id => [...I.__eval('workspaceAttributionOwners')].find(owner => owner.sessionId === id && !owner.second); await I.SecondFolder.add('sess_share', more);
    const config = await I.readConfig(), leave = I.worksInFolders({ id: 'sess_share', cwd: share }, share, config, ''), other = I.registerWorkspaceAttribution('sess_share_b', share + '\\src', '', 'command');
    assert.equal(I.__eval('stewardArbiterCwdKey')(share), I.__eval('stewardArbiterCwdKey')(share.toUpperCase())); assert.deepEqual([asked, row('sess_share').shared], [[], true]); other(); leave();
  } finally { fs.realpathSync.native = real; }
  // Without anything played: an address that nobody has. Asking it takes about 20 seconds, and everything stands still meanwhile.
  const began = Date.now(); I.registerWorkspaceAttribution('sess_share_c', '\\\\192.0.2.9\\work\\proj', '')(); assert.ok(Date.now() - began < 2000, `it took ${Date.now() - began} ms`);
  const here = I.registerWorkspaceAttribution('sess_share_d', '\\\\?\\' + more, ''); assert.equal([...I.__eval('workspaceAttributionOwners')].find(owner => owner.sessionId === 'sess_share_d').root, more.toLowerCase(), 'a full path of this computer is no share'); here();
});

test('Claude Code writes in both folders by itself, and a helper that is Claude Code as well', async () => {
  const own = project('cli'), more = project('cli-more'); let summary;
  await turn('sess_cli', own, async a => { await claude(a, 'Bash', { command: `edit a.js "${more}/a.js"` }, () => { write(own, 'a.js', 'new'); write(more, 'a.js', 'new'); }); summary = await a.sum(); }, { second: more, unseen: 'program' });
  assert.deepEqual(rows(summary, { own, more }), [['more', 'a.js', 'modify', true], ['own', 'a.js', 'modify', true]]); await undo('sess_cli'); assert.deepEqual([texts(own), texts(more)], [['old', 'old', 'old'], ['old', 'old', 'old']]);
  await turn('sess_cli_helper', own, async a => { const over = I.worksInFolders(a.session, own, a.config, 'program'); await claude(a, 'Edit', { file_path: path.join(more, 'b.js') }, () => write(more, 'b.js', 'new')); over(); summary = await a.sum(); }, { second: more });
  assert.deepEqual(rows(summary, { own, more }), [['more', 'b.js', 'modify', true]]); await undo('sess_cli_helper'); assert.deepEqual(texts(more), ['old', 'old', 'old']);
});

test('folder-wide CLI commands do not claim unrelated changes', async () => {
  const own = project('wide'), more = project('wide-more'), id = 'sess_wide';
  await turn(id, own, async a => {
    await claude(a, 'Bash', { command: `cd "${more}" && node build.js` }, () => write(more, 'saved.md', 'draft'));
    await claude(a, 'Bash', { command: `git -C "${more}" status` }, () => write(more, 'a.js', 'saved'));
    assert.deepEqual(unclear(await a.sum()), ['a.js', 'saved.md']);
  }, { second: more, unseen: 'program' });
  assert.equal((await undo(id)).back, 0);
  assert.deepEqual([read(more, 'saved.md'), read(more, 'a.js')], ['draft', 'saved']);
});

test('a second folder that is gone, leads elsewhere, came in the middle, or was not recorded', async () => {
  const own = project('gone'), more = project('gone-more'); let summary;
  await turn('sess_gone', own, async a => { await runs(a, 'gone', `fs.rmSync(${JSON.stringify(more)},{recursive:true})`); summary = await a.sum(); }, { second: more, settings: { permissionMode: 'default' } });
  assert.deepEqual(rows(summary, { more }).map(row => row.slice(2)), NAMES.map(() => ['delete', true])); assert.deepEqual((await undo('sess_gone')).failed, []); assert.deepEqual(texts(more), ['old', 'old', 'old'], 'a command deleted all of it');
  const moved = project('moved-more'), secret = project('secret');
  await turn('sess_moved', own, async a => { await runs(a, 'moved', js('a.js')); fs.renameSync(moved, moved + '-x'); fs.symlinkSync(secret, moved, 'junction'); write(secret, 'made.js', 'of somebody else'); summary = await a.sum(); }, { second: moved });
  assert.deepEqual(rows(summary, { own }), [['own', 'a.js', 'modify', true]]); assert.deepEqual(summary.notRecorded, [path.basename(moved)]); await undo('sess_moved'); assert.equal(read(secret, 'made.js'), 'of somebody else');
  const late = project('late-more');
  await turn('sess_late', own, async a => { await I.SecondFolder.add('sess_late', late); await runs(a, 'late', js(path.join(late, 'a.js'))); summary = await a.sum(); });
  assert.deepEqual([summary.notRecorded, summary.filesChanged], [[path.basename(late)], []], 'nobody saw what was there before');
  const first = project('first-more');
  await turn('sess_swapped', own, async a => { await runs(a, 'swapped-1', js(path.join(first, 'a.js'))); await I.SecondFolder.add('sess_swapped', late); await runs(a, 'swapped-2', js(path.join(late, 'b.js'))); summary = await a.sum(); }, { second: first });
  assert.deepEqual([rows(summary, { first }), summary.notRecorded], [[['first', 'a.js', 'modify', true]], [path.basename(late)]], 'a second choice during the turn has no baseline'); await undo('sess_swapped'); assert.deepEqual([read(first, 'a.js'), read(late, 'b.js')], ['old', 'new']);
  // A turn that is not about code records nothing at all. The own folder lists such files without an undo; for the second one there is this sentence.
  await turn('sess_talk', own, async () => { const others = await I.reconcileWorkspaceTurnBaseline(null, 'sess_talk', 1, own), say = commands => I.__eval('noteOthersInFolder')({ commands, filesChanged: [] }, others, own).notRecorded; assert.deepEqual([say(1), say(0)], [[path.basename(late)], undefined]); }, { second: late });
});

test('one limit of time for both folders: a place that does not answer holds nobody up, the other one is recorded, and the page says so', async () => {
  const real = fs.promises.stat, before = process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS; process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = '1500';   // the folder that answers needs its time as well, on a busy computer too
  try {
    for (const silent of ['own', 'more']) {
      const own = project('slow-' + silent), more = project('slow-' + silent + '-more'), places = { own, more }, id = 'sess_slow_' + silent; let summary, began = 0, asked = 0;
      fs.promises.stat = function (at, ...rest) { if (!began && String(at).toLowerCase() === places[silent].toLowerCase()) { asked++; return new Promise(() => {}); } return real.call(this, at, ...rest); };
      const from = Date.now();
      await turn(id, own, async a => { began = Date.now(); fs.promises.stat = real; await runs(a, id, all(js('a.js'), js(path.join(more, 'a.js')))); summary = await a.sum(); }, { second: more });
      assert.ok(asked > 0, 'the folder was asked'); assert.ok(began - from < 5000, `the turn began after ${began - from} ms`);
      const free = silent === 'own' ? 'more' : 'own'; assert.ok(rows(summary, places).some(row => row[0] === free && row[3]), silent); assert.ok(!rows(summary, places).some(row => row[0] === silent && row[3]), silent);
      assert.deepEqual(summary.notRecorded, [path.basename(places[silent])]); await undo(id); assert.deepEqual([read(places[free], 'a.js'), read(places[silent], 'a.js')], ['old', 'new']);
    }
  } finally { fs.promises.stat = real; if (before === undefined) delete process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS; else process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = before; }
});

test('the page: which folder, in one sentence each, and nothing new for a thread with one folder', async () => {
  const { undoLimits } = await import('../../ruyi-workbench/app/public/js/folder-wait.js'), el = (tag, cls, text) => ({ text });
  const words = lang => { const every = require(`../../ruyi-workbench/app/public/locales/${lang}.json`); return (key, values = {}) => { assert.ok(every[key], key); return every[key].replace(/\{\{(\w+)\}\}/g, (_, name) => { assert.ok(name in values, name); return values[name]; }); }; };
  const say = (lang, summary) => undoLimits(summary, { el, t: words(lang) }).map(node => node.text);
  const two = { commands: 1, withheld: 'shared_folder', withheldIn: ['网站', '素材库'], notRecorded: ['素材库'] };
  assert.equal(say('zh-CN', two).length, 2); assert.match(say('zh-CN', two)[0], /「网站、素材库」/); assert.match(say('zh-CN', two)[1], /「素材库」/); assert.match(say('en-US', two)[0], /may have changed “网站, 素材库”.*cannot be reverted/); assert.match(say('en-US', two)[1], /“素材库”/);
  assert.deepEqual(say('zh-CN', { commands: 1 }), ['⚠ 命令/终端操作无法自动撤销']); assert.match(say('zh-CN', { commands: 1, withheld: 'shared_folder' })[0], /可能也改了这个文件夹/); assert.deepEqual(say('zh-CN', {}), []);
  assert.match(say('zh-CN', { commands: 1, unclear: { files: ['素材库/b.js'] } })[1], /看不出是这一轮改的.*「撤销整轮」不动它们.*素材库\/b\.js/); assert.match(say('en-US', { unclear: { files: ['more/b.js'], more: 2 } })[0], /nothing shows that the turn did it.*more\/b\.js/);
  // What the window about the second folder promises, and what it says is left out.
  for (const [lang, left] of [['zh-CN', /图片、文档.*Git 忽略.*dist、build、out、vendor、node_modules 这类文件夹/], ['en-US', /pictures and documents, files that Git ignores.*folders such as dist, build, out, vendor or node_modules/]]) { assert.match(words(lang)('secondFolder.undo'), left); assert.match(words(lang)('secondFolder.undoRead'), /仍然能撤销|can still be undone/); }
});

test('three additional folders, one read only, undo targets the right sibling after removal', async () => {
  const id = 'sess_multi_undo', own = project('multi-own'), first = project('multi-first'), fixed = project('multi-fixed'), last = project('multi-last');
  for (const dir of [first, fixed, last]) await I.SecondFolder.add(id, dir);
  await I.SecondFolder.readOnly(id, fixed);
  let summary;
  await turn(id, own, async a => {
    await claude(a, 'Bash', { command: all(...[first, fixed, last].map(dir => js(path.join(dir, 'a.js')))) },
      () => { for (const dir of [first, fixed, last]) write(dir, 'a.js', 'new'); });
    summary = await a.sum();
  }, { unseen: 'program' });
  assert.deepEqual(rows(summary, { first, last }), [['first', 'a.js', 'modify', true], ['last', 'a.js', 'modify', true]]);
  await I.SecondFolder.remove(id, last);
  assert.equal(await undoOne(id, summary, 'a.js', last), true);
  assert.deepEqual([first, fixed, last].map(dir => read(dir, 'a.js')), ['new', 'new', 'old']);
  await undo(id);
  assert.deepEqual([first, fixed, last].map(dir => read(dir, 'a.js')), ['old', 'new', 'old']);
});

test('one of several folders does not answer: those behind it are recorded all the same, and what lies in two is told with the inner one', async () => {
  const real = fs.promises.stat, before = process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS, id = 'sess_multi_slow'; process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = '1500';
  const own = project('silent-own'), silent = project('silent-first'), next = project('silent-next'), inner = path.join(next, 'inner'); fs.mkdirSync(inner); fill(inner);
  for (const dir of [silent, next, inner]) await I.SecondFolder.add(id, dir);
  let summary, on = true; fs.promises.stat = function (at, ...rest) { return on && String(at).toLowerCase() === silent.toLowerCase() ? new Promise(() => {}) : real.call(this, at, ...rest); };
  try {
    await turn(id, own, async a => { on = false; await runs(a, id, all(...[silent, next, inner].map(dir => js(path.join(dir, 'a.js'))))); summary = await a.sum(); });
    assert.deepEqual(summary.notRecorded, [path.basename(silent)]); assert.deepEqual(rows(summary, { next, inner }).map(row => [row[0], row[3]]), [['inner', true], ['next', true]]);
    await undo(id); assert.deepEqual([silent, next, inner].map(dir => read(dir, 'a.js')), ['new', 'old', 'old']);
  } finally { fs.promises.stat = real; if (before === undefined) delete process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS; else process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = before; }
  const extra = [next, inner].map(dir => ({ root: dir, name: path.basename(dir), unclear: dir === next ? [path.join(inner, 'b.js')] : [] }));
  assert.deepEqual(I.__eval('noteOthersInFolder')({ commands: 1, filesChanged: [] }, { root: own, additional: extra }, own).unclear.files, ['inner/b.js']);
});
