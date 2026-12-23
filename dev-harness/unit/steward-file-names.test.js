'use strict';
// 管家的上下文只给工作区的名字(不给全路径),所以 steward_file_read 必须认得「名字/相对路径」和相对路径。
// 修前两种写法都按进程目录解析,一律 outside_workspace;提示词里的「工作目录」又写着数据根,模型照着拼也必错。
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-names-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = path.join(root, 'data');
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['stewardImplFileRead', 'buildStewardSystemPrompt', 'defaultConfig']);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const ws = name => path.join(root, name);
for (const [file, text] of [['sales/stock.csv', 'pear,,4'], ['sales/报表/一月.txt', 'JANUARY'], ['notes/todo.txt', 'NOTES'], ['notes/sales/stock.csv', 'NESTED'],
  ['sales/same.txt', 'S'], ['notes/same.txt', 'N'], ['closed/only.txt', 'CLOSED'], ['closed/todo.txt', 'CLOSED TODO'], ['outside/secret.txt', 'SECRET']]) {
  fs.mkdirSync(path.dirname(ws(file)), { recursive: true }); fs.writeFileSync(ws(file), text);
}
const config = { ...app.defaultConfig(), privacyModeV1: 'off', defaultWorkspace: ws('sales'),
  workspaces: [{ path: ws('sales') }, { path: ws('notes') }, { path: ws('closed'), read: false }] };
let turn = 0;
const read = file => app.stewardImplFileRead({ path: file }, { session: { id: 'steward' }, traceId: 'names-' + (++turn), sideEffects: { used: {} } }, config);

test('相对路径和「工作区名/路径」读到同一个文件', async () => {
  for (const file of ['stock.csv', './stock.csv', 'SALES/报表/一月.txt', '报表\\一月.txt', 'notes/todo.txt', 'todo.txt']) {
    const out = await read(file);
    assert.equal(out.ok, true, file + ' ' + JSON.stringify(out).slice(0, 200));
    assert.match(out.content, /pear|JANUARY|NOTES/);
  }
});
test('同名文件在几个工作区里都有时列出来,不猜', async () => {
  const out = await read('same.txt');
  assert.equal(out.error, 'ambiguous_path');
  assert.deepEqual(out.candidates, ['sales/same.txt', 'notes/same.txt']);
  for (const file of out.candidates) assert.equal((await read(file)).ok, true, file);
});
test('找不到、区外、关了读权限的,各说各的原因并给出工作区名字', async () => {
  const missing = await read('nope.csv');
  assert.equal(missing.error, 'not_found');
  assert.deepEqual(missing.workspaces, ['sales', 'notes', 'closed']);
  const outside = await read(ws('outside/secret.txt'));
  assert.equal(outside.error, 'outside_workspace');
  assert.deepEqual(outside.workspaces, ['sales', 'notes', 'closed']);
  for (const file of ['../outside/secret.txt', 'sales/../../outside/secret.txt', 'C:secret.txt']) {
    const out = await read(file);
    assert.equal(out.ok, false, file);
    assert.doesNotMatch(JSON.stringify(out), /SECRET/);
  }
  assert.equal((await read('only.txt')).error, 'read_disabled');
});
test('管家的提示不把数据根写成工作目录', async () => {
  const provider = { id: 'p', label: 'P', apiStyle: 'chat' };
  const { stable } = await app.buildStewardSystemPrompt({ id: 'steward', cwd: process.env.RUYI_HOME, messages: [] }, config, { provider, model: 'm', workingDir: process.env.RUYI_HOME });
  assert.doesNotMatch(stable, /工作目录/);
  assert.ok(!stable.includes(process.env.RUYI_HOME));
});
