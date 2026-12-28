'use strict';
// saveSession 拿到一份【旧副本】时不再整份重写正文。真源码、临时 HOME、真读盘真写盘。
//
// 修前(代码走查实证):任何「loadSession → 改一个字段 → saveSession」的调用方(updateSessionMeta 的
// 非延后分支、调度器、若干管家路径……)如果在读与存之间有别的写者追加了消息,它那份更短的数组会让
// saveSession 走慢路径、用旧数组整份重写 —— 别人刚追加的消息全丢,而它自己的改动照样落上。
// 现在:消息是盘上正文的严格前缀(更短、逐行相同)= 旧副本,先把盘上多出来的尾巴补进它的数组再写。
//   [R1] 旧副本改标题 ⇒ 并发追加的消息与新标题都在。
//   [R2] 撤回(rewindBump)照样能截短。
//   [R3] 有意截短(opts.shrinkBody,管家归档)照样能截短。
//   [R4] 同一个写者只弹掉 providerHistory 的悬空 user 行(被停止的回合)⇒ 照样弹掉,不被补回。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-stale-copy-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { createSession, loadSession, saveSession } = srv;

async function seeded() {
  const s = await createSession({ title: 't', cwd: root });
  s.messages = [{ role: 'user', content: 'm1' }];
  s.providerHistory = [{ role: 'user', content: 'm1' }];
  await saveSession(s);
  return s.id;
}
const contents = arr => arr.map(m => m.content);

test('a failed read during rebase leaves both histories intact for retry', async () => {
  const id = await seeded(), stale = await loadSession(id), turn = await loadSession(id);
  for (const rows of [turn.messages, turn.providerHistory]) rows.push({ role: 'assistant', content: 'm2' });
  await saveSession(turn);
  const read = fs.promises.readFile;
  for (const file of Object.values(srv.sessionBodyPaths(id))) {
    try {
      fs.promises.readFile = (name, ...args) => name === file
        ? Promise.reject(Object.assign(Error('read failed'), { code: 'EIO' })) : read(name, ...args);
      await assert.rejects(saveSession(stale), { code: 'storage.read_failed' });
    } finally { fs.promises.readFile = read; }
    assert.deepEqual(contents(stale.messages), ['m1']);
    const after = await loadSession(id);
    assert.deepEqual(contents(after.messages), ['m1', 'm2']);
    assert.deepEqual(contents(after.providerHistory), ['m1', 'm2']);
  }
  await saveSession(stale);
  assert.deepEqual(contents(stale.providerHistory), ['m1', 'm2']);
});

async function staleRename() {
  const id = await seeded();
  const stale = await loadSession(id);
  const turn = await loadSession(id);
  turn.messages.push({ role: 'assistant', content: 'm2' }, { role: 'user', content: 'm3' });
  turn.providerHistory.push({ role: 'assistant', content: 'm2' }, { role: 'user', content: 'm3' });
  await saveSession(turn);
  stale.title = 'renamed';
  return stale;
}

test('[R1] 旧副本改标题 ⇒ 并发追加的消息与新标题都在', async () => {
  const stale = await staleRename(), { id } = stale;
  await saveSession(stale);
  const after = await loadSession(id);
  assert.equal(after.title, 'renamed');
  assert.deepEqual(contents(after.messages), ['m1', 'm2', 'm3'], '并发回合追加的消息被旧副本整份重写丢掉了');
  assert.deepEqual(contents(after.providerHistory), ['m1', 'm2', 'm3']);
  assert.deepEqual(contents(stale.messages), ['m1', 'm2', 'm3'], '补齐应落在调用方手里那份对象上');
});

test('[R1b] 头文件被占用，释放后重试同一份旧副本仍保留并发追加的消息', async t => {
  const stale = await staleRename(), head = path.join(root, 'sessions', stale.id + '.json');
  const { open } = fs.promises;
  const held = t.mock.method(fs.promises, 'open', async (file, ...args) => {
    if (file === head) throw Object.assign(Error('held'), { code: 'EBUSY' });
    return open(file, ...args);
  });
  await assert.rejects(saveSession(stale), { code: 'storage.read_failed' });
  held.mock.restore();
  await saveSession(stale);
  const after = await loadSession(stale.id);
  assert.equal(after.title, 'renamed');
  assert.deepEqual(contents(after.messages), ['m1', 'm2', 'm3']);
  assert.deepEqual(contents(after.providerHistory), ['m1', 'm2', 'm3']);
  const { messageCount, providerHistoryCount } = JSON.parse(fs.readFileSync(head, 'utf8'));
  assert.deepEqual([messageCount, providerHistoryCount], [3, 3]);
});

