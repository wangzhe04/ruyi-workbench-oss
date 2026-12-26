'use strict';
// Undo in the second folder of a thread (plan 171, multi 3): what a command or Claude Code changed there can be taken back like in the own folder. Who else
// works there costs only the undo there. Each file is recorded once, also when a link leads from one folder into the other. Both folders have one limit of time,
// and the page says what it did not cover. Real tool calls, real reservations, the real end of a turn and the real undo; no service and no model.
// The rules of the folder itself: second-folder.test.js. The page with a mouse: second-folder-undo.browser.e2e.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const lab = require('../lib/folder-turns').openFolderTurns({ more: ['SecondFolder', 'journalReadIndex', 'worksInFolders'] }), { I, folder, raise, until, turn, there, read, write } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(I.__eval('workspaceAttributionOwners').size, 0, 'nobody stays registered'); lab.close(); });
const NAMES = ['a.js', 'b.js', 'c.js'], fill = dir => { for (const name of NAMES) write(dir, name, 'old'); return dir; }, project = name => fill(folder(name));
const git = (dir, ...args) => cp.execFileSync('git', ['-C', dir, '-c', 'user.name=U', '-c', 'user.email=u@example.invalid', '-c', 'core.autocrlf=false', ...args], { windowsHide: true, stdio: 'pipe' });
const commit = dir => { git(dir, 'init', '-q'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'start'); return dir; };
const texts = dir => NAMES.map(name => (fs.existsSync(path.join(dir, name)) ? read(dir, name) : null));
const js = (at, text = 'new') => `fs.writeFileSync(${JSON.stringify(at)},${JSON.stringify(text)})`, all = (...rows) => rows.join(';');
const runs = async (who, name, then) => { const running = who.command(name, then); await until(name, () => there(name)); raise(name + '-go'); assert.equal((await running).ok, true, name); };
// What the page gets, without the places: [folder, name, op, can be taken back]
const rows = (summary, places) => summary.filesChanged.map(row => [Object.keys(places).find(key => path.dirname(row.path) === places[key]) || path.dirname(row.path), path.basename(row.path), row.op, row.revertible]).sort();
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

test('Claude Code writes in both folders by itself, and a helper that is Claude Code as well', async () => {
  const own = project('cli'), more = project('cli-more'); let summary;
  await turn('sess_cli', own, async a => { write(own, 'a.js', 'new'); write(more, 'a.js', 'new'); summary = await a.sum(); }, { second: more, unseen: 'program' });
  assert.deepEqual(rows(summary, { own, more }), [['more', 'a.js', 'modify', true], ['own', 'a.js', 'modify', true]]); await undo('sess_cli'); assert.deepEqual([texts(own), texts(more)], [['old', 'old', 'old'], ['old', 'old', 'old']]);
  await turn('sess_cli_helper', own, async a => { const over = I.worksInFolders(a.session, own, a.config, 'program'); write(more, 'b.js', 'new'); over(); summary = await a.sum(); }, { second: more });
  assert.deepEqual(rows(summary, { own, more }), [['more', 'b.js', 'modify', true]]); await undo('sess_cli_helper'); assert.deepEqual(texts(more), ['old', 'old', 'old']);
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
  // A turn that is not about code records nothing at all. The own folder lists such files without an undo; for the second one there is this sentence.
  await turn('sess_talk', own, async () => { const others = await I.reconcileWorkspaceTurnBaseline(null, 'sess_talk', 1, own), say = commands => I.__eval('noteOthersInFolder')({ commands, filesChanged: [] }, others, own).notRecorded; assert.deepEqual([say(1), say(0)], [[path.basename(late)], undefined]); }, { second: late });
});

test('one limit of time for both folders: a place that does not answer holds nobody up, the other one is recorded, and the page says so', async () => {
  const real = fs.promises.stat, before = process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS; process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = '300';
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
  assert.equal(say('zh-CN', two).length, 2); assert.match(say('zh-CN', two)[0], /「网站、素材库」/); assert.match(say('zh-CN', two)[1], /「素材库」/); assert.match(say('en-US', two)[0], /“网站, 素材库”.*cannot be reverted/); assert.match(say('en-US', two)[1], /“素材库”/);
  assert.deepEqual(say('zh-CN', { commands: 1 }), ['⚠ 命令/终端操作无法自动撤销']); assert.match(say('zh-CN', { commands: 1, withheld: 'shared_folder' })[0], /也在这个文件夹里干活/); assert.deepEqual(say('zh-CN', {}), []);
});
