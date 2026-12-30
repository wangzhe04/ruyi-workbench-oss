'use strict';
// 按需装载按「缓存账」调整(2026-10)。背景:本机日志里工具表在会话中途每变一次,提供方的前缀缓存就整段失效
// (命中率 97%→3%、94%→8%),所以优化目标从「每发少带几百 token」换成「一个会话里工具表少变几次」。
//   [C1] 起手工具:模型服务商回合第一发就带 web_search / web_fetch / powershell_run;被设置关掉的、管家会话、full 模式不受影响。
//   [C2] 分包精度:话题词(编码能力 / 测一下 / 偏好 / file_edit 里的 edit)不再把 code、memory 包带进来;明确的代码 / 记忆意图照旧。
//   [C3] 会话工具表跨重启:进程内冻结表是空的时,按会话头上记的表原序恢复;坏名字、目录里没有的不恢复;进程内已有就不再恢复。
//   [C4] 装载原因:按原因装进来的工具追加在冻结表尾部(顺序只增不改),frozenNames 给 09 写回会话头。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tool-loading-cache-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root));
process.env.WCW_TEST_LOCAL_PROVIDER_ANCHOR = '1';
const srv = require('../lib/server-internals').loadServerInternals(['defaultConfig', 'buildOpenAiTools', 'createToolLoadingState', 'classifyToolPacks', 'flushWorkbenchLogs',
  'createSession', 'loadSession', 'saveSession', 'runSessionTurn', 'toolSchemaFreezeBySessionMap']);
after(async () => { await srv.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true }); });

const cfg = srv.defaultConfig();
const offered = srv.buildOpenAiTools(cfg, null, { skillsEnabled: true });
const names = state => state.current().map(t => t.function.name);
const STARTER = ['web_search', 'web_fetch', 'powershell_run'];

test('one thread switches chat → responses → anthropic → chat and restores each ordered catalog after eviction', async () => {
  const { startFakeProvider } = require('../lib/fake-openai-provider');
  const requests = [];
  const fake = await startFakeProvider({
    handler(req) {
      if (req.stream) requests.push(['chat', req.body]);
      return { status: 200, json: { choices: [{ finish_reason: 'stop', message: { content: 'ok', reasoning_content: 'CHAT_PRIVATE' } }] } };
    },
    async fallback(req, res) {
      if (req.method !== 'POST') { res.writeHead(200); return res.end(); }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      const api = req.url.endsWith('/messages') ? 'anthropic' : 'responses';
      if (body.stream) requests.push([api, body]);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(api === 'anthropic'
        ? { type: 'message', role: 'assistant', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }
        : { status: 'completed', output: [{ type: 'reasoning', content: [{ type: 'reasoning_text', text: 'RESPONSES_PRIVATE' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] }] }));
    },
  });
  try {
    const cwd = path.join(root, 'work');
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
    const providers = ['chat','responses','anthropic'].map(apiStyle => ({ id: 'test-' + apiStyle, apiStyle,
      model: apiStyle === 'anthropic' ? 'claude-sonnet-5-5' : 'gpt-6.3-astra', baseUrl: fake.url + '/v1', apiKey: 'dummy-test-key' }));
    fs.writeFileSync(path.join(process.env.RUYI_HOME, 'config.json'), JSON.stringify({
      defaultWorkspace: cwd, workspaces: [{ path: cwd, read: true }], activeProvider: providers[0].id, providers,
      toolLoadingMode: 'auto', autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    }));
    const session = await srv.createSession({ cwd, title: 'test routes' });
    session.skills = ['first-selected', 'last-selected'].map(id => {
      const dir = path.join(cwd, '.ruyi', 'skills', id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: ' + id + '\ndescription: test route\n---\nTASK_BODY_' + id);
      return { id, source: 'project' };
    });
    await srv.saveSession(session);
    const first = 'CHAT_ORIGINAL_' + 'x'.repeat(4200);
    const asks = [first, '请修改 src/a.js 修复 bug', '帮我读取这个文件'];
    for (const i of [0,1,2,0,1,2,1,0,2]) {
      if (requests.length === 3) srv.toolSchemaFreezeBySessionMap.clear();
      const provider = providers[i];
      const { result } = await srv.runSessionTurn({ sessionId: session.id, cwd, message: asks[requests.length] || '你好',
        engineRoute: { engine: 'openai', providerId: provider.id, model: provider.model } });
      assert.ok(result.ok, result.error);
      assert.equal(requests.at(-1)?.[0], provider.apiStyle);
    }
    assert.equal(requests.length, 9);
    const schema = i => JSON.stringify(requests[i][1].tools.map(t => t.function?.name || t.name));
    // Every route starts with the same base tools, so a new session or route reuses the cached start.
    const names = i => JSON.parse(schema(i));
    assert.deepEqual(names(1).slice(0, 12), names(0).slice(0, 12));
    for (let i = 0; i < 3; i++) assert.equal(schema(i), schema(i + 3), 'restored tool order for ' + providers[i].apiStyle);
    for (const [i, j] of [[1, 6], [0, 7], [2, 8]]) assert.equal(schema(i), schema(j), 'reverse switch');
    const saved = await srv.loadSession(session.id);
    assert.ok(!JSON.stringify(saved.providerHistory).includes('TASK_BODY_'), 'references are only attached at send time');
    for (const [api, body] of requests) {
      for (const { id } of session.skills) assert.equal(JSON.stringify(body).split('TASK_BODY_' + id).length, 2, api + ' includes ' + id + ' once');
    }
    const original = saved.providerHistory.find(m => m.role === 'user').content;
    assert.ok(original.startsWith(first)); // includes the immutable local send time
    assert.ok(requests[3][1].messages.find(m => m.role === 'user').content.startsWith(original));
    assert.ok(requests[4][1].input.find(m => m.role === 'user').content[0].text.startsWith(original));
    // Messages: what another service answered travels as quoted reference data with the first request of this one (04i anthropicHandoff),
    // so that request no longer begins with the first sentence. The sentence is still in it, whole, and the block stays as it was.
    const lead = i => requests[i][1].messages[0].content.map(block => String(block.text));
    for (const i of [2, 5, 8]) assert.ok(lead(i).join('\n').includes(JSON.stringify(original).slice(1, -1)), 'first sentence in request ' + i);
    assert.deepEqual(lead(5), lead(2));
    assert.deepEqual(lead(8), lead(2));
    // Back on an earlier route: the messages it has seen are the ones it was sent, and the stored history is not rewritten.
    const seen = requests[3][1].messages.slice(1);
    assert.deepEqual(requests[7][1].messages.slice(1, seen.length + 1), seen);
    assert.deepEqual(requests[6][1].input.slice(0, requests[4][1].input.length), requests[4][1].input);
    const unmarked = i => JSON.stringify(requests[i][1].messages, (key, value) => (key === 'cache_control' ? undefined : value)).slice(0, -1);
    assert.ok(unmarked(8).startsWith(unmarked(5)), 'Messages: what it was sent before stays in front');
    assert.ok(!JSON.stringify(saved.providerHistory).includes('<conversation-history>'), 'the quoted form is only sent');
    for (const [api, body] of requests) {
      const raw = JSON.stringify(body);
      assert.ok(!/prompt_cache_key|prompt_cache_breakpoint/.test(raw), 'no OpenAI-only fields on local gateways');
      assert.equal(raw.includes('cache_control'), api === 'anthropic');
    }
    assert.ok(JSON.stringify(requests[3][1]).includes('CHAT_PRIVATE'), 'chat can replay its own reasoning after switching back');
    assert.ok(JSON.stringify(requests[4][1]).includes('RESPONSES_PRIVATE'), 'Responses can replay its own reasoning after switching back');
    for (const [api, body] of requests) {
      const raw = JSON.stringify(body);
      assert.ok(!raw.includes('replayRoute'), 'route marker is internal');
      if (api !== 'chat') assert.ok(!raw.includes('CHAT_PRIVATE'), api + ' cannot replay Chat reasoning');
      if (api !== 'responses') assert.ok(!raw.includes('RESPONSES_PRIVATE'), api + ' cannot replay Responses reasoning');
    }
    assert.equal(saved.toolSchemaRoutes.length, 3);
    assert.ok(!JSON.stringify(saved.toolSchemaRoutes).includes(fake.url));
  } finally { await fake.close(); }
});
let keySeq = 0;
const freshKey = () => `sess_cachetest${process.pid}x${(keySeq += 1)}`;   // 冻结表是进程级的,每条用例一把新钥匙

test('[C1] 起手工具第一发就在;被关掉的、管家会话、full 模式不受影响', () => {
  const chit = names(srv.createToolLoadingState(cfg, '你好', null, offered, null, null));
  for (const n of STARTER) assert.ok(chit.includes(n), `${n} 应在闲聊回合的第一发里`);
  assert.ok(!chit.includes('file_read'), 'file_read 仍按需(tool-loading e2e 钉着的那条)');
  // allowCommandTools:false → powershell_run 根本不在目录里,起手也不会带
  const noCmd = { ...cfg, allowCommandTools: false };
  const noCmdNames = names(srv.createToolLoadingState(noCmd, '你好', null, srv.buildOpenAiTools(noCmd, null, {}), null, null));
  assert.ok(!noCmdNames.includes('powershell_run'));
  assert.ok(noCmdNames.includes('web_search'));
  // 管家会话的目录里只有 steward_*,起手工具不会混进来
  const stewardTools = srv.buildOpenAiTools(cfg, null, { stewardSession: true });
  const st = names(srv.createToolLoadingState(cfg, '你好', null, stewardTools, null, null));
  assert.ok(st.length > 0 && st.every(n => n.startsWith('steward_')), st.join(','));
  // full 模式本来就全装,起手工具不影响它
  const full = { ...cfg, toolLoadingMode: 'full' };
  const fullTools = srv.buildOpenAiTools(full, null, {});
  assert.equal(names(srv.createToolLoadingState(full, '你好', null, fullTools, null, null)).length, fullTools.length);
});

test('[C2] 话题词不再带进 code / memory 包,明确意图照旧', () => {
  const packs = msg => srv.classifyToolPacks(msg);
  // 本机真实回合里误装的三类
  assert.ok(!packs('你帮我分析一下现在OpenAI和Anthropic这两家的模型,编码能力谁更强').includes('code'));
  assert.ok(!packs('现在应该好了，你能对比测试一下吗').includes('code'));
  assert.ok(packs('现在应该好了，你能对比测试一下吗').includes('shell'), '「测试」仍带命令行');
  const fe = packs('我有一点好奇，你的tool_invoke_read/edit/exec是怎么判断的，file_edit这些似乎就不会有？');
  assert.ok(fe.includes('files_write') && !fe.includes('code'), fe.join(','));
  assert.ok(!packs('这两家模型在用户偏好上的差别').includes('memory'));
  // 明确的意图照旧
  for (const msg of ['帮我重构这个函数', '修复这个 bug', 'git 提交一下', '给 utils 写单元测试', '实现一个 LRU 缓存']) {
    assert.ok(packs(msg).includes('code'), msg);
  }
  for (const msg of ['记住我喜欢用 tabs', 'remember this preference', 'which memory is outdated?']) {
    assert.ok(packs(msg).includes('memory'), msg);
  }
  assert.ok(packs('帮我更新一下这份文档').includes('files_write'));
});

test('[C3] 会话工具表跨重启按原序恢复', () => {
  const key = freshKey();
  const restoredNames = ['file_read', 'web_search', 'glob', 'bad name!', 'no_such_tool_xyz', 'file_read', 42, null];
  const s1 = srv.createToolLoadingState(cfg, '你好', null, offered, null, key, { restoredNames });
  const got = names(s1);
  assert.deepEqual(got.slice(0, 3), ['file_read', 'web_search', 'glob'], `恢复的部分保持原序在最前(got ${got.slice(0, 6).join(',')})`);
  assert.ok(!got.includes('no_such_tool_xyz') && !got.includes('bad name!'));
  assert.equal(got.filter(n => n === 'file_read').length, 1, '去重');
  for (const n of STARTER) assert.ok(got.includes(n));
  assert.deepEqual(s1.frozenNames(), got, 'frozenNames 就是这张表(给 09 写回会话头)');
  // 进程内已有冻结表(同一进程的下一回合):不再拿会话头覆盖/重复恢复
  const s2 = srv.createToolLoadingState(cfg, '你好', null, offered, null, key, { restoredNames: ['git_status'] });
  assert.deepEqual(names(s2), got, '同进程下一回合与上一回合完全同序');
  // 会话头上不是数组 / 没有:照常按分包起表
  const s3 = srv.createToolLoadingState(cfg, '你好', null, offered, null, freshKey(), { restoredNames: 'file_read' });
  assert.ok(!names(s3).includes('file_read'));
  // 没开冻结(或不是主循环):不恢复,frozenNames 为 null
  const s4 = srv.createToolLoadingState(cfg, '你好', null, offered, null, null, { restoredNames: ['file_read'] });
  assert.equal(s4.frozenNames(), null);
  assert.ok(!names(s4).includes('file_read'));
});

test('[C4] 中途装载只追加在尾部,frozenNames 跟着变', () => {
  const key = freshKey();
  const st = srv.createToolLoadingState(cfg, '你好', null, offered, null, key);
  const before = names(st);
  const r = st.load({ packs: ['files_read'], tools: ['file_read'] }, 'proxy_promote');
  assert.ok(r.ok && r.loaded.includes('file_read') && r.loaded.includes('glob'), JSON.stringify(r.loaded));
  const afterNames = names(st);
  assert.deepEqual(afterNames.slice(0, before.length), before, '已有的不挪位(只追加)');
  assert.deepEqual(st.frozenNames(), afterNames);
});

test('[C5] 动作生成工具一可见,只读的关键姿态规划与知识就跟着可见;旧引擎没有它们时一切照旧', () => {
  const engine = names => names.map(n => ({ type: 'function', function: { name: 'toolbox_kimodo__' + n, description: n, parameters: {} } }));
  const route = names => Object.fromEntries(names.map(n => ['toolbox_kimodo__' + n, { serverId: 'toolbox-kimodo', toolName: n }]));
  const old = ['kimodo_generate', 'kimodo_info', 'motion_compose'], now = [...old, 'motion_plan', 'motion_guide', 'motion_keyframe'];
  const start = (message, list, key, opts) => srv.createToolLoadingState(cfg, message, null, [...offered, ...engine(list)], route(list), key, opts);
  const seen = state => names(state).filter(n => n.startsWith('toolbox_kimodo__')).map(n => n.slice(16)).sort();
  const PLAN = ['motion_guide', 'motion_plan'];
  assert.deepEqual(seen(start('你好', now, null)), []);
  // 新动作要的是生成工具;只有说到拼接、剪裁现成片段时才先给编辑器。
  assert.deepEqual(seen(start('做一个上车坐下的动画', now, null)), ['kimodo_generate', 'kimodo_info', ...PLAN]);
  assert.deepEqual(seen(start('做一个上车坐下的动画', old, null)), ['kimodo_generate', 'kimodo_info']);
  for (const message of ['把这两段走路动作拼接起来', 'use kimodo to join the walk and the stop']) assert.deepEqual(seen(start(message, now, null)), ['kimodo_info', 'motion_compose', ...PLAN], message);
  // tool_load、代理自动装载、重启后恢复会话工具表:三条路都一样
  for (const reason of [undefined, 'proxy_promote']) {
    const st = start('你好', now, freshKey());
    const r = st.load({ tools: ['toolbox_kimodo__kimodo_generate'] }, reason);
    assert.deepEqual(r.loaded.map(n => n.slice(16)).sort(), ['kimodo_generate', ...PLAN]);
  }
  assert.deepEqual(seen(start('你好', now, freshKey(), { restoredNames: ['toolbox_kimodo__kimodo_generate'] })), ['kimodo_generate', ...PLAN]);
  const before = start('你好', old, freshKey());
  before.load({ tools: ['toolbox_kimodo__kimodo_generate'] });
  assert.deepEqual(seen(before), ['kimodo_generate']);
});

test('[C6] 提到现成动画文件时先给读取工具;引擎没有导入工具时与从前一样', () => {
  const engine = names => names.map(n => ({ type: 'function', function: { name: 'toolbox_kimodo__' + n, description: n, parameters: {} } }));
  const route = names => Object.fromEntries(names.map(n => ['toolbox_kimodo__' + n, { serverId: 'toolbox-kimodo', toolName: n, toolbox: 'kimodo' }]));
  const old = ['kimodo_generate', 'kimodo_info', 'kimodo_status', 'motion_compose', 'motion_plan', 'motion_guide', 'motion_keyframe'];
  const now = [...old, 'motion_asset_inspect', 'motion_asset_import', 'motion_asset_ue'];
  const seen = (message, list) => names(srv.createToolLoadingState(cfg, message, null, [...offered, ...engine(list)], route(list), null))
    .filter(n => n.startsWith('toolbox_kimodo__')).map(n => n.slice(16)).sort();
  const READ = ['kimodo_info', 'kimodo_status', 'motion_asset_inspect', 'motion_guide'];
  for (const message of ['把 knight.fbx 里的 Walk 导进来', '检查 inbox 里的 BVH', '这段动捕放慢一半', 'read the UE animation sequence', 'open rehearsal.blend and list its takes'])
    assert.deepEqual(seen(message, now), READ, message);
  const USUAL = ['kimodo_generate', 'kimodo_info', 'motion_guide', 'motion_plan'];
  assert.deepEqual(seen('把 knight.fbx 里的 Walk 导进来', old), USUAL);
  assert.deepEqual(seen('做一个上车坐下的动画', now), USUAL);
  assert.deepEqual(seen('blend the two summaries into one', now), []);
});
