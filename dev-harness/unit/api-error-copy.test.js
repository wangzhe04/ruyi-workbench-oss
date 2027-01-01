'use strict';
// 151 阶段 1 · W10/U3/P10：后端稳定码的人话文案 + 「界面不出现原始 JSON」。
// 断言的都是运行时的值：真装入 public/js 的 api-error-i18n.js / privacy-failure.js / net.js（data: URL 以 ES 模块装入），
// 真读四份 locale；体验门 G-codes 的量具（experience-gates-codes.js）直接跑，门值只许降不许升。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { functionBlock, constBlock } = require('../lib/source-slice');

const root = path.resolve(__dirname, '../..');
const pub = path.join(root, 'ruyi-workbench/app/public');
const esm = rel => import('data:text/javascript;base64,' + fs.readFileSync(path.join(pub, rel)).toString('base64'));
const catalogs = Object.fromEntries([['zh', 'ruyi-workbench/app/public/locales/zh-CN.json'], ['en', 'ruyi-workbench/app/public/locales/en-US.json'],
  ['docsZh', 'docs/i18n/locales/zh-CN.json'], ['docsEn', 'docs/i18n/locales/en-US.json']].map(([k, rel]) => [k, JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'))]));
const CJK = /[㐀-鿿]/;
const RAW_JSON = /^\s*[{[]|"(?:ok|error|code)"\s*:/;
const interpolate = (value, params = {}) => String(value).replace(/{{\s*([\w.-]+)\s*}}/g, (m, k) => (params[k] == null ? m : String(params[k])));
const tFor = lang => (key, params) => (Object.hasOwn(catalogs[lang], key) ? interpolate(catalogs[lang][key], params) : '[' + key + ']');

async function presenterFor(lang = 'zh') {
  const { createApiErrorPresenter } = await esm('js/api-error-i18n.js');
  const { privacyFailure } = await esm('js/privacy-failure.js');
  const net = await esm('js/net.js'); // 无 import 的 ES 模块；只用两个纯解析函数，不发网络请求
  return createApiErrorPresenter({ t: tFor(lang), apiErrorInfo: net.apiErrorInfo, rawApiErrText: net.apiErrText, privacyFailure });
}

test('every registered backend code has non-empty, mirrored zh/en copy under a collision-free derived key', async () => {
  const { apiErrorCopyKey } = await esm('js/api-error-i18n.js');
  const source = fs.readFileSync(path.join(pub, 'js/api-error-i18n.js'), 'utf8');
  const codes = [...source.slice(source.indexOf('const CODE_COPY = new Set(['), source.indexOf(']);', source.indexOf('const CODE_COPY'))).matchAll(/'([a-z0-9_.]+)'/g)].map(m => m[1]);
  assert.ok(codes.length >= 120, 'the code table is the real one (' + codes.length + ')');
  const keys = new Map();
  for (const code of codes) {
    const key = apiErrorCopyKey(code);
    assert.match(key, /^error\.code\.[a-zA-Z0-9]+$/, code);
    assert.ok(!keys.has(key), `derived key collision: ${code} vs ${keys.get(key)}`);
    keys.set(key, code);
    for (const lang of ['zh', 'en']) {
      const text = catalogs[lang][key];
      assert.equal(typeof text, 'string', `${lang} ${key}`);
      assert.ok(text.trim().length >= 12, `${lang} ${key} is a sentence, not a code`);
      assert.ok(!text.includes(code), `${lang} ${key} must explain, not repeat the code`);
      assert.equal(catalogs[lang === 'zh' ? 'docsZh' : 'docsEn'][key], text, 'docs mirror ' + key);
    }
    assert.ok(!CJK.test(catalogs.en[key]), 'English copy has no Chinese: ' + key);
    assert.ok(CJK.test(catalogs.zh[key]), 'Chinese copy is Chinese: ' + key);
  }
  assert.equal(apiErrorCopyKey('work_data.definitely_unknown'), '');
  assert.equal(apiErrorCopyKey({ code: 'api.bad_json' }), '');
});

test('presenter localizes stable codes from HTTP bodies and never returns a raw JSON or HTML body', async () => {
  for (const lang of ['zh', 'en']) {
    const present = await presenterFor(lang);
    const t = tFor(lang);
    const http = value => new Error(JSON.stringify(value));
    // 停收新活时发消息的真实形状：无 message 的结构化错误、message 就是码、只带 code 的 internal_error；以及没有专属文案的旧码。
    const cases = [
      [http({ ok: false, error: { code: 'checkpoint.nothing_left', params: {}, message: 'There is nothing left to undo.' } }), t('error.api.checkpointNothingLeft')],
      [http({ ok: false, error: { code: 'work_data_setup.receipt_owner_unavailable' }, retry: false }), t('error.code.workDataSetupReceiptOwnerUnavailable')],
      [http({ ok: false, error: { code: 'work_data_setup.no_such_code' }, retry: false }), t('error.api.codeOnly', { code: 'work_data_setup.no_such_code' })],
      [http({ ok: false, error: { code: 'work_data_setup.busy', params: {}, message: 'work_data_setup.busy' } }), t('error.code.workDataSetupBusy')],
      [http({ ok: false, error: { code: 'api.internal_error', params: {}, message: 'work_data.maintenance_busy' } }), t('error.code.workDataMaintenanceBusy')],
      [http({ ok: false, error: { code: 'auth.token_invalid' }, retry: false }), t('error.api.authToken')],
      [http({ ok: false, error: { code: 'credential_vault.backup_password', params: {} } }), t('privacy.failure.vaultBackupPassword')],
      [http({ ok: false, error: { code: 'agent_run.service_unavailable', params: { service: 'Gateway B', model: 'qwen-v3' }, message: '这一步要用…' } }), lang === 'en' ? 'qwen-v3 from Gateway B cannot be used: the service is no longer in the settings, or it has no address or no model. Choose another service or model.' : t('error.code.agentRunServiceUnavailable', { service: 'Gateway B', model: 'qwen-v3' })],
      [http({ ok: false, error: { code: 'privacy.learning_not_stable' } }), t('privacy.failure.learningUnstable')],
      [http({ ok: false, error: { code: 'future.unknown_code' } }), t('error.api.codeOnly', { code: 'future.unknown_code' })],
      [http({ ok: false, error: { code: 'api.request_failed', message: '{"nested":true}' } }), t('error.api.unreadableResponse')],
      [http({ ok: false, error: { code: 'tool.failed', params: { name: 'x' }, message: 'disk is full' } }), t('error.code.withDetail', { text: t('error.code.toolFailed'), detail: 'disk is full' })],
      [new Error('<!doctype html><html><body>bad gateway</body></html>'), t('error.api.unreadableResponse')],
      [new Error('{"ok":false,"weird":1}'), t('error.api.unreadableResponse')],
    ];
    for (const [input, expected] of cases) {
      const text = present(input);
      assert.equal(text, expected, lang + ' ' + input.message);
      assert.doesNotMatch(text, RAW_JSON, 'no raw JSON on screen: ' + text);
      assert.ok(!/\[error\.|\[privacy\./.test(text), 'no missing-key brackets: ' + text);
      if (lang === 'en') assert.ok(!CJK.test(text), 'English UI shows no Chinese: ' + text);
    }
    // Ordinary prose from older routes is still passed through untouched (124: never swallow the server's own words).
    assert.equal(present(http({ ok: false, error: { code: 'api.request_failed', message: 'Kimi is finishing; send it as the next message' } })), 'Kimi is finishing; send it as the next message');
    assert.equal(present(new Error('plain words')), 'plain words');
  }
});

// 3.3: refusals that exist only as a Chinese sentence. The English page never shows one as its own words: either it has a code and words
// in both languages, or it is called what it is, a Chinese note.
test('a refusal that the server says only in Chinese is said in the language of the page', async () => {
  const src = path.join(root, 'ruyi-workbench/app/src'), files = fs.readdirSync(src).filter(name => name.endsWith('.js')).map(name => fs.readFileSync(path.join(src, name), 'utf8'));
  const boot = fs.readFileSync(path.join(src, '00-boot.js'), 'utf8'), from = boot.indexOf('const LEGACY_API_ERROR_CODES = new Map([');
  const table = new Map([...boot.slice(from, boot.indexOf(']);', from)).matchAll(/\['([^']+)', '([a-z0-9_.]+)'\]/g)].map(m => [m[1], m[2]]));
  const said = [...table.keys()].filter(text => CJK.test(text)), rest = files.join('\n').replace(boot.slice(from, boot.indexOf(']);', from)), '');
  assert.ok(said.length >= 30, 'the table was found');
  for (const text of said) assert.ok(rest.includes("'" + text + "'"), 'nobody says this any more, take it out of the table: ' + text);
  const present = await presenterFor('en'), zh = await presenterFor('zh'), answer = message => ({ ok: false, error: { code: table.get(message) || 'api.request_failed', params: {}, message } });
  const http = message => new Error(JSON.stringify(answer(message))), notes = [];
  for (const text of new Set(files.flatMap(one => [...one.matchAll(/json\(\{ ok: false, error: '([^']*)'/g)].map(m => m[1])).filter(one => CJK.test(one)))) {
    const english = present(http(text));
    if (table.has(text)) { assert.ok(!CJK.test(english), text + ' -> ' + english); assert.ok(CJK.test(zh(http(text)))); }
    else { assert.equal(english, tFor('en')('error.api.chineseNote', { detail: text.trim() })); notes.push(text); }
    assert.ok(!zh(http(text)).includes('Chinese note'));
  }
  assert.ok(notes.length <= 9, 'sentences without words of their own, only fewer: ' + notes.join(' | '));
  // A Chinese file name in an English sentence is no Chinese sentence.
  for (const text of ["ENOENT: no such file or directory, open 'D:\\\\资料\\\\报告.docx'", 'Provider said: “模型不存在” is unknown', 'HTTP 404: not found']) assert.equal(present(http(text)), text);
  // Codes that carry the reason of this one time: it is said in any case, and called Chinese if it is.
  const detailed = message => present(new Error(JSON.stringify({ ok: false, error: { code: 'overlay.unpack_failed', params: {}, message } })));
  assert.match(detailed('There is not enough space on the disk.'), /could not be unpacked.*\(There is not enough space on the disk\.\)$/);
  assert.match(detailed('磁盘空间不足'), /could not be unpacked.*only a Chinese note about the reason: “磁盘空间不足”/);
  // What is a Chinese sentence and what only has a Chinese name in it.
  const { isForeignChinese } = await esm('js/api-error-i18n.js');
  for (const [text, foreign] of [['File not found: 报告.docx', false], ['structured summary validation failed (missing sections); 降级保留原文', false], ['Kimi 压缩等待超时', true], ['HTTP 401: 无效的令牌', true],
    ['C:\\work\\a 是一个文件夹,不能当文件写', true], ['http://127.0.0.1:1234 连不上', true], ['“模型不存在”', true], ['\\\\server\\资料\\a.txt is gone', false], ['需提供 grantId 或 all:true', true], ['', false]])
    assert.equal(isForeignChinese(text, tFor('en')), foreign, text);
  assert.match(present(new Error(JSON.stringify({ ok: false, error: { code: 'api.internal_error', params: {}, message: '回合在排队时被取消' } }))), /^It did not work\. .*“回合在排队时被取消”$/);
});

// 1D 审查：不锚定的 `"error":` 判据曾把「人话前缀 + 内嵌 JSON」的服务商原因吞成「无法识别、请重启如意」。
test('provider reasons wrapped as "HTTP <status>: {json}" reach the user instead of the unreadable-response sentence', async () => {
  for (const lang of ['zh', 'en']) {
    const present = await presenterFor(lang);
    const t = tFor(lang);
    const http = value => new Error(JSON.stringify(value));
    const cases = [
      [new Error('HTTP 401: {"error":{"message":"Incorrect API key provided"}}'), 'HTTP 401: Incorrect API key provided'],
      [http({ ok: false, error: { code: 'api.request_failed', message: 'HTTP 429: {"error":{"message":"Rate limit reached"}}' } }), 'HTTP 429: Rate limit reached'],
      [http({ ok: false, error: 'HTTP 400: {"error":{"message":"model not found"}}' }), 'HTTP 400: model not found'],
      [new Error('Provider said: the "code": field is invalid'), 'Provider said: the "code": field is invalid'],
    ];
    for (const [input, expected] of cases) {
      const text = present(input);
      assert.notEqual(text, t('error.api.unreadableResponse'), lang + ' must not swallow: ' + input.message);
      assert.ok(text.includes(expected), lang + ' shows the provider reason: ' + text);
    }
  }
});

// A value that breaks a rule of a form (04m QuestionForm): every rule that a form can name has its own words.
test('a refused value names the field and what it wants, in both languages', async () => {
  const bridge = fs.readFileSync(path.join(root, 'ruyi-workbench/app/src/04m-question-form.js'), 'utf8'), from = bridge.indexOf('  function value(row, answers) {');
  const needs = new Set([...bridge.slice(from, bridge.indexOf('  function refusal(rows, answers) {', from)).matchAll(/wrong\([^,]+, '([a-zA-Z]+)'/g)].map(m => m[1]).concat('number', 'integer', 'date', 'datetime'));   // these four come from the type and the format of the field
  assert.ok(needs.size >= 15, [...needs].join());
  for (const lang of ['zh', 'en']) {
    const present = await presenterFor(lang), seen = new Set();
    for (const need of needs) for (const code of ['question.value_invalid', 'intervention.value_invalid']) {
      const text = present(new Error(JSON.stringify({ ok: false, error: { code, params: { field: 'F1', need, limit: 7 }, message: 'x' } })));
      assert.ok(text.includes('F1') && !text.includes('{{') && !/\[error\./.test(text), lang + ' ' + need + ': ' + text);
      assert.equal(CJK.test(text), lang === 'zh', text); seen.add(text);
    }
    assert.equal(seen.size, needs.size, 'every rule reads differently');
  }
});

// 3.3 takes the encryption of the working data out module by module. Its words must not outlive the code that raises them.
test('a code of the withdrawn encryption has words only while something in the back end raises it', () => {
  const list = fs.readFileSync(path.join(pub, 'js/api-error-i18n.js'), 'utf8'), src = path.join(root, 'ruyi-workbench/app/src');
  const sources = fs.readdirSync(src).filter(name => name.endsWith('.js')).map(name => fs.readFileSync(path.join(src, name), 'utf8'));
  const codes = [...new Set([...list.matchAll(/'(work_data[a-z_]*\.[a-z0-9_]+|upload\.sealed_unavailable|rlink\.protected)'/g)].map(m => m[1]))];
  assert.ok(codes.includes('work_data.maintenance_busy'), codes.join());
  // Written out, or put together from its first part and a quoted second part in the same module.
  const raised = code => { const at = code.indexOf('.') + 1, tail = new RegExp("['\"`]" + code.slice(at) + "['\"`]"); return sources.some(text => text.includes(code) || text.includes(code.slice(0, at)) && tail.test(text)); };
  assert.deepEqual(codes.filter(code => !raised(code)), [], 'take these out of js/api-error-i18n.js and out of the four locale files');
  assert.equal(raised('work_data_setup.no_such_code'), false);
});

// The page "Backup and restore" names what a backup waits for by its kind, and joins the key from it (data-backup-settings.js).
test('every kind of work that a backup can wait for has its words in both languages', () => {
  const { bracedBlock } = require('../lib/source-slice.js'), source = file => fs.readFileSync(path.join(root, 'ruyi-workbench/app/src', file), 'utf8');
  const counted = [...bracedBlock(source('13ag-work-data-maintenance.js'), /\bbusy:(?= \{\r?\n)/).matchAll(/(?:[{,]\s*)([a-zA-Z]+):/g)].map(m => m[1]);
  const named = [...source('13bm-data-backup.js').matchAll(/kind: '([a-zA-Z]+)', count/g)].map(m => m[1]);
  for (const name of ['turns', 'agentRuns', 'scheduler', 'services']) assert.ok(counted.includes(name), name + ' in ' + counted.join());
  for (const name of ['questions', 'requests', 'pendingWrites', 'writes', 'other']) assert.ok(named.includes(name), name + ' in ' + named.join());
  for (const kind of new Set([...counted, ...named])) for (const [lang, catalog] of Object.entries(catalogs)) {
    const text = catalog['workData.blocker.' + kind]; assert.ok(typeof text === 'string' && text.trim().length >= 4, lang + ' ' + kind); assert.equal(CJK.test(text), /^(?:zh|docsZh)$/.test(lang), text);
  }
});

test('privacy failure table covers gateway, regex and credential vault codes with mirrored copy', async () => {
  const { privacyFailure } = await esm('js/privacy-failure.js');
  const { collectEmitted } = require('../lib/experience-gates-codes.js');
  const emitted = [...collectEmitted(path.join(root, 'ruyi-workbench/app/src')).keys()];
  const vault = emitted.filter(code => code.startsWith('credential_vault.') && code !== 'credential_vault.unsupported');
  assert.ok(vault.length >= 20, 'vault codes found in 01k (' + vault.length + ')');
  const required = ['privacy.regex_timeout', 'privacy.regex_invalid', 'privacy.regex_empty_match', 'privacy.regex_busy', 'privacy.regex_scan_required', 'privacy.regex_worker_failed',
    'privacy.learning_not_stable', 'privacy.whitespace_sensitive', 'privacy.key_collision', 'privacy.scope_capacity', ...vault];
  for (const code of required) {
    const failure = privacyFailure({ ok: false, code });
    assert.ok(failure, code + ' is recognized');
    for (const lang of ['zh', 'en', 'docsZh', 'docsEn']) assert.ok(typeof catalogs[lang][failure.key] === 'string' && catalogs[lang][failure.key].length > 12, lang + ' ' + failure.key);
    assert.ok(!CJK.test(catalogs.en[failure.key]), failure.key);
  }
  // Ordinary prose that merely mentions a code is still not an authority (existing contract).
  assert.equal(privacyFailure('User wrote privacy.learning_not_stable in a note'), null);
});

test('privacy settings: privacy.busy and credential vault codes no longer fall back to the rule-format sentence; U12 preview names what is missing', async () => {
  const { privacyFailure } = await esm('js/privacy-failure.js');
  const { apiErrorCopyKey } = await esm('js/api-error-i18n.js');
  const source = fs.readFileSync(path.join(pub, 'js/privacy-settings.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  const api = vm.runInNewContext(source + '\n({ privacySettingsFailureKey, recoveryPreviewBlocker });', { privacyFailure, apiErrorCopyKey, Object });
  const fallback = catalogs.zh['privacy.failed'];
  for (const code of ['privacy.busy', 'credential_vault.backup_password', 'credential_vault.backup_authentication', 'credential_recovery.ticket_expired', 'privacy.settings_invalid']) {
    const key = api.privacySettingsFailureKey(code);
    assert.notEqual(key, 'privacy.failed', code);
    assert.ok(catalogs.zh[key] && catalogs.en[key], code + ' -> ' + key);
    assert.notEqual(catalogs.zh[key], fallback);
    assert.doesNotMatch(catalogs.zh[key], /请检查规则格式、密码或恢复包/);
  }
  assert.equal(api.privacySettingsFailureKey('privacy.regex_timeout'), 'privacy.regexTimeout', 'settings-local wording keeps precedence');
  assert.equal(api.privacySettingsFailureKey('privacy.policy_unavailable'), 'privacy.policyRecoveryRequired');
  assert.equal(api.privacySettingsFailureKey('totally.unknown'), 'privacy.failed');
  const file = size => ({ length: 1, 0: { size } });
  assert.equal(api.recoveryPreviewBlocker(null, 'long enough password'), 'privacy.previewNeedFile');
  assert.equal(api.recoveryPreviewBlocker({ length: 0 }, 'long enough password'), 'privacy.previewNeedFile');
  assert.equal(api.recoveryPreviewBlocker(file(10), ''), 'privacy.previewNeedPassword');
  assert.equal(api.recoveryPreviewBlocker(file(10), 'short'), 'privacy.previewNeedPassword');
  assert.equal(api.recoveryPreviewBlocker(file(3 * 1024 * 1024), 'long enough password'), 'privacy.previewFileTooLarge');
  assert.equal(api.recoveryPreviewBlocker(file(10), 'long enough password'), '');
  for (const key of ['privacy.previewNeedFile', 'privacy.previewNeedPassword', 'privacy.previewFileTooLarge']) assert.ok(catalogs.zh[key] && catalogs.en[key] && !CJK.test(catalogs.en[key]), key);
});

test('G-codes gate: missing dedicated copy for HTTP-reachable and privacy codes only goes down', async () => {
  const { scanErrorCopy } = require('../lib/experience-gates-codes.js');
  const scan = await scanErrorCopy(root);
  // 151 阶段 1 改前 146（A 102 + B 44）。上限按本批落地后的实测值钉住：新增后端码时同一刀补文案，不许回涨。
  assert.ok(scan.gateMissing <= 0, 'gate missing ' + scan.gateMissing + ': ' + scan.missing.filter(r => r.tier !== 'C').map(r => r.code).join(', '));
});

// Words must not outlive the code that raises them. The whole code counts, or its last part where the module itself joins the two:
// 'protected' alone is also a result of the motion checks (04jt) and of the correction of speech (05), so a loose search finds everything.
test('every HyperLink and picture code that has words is still raised by the back end', () => {
  const src = path.join(root, 'ruyi-workbench/app/src'), read = file => fs.readFileSync(path.join(pub, 'js', file), 'utf8');
  const modules = fs.readdirSync(src).filter(name => name.endsWith('.js')).map(name => ({ name, text: fs.readFileSync(path.join(src, name), 'utf8') }));
  const raised = code => {
    const [, family, tail] = /^(rlink\.|privacy\.image_)(.+)$/.exec(code), quoted = word => new RegExp("['\"`]" + word.replaceAll('.', '\\.') + "['\"`]");
    const call = (name, word) => new RegExp('\\b' + name + "\\(\\s*'" + word + "'");
    return modules.some(({ name, text }) => quoted(code).test(text) || (family === 'rlink.' ? /^04[jk]/.test(name) && call('problem', tail).test(text)
      : text.includes("'privacy.image_' + ") && call('fail', tail).test(text) || name === '03a-privacy-gateway.js' && call('fail', 'image_' + tail).test(text)));
  };
  const listed = (file, family) => [...new Set([...read(file).matchAll(/'((?:rlink\.|privacy\.image_)[a-z_]+)'/g)].map(m => m[1]).filter(code => code.startsWith(family)))];
  const links = listed('api-error-i18n.js', 'rlink.'), pictures = listed('privacy-failure.js', 'privacy.image_');
  assert.ok(links.length >= 25 && pictures.length >= 5, links.length + ' ' + pictures.length);
  assert.deepEqual([...links, ...pictures].filter(code => !raised(code)), [], 'take these out of the table and, when nothing else uses them, their words out of the four locale files');
  assert.equal(raised('rlink.protected'), false); assert.equal(raised('privacy.image_source_cleanup_unknown'), false);
});

// What a person reads in the steward's column, on the board and in the talk when something is refused. The codes are not written
// down here: they are read out of the server, with the sentence that goes with them, and every one is asked for its words in both
// languages. A new code without words is red, and so is one whose sentence is in the other language.
const serverSource = name => fs.readFileSync(path.join(root, 'ruyi-workbench/app/src', name), 'utf8');
const stewardPage = async () => {
  globalThis.window ??= globalThis; globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.document ??= { createElement: () => ({ style: {}, classList: { add() {} }, append() {}, setAttribute() {} }), querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {} };
  return import(pathToFileURL(path.join(pub, 'js/steward-conversation.js')).href);
};

function stewardRefusals() {
  const found = new Map(), add = (code, message = '') => { if (!found.has(code) || !found.get(code)) found.set(code, message.replace(/\$\{[^}]*\}/g, 'x')); };
  const text = String.raw`(?:'((?:\\.|[^'\\])*)'|\`((?:\\.|[^\`\\])*)\`)`, core = serverSource('13d-core-domain-routes.js');
  for (const name of fs.readdirSync(path.join(root, 'ruyi-workbench/app/src')).filter(one => /^13/.test(one))) for (const m of serverSource(name).matchAll(new RegExp(String.raw`stewardFail\('([a-z_.]+)'(?:, *` + text + ')?', 'g'))) add(m[1], m[2] || m[3]);
  // A decision about a question, a permission, a plan or a proposal of the crew.
  const decide = functionBlock(core, 'decideIntervention') + functionBlock(core, 'mapInterventionTransitionFailure');
  for (const m of decide.matchAll(new RegExp(String.raw`interventionCommandFailure\('([a-z_]+)',[^\n]*?` + text + String.raw`\)`, 'g'))) add('intervention.' + m[1], m[2] || m[3]);
  for (const m of decide.matchAll(new RegExp(String.raw`reason: '([a-z_]+)'(?:, runId)?(?:, message: ` + text + ')?', 'g'))) if (m[1]) add('intervention.' + m[1], m[2] || m[3]);
  for (const m of decide.matchAll(new RegExp(String.raw`if \(reason === '([a-z_]+)'\)[\s\S]{0,260}?interventionCommandFailure\(reason,[\s\S]{0,260}?, ` + text + String.raw`\);`, 'g'))) add('intervention.' + m[1], m[2] || m[3]);
  for (const m of decide.matchAll(/reason === '([a-z_]+)' \? '([^']+)' : '([^']+)'/g)) { add('intervention.' + m[1], m[2]); add('intervention.run_not_live', m[3]); }
  for (const m of functionBlock(serverSource('08-agent-runs.js'), 'agentPoolExpansionEligibility').matchAll(/reason: '([a-z_]+)'/g)) if (m[1] !== 'ok') add('intervention.' + m[1], m[1]);
  // The routes themselves, the stop and the undo of a thread, and the sentences that get their code in json().
  for (const block of [functionBlock(core, 'handleInterventionApiRoutes'), serverSource('13br-thread-say.js'), serverSource('13h-steward-runner.js')]) for (const m of block.matchAll(new RegExp(String.raw`apiFailure\('([a-z_.]+)', \{[^\n]*?\}, *` + text, 'g'))) add(m[1], m[2] || m[3]);
  for (const block of [functionBlock(serverSource('02-session-store.js'), 'rewindSession'), functionBlock(serverSource('04-permission-runtime.js'), 'sessionExecutionCheck')]) for (const m of block.matchAll(/error: '([a-z_]+)'/g)) add(m[1], m[1]);
  for (const m of constBlock(serverSource('00-boot.js'), 'LEGACY_API_ERROR_CODES').matchAll(/\['([^']+)', '([a-z0-9_.]+)'\]/g)) add(m[2], m[1]);
  return found;
}
// Nobody reads these: the tool failed inside, or the turn of the steward is told to do it another way (13p leaves it out of what it tells the person).
// steward.reset_failed: the line begins with "a new conversation could not be started", and the reason is that of the program.
const SILENT = new Set(['steward.failed', 'steward.use_run_now', 'steward.reset_failed', 'intervention.execution_failed']);   // "the reason is not clear" is the truth about these

test('every refusal that the column, the board or the talk can show has words in both languages', async () => {
  const { stewardReason, stewardResultReason } = await stewardPage(), found = stewardRefusals(), wrong = [];
  assert.ok(found.size > 110, 'the codes were found: ' + found.size);
  for (const code of ['question.not_pending', 'permission.not_pending', 'intervention.run_paused', 'intervention.already_terminal', 'thread.waits_answer', 'execution_changed', 'compact.nothing_yet']) assert.ok(found.has(code), code);
  for (const [code, message] of found) for (const lang of ['zh', 'en']) {
    const t = tFor(lang), refused = new Error(JSON.stringify({ ok: false, error: { code, params: {}, message } }));
    for (const said of [stewardReason(refused, t), stewardReason({ code, message }, t), stewardResultReason({ ok: false, error: code, message }, t)]) {
      const foreign = lang === 'en' ? CJK.test(said.replace(/only a Chinese note about the reason: “[^”]*”/, '')) : !CJK.test(said) || Boolean(message && !CJK.test(message) && said.includes(message));
      if (foreign || /[._]/.test(code) && said.includes(code) || /\[\w+[.\]]/.test(said) || said === t('stewardShell.chat.errNoReason') && !SILENT.has(code)) wrong.push(`${lang} ${code}: ${said}`);
    }
  }
  assert.deepEqual([...new Set(wrong)], []);
});

test('a sentence without a code is not passed off as words of the page, in either direction', async () => {
  const { stewardReason, stewardResultReason, stewardPlainReason } = await stewardPage(), zh = tFor('zh'), en = tFor('en'), coded = (code, message, params = {}) => new Error(JSON.stringify({ ok: false, error: { code, params, message } })), http = message => coded('api.request_failed', message);
  assert.equal(stewardReason(http('the model is not loaded'), zh), '只有一句英文的原因：“the model is not loaded”');
  assert.equal(stewardReason(http('模型没有装好'), en), 'there is only a Chinese note about the reason: “模型没有装好”');
  assert.equal(stewardReason(http('the model is not loaded'), en), 'the model is not loaded'); assert.equal(stewardReason(http('模型没有装好'), zh), '模型没有装好');
  // Written for the model: no part of it is shown to a person who reads another language.
  assert.equal(stewardResultReason({ ok: false, error: 'new_code', message: 'pass one of these values' }, zh), zh('stewardShell.chat.errNoReason'));
  assert.equal(stewardResultReason({ ok: false, error: 'new_code', message: '请传一个有效的值' }, en), en('stewardShell.chat.errNoReason'));
  // A name, a path or one word is no English sentence; a bare code of the server finds its words also inside the envelope of json().
  for (const text of ['Budget.xlsx', '找不到 the report', 'C:\\Program Files\\some folder\\a.txt']) assert.equal(stewardPlainReason(text, zh).includes('英文'), false, text);
  assert.equal(stewardReason(http('rewind_in_progress'), en), en('stewardShell.chat.errConflict'));
  // The reason of this one time stays with the sentence, as long as it is in the language of the page.
  const pool = message => ({ code: 'intervention.pool_materialize_rejected', message });
  assert.equal(stewardReason(pool('节点 id 已存在'), zh), zh('stewardShell.chat.errPoolRejected').concat('（节点 id 已存在）'));
  assert.match(stewardReason(pool('节点 id 已存在'), en), /^This proposal cannot be added .* \(there is only a Chinese note about the reason: “节点 id 已存在”\)$/);
  assert.equal(stewardResultReason(pool('节点 id 已存在'), en), en('stewardShell.chat.errPoolRejected'), 'not for a result that was written for the model');
  // Why a turn did not start, in the talk as in the column. Without a reason there is only the sentence.
  const start = message => stewardReason(coded('thread.not_started', message), zh);
  assert.equal(start('模型服务「本机」没有启动'), zh('error.code.threadNotStarted') + '（模型服务「本机」没有启动）'); assert.ok(start('HTTP 401: Incorrect API key').includes('Incorrect API key'));
  assert.equal(start('thread.not_started'), zh('error.code.threadNotStarted'));
  // A request that is wrong in itself: the server says where, if it is in the language of the page.
  assert.equal(stewardReason(coded('invalid_request', 'kind must be one of a/b'), en), 'kind must be one of a/b'); assert.equal(stewardReason(coded('invalid_request', 'kind must be one of a/b'), zh), zh('stewardShell.chat.errInvalidAct'));
  assert.equal(stewardReason(coded('text_too_long', 'text must be at most 300 characters', { max: 300 }), zh), '最多写 300 个字，这次没有存。');
  // A refusal without a sentence: not the body of the answer.
  assert.equal(stewardReason(new Error('{"ok":false,"error":{"code":"brand.new","params":{}}}'), zh), zh('stewardShell.chat.errNoReason'));
});

// data_backup.drive_away and its two neighbours stop the start: they are thrown before the server listens, so there is no page to show
// them, and no record for the next start either (it would lie in the folder that is missing). The console and the window of the desktop
// program show the message, which has both languages in it. Every other code of the data backup can reach the page and needs words.
test('a code of the data backup without words on the page is one that stops the start, and its message is in both languages', async () => {
  const { apiErrorCopyKey } = await esm('js/api-error-i18n.js'), codes = new Set(), main = serverSource('14-main.js');
  for (const name of fs.readdirSync(path.join(root, 'ruyi-workbench/app/src')).filter(one => /^13b[k-p]-/.test(one))) for (const m of serverSource(name).matchAll(/\bfail\('([a-z_]+)'|'data_backup\.([a-z_]+)'/g)) codes.add('data_backup.' + (m[1] || m[2]));
  const rows = functionBlock(serverSource('13bp-data-backup-host.js'), 'stopped').split(/(?='data_backup\.[a-z_]+': \[)/).slice(1).map(row => [/^'([a-z_.]+)'/.exec(row)[1], row]);
  assert.ok(codes.size >= 45 && rows.length >= 3, [codes.size, rows.length].join());
  assert.deepEqual([...codes].filter(code => !apiErrorCopyKey(code)).sort(), rows.map(([code]) => code).sort());
  for (const [code, row] of rows) { assert.ok(CJK.test(row), code); assert.match(row, /[A-Z][a-z]+ [a-z]+ [a-z]+ [a-z]+/, code); }
  assert.ok(main.indexOf('await DataBackupHooks.finishAtStart()') > 0 && main.indexOf('await DataBackupHooks.finishAtStart()') < main.indexOf('return startWorkbenchServe(argv);'), 'before the server is started');
});
