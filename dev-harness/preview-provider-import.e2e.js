#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home');
// Exercise the shipped helper, full server, round-trip status and persistence.
// Both installations and all connection details are disposable fixtures.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const { spawnSync, execFile } = require('node:child_process');
const { home, serve, SERVER } = require('./lib/data-backup-server');
const { releaseEnvironment } = require('./lib/release-checks');
const { createRunner } = require('./lib/harness');
const t = createRunner('PREVIEW PROVIDER IMPORT'), { ok } = t;
const place = home('ruyi-preview-import-'), files = path.join(place.dir, 'files');
const app = path.join(files, 'workbench', 'app'), data = path.join(files, 'data');
const cli = path.join(files, 'import-providers.cjs'), source = path.join(place.dir, '正式配置.json');
const sample = 'sess_abcdef1234567890';
let child;
async function check() {
  fs.mkdirSync(app, { recursive: true });
  fs.mkdirSync(data);
  const empty = { configSchema: 13, providers: [], permissionMode: 'default', autoImportMcpServers: false,
    autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: false };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(empty));
  fs.copyFileSync(SERVER, path.join(app, 'server.js'));
  const env = { ...releaseEnvironment(place.user, data), WCW_TEST_NO_NET_ANCHORS: '1', WCW_NO_BROWSER: '1',
    RUYI_BUNDLED_COMPONENTS: '0', RUYI_PREVIEW_CHANNEL: '4.0', RUYI_PREVIEW_MOTION_THREAD: sample };
  child = await serve(place, { env, root: data });
  // Production accepts no port, path to a program or remote destination.
  // Replace only the pinned port in a disposable copy.
  const helper = fs.readFileSync(path.join(__dirname, 'preview-provider-import.cjs'), 'utf8');
  fs.writeFileSync(cli, helper.replaceAll('18440', String(child.port)));
  const run = (flag, file = source) => {
    const result = spawnSync(process.execPath, [cli, flag, file], { cwd: files, env, encoding: 'utf8', windowsHide: true, timeout: 20000 });
    const text = String(result.stdout) + String(result.stderr);
    if (/fixture-secret|fixture-query|synthetic\.invalid|discard-sample/.test(text)) throw Error('unexpected details in helper output');
    return { code: result.status, text };
  };
  const state = async () => (await child.call('GET', '/api/status')).value;
  const before = await state();
  ok(before.previewChannel === '4.0' && before.previewMotionThread === sample && !before.config.providers.length, '预览服务报告正确的样例与空配置');
  const service = (id, apiStyle) => ({ id, label: id, type: 'openai-compat', baseUrl: 'https://synthetic.invalid/v1',
    apiKey: 'fixture-secret', apiStyle, model: 'chat', models: [{ id: 'chat' }, { id: 'voice', caps: ['asr'] }] });
  const config = { configSchema: 13, activeProvider: 'chat', permissionMode: 'allow', systemPrompt: 'discard-sample',
    providers: [service('plan', 'responses'), service('worker', 'anthropic'), service('chat', 'chat'),
      { ...service('only-vectors', 'chat'), model: 'index', models: [{ id: 'index', caps: ['embedding'] }] },
      { ...service('toolbox-asr', 'chat'), model: 'voice', models: [{ id: 'voice', caps: ['asr'] }] }],
    stewardThreadModels: { strong: { providerId: 'worker', model: 'chat' } },
    stewardFallbacksV1: [{ providerId: 'chat', model: '' }] };
  config.providers[0].connection = { auth: 'header', authHeader: 'X-Local-Check', exact: true,
    query: [{ name: 'account', value: 'fixture-query', plain: false }] };
  fs.writeFileSync(source, JSON.stringify({ ...config, credentialRefsV1: { version: 1, slots: [{ pointer: '/providers/0/apiKey', id: 'ref' }] } }));
  const protectedSource = run('--apply');
  ok(protectedSource.code === 1 && protectedSource.text.includes('受保护') && !(await state()).config.providers.length, '加密引用不会当成可用连接写入');
  const bytes = '\ufeff' + JSON.stringify(config);
  fs.writeFileSync(source, bytes);
  const dry = run('--check');
  ok(dry.code === 0 && dry.text.includes('Responses 1、Messages 1、Chat 1') && !(await state()).config.providers.length, '检查三种连接不写设置');
  const applied = run('--apply');
  const current = (await state()).config;
  ok(applied.code === 0 && current.activeProvider === 'chat' && current.stewardEnabledV1 && current.stewardProviderId === 'plan'
    && current.providers.length === 3 && current.stewardThreadModels.strong.providerId === 'worker'
    && current.stewardFallbacksV1?.[0]?.providerId === 'chat', '真实配置路由保存管家、分工和三种协议');
  const saved = fs.readFileSync(path.join(data, 'config.json'), 'utf8');
  ok(!/fixture-secret|fixture-query/.test(JSON.stringify(current)) && !saved.includes('discard-sample') && saved.includes('fixture-query')
    && current.permissionMode === before.config.permissionMode && fs.readFileSync(source, 'utf8') === bytes, '只保留连接，接口不回显敏感值，来源和权限不变');
  const again = run('--apply');
  ok(again.code === 1 && again.text.includes('未覆盖') && (await state()).config.providers.length === 3, '重复导入不会覆盖连接');
  await child.stop();
  child = null;
  await besideSpeech(helper, env, service);
}
// A speech component puts itself into the list as soon as it runs, also before the first import. A stand-in for the
// server, because a component that is not installed is taken out of a real list again (04f).
async function besideSpeech(helper, env, service) {
  const speech = { ...service('toolbox-asr-shim', 'chat'), model: 'voice', models: [{ id: 'voice', caps: ['asr'] }] };
  let config = { providers: [speech] };
  const got = [], server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const part of req) raw += part;
    if (req.url === '/api/config') {
      const body = JSON.parse(raw);
      got.push(body);
      config = { ...body, providers: [...body.providers, speech] };
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/api/bootstrap' ? { token: 'stand-in' } : { previewChannel: '4.0', dataRoot: data, config }));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const port = String(server.address().port);
  fs.writeFileSync(cli, helper.replaceAll('18440', port));
  fs.writeFileSync(path.join(data, 'runtime.json'), JSON.stringify({ port: Number(port), token: 'stand-in' }));
  const run = () => new Promise(done => execFile(process.execPath, [cli, '--apply', source], { cwd: files, env, windowsHide: true, timeout: 20000 },
    (error, out, err) => done({ code: error ? error.code : 0, text: String(out) + String(err) })));
  // As many as somebody has (until 2026-12-31 a list ended after 20).
  const usual = fs.readFileSync(source), full = JSON.parse(String(usual).replace(/^\uFEFF/, ''));
  fs.writeFileSync(source, JSON.stringify({ ...full, providers: Array.from({ length: 45 }, (_, i) => service('s' + i, 'chat')) }));
  const many = await run();
  fs.writeFileSync(source, usual);
  ok(many.code === 0 && got.length === 1 && got[0].providers.length === 45, '四十五家服务商全部写入，不限个数');
  got.length = 0; config = { providers: [speech] };
  const first = await run(), second = await run();
  server.close();
  ok(first.code === 0 && got.length === 1 && got[0].providers.length === 3 && !Object.hasOwn(got[0], 'requireEmptyProviders'), '语音组件自己登记的那一条不挡导入');
  ok(second.code === 1 && second.text.includes('未覆盖') && got.length === 1, '有语音组件时，重复导入也不会覆盖连接');
}
check().catch(error => t.fail(error.code || error.name)).finally(async () => {
  if (child) await child.stop();
  if (path.dirname(place.dir) === os.tmpdir() && path.basename(place.dir).startsWith('ruyi-preview-import-')) {
    fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 3 });
  }
  t.done({ exit: true });
});
