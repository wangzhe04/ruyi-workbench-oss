'use strict';
// The assistant has read a file, the user saves something into it, the assistant writes the whole file back: refused, so that it reads again.
// Also across questions, and also after its own write. What it changed itself is not somebody else's change.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
process.env.RUYI_JOURNAL_GLOBAL_MAX_BYTES = String(64 * 1024);
const { repo, srv, cleanup } = require('../lib/sub-workspace-fixture');
test.after(cleanup);
let count = 0;
function thread(files, permissionMode = 'auto') {
  const dir = repo(files), session = { id: 'ses_own' + (++count), createdAt: 'x', cwd: dir, turnSeq: 1 }, config = { permissionMode };
  return { id: session.id, at: name => path.join(dir, name), text: name => fs.readFileSync(path.join(dir, name), 'utf8'), save: (name, text) => fs.writeFileSync(path.join(dir, name), text),
    tool: (name, args, more = {}) => srv.toolCall(name, args, { sessionId: session.id, turnSeq: session.turnSeq, session, config, workingDir: dir, mainTurn: true, ...more }), next: () => { session.turnSeq++; }, undo: turn => srv.journalRollback(session.id, turn) };
}
const refused = (t, out, name, text) => { assert.deepEqual([out.ok, out.code], [false, 'workspace_file_changed'], JSON.stringify(out)); assert.match(out.error, /file_read/); assert.equal(t.text(name), text); };
const fine = out => { assert.equal(out.ok, true, JSON.stringify(out).slice(0, 400)); return out; };

test('a save of the user between reading and writing is not lost, in the same question and in a later one', async () => {
  const t = thread({ 'plan.md': 'eins\n' });
  for (const later of [false, true]) {
    fine(await t.tool('file_read', { path: 'plan.md' })); if (later) t.next(); const mine = t.text('plan.md') + '我自己写的一段\n'; t.save('plan.md', mine);
    refused(t, await t.tool('file_write', { path: 'plan.md', content: 'neu\n' }), 'plan.md', mine); refused(t, await t.tool('file_write', { path: 'plan.md', content: 'neu\n' }), 'plan.md', mine);
    fine(await t.tool('file_read', { path: 'plan.md' })); fine(await t.tool('file_write', { path: 'plan.md', content: mine + 'neu\n' })); assert.equal(t.text('plan.md'), mine + 'neu\n');
  }
});

test('a file the assistant wrote itself: its own changes are no surprise, a change of the user is', async () => {
  const t = thread({}); fine(await t.tool('file_write', { path: 'a.md', content: 'eins zwei\n' })); fine(await t.tool('file_edit', { path: 'a.md', oldText: 'zwei', newText: 'drei' })); fine(await t.tool('file_write', { path: 'a.md', content: 'vier fuenf\n' }));
  t.save('a.md', 'vier fuenf\nmeins\n'); fine(await t.tool('file_edit', { path: 'a.md', oldText: 'fuenf', newText: 'sechs' })); refused(t, await t.tool('file_write', { path: 'a.md', content: 'x' }), 'a.md', 'vier sechs\nmeins\n');
});

test('reading a part does not count as having seen the change; a file that was not there and now is; one that was moved away', async () => {
  const t = thread({ 'lang.txt': Array.from({ length: 50 }, (_, i) => 'Zeile ' + i).join('\n') + '\n', 'alt.txt': 'alt\n' });
  fine(await t.tool('file_read', { path: 'lang.txt' })); t.save('lang.txt', t.text('lang.txt') + 'meins\n'); fine(await t.tool('file_read', { path: 'lang.txt', lineOffset: 1, lineLimit: 3 })); refused(t, await t.tool('file_write', { path: 'lang.txt', content: 'x' }), 'lang.txt', t.text('lang.txt'));
  assert.equal((await t.tool('file_read', { path: 'neu.txt' })).ok, false); t.save('neu.txt', 'vom Nutzer\n'); refused(t, await t.tool('file_write', { path: 'neu.txt', content: 'x' }), 'neu.txt', 'vom Nutzer\n');
  fine(await t.tool('file_read', { path: 'alt.txt' })); fine(await t.tool('file_move', { from: 'alt.txt', to: 'weg.txt' })); fine(await t.tool('file_write', { path: 'alt.txt', content: 'wieder da\n' }));
});

test('a file nobody has read is written as before; what a helper has read does not count for the thread', async () => {
  const t = thread({ 'b.md': 'eins\n', 'c.md': 'eins\n' }); t.save('b.md', 'zwei\n'); fine(await t.tool('file_write', { path: 'b.md', content: 'drei\n' }));
  fine(await t.tool('file_read', { path: 'c.md' })); t.save('c.md', 'meins\n'); fine(await t.tool('file_read', { path: 'c.md' }, { fileReader: 'sub_1', mainTurn: false })); refused(t, await t.tool('file_write', { path: 'c.md', content: 'x' }), 'c.md', 'meins\n'); fine(await t.tool('file_write', { path: 'c.md', content: 'vom Helfer\n' }, { fileReader: 'sub_1', mainTurn: false }));
});

test('a file longer than one page can be written again after it has been read anew, page by page; a file that is gone is written; a caller with its own way of reading is not refused', async () => {
  const long = Array.from({ length: 900 }, (_, i) => 'Zeile ' + i + ' ' + 'x'.repeat(60)).join('\n') + '\n', t = thread({ 'lang.txt': long, 'k.py': 'a = 1\n' }), pages = async () => { for (let offset = 0; ;) { const page = fine(await t.tool('file_read', { path: 'lang.txt', offset })); if (!page.truncated) return; offset = page.nextOffset; } };
  await pages(); t.save('lang.txt', long + 'meins\n'); await pages(); refused(t, await t.tool('file_write', { path: 'lang.txt', content: 'x' }), 'lang.txt', long + 'meins\n'); refused(t, await t.tool('file_write', { path: 'lang.txt', content: 'x' }), 'lang.txt', long + 'meins\n'); await pages(); fine(await t.tool('file_write', { path: 'lang.txt', content: long + 'meins\nneu\n' }));
  t.save('lang.txt', 'anders\n'); fine(await t.tool('file_delete', { path: 'lang.txt' })); fine(await t.tool('file_write', { path: 'lang.txt', content: 'neu\n' }));
  const kimi = { fileReader: null, mainTurn: false }; fine(await t.tool('file_write', { path: 'k.py', content: 'a = 2\n' }, kimi)); t.save('k.py', 'a = 2  # formatiert\n'); fine(await t.tool('file_write', { path: 'k.py', content: 'a = 3\n' }, kimi));
});

test('a file that file_read refuses, such as a ZIP, can be written again after the refusal has been followed; one that was only locked cannot', async () => {
  const zip = text => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0]), Buffer.from(text)]), write = text => t.tool('file_write', { path: 'paket.zip', content: zip(text).toString('base64'), encoding: 'base64' });
  const t = thread({}); fine(await write('eins')); fs.writeFileSync(t.at('paket.zip'), zip('vom Nutzer'));
  for (let n = 0; n < 2; n++) assert.equal((await write('zwei')).code, 'workspace_file_changed'); assert.ok(fs.readFileSync(t.at('paket.zip')).equals(zip('vom Nutzer')));
  const real = fs.promises.open; fs.promises.open = async (file, ...rest) => { if (String(file).endsWith('paket.zip')) throw Object.assign(Error('EBUSY'), { code: 'EBUSY' }); return real(file, ...rest); };
  try { assert.equal((await t.tool('file_read', { path: 'paket.zip' })).code, 'locked'); } finally { fs.promises.open = real; }
  assert.equal((await write('zwei')).code, 'workspace_file_changed');
  assert.equal((await t.tool('file_read', { path: 'paket.zip' })).code, 'binary');
  fine(await write('zwei')); assert.ok(fs.readFileSync(t.at('paket.zip')).equals(zip('zwei')));
});

test('a file_read that failed only because of a wrong option has shown nothing: the file still has to be read', async () => {
  const t = thread({ 'c.md': 'eins\n' }), write = () => t.tool('file_write', { path: 'c.md', content: 'x' }); fine(await t.tool('file_read', { path: 'c.md' })); t.save('c.md', 'eins\nmeins\n'); refused(t, await write(), 'c.md', 'eins\nmeins\n');
  for (const [option, code] of [[{ encoding: 'nonsense' }, 'bad_encoding'], [{ as: 'image' }, 'not_image'], [{ videoMode: 'native' }, 'video_options_invalid'], [{ hyperlinkAsset: true }]]) {
    const out = await t.tool('file_read', { path: 'c.md', ...option }); assert.equal(out.ok, false, JSON.stringify(out)); if (code) assert.equal(out.code, code);
    refused(t, await write(), 'c.md', 'eins\nmeins\n');
  }
  fine(await t.tool('file_read', { path: 'c.md' })); fine(await write());
  const png = n => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' + (n ? 'AAAA' : ''), 'base64'), paint = () => t.tool('file_write', { path: 'bild.png', content: png(0).toString('base64'), encoding: 'base64' });
  fine(await paint()); t.save('bild.png', png(1)); assert.equal((await paint()).code, 'workspace_file_changed'); assert.equal((await t.tool('file_read', { path: 'bild.png', as: 'text' })).code, 'not_text');
  assert.equal((await paint()).code, 'workspace_file_changed'); fine(await t.tool('file_read', { path: 'bild.png' })); fine(await paint());
});

// ---- deleting without a question is allowed because it can be undone

test('a folder larger than all that can be kept for undoing is not deleted without a question, although each file is small; a smaller one comes back after another thread has written', async () => {
  const photo = n => require('node:crypto').createHash('shake256', { outputLength: 8 * 1024 }).update('foto' + n).digest();
  const many = thread(Object.fromEntries(Array.from({ length: 12 }, (_, n) => ['fotos/' + n + '.jpg', photo(n)]))), out = await many.tool('file_delete', { path: 'fotos', recursive: true });
  assert.deepEqual([out.ok, out.code, out.partial, fs.readdirSync(many.at('fotos')).length], [false, 'delete_not_undoable', false, 12], JSON.stringify(out).slice(0, 300)); assert.match(out.error, /12 个文件/); assert.ok(out.hint);
  const few = thread(Object.fromEntries(Array.from({ length: 6 }, (_, n) => ['fotos/' + n + '.jpg', photo(n)]))); fine(await few.tool('file_delete', { path: 'fotos', recursive: true })); assert.equal(fs.existsSync(few.at('fotos/0.jpg')), false);
  for (let n = 0; n < 3; n++) { const other = thread({ 'x.bin': photo(100 + n), 'y.bin': photo(200 + n) }); for (const name of ['x.bin', 'y.bin']) fine(await other.tool('file_write', { path: name, content: 'neu' })); }
  const back = await few.undo(1); assert.deepEqual([back.ok, back.reverted.length], [true, 6]); assert.ok(fs.readFileSync(few.at('fotos/0.jpg')).equals(photo(0)));
});