for (const damage of ['missing', 'short', 'torn']) test('[R1c] 旧副本改标题时非空历史受损，保留已提交的消息和可恢复的历史 ' + damage, async () => {
  const stale = await staleRename(), base = path.join(root, 'sessions', stale.id);
  const provider = base + '.provider.ndjson', read = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const lines = read(provider).trimEnd().split('\n');
  assert.equal(lines.length, 3);
  if (damage === 'missing') fs.unlinkSync(provider);
  else fs.writeFileSync(provider, lines.slice(0, 2).join('\n') + '\n' + (damage === 'torn' ? lines[2].slice(0, 10) : ''));
  const snapshot = () => [base + '.messages.ndjson', provider, base + '.json'].map(read);
  const before = snapshot();
  const error = await saveSession(stale).then(() => null, e => e.code);
  assert.deepEqual(snapshot(), before);
  assert.equal(error, 'storage.read_failed');
  const recovered = await loadSession(stale.id);
  assert.deepEqual(contents(recovered.messages), ['m1', 'm2', 'm3']);
  assert.deepEqual(contents(recovered.providerHistory), damage === 'missing' ? [] : ['m1', 'm2']);
  recovered.title = stale.title;
  await saveSession(recovered);
  assert.equal((await loadSession(stale.id)).title, 'renamed');
});

for (const body of ['messages', 'provider']) test('[R1d] 旧副本补齐时读不到正文，不用旧副本重写 ' + body, async t => {
  const stale = await staleRename(), file = path.join(root, 'sessions', stale.id + '.' + body + '.ndjson');
  const { readFile } = fs.promises;
  const held = t.mock.method(fs.promises, 'readFile', async (name, ...args) => {
    if (name === file) throw Object.assign(Error('unreadable'), { code: 'EIO' });
    return readFile(name, ...args);
  });
  await assert.rejects(saveSession(stale), { code: 'storage.read_failed' });
  assert.deepEqual(contents(stale.messages), ['m1']);
  held.mock.restore();
  await saveSession(stale);
  const after = await loadSession(stale.id);
  assert.deepEqual(contents(after.messages), ['m1', 'm2', 'm3']);
  assert.deepEqual(contents(after.providerHistory), ['m1', 'm2', 'm3']);
});

test('[R2] 撤回(rewindBump)照样能截短', async () => {
  const id = await seeded();
  const s = await loadSession(id);
  s.messages.push({ role: 'assistant', content: 'm2' });
  await saveSession(s);
  const r = await loadSession(id);
  r.messages = r.messages.slice(0, 1);
  await saveSession(r, { rewindBump: true, throwIfStale: true, writer: 'rewind' });
  assert.deepEqual(contents((await loadSession(id)).messages), ['m1']);
});

test('[R3] opts.shrinkBody 有意截短 ⇒ 照样截短', async () => {
  const id = await seeded();
  const s = await loadSession(id);
  s.messages.push({ role: 'assistant', content: 'm2' });
  await saveSession(s);
  const a = await loadSession(id);
  a.messages = [];
  a.providerHistory = [];
  await saveSession(a, { shrinkBody: true, writer: 'steward_archive' });
  const after = await loadSession(id);
  assert.deepEqual(after.messages, []);
  assert.deepEqual(after.providerHistory, []);
});

test('[R4] 只弹掉 providerHistory 的悬空 user 行 ⇒ 不被补回', async () => {
  const id = await seeded();
  const s = await loadSession(id);
  s.messages.push({ role: 'user', content: 'm2' });
  s.providerHistory.push({ role: 'user', content: 'm2' });
  await saveSession(s);
  s.providerHistory.pop();
  await saveSession(s);
  const after = await loadSession(id);
  assert.deepEqual(contents(after.messages), ['m1', 'm2']);
  assert.deepEqual(contents(after.providerHistory), ['m1']);
});

process.on('exit', () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } });
