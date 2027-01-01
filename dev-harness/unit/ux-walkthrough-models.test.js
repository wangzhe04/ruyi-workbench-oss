#!/usr/bin/env node
'use strict';
// 3.1 收尾体验走查：几处「界面说什么、按什么顺序说」的纯逻辑。真页面上的那一半在 ux-walkthrough.browser.e2e.js。
//   E 服务商报错的人话（turn-error.js）：每一类都有自己的说法和下一步；认不出就退回原来的画法
//   P 快速跳转（command-palette.js）：等你的排最前、当前这条不再列、输入后在全部线程里找
//   B 助手的一句话（background-tray.js ＋ 13d 的 helpers）：谁、在做什么；工具跑着时的心跳不冒充「在写」
//   D 每条线程自己的草稿（composer-drafts.js）
//   A 状态条（turn-activity.js）：写正文时不说「正在思考」，工具名说人话
//   S 开机头一拍不翻视角（shell-mode.js）
//   K 左栏「要做什么」那半句（thread-facts.js）
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..', '..');
const js = name => import(pathToFileURL(path.join(path.resolve(process.env.RUYI_TEST_PUBLIC || path.join(root, 'ruyi-workbench', 'app', 'public')), 'js', name)).href);   // the page of an older commit, to see a new test fail there
const catalog = lang => JSON.parse(fs.readFileSync(path.join(root, 'ruyi-workbench/app/public/locales', lang + '.json'), 'utf8'));
const t = (key, params = {}) => key + (Object.keys(params).length ? JSON.stringify(params) : '');

describe('E 服务商报错的人话', () => {
  const RAW = '[DeepSeek 请求失败] HTTP 401: {"error":{"message":"Incorrect API key provided: sk-xx","type":"invalid_request_error"}}';
  it('401：说是密钥、点名是哪家，下一步先改密钥；原话只留服务商那一句', async () => {
    const { turnErrorView } = await js('turn-error.js');
    const view = turnErrorView({ errorClass: 'provider_misconfigured', raw: RAW });
    assert.equal(view.kind, 'key');
    assert.equal(view.provider, 'DeepSeek');
    assert.deepEqual(view.actions, ['fixKey', 'retry']);
    assert.equal(view.detail, 'HTTP 401: Incorrect API key provided: sk-xx');
  });
  it('组织暂时不能接收 Claude 回复的 403 只提示联系管理员或换授权模型，普通 403 维持原分类', async () => {
    const { turnErrorView } = await js('turn-error.js');
    const message = "This organization can't receive replies from Claude right now. An Admin of this organization can find the next step ...";
    const json = JSON.stringify({ type: 'error', error: { type: 'permission_error', message } });
    for (const errorClass of ['provider_misconfigured', 'provider_error']) {
      for (const text of [message, json, json.slice(0, -25), message.replace("can't", 'can’t')]) {
        const view = turnErrorView({errorClass, raw: '[Example 请求失败] HTTP 403: ' + text});
        assert.equal(view.kind, 'organizationBlocked');
        assert.deepEqual(view.actions, ['providers']);
        assert.equal(view.detail, '');
        for (const lang of ['zh-CN','en-US']) {
          const words = catalog(lang);
          assert.match(words[view.titleKey], /组织.*Claude|organization.*Claude/i);
          assert.match(words[view.nextKey], /对话已保留.*管理员.*有权使用的模型|conversation is saved.*administrator.*authorized/i);
          assert.doesNotMatch(words[view.nextKey], /重试|密钥|retry|key|Claude Code/i);
        }
      }
    }
    const classify = raw => turnErrorView({ errorClass:'provider_misconfigured', raw }).kind;
    assert.equal(classify('HTTP 403: permission denied'), 'key');
    assert.equal(classify('HTTP 403: ' + JSON.stringify({error:{message:'Forbidden'},context:message})), 'key');
    assert.equal(classify('HTTP 401: ' + message), 'key');
    assert.equal(classify('HTTP 403: 服务商限制此端点或凭据仅供 Claude Code 使用。'), 'clientOnly');
  });
  it('每一类失败各说各的，标题与下一步两种语言都有', async () => {
    const { turnErrorView } = await js('turn-error.js');
    const cases = [
      ['clientOnly', 'provider_misconfigured', 'HTTP 403: 服务商限制此端点或凭据仅供 Claude Code 使用。'],
      ['clientOnly', 'provider_error', 'HTTP 400: 服务商限制此端点或凭据仅供 Claude Code 使用。'],
      ['notFound', 'provider_misconfigured', 'HTTP 404: model_not_found'], ['webpage', 'provider_misconfigured', 'the endpoint returned a web page'],
      ['rate', 'rate_limited', 'HTTP 429: slow down'], ['credit', 'provider_no_credit', 'HTTP 402'], ['idle', 'idle_timeout', ''],
      ['cut', 'network_down', 'terminated (UND_ERR_SOCKET other side closed)'], ['timeout', 'network_down', 'ETIMEDOUT'], ['network', 'network_down', 'fetch failed'],
      ['server', 'provider_error', 'HTTP 500: <html>'], ['rejected', 'provider_error', 'HTTP 422: nope'], ['key', 'provider_misconfigured', 'HTTP 403'],
      ['launch', 'launch_error', 'role library locked'], ['launchNotSaved', 'launch_error:not_saved', 'role library locked'],
    ];
    const zh = catalog('zh-CN'), en = catalog('en-US');
    for (const [kind, errorClass, raw] of cases) {
      const view = turnErrorView({ errorClass, raw });
      assert.equal(view && view.kind, kind, raw);
      assert.ok(view.actions.length > 0, kind + ' 有下一步');
      for (const c of [zh, en]) { assert.ok(c[view.titleKey], view.titleKey); assert.ok(c[view.nextKey], view.nextKey); }
    }
    assert.equal(turnErrorView({ errorClass: 'network_down', raw: 'fetch failed', local: true }).kind, 'local', '本机端点：说服务没开，不说断网');
  });
  it('what the service calls its failure goes before its words, and where another model helps that is the first button of the new look', async () => {
    const { turnErrorView } = await js('turn-error.js');
    const kind = (status, error, errorClass = 'provider_error') => turnErrorView({ errorClass, raw: `HTTP ${status}: ${JSON.stringify({ error })}`, another: true }).kind;
    assert.deepEqual([kind(400, { code: 'model_not_found', message: 'the key of this project' }), kind(403, { code: 'model_not_found' }, 'provider_misconfigured'), kind(400, { code: 'InvalidApiKey' }), kind(400, { type: 'authentication_error', code: 'invalid_request_error' }),
      kind(403, { code: 'Arrearage' }), kind(400, { type: 'billing_error' })], ['notFound', 'notFound', 'key', 'key', 'credit', 'credit']);
    assert.deepEqual([kind(422, { code: 1211, message: 'model_not_found' }), kind(400, { code: null }), kind(500, { type: 'server_error' })], ['rejected', 'rejected', 'server'], 'a code nobody knows says nothing');
    assert.deepEqual([turnErrorView({ errorClass: 'provider_error', raw: 'HTTP 400: {"error":{"code":"model_not_found"}}' }).kind, turnErrorView({ errorClass: 'provider_error', raw: 'HTTP 400: {"error":{"code":"insufficient_quota"}}' }).actions], ['rejected', ['retry', 'providers']], 'the page of today keeps the kinds it has');
    const actions = (errorClass, raw, more = {}) => turnErrorView({ errorClass, raw, another: true, ...more }).actions;
    for (const [errorClass, raw, more] of [['provider_no_credit', 'HTTP 402'], ['provider_misconfigured', 'HTTP 401'], ['provider_misconfigured', 'HTTP 404'], ['network_down', 'fetch failed'], ['network_down', 'fetch failed', { local: true }]]) assert.equal(actions(errorClass, raw, more)[0], 'another', raw);
    for (const [errorClass, raw] of [['rate_limited', 'HTTP 429'], ['provider_error', 'HTTP 500'], ['provider_error', 'HTTP 422'], ['idle_timeout', ''], ['network_down', 'terminated'], ['network_down', 'ETIMEDOUT'], ['launch_error', 'x']]) assert.equal(actions(errorClass, raw)[0], 'retry', raw);
    assert.ok(!turnErrorView({ errorClass: 'provider_no_credit', raw: 'HTTP 402' }).actions.includes('another'), 'not where nobody asked for it');
    for (const lang of ['zh-CN', 'en-US']) for (const key of [turnErrorView({ errorClass: 'provider_no_credit', raw: 'HTTP 402', another: true }).nextKey, 'error.turn.another', 'error.turn.anotherOn', 'error.turn.tries']) assert.ok(catalog(lang)[key], key);
  });
  it('认不出的类别回 null（工具出错、计划被否决），不硬套服务商的说法', async () => {
    const { turnErrorView } = await js('turn-error.js');
    for (const cls of ['tool_error', 'plan_rejected', 'tool_loop', '']) assert.equal(turnErrorView({ errorClass: cls, raw: RAW }), null, cls);
  });
});

