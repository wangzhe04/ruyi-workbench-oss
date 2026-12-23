'use strict';
// 2026-12-22 用户反馈「管家有时候似乎会吐出内部指令」。取证:回答被截断、写了没转义的 Windows 路径、把工具调用写成文字时,整份内部 JSON
// (acts、内部编号)原样上屏;历史里没盖章的回答也一样;「依据」那一行约三分之一写着工具名和状态英文词。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const I = require('../lib/server-internals').loadServerInternals(['stewardParseReply', 'stewardPlainToolNames', 'stewardPlainStates', 'repairJson', 'parseStructuredAgentOutput']);
const INTERNAL = /"(?:say|why|acts|actions|tool|args)"|sess_|steward_|DSML|tool_call|invoke/;
const good = '{"say":"两条都收工了，结果在线程卡里。","why":"看过两条线程","acts":[{"label":"去看","kind":"open_thread","sessionId":"sess_409d8eaceee39704"}],"actions":[]}';

test('a damaged answer never shows its inner format', () => {
  const said = text => I.stewardParseReply(text).say;
  for (const text of [good, good.slice(0, -3), good.slice(0, 70), good.replace('"actions":[]', '"actions":[],')]) assert.equal(said(text), '两条都收工了，结果在线程卡里。', text);
  assert.equal(said('{"say":"两条都收工了，结果在'), '两条都收工了，结果在……（这条回答没有写完）');
  assert.equal(I.stewardParseReply('{"say":"Both are do', 'en-US').say, 'Both are do … (this answer was cut off)');
  assert.equal(said('{"say"："好的","why"："看过"}'), '好的');
  const dsml = '<｜DSML｜function_calls>\n<｜DSML｜invoke name="steward_thread_status">\n</｜DSML｜invoke>';
  assert.equal(said('好的。\n' + dsml), '好的。');
  for (const text of [dsml, '<tool_call>{"name":"steward_thread_status","arguments":{}}</tool_call>', '{"tool":"steward_thread_continue","args":{"sessionId":"sess_409d8eaceee39704"}}', '{"acts":[{"label":"去']) {
    assert.ok(said(text) && !INTERNAL.test(said(text)), text + ' -> ' + said(text));
    assert.match(I.stewardParseReply(text, 'en-US').say, /ask again/);
  }
  assert.equal(said('好的，这就去办。'), '好的，这就去办。');
  assert.equal(said(''), '');
  // 只有动作没有话(契约允许的空 say):照旧,不编一句。
  assert.deepEqual([I.stewardParseReply('{"say":"","why":"","acts":[],"actions":[]}').parsed, said('{"say":"","why":"","acts":[],"actions":[]}')], [true, '']);
});

test('an unescaped Windows path does not cost the answer its buttons', () => {
  const parsed = I.stewardParseReply('{"say":"写到 C:\\work\\new\\table.md 了，正则是 \\d+","why":"看过","acts":[{"label":"去看","kind":"open_thread","sessionId":"sess_409d8eaceee39704"}]}'.replace(/\\\\/g, '\\'));
  assert.equal(parsed.parsed, true); assert.equal(parsed.say, '写到 C:\\work\\new\\table.md 了，正则是 \\d+'); assert.equal(parsed.acts.length, 1);
  // 子代理的结构化输出走同一个修复;本来就合法的 JSON 一个字不动。
  const value = I.parseStructuredAgentOutput('{"file":"D:\\\\ok\\\\new.txt","n":1}'); assert.deepEqual(value.value, { file: 'D:\\ok\\new.txt', n: 1 });
  assert.deepEqual(I.parseStructuredAgentOutput('{"files":["D:\\data\\a.csv","E:\\b"],"n":1,}').value, { files: ['D:\\data\\a.csv', 'E:\\b'], n: 1 });
});

test('the reasons line uses plain names', () => {
  const plain = text => I.stewardPlainStates(I.stewardPlainToolNames(text));
  const said = plain('F1 班组收工，steward_thread_status 和 thread_read 核实 run 已 succeeded、无待决。');
  assert.ok(!/steward_|thread_read|succeeded|待决/.test(said) && /已成功/.test(said) && /线程状态/.test(said), said);
  assert.equal(plain('末回复说 `tests: 3 failed`，日志在 failed.log，status=failed'), '末回复说 `tests: 3 failed`，日志在 failed.log，status=failed');
  assert.equal(plain('I read thread_read output; it succeeded'), 'I read the thread text output; it succeeded');
  assert.equal(plain('steward_unknown_tool 说可以'), '工具 说可以');
});

test('the page never falls back to the raw envelope', async () => {
  const { stewardReadableContent, stewardSayFromPartial } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/steward-chips.js')).href);
  assert.equal(stewardReadableContent(good.slice(0, 70)), '两条都收工了，结果在线程卡里。');
  assert.equal(stewardReadableContent('{"acts":[{"label":"去'), ''); assert.equal(stewardReadableContent('```json\n{"why":"x"'), '');
  assert.equal(stewardReadableContent('普通文字，带 {花括号}'), '普通文字，带 {花括号}');
  assert.equal(stewardSayFromPartial('{"say":"写到 C:\\work\\x.md 了'), '写到 C:\\work\\x.md 了');
});