describe('P 快速跳转', () => {
  const entries = [
    { group: 'models', label: '引擎 → X' }, { group: 'actions', label: '新线程' }, { group: 'settings', label: '设置 · 体检' },
    ...Array.from({ length: 12 }, (_, i) => ({ group: 'threads', label: '线程 ' + i, keywords: i === 11 ? 'D:\\合同' : '' })),
    { group: 'threads', label: '我就在这条', current: true }, { group: 'waiting', label: '清理缓存' }, { group: 'search', label: '全文搜' },
  ];
  it('没输入：等你的最前、线程只列最近几条且不含当前这条、模型最后、不出全文搜', async () => {
    const { rankPalette, PALETTE_RECENT_THREADS } = await js('command-palette.js');
    const rows = rankPalette(entries, '');
    assert.equal(rows[0].label, '清理缓存');
    assert.equal(rows.filter(r => r.group === 'threads').length, PALETTE_RECENT_THREADS);
    assert.ok(!rows.some(r => r.current) && !rows.some(r => r.group === 'search'));
    assert.equal(rows.at(-1).group, 'models');
  });
  it('有输入：全部线程里找（含当前这条、按文件夹也找得到），每个词都要中，最后总留一条全文搜', async () => {
    const { rankPalette } = await js('command-palette.js');
    assert.deepEqual(rankPalette(entries, '线程 11').map(r => r.label), ['线程 11', '全文搜']);
    assert.deepEqual(rankPalette(entries, '合同').map(r => r.label), ['线程 11', '全文搜']);
    assert.equal(rankPalette(entries, '就在')[0].label, '我就在这条');
    assert.deepEqual(rankPalette(entries, '没有这个').map(r => r.group), ['search']);
  });
});

describe('B 助手的一句话', () => {
  it('在用工具说工具、在写说在写、在等说在等；胶囊数的是在干活的人', async () => {
    const { helperLine, workingHelpers, rowProgressText } = await js('background-tray.js');
    const label = name => ({ powershell_run: '执行命令' }[name] || name);
    assert.deepEqual(helperLine({ status: 'running', tool: 'powershell_run' }, t, { toolLabel: label }), { tone: 'running', text: '执行命令' });
    assert.equal(helperLine({ status: 'running', writing: true }, t).text, 'bgTray.helper.writing');
    assert.equal(helperLine({ status: 'queued' }, t).text, 'bgTray.helper.waiting');
    assert.equal(helperLine({ status: 'waiting_resource' }, t).text, 'bgTray.helper.waitingTurn');
    assert.equal(helperLine({ status: 'succeeded' }, t).tone, 'done');
    assert.equal(helperLine({ status: 'failed' }, t).tone, 'failed');
    const run = { kind: 'run', helpers: [{ status: 'running' }, { status: 'waiting_resource' }, { status: 'queued' }, { status: 'succeeded' }] };
    assert.equal(workingHelpers([run]), 2);
    assert.equal(workingHelpers([run, { kind: 'shell' }]), 0, '混着命令时照旧说「后台 N」');
    assert.equal(rowProgressText({ ...run, progress: { done: 1, total: 4 }, tail: '调用工具 powershell_run' }, t), 'bgTray.row.steps{"done":1,"total":4}', '有逐个助手的行就不再印原始进度');
  });

  it('服务端给的 helpers：流式心跳盖不掉手上那个还没返回的工具；没起跑的不带动作', () => {
    process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ux-models-'));
    const { loadServerInternals } = require('../lib/server-internals');
    const { activeAgentRuns, sessionBackgroundRunRows } = loadServerInternals(['activeAgentRuns', 'sessionBackgroundRunRows']);
    const log = (...rows) => rows.map(([text, kind], i) => ({ at: '2026-12-22T00:00:0' + i + '.000Z', text, ...(kind ? { kind } : {}) }));
    activeAgentRuns.set('run_ux', { run: { sessionId: 'sess_ux', kind: 'orchestrate_agents', nodes: [
      { id: 'a', roleLabel: '接口', task: '查接口', status: 'running', startedAt: '2026-12-22T00:00:00.000Z', progressLog: log(['调用工具 powershell_run'], ['模型流式响应中', 'gen']) },
      { id: 'b', task: '改页面', status: 'running', progressLog: log(['工具返回 成功 · x'], ['生成中 · 20 字', 'gen']) },
      { id: 'c', task: '跑测试', status: 'queued', progressLog: [] },
    ] } });
    try {
      const [row] = sessionBackgroundRunRows('sess_ux');
      assert.deepEqual(row.helpers.map(h => [h.id, h.label, h.status, h.tool || '', h.writing === true]),
        [['a', '接口', 'running', 'powershell_run', false], ['b', '改页面', 'running', '', true], ['c', '跑测试', 'queued', '', false]]);
    } finally { activeAgentRuns.delete('run_ux'); }
  });
});

describe('D 每条线程自己的草稿', () => {
  const fly = (drafts, text, seq, attachments = []) => drafts.fly('A', drafts.sending('A', { text, attachments }), seq);
  function make(createComposerDrafts, seed = {}, tab = new Map()) {
    const doc = new EventTarget(), input = new EventTarget(), store = new Map(Object.entries(seed));
    input.value = '';
    const page = { id: '' }, returned = [], looks = [];
    const drafts = createComposerDrafts({ input, currentId: () => page.id, documentRef: doc, later: queueMicrotask, pause: 0, cameBack: (id, files) => returned.push([id, files.map(file => file.name)]), lookAgain: id => looks.push(id),
      storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
      tabStorage: { getItem: k => tab.get(k) ?? null, setItem: (k, v) => tab.set(k, v) } });
    const type = text => { input.value = text; input.dispatchEvent(new Event('input')); };
    const go = id => { page.id = id; doc.dispatchEvent(new Event('ruyi:thread-shown')); };
    const creating = () => doc.dispatchEvent(new Event('ruyi:thread-creating'));
    const created = id => { page.id = id; doc.dispatchEvent(Object.assign(new Event('ruyi:thread-shown'), { detail: { created: true } })); };
    const taken = () => doc.dispatchEvent(new Event('ruyi:composer-taken')), failed = () => doc.dispatchEvent(new Event('ruyi:thread-not-created'));
    const compose = on => doc.dispatchEvent(new Event(on ? 'compositionstart' : 'compositionend'));
    return { doc, page, returned, looks, drafts, input, type, go, store, creating, created, taken, failed, compose };
  }
  it('换线程各归各；发出去就忘掉；新线程是空的，旧的那条不丢', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts);
    f.go('A'); f.type('写给 A 的半句');
    f.go('B'); assert.equal(f.input.value, '', '不把 A 的话带进 B');
    f.type('写给 B 的');
    f.go('A'); assert.equal(f.input.value, '写给 A 的半句');
    f.input.value = '';   // 起新线程时外层直接清空，不发 input 事件
    f.go('NEW'); assert.equal(f.input.value, '');
    f.go('A'); assert.equal(f.input.value, '写给 A 的半句', '起了新线程，A 的草稿还在');
    f.go('B');
    f.drafts.gone('B', f.drafts.sending('B', f.drafts.snapshot('B')));
    await Promise.resolve();
    f.go('A'); f.go('B'); assert.equal(f.input.value, '', '发出去的不再回来');
    f.type('第一句'); f.input.dispatchEvent(new Event('ruyi:composer-sent')); f.input.value = '第一句，接着写的';
    await Promise.resolve();
    f.go('A'); f.go('B'); assert.equal(f.input.value, '第一句，接着写的', '在飞时继续写的仍是草稿');
  });
  it('按了新建、还没建好时打的字跟着进新线程；旧线程留着按下那一刻的话', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts);
    f.go('A'); f.type('A 的半句');
    f.creating(); f.type('写给新线程的'); f.created('N1');
    assert.equal(f.input.value, '写给新线程的', '打的字还在眼前');
    f.go('A'); assert.equal(f.input.value, 'A 的半句', '旧线程是按下新建那一刻的话');
    f.go('N1'); assert.equal(f.input.value, '写给新线程的');
    f.go('A'); f.creating(); f.created('N2');
    assert.equal(f.input.value, '', '没再打字：新线程是空的');
    f.go('A'); f.creating(); f.type('改主意了'); f.go('B');
    assert.equal(f.input.value, '', '没等新建、去看了别的线程：不带过去');
    f.go('A'); assert.equal(f.input.value, '改主意了', '字留在原来那条');
    f.creating(); f.type(''); f.created('N3');
    f.go('A'); assert.equal(f.input.value, '改主意了', '建好之前清空输入框，不清掉旧线程的草稿');
    f.creating(); f.type('改成这句发出去'); f.taken(); f.drafts.gone('A', f.drafts.sending('A', f.drafts.snapshot('A')));
    await Promise.resolve();
    f.created('N4'); f.go('A'); assert.equal(f.input.value, '', '期间发出去的，不再变回旧线程的草稿');
  });
  it('新建期间：没有 input 事件的插入也跟着走；正交给旧线程的话不跟过去；当前线程已删时接着打的字不丢', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts);
    f.go('A'); f.creating(); f.input.value = '@报告.docx '; f.created('N1');
    assert.equal(f.input.value, '@报告.docx ', '插入的引用');
    f.go('A'); f.creating(); f.type('插话'); f.taken(); f.created('N2');
    assert.equal(f.input.value, '', '插话还在飞：不出现在新线程里');
    f.go('A'); f.type('交给管家的备注'); f.creating(); f.type(''); f.taken(); f.created('N3');
    f.go('A'); assert.equal(f.input.value, '', '备注已经交出去，不变回草稿');
    f.type('你好'); f.creating(); f.type('你好，还有后半句');   // A 已删：发送先起一条新线程，请求在飞时接着写
    f.input.dispatchEvent(new Event('ruyi:composer-sent')); f.created('N4');
    await Promise.resolve();
    assert.equal(f.input.value, '你好，还有后半句');
    assert.equal(f.drafts.draftOf('N4'), '你好，还有后半句');
  });
  it('发出去的话按线程收尾：到了就从那条的草稿里拿掉，没递出去就放回那条，接着写的字都留着', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts), { drafts } = f;
    f.go('A'); f.type('第一句');
    f.go('B'); f.type('写给 B 的');
    drafts.gone('A', drafts.sending('A', { text: '第一句' })); assert.deepEqual([drafts.draftOf('A'), f.input.value], ['', '写给 B 的'], '人在 B，A 的那句到了');
    drafts.back('A', '第一句'); assert.deepEqual([drafts.draftOf('A'), f.input.value], ['第一句', '写给 B 的'], '人在 B，A 的那句没递出去');
    drafts.back('B', '先发的'); assert.equal(f.input.value, '先发的\n写给 B 的', '没递出去的排在后来写的前面');
    drafts.gone('B', drafts.sending('B', { text: '先发的' })); assert.equal(f.input.value, '写给 B 的');
    f.type('好的'); drafts.back('B', '好'); assert.equal(f.input.value, '好\n好的', '后来写的恰好也以它开头：两份都在');
    drafts.gone('B', { text: '不是这句' }); assert.equal(f.input.value, '好\n好的', '草稿里没有那句：不动');
    f.input.value = '模板写进来的'; assert.equal(drafts.draftOf('B'), '模板写进来的', '直接写进框里的字没有 input 事件，也算数');
    const long = '长'.repeat(120000);
    f.go('A'); f.type(long); f.go('B'); assert.deepEqual([drafts.draftOf('A').length, JSON.parse(f.store.get('wcw.drafts')).A.length], [120000, 100000], '手上是整的，盘上只有前一段');
    drafts.gone('A', drafts.sending('A', { text: long })); assert.equal(drafts.draftOf('A'), '');
  });
  it('正在新建线程时，旧线程的话回来或到了，都不跟去新线程', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts), { drafts } = f;
    f.go('A'); f.type(''); f.creating(); drafts.back('A', 'A 没递出去的'); f.created('N1');
    assert.equal(f.input.value, '', '没接着打字：新线程是空的');
    assert.equal(drafts.draftOf('A'), 'A 没递出去的');
    f.go('A'); f.type(''); f.creating(); f.type('写给新线程的'); drafts.back('A', '又没递出去'); f.created('N2');
    assert.deepEqual([f.input.value, drafts.draftOf('A')], ['写给新线程的', '又没递出去']);
  });
  it('新线程没建成、或人改去了别的线程：旧线程自己的话和框里的字都在', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    for (const leave of [f => f.failed(), f => f.go('B')]) {
      const f = make(createComposerDrafts), { drafts } = f;
      f.go('A'); f.type(''); f.creating(); f.type('写给新线程的'); drafts.back('A', '没递出去的');
      assert.equal(drafts.draftOf('A'), '没递出去的', '新线程还在建：右栏里看甲，是甲自己的话');
      leave(f); f.go('B'); assert.equal(drafts.draftOf('A'), '没递出去的\n写给新线程的');
      f.go('A'); f.creating(); f.type('没递出去的\n写给新线程的，再写'); drafts.back('A', '又一句'); leave(f); f.go('B');
      assert.equal(drafts.draftOf('A'), '又一句\n没递出去的\n写给新线程的，再写', '按下那一刻就在框里的字不重复');
    }
    const f = make(createComposerDrafts);
    f.go('A'); f.type('开头'); f.creating(); f.failed(); f.drafts.write('A', '开头，在右栏接着写完');
    assert.equal(f.input.value, '开头，在右栏接着写完', '没建成之后，右栏写的照样进工作台');
  });
  it('输入法组字时不动框里的字，组完再做；换成别的字之后，到了的那句不从新字里裁', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts), { drafts } = f;
    f.go('A'); f.compose(true); f.type('zai'); drafts.back('A', '没递出去的');
    assert.equal(f.input.value, 'zai', '拼到一半，不动'); f.type('再说'); f.compose(false); await Promise.resolve();
    assert.equal(f.input.value, '没递出去的\n再说');
    f.type('好'); const first = drafts.sending('A', drafts.snapshot('A')); f.type(''); f.type('好几处还要改'); drafts.gone('A', first); assert.equal(f.input.value, '好几处还要改');
    f.type('好'); const second = drafts.sending('A', drafts.snapshot('A')); f.type('好，再补半句'); drafts.gone('A', second); assert.equal(f.input.value, '，再补半句');
  });
  it('组字的那个框没等到收尾就不在了：不会一直等下去；没等建好又按一次「新建」：字仍是写给新线程的', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts), { drafts } = f, gone = Object.assign(new EventTarget(), { isConnected: true });
    f.go('A'); f.doc.dispatchEvent(Object.defineProperty(new Event('compositionstart'), 'target', { value: gone }));
    drafts.back('A', '没递出去的'); assert.equal(f.input.value, '');
    gone.isConnected = false; await new Promise(go => setTimeout(go, 400)); assert.equal(f.input.value, '没递出去的');
    f.type('甲里写了一半'); f.creating(); f.type('给新线程的'); f.creating(); f.created('N1');
    assert.deepEqual([f.input.value, drafts.draftOf('A')], ['给新线程的', '甲里写了一半']);
  });
  const idle = { session: { messages: [] }, resumable: { dangling: false } };
  it('发出去、线程里还没有的那句：不是草稿，也没有丢；只有线程的正文能让它放手，说没有就回到草稿，附件也回来', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const tab = new Map(), f = make(createComposerDrafts, {}, tab), { drafts } = f, stored = key => JSON.parse(f.store.get(key) || '{}').A, file = { id: 'f1', name: '表.xlsx', path: 'C:/x', previewUrl: 'blob:1' };
    const reload = (box = '') => { const next = make(createComposerDrafts, { ...Object.fromEntries(f.store), ...(box ? { 'wcw.draft': box } : {}) }, tab); next.input.value = box; return next; };
    f.go('A'); f.type('第一句'); f.input.value = ''; const first = fly(drafts, '第一句', 4, [file]);
    assert.deepEqual([f.input.value, drafts.draftOf('A'), stored('wcw.drafts'), stored('wcw.flight').map(row => [row.text, row.seq, row.files])], ['', '', undefined, [['第一句', 4, [{ id: 'f1', name: '表.xlsx', path: 'C:/x' }]]]], '另一扇窗看到的草稿当场就空了');
    f.type('接着写的'); f.input.value = ''; const second = fly(drafts, '接着写的', 4); f.type('第三句'); assert.deepEqual([stored('wcw.drafts'), stored('wcw.flight').length], ['第三句', 2]);
    assert.deepEqual(drafts.seen('A', idle), []); assert.equal(f.input.value, '第三句', '这一页自己还在等回话：别的读取不来插手');
    // 这时刷新，开机恢复的框里只有第三句；读到线程之前框里先是它。
    let page = reload('第三句'); page.page.id = 'A'; page.drafts.seen('A', { ...idle, relay: { channel: 'queued' } }); page.go('A'); assert.equal(page.input.value, '第三句', '线程还在忙：不下结论');
    const waits = { ...idle, accepted: [{ text: '第一句', files: [] }, { text: '接着写的', files: [] }] };
    page.drafts.seen('A', waits); assert.deepEqual([page.input.value, JSON.parse(page.store.get('wcw.flight')).A.length], ['第三句', 2], '服务端只在内存里拿着：还不放手，它这时没了也不丢');
    page.drafts.seen('A', idle); assert.equal(page.input.value, '第一句\n接着写的\n第三句'); assert.equal(page.drafts.begun('A'), 0, '是从前写的'); assert.equal(page.store.has('wcw.flight'), false);
    assert.deepEqual(page.returned, [['A', ['表.xlsx']]]);
    page = reload('第三句'); page.page.id = 'A'; page.drafts.seen('A', idle); page.go('A'); assert.equal(page.input.value, '第一句\n接着写的\n第三句', '线程先读到、框后换上：一句不少');
    page = reload(); page.go('A'); page.drafts.seen('A', { session: { messages: [{ role: 'user', content: '第一句', turnSeq: 5, attachments: [file] }, { role: 'user', content: '接着写的', turnSeq: 5 }] }, resumable: { live: true } });
    assert.deepEqual([page.input.value, page.store.has('wcw.flight')], ['第三句', false], '两句都在正文里了');
    page = reload(); page.go('A'); page.drafts.seen('A', { session: { messages: [{ role: 'user', content: '第一句', turnSeq: 3 }, { role: 'user', content: '接着写的', turnSeq: 4 }] }, resumable: {} });
    assert.equal(page.input.value, '第一句\n接着写的\n第三句', '从前说过同样的话，不算这一次到了');
    // 这一页自己：到了就放手；流完了却没见到它，下一次读到线程时回来；自己放回去的不会再来一遍。
    drafts.landed('A', first); assert.equal(drafts.loose('A', second), true); assert.deepEqual(drafts.seen('A', idle), ['接着写的']); assert.deepEqual([f.input.value, f.store.has('wcw.flight')], ['接着写的\n第三句', false]);
    assert.equal(drafts.back('A', '接着写的', second), false, '已经由读取放回去的，不再来一遍'); assert.equal(f.input.value, '接着写的\n第三句');
    const fourth = fly(drafts, '第四句', 4); assert.equal(drafts.back('A', '第四句', fourth), true); drafts.seen('A', idle); assert.equal(f.input.value, '第四句\n接着写的\n第三句');
    // 同一句话说了两遍，都没有定论：各是各的，各回来一次。
    f.type(''); const twice = [fly(drafts, '再来', 4), fly(drafts, '再来', 4)]; twice.forEach(key => drafts.loose('A', key)); assert.deepEqual(drafts.seen('A', idle), ['再来', '再来']); assert.equal(f.store.has('wcw.flight'), false);
  });
  it('两扇窗开着同一条线程：这一扇发出去的那句，另一扇的框里也没有了，人在哪一扇都一样', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js'), heard = [], before = globalThis.addEventListener; globalThis.addEventListener = (name, tell) => { if (name === 'storage') heard.push(tell); };
    try {
      const store = new Map(), shared = tell => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); for (const other of heard) if (other !== tell()) other({ key: k, newValue: v }); }, removeItem: k => { store.delete(k); for (const other of heard) if (other !== tell()) other({ key: k, newValue: null }); } });
      const open = () => { const at = heard.length, doc = Object.assign(new EventTarget(), { hasFocus: () => doc.focus === true }), input = Object.assign(new EventTarget(), { value: '' });
        const drafts = createComposerDrafts({ input, currentId: () => 'A', documentRef: doc, later: queueMicrotask, pause: 0, storage: shared(() => heard[at]), tabStorage: null }); doc.dispatchEvent(new Event('ruyi:thread-shown')); return { doc, input, drafts }; };
      const one = open(), two = open(); one.doc.focus = true; one.input.value = '发出去的那句'; one.input.dispatchEvent(new Event('input')); assert.equal(two.input.value, '发出去的那句', '对照：没发之前两边是同一份');
      one.input.value = ''; const key = fly(one.drafts, '发出去的那句', 0); assert.equal(two.input.value, '');
      one.doc.focus = false; two.doc.focus = true; one.drafts.landed('A', key); two.drafts.seen('A', { session: { messages: [{ role: 'user', content: '发出去的那句', turnSeq: 1 }] }, resumable: {} });
      assert.deepEqual([two.input.value, one.input.value, store.size], ['', '', 0]);
    } finally { if (before) globalThis.addEventListener = before; else delete globalThis.addEventListener; }
  });
  it('只有附件的那句也一样；同一页里回来的是原来的附件（带预览）', async () => {
    const { createWordsInFlight } = await js('words-in-flight.js'); const store = new Map(), kept = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }, file = { name: 'a.png', previewUrl: 'blob:1', protectedImage: { policyStamp: 'the rules' }, imageBasePreview: { url: 'blob:2' }, imageManualMaskRequired: true };
    const words = createWordsInFlight({ storage: kept, tabStorage: null }); let key = words.leave('A', { text: '', attachments: [file] }, 1); assert.deepEqual(JSON.parse(store.get('wcw.flight')).A[0].files, [{ name: 'a.png', imageManualMaskRequired: true }], '预览的地址、保护规则的副本不进本机存储');
    const said = files => ({ session: { messages: [{ role: 'user', content: '别的话', turnSeq: 2, attachments: files }] }, resumable: {} });
    words.loose('A', key); assert.equal(words.seen('A', said([])).back[0].files[0], file, '后来的别的话不算它到了'); words.leave('A', { text: '', attachments: [file] }, 1); assert.deepEqual([words.seen('A', said([{ name: 'a.png' }])).back, store.size], [[], 0]);
    const mine = { id: 'f1', name: 'image.png' }, other = { id: 'f2', name: 'image.png' }; key = words.leave('A', { text: '', attachments: [mine] }, 1); words.loose('A', key);
    assert.equal(words.seen('A', said([other])).back[0]?.files[0], mine, '另一扇窗贴的图也叫 image.png：不是这一张，它回到框里');
    const mixed = words.leave('A', { text: '别的话', attachments: [mine] }, 1); words.loose('A', mixed);
    assert.equal(words.seen('A', said([other])).back[0]?.files[0], mine, '文字相同也要核对附件编号');
    const pair = words.leave('A', { text: '', attachments: [mine, other] }, 1); words.loose('A', pair);
    assert.deepEqual(words.seen('A', said([mine])).back[0]?.files, [mine, other], '只对上一个附件还不够');
    const plain = words.leave('A', { text: '别的话' }, 1); words.loose('A', plain);
    assert.deepEqual(words.seen('A', said(null)).back, [], '纯文字可以没有附件列表');
    const part = words.leave('A', { text: '好', attachments: [] }, 1); words.loose('A', part);
    assert.equal(words.seen('A', { session: { messages: [{ role: 'user', content: '好的，跑一下测试', turnSeq: 2 }] }, resumable: {} }).back[0]?.text, '好', '别处说的话里有这一个字：不是这一句');
  });
  it('另一个标签页在路上的话，半分钟之内不去动它，过后自己再看一次', async () => {
    const { createWordsInFlight } = await js('words-in-flight.js');
    const store = new Map(), kept = map => ({ getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }); let time = 1000;
    const make = () => createWordsInFlight({ storage: kept(store), tabStorage: kept(new Map()), now: () => time }), one = make(), two = make(), texts = (words, answer = idle) => words.seen('A', answer).back.map(row => row.text);
    one.leave('A', { text: '第一页说的' }, 0); assert.deepEqual(two.seen('A', idle), { back: [], again: 30000 }); time += 31000; assert.deepEqual(texts(two), ['第一页说的']); assert.deepEqual(texts(two), []);
    const taken = one.leave('A', { text: '另一扇窗放回去的' }, 0); time += 31000; assert.deepEqual(texts(two), ['另一扇窗放回去的']); assert.equal(one.landed('A', taken), false, '已经了结：这一扇不再放一遍');
    store.set('wcw.flight', '{坏的'); assert.deepEqual(texts(two), []); two.leave('A', { text: '照样能记' }, 0); assert.equal(JSON.parse(store.get('wcw.flight')).A.length, 1);
    const none = createWordsInFlight({ storage: null, tabStorage: null }); none.loose('A', none.leave('A', { text: 'x' }, 0)); assert.deepEqual(texts(none), ['x'], '本机存不了：这一页里照样不丢');
  });
  it('眼前的线程被删了：写给它的半句不带进下一条，之后接着写的才归接下来打开的那一条', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js'), f = make(createComposerDrafts), gone = id => { f.page.id = ''; f.doc.dispatchEvent(Object.assign(new Event('ruyi:thread-gone'), { detail: { id } })); };
    f.go('B'); f.type('给 B 的'); f.go('A'); f.type('给 A 的半句'); f.drafts.loose('A', fly(f.drafts, '没有定论的', 0)); gone('A');
    assert.deepEqual([JSON.parse(f.store.get('wcw.drafts')), f.store.has('wcw.flight')], [{ B: '给 B 的' }, false], '它的草稿和没有定论的话都跟着走');
    f.go('B'); assert.equal(f.input.value, '给 B 的'); f.go('C'); f.type('给 C 的半句'); gone('C'); f.creating(); f.created('N'); assert.equal(f.input.value, '', '新线程是空的');
    f.go('D'); f.type('半句'); gone('D'); f.type('删了以后写的'); f.go('B'); assert.equal(f.input.value, '给 B 的\n删了以后写的'); gone('X'); assert.equal(f.input.value, '给 B 的\n删了以后写的', '删的是别的线程：不动');
  });
  it('哪一条还有没人收下的话：框里的、草稿、另一扇窗存下的、在路上的；几条一起删的时候留着它', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js'), f = make(createComposerDrafts), open = () => ['A', 'B', 'C', 'D', 'E'].filter(id => f.drafts.unsent(id)).join('');
    f.go('A'); assert.equal(open(), ''); f.type('写到一半'); assert.equal(open(), 'A'); f.go('B'); assert.equal(open(), 'A', '换走了，草稿还在'); const key = f.drafts.fly('B', f.drafts.sending('B', { text: '还在路上', attachments: [] }), 0); assert.equal(open(), 'AB'); f.drafts.landed('B', key); assert.equal(open(), 'A');
    f.store.set('wcw.drafts', JSON.stringify({ A: '写到一半', C: '另一扇窗里写的', D: '   ' })); assert.equal(open(), 'AC'); f.store.set('wcw.drafts', '{坏的'); assert.equal(open(), 'A');
  });
  it('眼前的线程被删了：附件同此。之后加的归接下来打开的那一条，它自己的不带过去', async () => {
    const had = {}, set = (key, value) => { had[key] = Object.getOwnPropertyDescriptor(globalThis, key); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); };
    const doc = new EventTarget(), node = () => ({ children: [], classList: { add() {} }, dataset: {}, style: {}, append() {}, appendChild() {}, setAttribute() {} });
    set('document', Object.assign(doc, { createElement: node, createElementNS: node, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] }));
    set('window', globalThis); set('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    set('FileReader', class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } });
    let hold = null; set('fetch', async (url, options) => { if (hold) await hold; return new Response(JSON.stringify({ ok: true, file: { id: 'f', name: JSON.parse(options.body).name, size: 3 } })); });
    try {
      const { state } = await js('state.js'), { createAttachmentTray } = await js('attachment-tray.js');
      Object.assign(state, { config: {}, currentSession: null, attachments: [], uploading: 0 });
      const tray = createAttachmentTray(), tell = (type, detail) => doc.dispatchEvent(new CustomEvent(type, { detail })), names = () => state.attachments.map(file => file.name);
      const show = id => { state.currentSession = { id }; tell('ruyi:thread-shown', {}); }, add = name => tray.uploadFiles([{ name, size: 3 }]), gone = id => { if (state.currentSession?.id === id) state.currentSession = null; tell('ruyi:thread-gone', { id }); };
      show('B'); await add('给B.pdf'); show('A'); await add('给A.pdf'); gone('A');
      assert.deepEqual(names(), ['给A.pdf'], '开始页上还看得见'); await add('合同.pdf');
      show('NEW'); assert.deepEqual(names(), ['合同.pdf']); show('B'); assert.deepEqual(names(), ['给B.pdf']); show('NEW'); assert.deepEqual(names(), ['合同.pdf']);
      let open; hold = new Promise(resolve => { open = resolve; }); const late = add('还在传.pdf'); gone('NEW'); show('C'); assert.equal(state.uploading, 0, '被删的那条还在传的，不拦住这条的发送');
      open(); await late; assert.deepEqual(names(), []); gone('B'); show('B'); assert.deepEqual(names(), [], '删的是没开着的那条：它的附件也不留');
    } finally { for (const [key, was] of Object.entries(had)) if (was) Object.defineProperty(globalThis, key, was); else delete globalThis[key]; }
  });
  it('开机恢复的字只有整扇窗的一份：线程自己存的有就用它的，它是别的线程的就留在那边', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const boot = (drafts, draft, box = draft) => { const f = make(createComposerDrafts, { 'wcw.drafts': JSON.stringify(drafts), 'wcw.draft': draft }); f.input.value = box; return f; };
    for (const [name, f, id, box, all] of [['同一份', boot({ A: '半句' }, '半句'), 'A', '半句', { A: '半句' }], ['线程自己的更全', boot({ A: '第一句\n半句' }, '半句'), 'A', '第一句\n半句', { A: '第一句\n半句' }],
      ['打开之前又打了字', boot({ A: '第一句\n半句' }, '半句', '半句，还有'), 'A', '第一句\n半句，还有', { A: '第一句\n半句，还有' }], ['是 B 的', boot({ B: '给 B 的' }, '给 B 的'), 'A', '', { B: '给 B 的' }],
      ['还没有线程时写的', boot({}, '没有归处的'), 'A', '没有归处的', { A: '没有归处的' }], ['框里的比存下的新（插入的引用）', boot({ A: 'abc' }, 'abc @file.txt'), 'A', 'abc @file.txt', { A: 'abc @file.txt' }],
      ['打开之前删了字', boot({ A: '第一句\nrest' }, 'rest', 'res'), 'A', '第一句\nres', { A: '第一句\nres' }], ['打开之前在中间加了字', boot({ A: 'hello world' }, 'hello world', 'hello big world'), 'A', 'hello big world', { A: 'hello big world' }],
      ['是 B 的，打开 A 之前又接着打了', boot({ A: '给 A 的', B: '给 B 的' }, '给 B 的', '给 B 的新的'), 'A', '给 A 的\n新的', { B: '给 B 的', A: '给 A 的\n新的' }], ['两份不相干', boot({ A: '甲' }, '乙'), 'A', '甲\n乙', { A: '甲\n乙' }]]) {
      f.go(id); assert.equal(f.input.value, box, name); assert.deepEqual(JSON.parse(f.store.get('wcw.drafts')), all, name);
    }
  });
  it('每条线程记着这一份是什么时候动笔的；上次留下的算很久以前', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts, { 'wcw.drafts': JSON.stringify({ A: '上次留下的' }) }), { drafts } = f, at = Date.now();
    f.go('A'); assert.equal(drafts.begun('A'), 0); f.type('上次留下的，再写'); assert.equal(drafts.begun('A'), 0);
    f.type(''); assert.ok(drafts.begun('A') >= at, '空框：此刻'); f.type('好'); const begun = drafts.begun('A'); assert.ok(begun >= at);
    await new Promise(go => setTimeout(go, 20)); f.type('好，继续'); assert.equal(drafts.begun('A'), begun, '接着写不算重新动笔');
    f.go('B'); f.input.value = '模板写进来的'; assert.equal(drafts.begun('B'), 0, '不知道是什么时候放进来的：算早');
  });
  it('另一处看着同一份草稿的会被告诉；另一个标签页写的不会被这边抹掉', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const heard = []; let elsewhere = null; const add = globalThis.addEventListener;
    globalThis.addEventListener = (name, run) => { if (name === 'storage') elsewhere = run; };
    let f; try { f = make(createComposerDrafts); } finally { if (add) globalThis.addEventListener = add; else delete globalThis.addEventListener; }
    f.drafts.onChange(id => heard.push(id));
    const read = []; f.drafts.onChange(id => read.push(f.drafts.draftOf(id)));
    f.go('A'); f.drafts.write('A', '右栏里打的'); assert.deepEqual([...new Set(read)], ['右栏里打的'], '被告诉的那一刻，读到的已经是新的'); heard.length = 0;
    f.go('A'); f.type('这边的'); f.drafts.write('C', '右栏的'); assert.deepEqual([...new Set(heard)], ['A', 'C']);
    f.store.set('wcw.drafts', JSON.stringify({ A: '这边的', B: '另一页写的' })); elsewhere({ key: 'wcw.drafts', newValue: f.store.get('wcw.drafts') });
    f.type('这边接着写'); assert.deepEqual(JSON.parse(f.store.get('wcw.drafts')), { B: '另一页写的', A: '这边接着写' });
    const other = value => { f.store.set('wcw.drafts', JSON.stringify(value)); elsewhere({ key: 'wcw.drafts', newValue: f.store.get('wcw.drafts') }); };
    other({ B: '另一页写的' }); assert.equal(f.input.value, '', '同一条线程，另一页把它发出去了：这边不留着发过的话');
    const seen = f.store.get('wcw.drafts'); other({ A: '另一页的字', B: '另一页写的' }); assert.deepEqual([f.input.value, f.store.get('wcw.drafts')], ['另一页的字', JSON.stringify({ A: '另一页的字', B: '另一页写的' })], '跟着换，但不再存一遍'); assert.ok(seen);
    f.doc.hasFocus = () => true; other({ A: '晚到的回声' }); assert.equal(f.input.value, '另一页的字', '人就在这一页上打字：不换'); f.doc.hasFocus = undefined;
    f.input.value = '这边没存的'; other({ A: '另一页的' }); assert.equal(f.input.value, '这边没存的', '这边手上有自己的字：不换');
  });
  it('还没有线程时写的，归第一条打开的线程；存在本机，坏数据当没有', async () => {
    const { createComposerDrafts } = await js('composer-drafts.js');
    const f = make(createComposerDrafts);
    f.type('先写的'); f.go('A'); assert.equal(f.input.value, '先写的');
    assert.deepEqual(JSON.parse(f.store.get('wcw.drafts')), { A: '先写的' });
    const again = make(createComposerDrafts, { 'wcw.drafts': f.store.get('wcw.drafts') });
    again.go('A'); assert.equal(again.input.value, '先写的');
    const broken = make(createComposerDrafts, { 'wcw.drafts': '{oops' });
    broken.go('A'); assert.equal(broken.input.value, '');
  });
});

describe('A 状态条', () => {
  it('正文在往外写时说「正在写回答」，一用工具就换回来；工具名走人话', async () => {
    const { createTurnActivity, describeTurnActivity } = await js('turn-activity.js');
    const activity = createTurnActivity({ now: () => 1000 });
    activity.consume({ type: 'thinking_delta', text: '…' });
    assert.equal(describeTurnActivity(activity.snapshot(1000), t).label, 'turnActivity.phase.thinking');
    activity.consume({ type: 'assistant_delta', text: '好的' });
    const writing = describeTurnActivity(activity.snapshot(1000), t);
    assert.equal(writing.head, 'turnActivity.phase.writing');
    activity.consume({ type: 'tool_use', id: 'x', name: 'powershell_run' });
    const using = describeTurnActivity(activity.snapshot(1000), t, { toolLabel: () => '执行命令' });
    assert.equal(using.head, 'turnActivity.phase.calling_tool · turnActivity.action.tool{"p1":"执行命令"}');
    activity.consume({ type: 'permission_request', requestId: 'p', toolName: 'powershell_run' });
    assert.match(describeTurnActivity(activity.snapshot(1000), t, { toolLabel: () => '执行命令' }).action, /执行命令/);
  });
});

describe('S 开机头一拍不翻视角', () => {
  const make = async ({ attribute, stored, pending }) => {
    const { createShellModeController } = await js('shell-mode.js');
    const attrs = new Map([['data-shell-mode', attribute]]), store = new Map(stored ? [['wcw.shellMode', stored]] : []);
    const documentElement = { dataset: {}, getAttribute: k => attrs.get(k) ?? null, setAttribute: (k, v) => attrs.set(k, v) };
    const recovered = [];
    const controller = createShellModeController({ canEnterSteward: () => false, configPending: () => pending, recoverStewardShell: () => { recovered.push(1); attrs.set('data-shell-mode', 'classic'); return 'classic'; },
      documentRef: { documentElement, getElementById: () => null }, storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
    return { mode: controller.bindShellModeControl(), attr: attrs.get('data-shell-mode'), recovered: recovered.length };
  };
  it('配置还没到：预绘的管家视角原样留着；配置到了、进不去，照旧退回工作台；存了工作台的人不受影响', async () => {
    assert.deepEqual(await make({ attribute: 'steward', stored: '', pending: true }), { mode: 'steward', attr: 'steward', recovered: 0 });
    assert.deepEqual(await make({ attribute: 'steward', stored: '', pending: false }), { mode: 'classic', attr: 'classic', recovered: 1 });
    assert.equal((await make({ attribute: 'classic', stored: 'classic', pending: true })).attr, 'classic');
  });
});

describe('K 左栏只说要做什么', () => {
  it('权限给「动词＋文件」那半句；提问与老形状给空串，由调用方用原句', async () => {
    const { stewardAskWhat, stewardAskText } = await js('thread-facts.js');
    const asks = { kind: 'permission', toolName: 'file_write', target: 'a.txt', text: '等你放行:写入文件「a.txt」' };
    assert.equal(stewardAskWhat(asks, t), 'stewardShell.askYou.permissionTarget{"verb":"tools.verb.file_write","name":"a.txt"}');
    assert.match(stewardAskText(asks, t), /^stewardShell\.askYou\.permission\{/);
    assert.equal(stewardAskWhat({ kind: 'question', text: '要等吗?' }, t), '');
    assert.equal(stewardAskWhat({ kind: 'permission', text: '等你放行:xx' }, t), '');
  });
});
