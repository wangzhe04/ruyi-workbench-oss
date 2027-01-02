'use strict';
// The steward's settings page (3.2.1): a new scheduled task never takes over the thread and the permission of the last one,
// a task keeps the thread it belongs to, the list says when it cannot be shown, an edited memory leaves the page alone, and
// the activity log speaks the time of this computer. The page module runs as it is, on the form of index.html.
process.env.TZ = 'Asia/Shanghai';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { install, make, markup, tick, PUBLIC } = require('../lib/page-dom');
const load = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href);
const texts = Object.fromEntries(['zh-CN', 'en-US'].map(name => [name, JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8'))]));
let zh = texts['zh-CN'];
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => params[name] ?? '');
const index = require('../lib/drawn-index.js').drawnIndex(PUBLIC);
const group = index.slice(index.indexOf('<section class="steward-settings-group" id="cfgStewardGroupSchedule"'));
const SCHEDULE = group.slice(0, group.indexOf('</section>') + '</section>'.length);
const $ = id => document.getElementById(id), form = name => $('cfgStewardSchedule' + name);
const refused = (code, message = code, params = {}) => Object.assign(new Error(JSON.stringify({ ok: false, error: { code, message, params } })), { status: 409 });
const TASK = { id: 'task_1', title: 'Weekly report', schedule: { kind: 'weekly', at: '18:30', days: [6], tz: 'local' }, payload: { kind: 'prompt', text: 'Write the report' },
  target: { mode: 'existing-session', sessionId: 'sess_old' }, autonomy: { permissionMode: 'auto' }, policy: { onMissed: 'skip', graceMinutes: 5 }, state: {}, nextRunAt: '2026-12-26T10:30:00.000Z' };

let page;
beforeEach(async () => {
  install();
  make('div', { id: 'stab-steward' }); make('div', { id: 'settingsModal' });
  markup(SCHEDULE);
  const section = index.slice(index.indexOf('<div class="model-assign-row" data-assign="steward">'));
  markup(section.slice(0, section.indexOf('<div class="model-assign-row settings-expert-only" data-assign="subagent">')));
  make('div', { id: 'cfgStewardMemoryPanel' }); make('div', { id: 'cfgStewardDecisions' });
  make('select', { id: 'cfgStewardDecisionsThread' }); make('input', { id: 'cfgStewardDecisionsDate' });
  const calls = [];
  const state = { config: { stewardEnabledV1: true, schedulerEnabledV1: true } };
  page = { calls, state, answers: {
    '/api/scheduler/tasks': () => ({ ok: true, tasks: [TASK] }),
    '/api/missions?limit=50': () => ({ ok: true, missions: [{ sessionId: 'sess_new', title: 'Newest thread' }] }),
    '/api/missions?sessionIds=sess_old': () => ({ ok: true, missions: [{ sessionId: 'sess_old', title: 'Old thread' }] }),
    '/api/playbooks': () => ({ ok: true, playbooks: [] }) } };
  const api = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push([options.method || 'GET', url, body]);
    const answer = page.answers[url];
    return answer ? answer(body) : { ok: true };
  };
  const { createStewardSettingsDomain } = await load('steward-settings.js');
  page.domain = createStewardSettingsDomain({ api, state, t, saveConfigPartial: patch => page.save?.(patch) ?? false });
  page.domain.bindStewardSettings();
});
const press = async (label, within = form('')) => { within.querySelectorAll('button').find(button => button.textContent === label).click(); await tick(); };
const submit = async () => { form('Form').dispatchEvent(new Event('submit')); await tick(); };
const openNew = async () => { form('NewBtn').click(); await tick(); };
const choose = (name, value) => { form(name).value = value; form(name).dispatchEvent(new Event('change')); };
const savedTasks = () => page.calls.filter(([method, url]) => ['PATCH', 'POST'].includes(method) && !url.endsWith('/preview')).map(([, , body]) => body);
const confirmTask = async answer => { document.querySelector('[data-confirm="' + answer + '"]').click(); await tick(); };
async function scheduleLocale(locale, next = false) {
  // The shared confirmation panel reads the real catalog, not the t injected into the settings domain.
  const { setLocale, setWording } = await load('i18n.js'), original = globalThis.fetch;
  const { LEVEL_WORDS, LOOK_WORDS } = await load('look.js');
  setWording(next ? { ...LEVEL_WORDS, ...LOOK_WORDS } : null);
  try {
    globalThis.fetch = async url => Response.json(texts[path.basename(url.pathname, '.json')]);
    await setLocale(locale);
  } finally { globalThis.fetch = original; }
}
async function newTask(permissionMode, kind = 'prompt') {
  await scheduleLocale('zh-CN');
  page.state.config.permissionMode = permissionMode;
  await openNew();
  form('Title').value = 'Report'; form('Text').value = 'Write the report';
  choose('PayloadKind', kind);
}
const values = () => ({ title: form('Title').value, text: form('Text').value, kind: form('Kind').value, payload: form('PayloadKind').value, target: form('Target').value, permission: form('Permission').value,
  missed: form('OnMissed').value, grace: form('Grace').value, days: form('DaysBlock').querySelectorAll('input').filter(day => day.checked).length });

function backups(initial = []) {
  const field = name => $('cfgStewardFallback' + name);
  const pick = (name,value) => { field(name).value = value; field(name).dispatchEvent(new Event('change')); };
  const writes = [], { config } = page.state;
  Object.assign(config, { stewardFallbacksV1: initial, stewardProviderId: 'main', providers: [
    {id:'main',model:'primary',models:[{id:'primary'},{id:'other'}]}, {id:'alt',label:'Backup',model:'a',models:[{id:'a'},{id:'b'}]}, {id:'extra',model:'c'},
    {id:'off',enabled:false}, {id:'speech',models:[{id:'asr',caps:['asr']}]}, {id:'toolbox-1'}, {id:'claude-cli'}
  ].map(p=>({type:'openai-compat',baseUrl:'https://test.invalid/',...p})) });
  page.save = patch => { writes.push(patch); Object.assign(config,patch); return true; };
  page.domain.fillStewardSettings();
  const rows = () => field('List').children;
  return { field,pick,writes,rows,config };
}

const mixedModels = () => [{id:'dictate',caps:['asr']}, {id:'live',caps:['asr-stream','audio']}, 'legacy-text', {id:'plain'}];
const stewardPick = (field, value) => {
  const node = $('cfgSteward' + field);
  node.value = value;
  node.dispatchEvent(new Event('change'));
};
const availableIds = node => node.options.filter(option => !option.disabled).map(option => option.value);

test('mixed speech defaults stay invalid in the primary, backups and both tiers, including after catalog refresh', async () => {
  const { field, pick, rows, writes, config } = backups([{providerId:'alt',model:'live'}, {providerId:'alt',model:''}]);
  Object.assign(config.providers[1], { model:'dictate', models:mixedModels() });
  Object.assign(config, { stewardProviderId:'alt', stewardModel:'live', stewardThreadModels:{
    strong:{providerId:'alt',model:'dictate'}, fast:{providerId:'alt',model:'custom-text'},
  } });
  page.domain.fillStewardSettings();
  pick('Provider','alt');
  const primary = $('cfgStewardModel'), strong = $('cfgStewardStrongModel'), fast = $('cfgStewardFastModel');
  const { refreshModelSelects } = await load('model-catalog.js');
  refreshModelSelects();
  for (const node of [primary,strong,fast,field('Model')]) {
    const ids = availableIds(node);
    assert(!ids.includes('live') && !ids.includes('dictate') && !ids.includes(''));
    assert(ids.includes('legacy-text') && ids.includes('plain'));
    assert.match(node.options[0].textContent, /语音识别/);
  }
  assert.equal(primary.value, 'live');
  assert.equal(strong.value, 'dictate');
  assert.equal(fast.value, 'custom-text');
  assert.equal(fast.getAttribute('aria-invalid'), 'false');
  assert.equal(primary.getAttribute('aria-invalid'), 'true');
  assert.match(field('Primary').textContent, /语音识别/);
  assert.match(rows()[0].textContent, /跳过.*语音识别/);
  assert.match(rows()[1].textContent, /跳过.*语音识别/);
  assert.equal(field('Add').disabled, true);
  assert.match(field('Status').textContent, /语音识别/);
  stewardPick('Model','live');
  stewardPick('StrongModel','dictate');
  assert.deepEqual(writes, []);
  pick('Model','legacy-text');
  assert.equal(field('Add').disabled, false);
  field('Add').click(); await tick();
  assert.deepEqual(config.stewardFallbacksV1.at(-1), {providerId:'alt', model:'legacy-text'});
});

test('embedding models stay out of steward primary, tiers and backups without filtering the regular provider list', async () => {
  const { field, pick, rows, writes, config } = backups([{providerId:'alt',model:'vec'}, {providerId:'only',model:''}]);
  const vector = {id:'vec',caps:['embedding']};
  const mixed = config.providers[1];
  Object.assign(mixed, {model:'vec',models:[vector, {id:'voice-in',caps:['audio-input']}, 'legacy-embedding-name']});
  config.providers.push({...mixed,id:'only',label:'Only',models:[vector]},
    {...mixed,id:'no-text',label:'No text',models:[vector,{id:'live',caps:['asr-stream']}]});
  const { chatProviders } = await load('util.js');
  assert.ok(chatProviders(config).some(p => p.id === 'only'));
  Object.assign(config, {stewardProviderId:'alt',stewardThreadModels:{
    strong:{providerId:'alt',model:'vec'}, fast:{providerId:'alt',model:'custom-embedding-name'},
  }});
  page.domain.fillStewardSettings();
  pick('Provider','alt');
  for (const node of [$('cfgStewardProviderId'), $('cfgStewardStrongProviderId'), $('cfgStewardFastProviderId'),field('Provider')]) {
    assert(!availableIds(node).some(id => ['only','no-text'].includes(id)));
    assert(availableIds(node).includes('alt'));
  }
  for (const node of [$('cfgStewardModel'), $('cfgStewardStrongModel'), $('cfgStewardFastModel'), field('Model')]) {
    assert(!availableIds(node).includes('vec'));
    assert(!availableIds(node).includes(''));
    assert(availableIds(node).includes('legacy-embedding-name'));
    assert(availableIds(node).includes('voice-in'));
    assert.match(node.options[0].textContent,/向量化/);
  }
  assert(availableIds($('cfgStewardFastModel')).includes('custom-embedding-name'));
  assert.match(field('Primary').textContent,/向量化/);
  assert.match(rows()[0].textContent,/跳过.*向量化/);
  assert.match(rows()[1].textContent,/跳过.*向量化/);
  assert.match(field('Status').textContent,/向量化/);
  assert.equal(field('Add').disabled,true);
  stewardPick('StrongModel','vec');
  stewardPick('FastProviderId','alt');
  assert.deepEqual(writes,[]);
  stewardPick('FastModel','voice-in');
  assert.deepEqual(config.stewardThreadModels.fast,{providerId:'alt',model:'voice-in'});
  pick('Model','legacy-embedding-name');
  assert.equal(field('Add').disabled,false);
  field('Add').click(); await tick();
  assert.deepEqual(config.stewardFallbacksV1.at(-1),{providerId:'alt',model:'legacy-embedding-name'});
});

test('automatic tiers skip inherited embedding models but allow the same service with a conversation model', () => {
  const {config} = backups();
  Object.assign(config.providers[1], {model:'vec',models:[{id:'vec',caps:['embedding']},{id:'reader',caps:['video-input']}]});
  Object.assign(config,{activeProvider:'alt',newThreadEngine:'last',lastUsedEngineRoute:{engine:'openai',providerId:'alt',model:'vec'}});
  verifyAutomaticTiers('main · primary');
  config.lastUsedEngineRoute.model = 'reader';
  verifyAutomaticTiers('Backup · reader');
  config.newThreadEngine = 'global';
  verifyAutomaticTiers('main · primary');
});

test('switching to a mixed service with an ASR default waits for a conversation model and saves the pair together', async () => {
  const { config, writes } = backups();
  Object.assign(config.providers[1], { model:'live', models:mixedModels() });
  config.stewardThreadModels = { fast: { providerId:'extra', model:'c' } };
  page.domain.fillStewardSettings();
  for (const prefix of ['', 'Strong', 'Fast']) {
    const before = writes.length;
    stewardPick(prefix + 'ProviderId', 'alt');
    const select = $('cfgSteward' + prefix + 'Model');
    assert.equal(select.disabled, false);
    assert.equal(select.options[0].disabled, true);
    assert.equal(select.getAttribute('aria-invalid'), 'true');
    assert.equal(writes.length, before);
    stewardPick(prefix + 'Model', 'plain');
    assert.equal(writes.length, before + 1);
    assert.equal(select.getAttribute('aria-invalid'), 'false');
    if (!prefix) assert.deepEqual(writes.at(-1), { stewardProviderId:'alt', stewardModel:'plain' });
    else assert.deepEqual(config.stewardThreadModels[prefix.toLowerCase()], { providerId:'alt', model:'plain' });
  }
  assert.deepEqual(config.stewardThreadModels.strong, { providerId:'alt', model:'plain' });
});

function verifyAutomaticTiers(expected) {
  page.domain.fillStewardSettings();
  for (const prefix of ['Strong', 'Fast']) {
    const node = $('cfgSteward' + prefix + 'Model');
    assert.equal(node.disabled, true);
    assert.equal(node.value, '');
    assert.equal(node.options[0].textContent, expected);
  }
}

test('automatic tiers inherit an eligible new thread route before the steward fallback and ignore model-only overrides', () => {
  const {config, writes} = backups();
  config.stewardModel = 'manual';
  config.stewardThreadModels = { fast:{model:'ignored'} };
  config.activeProvider = 'extra';
  config.lastUsedEngineRoute = { engine:'openai',providerId:'alt',model:'b' };
  verifyAutomaticTiers('extra · c');
  config.newThreadEngine = 'last';
  verifyAutomaticTiers('Backup · b');
  config.lastUsedEngineRoute.providerId = 'removed';
  verifyAutomaticTiers('extra · c');
  config.lastUsedEngineRoute.providerId = 'alt';
  config.newThreadEngine = 'global';
  verifyAutomaticTiers('extra · c');
  config.activeProvider = 'claude-cli';
  verifyAutomaticTiers('main · manual');
  config.activeProvider = 'extra';
  Object.assign(config.providers[0], {model:'dictate', models:mixedModels()});
  config.stewardModel = 'live';
  verifyAutomaticTiers('extra · c');
  config.providers[2].enabled = false;
  verifyAutomaticTiers('Backup · b');
  config.lastUsedEngineRoute = {engine:'openai', providerId:'main',model:'dictate'};
  verifyAutomaticTiers('Backup · a');
  stewardPick('FastModel', 'ignored');
  assert.deepEqual(writes, []);
});

test('automatic tiers skip inherited ASR or disabled routes and make no promise when CLI availability controls the result', () => {
  const { config, writes } = backups();
  Object.assign(config.providers[1], { model:'dictate', models:mixedModels() });
  Object.assign(config, { activeProvider:'extra', newThreadEngine:'last', stewardModel:'manual',
    lastUsedEngineRoute:{engine:'openai',providerId:'alt',model:'live'} });
  verifyAutomaticTiers('main · manual');
  config.lastUsedEngineRoute.model = 'plain';
  verifyAutomaticTiers('Backup · plain');
  config.providers[1].enabled = false;
  verifyAutomaticTiers('main · manual');
  config.lastUsedEngineRoute = {engine:'agent',agentCliType:'claude'};
  verifyAutomaticTiers(t('settings.steward.threadModels.auto'));
  config.stewardProviderId = '';
  verifyAutomaticTiers('extra · c');
  config.activeProvider = '';
  config.useClaudeCode = false;
  delete config.lastUsedEngineRoute;
  verifyAutomaticTiers(t('settings.steward.fallback.noPrimary'));
  assert.deepEqual(writes, []);
});

test('backup providers are opt-in, ordered and saved as an independent steward setting', async () => {
  const {field,pick,writes,rows,config} = backups();
  assert.equal(rows().length,0);
  assert.deepEqual(field('Provider').options.map(o=>o.value),['','main','alt','extra']);
  assert.equal(field('Add').disabled,true);
  pick('Provider','alt');
  assert.deepEqual(field('Model').options.map(o=>o.value),['','a','b']);
  assert.equal(writes.length,0);
  field('Add').click(); await tick();
  assert.deepEqual(writes,[{stewardFallbacksV1:[{providerId:'alt',model:''}]}]);
  assert.equal(field('Add').disabled,true);
  pick('Model','b');
  field('Add').click(); await tick();
  pick('Provider','extra');
  assert.equal(field('Model').value,'');
  field('Add').click(); await tick();
  assert.equal(rows().length,3);
  assert.ok(rows()[0].querySelectorAll('button')[0].disabled);
  assert.ok(rows()[2].querySelectorAll('button')[1].disabled);
  rows()[2].querySelectorAll('button')[0].click(); await tick();
  assert.deepEqual(config.stewardFallbacksV1,[{providerId:'alt',model:''},{providerId:'extra',model:''},{providerId:'alt',model:'b'}]);
  rows()[0].querySelectorAll('button')[1].click(); await tick();
  rows()[1].querySelectorAll('button')[2].click(); await tick();
  assert.deepEqual(config.stewardFallbacksV1,[{providerId:'extra',model:''},{providerId:'alt',model:'b'}]);
  assert.match(rows()[1].textContent,/2\. Backup · b/);
  assert.equal(config.stewardProviderId,'main');
});

test('a backup cannot duplicate the resolved primary or an earlier default under another spelling', async () => {
  const {field,pick,writes,rows,config}=backups();
  assert.match(field('Primary').textContent,/main · primary/);
  pick('Provider','main');
  assert.equal(field('Add').disabled,true);
  assert.match(field('Status').textContent,/首选/);
  pick('Model','primary');
  assert.equal(field('Add').disabled,true);
  pick('Model','other');
  assert.equal(field('Add').disabled,false);
  field('Add').click(); await tick();
  pick('Provider','alt');
  assert.match(field('Model').options[0].textContent,/默认 · a/);
  field('Add').click(); await tick();
  assert.match(rows()[1].textContent,/Backup · a/);
  pick('Model','a');
  assert.equal(field('Add').disabled,true);
  assert.equal(writes.length,2);
  config.providers[1].model = 'b';
  config.stewardModel = 'other';
  document.dispatchEvent(new CustomEvent('ruyi:config-changed'));
  assert.match(field('Primary').textContent,/main · other/);
  assert.match(rows()[0].textContent,/跳过.*首选/);
  assert.match(rows()[1].textContent,/Backup · b/);
  assert.equal(field('Add').disabled,false);
  assert.equal(writes.length,2,'changing the primary never rewrites the backup list');
});

test('follow global, missing, disabled and duplicate backups are labelled in both languages without sending anything', async () => {
  const initial = [
    {providerId:'missing',model:'old'}, {providerId:'off',model:'x'}, {providerId:'speech',model:'y'},
    {providerId:'alt',model:''}, {providerId:'alt',model:'a'}, {providerId:'extra',model:''},
  ];
  const {field,rows,writes,config}=backups(initial);
  Object.assign(config,{stewardProviderId:'',activeProvider:'main',newThreadEngine:'last',
    lastUsedEngineRoute:{engine:'openai',providerId:'alt',model:'b'}});
  config.providers[0].model='';
  config.providers[2].model='';
  page.domain.fillStewardSettings();
  assert.match(field('Primary').textContent,/main · primary/);
  assert.equal(field('Count').textContent,'已选 6 / 8');
  assert.equal(field('Keys').hidden,false);
  assert.match(rows()[0].textContent,/missing.*已移除/);
  assert.match(rows()[1].textContent,/off.*已停用/);
  assert.match(rows()[2].textContent,/speech.*对话接口/);
  assert.doesNotMatch(rows()[3].textContent,/跳过/);
  assert.match(rows()[4].textContent,/跳过.*已经添加/);
  assert.match(rows()[5].textContent,/跳过.*指定模型/);
  try {
    zh=texts['en-US'];
    window.dispatchEvent(new Event('i18n:change'));
    assert.match(rows()[0].textContent,/Skipped · Provider removed/);
    assert.match(rows()[1].textContent,/Skipped · Provider disabled/);
    assert.match(field('Count').textContent,/6 of 8/);
    config.activeProvider='claude-cli';
    document.dispatchEvent(new CustomEvent('ruyi:config-changed'));
    assert.match(field('Primary').textContent,/Choose a provider/);
    assert.doesNotMatch(field('Primary').textContent,/claude-cli/);
    assert.equal(writes.length,0);
    rows()[0].querySelectorAll('button')[2].click(); await tick();
    assert.deepEqual(config.stewardFallbacksV1,initial.slice(1));
  } finally { zh=texts['zh-CN']; }
});

test('Alt arrows retain keyboard focus on the moved backup and removal focuses the next useful control', async () => {
  const {field,rows,writes,config}=backups([{providerId:'extra',model:''},{providerId:'alt',model:''}]);
  const remove = i => rows()[i].querySelectorAll('button')[2];
  const key = (key,extra) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,...extra}));
  remove(1).focus();
  assert.equal(key('ArrowUp'),true);
  assert.equal(key('ArrowUp',{altKey:true,repeat:true}),false);
  assert.equal(writes.length,0);
  assert.equal(key('ArrowUp',{altKey:true}),false);
  await tick();
  assert.equal(config.stewardFallbacksV1[0].providerId,'alt');
  assert.equal(document.activeElement,remove(0));
  assert.match(document.activeElement.getAttribute('aria-label'),/1\. Backup · a/);
  document.dispatchEvent(new CustomEvent('ruyi:config-changed'));
  assert.equal(document.activeElement,remove(0));
  document.activeElement.click(); await tick();
  assert.equal(document.activeElement,remove(0));
  assert.equal(field('Keys').hidden,true);
  document.activeElement.click(); await tick();
  assert.equal(document.activeElement,field('Provider'));
});

test('refresh follows the focused combination and an in-flight save never takes focus back from another setting', async () => {
  const {rows,config}=backups([{providerId:'alt',model:'b'},{providerId:'extra',model:''}]);
  const remove = i => rows()[i].querySelectorAll('button')[2];
  remove(0).focus();
  config.stewardFallbacksV1.reverse();
  document.dispatchEvent(new CustomEvent('ruyi:config-changed'));
  assert.equal(document.activeElement,remove(1));
  const pending = Promise.withResolvers();
  page.save = async patch => { await pending.promise; Object.assign(config,patch); return true; };
  remove(1).click();
  $('cfgStewardProviderId').focus();
  pending.resolve(); await tick();
  assert.equal(rows().length,1);
  assert.equal(document.activeElement,$('cfgStewardProviderId'));
});

test('a stale Add cannot save a backup that became the primary since the last draw', () => {
  const {pick,field,writes,config}=backups();
  pick('Provider','alt');
  assert.equal(field('Add').disabled,false);
  config.stewardProviderId='alt';
  field('Add').click();
  assert.equal(writes.length,0);
  assert.equal(field('Add').disabled,true);
  assert.match(field('Status').textContent,/首选/);
});

test('two services of the same name are told apart by their host in the lists of the steward', () => {
  const { field, rows, config } = backups([{ providerId: 'alt', model: 'b' }]);
  config.providers.slice(0, 2).forEach((one, n) => Object.assign(one, { label: 'Relay', baseUrl: `https://${n ? 'two' : 'one'}.example/v1` }));
  page.domain.fillStewardSettings();
  assert.ok(rows()[0].textContent.includes('Relay (two.example) · b'), rows()[0].textContent);
  assert.ok(field('Provider').textContent.includes('Relay (one.example)'), field('Provider').textContent);
});

test('at most eight backups, missing endpoints stay visible, failed changes restore the saved order', async () => {
  const initial = Array.from({length:8},(_,i)=>({providerId:'old'+i,model:'saved'}));
  const {field,rows,config}=backups(initial);
  assert.equal(rows().length,8);
  assert.equal(field('Provider').disabled,true);
  assert.match(rows()[0].textContent,/old0/);
  const pending = Promise.withResolvers(); let saves = 0;
  page.save = () => { saves++; return pending.promise; };
  rows()[0].querySelectorAll('button')[2].focus();
  rows()[0].querySelectorAll('button')[2].click();
  rows()[0].querySelectorAll('button')[2].click();
  assert.equal(saves,1);
  pending.resolve(false); await tick();
  assert.deepEqual(config.stewardFallbacksV1,initial);
  assert.equal(rows().length,8);
  assert.equal(rows()[0].querySelectorAll('button')[2].disabled,false);
  assert.equal(document.activeElement,rows()[0].querySelectorAll('button')[2]);
  assert.equal(field('Status').textContent,t('settings.steward.saveFailed'));
});

test('a new task starts empty after another one was edited or created', async () => {
  await openNew();
  const empty = values();
  form('CancelBtn').click();
  await page.domain.loadSchedule();
  await press(t('settings.steward.schedule.edit'));
  assert.equal(form('Title').value, 'Weekly report');
  assert.equal(form('Permission').value, 'auto');
  form('CancelBtn').click();
  await openNew();
  assert.deepEqual(values(), empty, 'after an edit that was given up');
  form('Title').value = 'Second'; form('Text').value = 'Say it'; form('PayloadKind').value = 'prompt'; form('Permission').value = 'auto';
  await submit();
  const created = page.calls.find(([method]) => method === 'POST')[2];
  assert.equal(created.title, 'Second');
  assert.deepEqual(created.target, { mode: 'new-session' });
  await openNew();
  assert.deepEqual(values(), empty, 'after one was created');
});

test('a wide default on a new scheduled turn takes effect only after confirmation of that exact save', async () => {
  await newTask('auto');
  assert.equal(form('Permission').value, 'bypass');
  assert.equal(form('PermissionHint').textContent, t('settings.steward.schedule.permission.wide'));
  await submit();
  assert.deepEqual(savedTasks(), []);
  assert.match(document.querySelector('.confirm-panel').textContent, /Report/);
  assert.match(document.querySelector('.confirm-panel').textContent, /付款/);
  await confirmTask('cancel');
  assert.deepEqual(savedTasks(), []);
  await submit();
  form('Text').value = 'A different report';
  await confirmTask('ok');
  assert.deepEqual(savedTasks(), [], 'a changed task cannot borrow that approval');
  await submit();
  await confirmTask('ok');
  assert.deepEqual(savedTasks().map(body => body.autonomy), [{ permissionMode:'bypass', fullAutoConfirmed:true }]);
  await newTask('auto');
  choose('Permission', '');
  choose('Target', 'always-new');
  assert.equal(form('Permission').value, '');
  await submit();
  assert.equal(savedTasks()[1].autonomy, undefined);
});

test('the schedule option and its own warning use the live language and appearance', async () => {
  await newTask('auto');
  try {
    for (const locale of ['zh-CN','en-US']) for (const next of [false,true]) {
      await scheduleLocale(locale,next);
      const words = texts[locale], option = form('Permission').querySelector('option[value="bypass"]');
      assert.equal(option.textContent, words[next ? 'look.rights.bypass' : 'stewardShell.permission.bypass.label']);
      await submit();
      const question = document.querySelector('.confirm-panel').textContent;
      assert.ok(question.includes(words['settings.steward.schedule.permission.confirm'].replace('{{title}}','Report')));
      assert.ok(question.includes(words[next ? 'look.canStopBypass' : 'stewardShell.permission.bypassConfirm4']));
      await confirmTask('cancel');
    }
    assert.deepEqual(savedTasks(), []);
  } finally { await scheduleLocale('zh-CN'); }
});

test('a scheduled playbook previews without approval, the actual save asks once', async () => {
  page.answers['/api/playbooks'] = () => ({ ok:true, playbooks:[{id:'report',revision:'rev1',title:'Report',inputs:[]}] });
  page.answers['/api/scheduler/tasks/preview'] = () => ({ ok:true, times:[], timezone:'local' });
  await newTask('bypass', 'playbook');
  assert.equal(form('Permission').value, 'bypass');
  await submit();
  const preview = page.calls.find(([,url]) => url.endsWith('/preview'))[2];
  assert.deepEqual(preview.autonomy, { permissionMode:'bypass' });
  assert.deepEqual(savedTasks(), []);
  assert.equal(document.querySelector('[data-confirm="ok"]'), null);
  await submit();
  await confirmTask('ok');
  assert.deepEqual(savedTasks()[0].autonomy, { permissionMode:'bypass', fullAutoConfirmed:true });
});

test('reminders and steward-only schedules never send a hidden permission', async () => {
  await newTask('bypass');
  choose('Target', 'steward');
  await submit();
  await newTask('auto');
  choose('PayloadKind', 'reminder');
  await submit();
  assert.deepEqual(savedTasks().map(body => body.autonomy), [undefined, undefined]);
});

test('the scheduler respects lower global rights before approval and if they change while confirming', async () => {
  await newTask('plan');
  const option = form('Permission').querySelector('option[value="bypass"]');
  assert.ok(option.disabled);
  assert.equal(form('Permission').value, '');
  assert.match(form('PermissionHint').textContent, /智能自动/);
  page.state.config.permissionMode = 'auto';
  document.dispatchEvent(new CustomEvent('ruyi:config-changed'));
  assert.ok(!option.disabled);
  assert.equal(form('Permission').value, '', 'a config change cannot increase an open draft');
  choose('Permission', 'bypass');
  await submit();
  page.state.config.permissionMode = 'default';
  await confirmTask('ok');
  assert.deepEqual(savedTasks(), []);
  assert.ok(option.disabled);
  assert.equal(form('FormError').textContent, t('settings.steward.schedule.permission.chooseLower'));
});

test('editing keeps saved rights and never turns an old blank or unapproved task into a fully automatic one', async () => {
  page.state.config.permissionMode = 'bypass';
  for (const [autonomy, expected] of [[{},''], [{ permissionMode:'plan' },'plan'], [{ permissionMode:'bypass' },''],
    [{ permissionMode:'bypass', fullAutoConfirmed:true },'bypass']]) {
    page.answers['/api/scheduler/tasks'] = () => ({ ok:true, tasks:[{...TASK,autonomy}] });
    await page.domain.loadSchedule();
    await press(t('settings.steward.schedule.edit'));
    assert.equal(form('Permission').value, expected);
    if (expected === 'bypass') form('CancelBtn').click();
    else {
      await submit();
      assert.deepEqual(savedTasks().at(-1).autonomy, { permissionMode:expected });
    }
  }
});

test('what is not filled in is named before anything is sent, a wrong cron line and a time that has passed too', async () => {
  const said = () => form('FormError').textContent, need = name => t('settings.steward.schedule.form.failed', { reason: t('settings.steward.schedule.form.needs.' + name) });
  try {
    for (const name of ['zh-CN', 'en-US']) {
      zh = texts[name];
      await openNew(); page.calls.length = 0;
      const tryIt = async expected => { await submit(); assert.equal(said(), expected); assert.doesNotMatch(said(), /required|title |schedule\.|\[/); };
      form('Title').value = ''; form('Text').value = ''; await tryIt(need('title'));
      form('Title').value = 'Report'; form('Kind').value = 'once'; form('Date').value = ''; await tryIt(need('date')); form('Date').value = '20261-01-01'; await tryIt(need('date'));
      form('Kind').value = 'weekly'; for (const day of form('DaysBlock').querySelectorAll('input')) day.checked = false; await tryIt(need('days'));
      form('Kind').value = 'monthly'; form('Dom').value = '45'; await tryIt(need('dayOfMonth')); form('Dom').value = ''; await tryIt(need('dayOfMonth'));
      form('Kind').value = 'daily'; form('At').value = ''; await tryIt(need('at'));
      form('At').value = '09:00'; await tryIt(need('text'));
      form('Text').value = 'Write it'; form('PayloadKind').value = 'prompt'; form('Target').value = 'existing-session'; form('SessionId').selectedIndex = -1; await tryIt(need('thread'));
      form('Target').value = 'new-session'; page.answers['/api/scheduler/tasks/preview'] = () => ({ ok: true, times: [], timezone: 'local' });
      form('PreviewBtn').click(); await tick();
      assert.deepEqual(page.calls.map(([, url]) => url), ['/api/scheduler/tasks/preview'], 'only what is complete is sent');
      const failed = key => t('settings.steward.schedule.form.failed', { reason: t(key) });
      page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.invalid_cron', 'cron field out of range'); };
      form('Kind').value = 'cron'; form('Cron').value = '99 9 * * *'; await tryIt(failed('settings.steward.schedule.form.cronInvalid'));
      page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.already_past', 'in the past'); };
      form('Kind').value = 'once'; form('Date').value = '2020-01-01'; await tryIt(failed('settings.steward.schedule.form.past'));
      page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.capacity_exceeded', 'at most 200 scheduler tasks', { max: 200 }); };
      await tryIt(failed('error.code.schedulerCapacityExceeded'));
      // The two codes that stand for "no code": the reason is in the message and must not be lost.
      page.answers['/api/scheduler/tasks'] = () => { throw refused('api.request_failed', 'the file with the tasks is locked'); };
      await submit(); assert.equal(said(), t('settings.steward.schedule.form.failed', { reason: 'the file with the tasks is locked' }));
      form('CancelBtn').click();
    }
  } finally { zh = texts['zh-CN']; }
});

test('the scheduled tasks open on "New", not in a number that is saved at once', async () => {
  page.domain.openPanel('schedule'); await tick();
  assert.equal(document.activeElement.id, 'cfgStewardScheduleNewBtn');
  assert.equal($('cfgStewardQuietSnoozeMinutes'), null, 'the minutes are not in this group any more');
  const fold = index.slice(index.indexOf('id="settingsFoldReminders"'));
  assert.ok(fold.slice(0, fold.indexOf('</details>')).includes('id="cfgStewardQuietSnoozeMinutes"'), 'they are among the reminders');
});

test('the day offered for a new task is the tomorrow of this computer', async () => {
  const real = Date.now; Date.now = () => Date.parse('2026-12-24T23:30:00.000Z');   // 25 December, 07:30 in Shanghai
  try { await openNew(); assert.equal(form('Date').value, '2026-12-26'); } finally { Date.now = real; }
});

test('a new task that was begun and put aside is still there', async () => {
  await openNew();
  form('Title').value = 'Half written';
  $('settingsModal').dispatchEvent(new Event('ruyi:modalclosed'));
  await openNew();
  assert.equal(form('Title').value, 'Half written');
});

test('a task keeps its thread, also when that thread is not among the recent ones', async () => {
  await page.domain.loadSchedule();
  for (const found of [true, false]) {
    if (!found) page.answers['/api/missions?sessionIds=sess_old'] = () => ({ ok: true, missions: [] });
    await press(t('settings.steward.schedule.edit'));
    assert.equal(form('SessionId').value, 'sess_old');
    assert.deepEqual(form('SessionId').options.map(option => option.textContent), ['Newest thread', found ? 'Old thread' : 'sess_old']);
    form('Title').value = 'Weekly report, renamed';
    await submit();
    assert.equal(page.calls.findLast(([method]) => method === 'PATCH')[2].target.sessionId, 'sess_old');
  }
});

test('the list says that it is switched off or cannot be read, and comes back with the switch', async () => {
  const list = () => form('').textContent, turn = on => { page.state.config = { ...page.state.config, schedulerEnabledV1: on }; document.dispatchEvent(new CustomEvent('ruyi:config-changed')); };
  const tasks = page.answers['/api/scheduler/tasks'], off = () => { throw refused('scheduler.disabled'); };
  page.answers['/api/scheduler/tasks'] = off;
  page.state.config.schedulerEnabledV1 = false;
  await page.domain.loadSchedule();
  assert.equal(list(), t('error.code.schedulerDisabled'));
  dispatchEvent(new Event('i18n:change'));
  assert.equal(list(), t('error.code.schedulerDisabled'), 'also after the language was changed');
  page.answers['/api/scheduler/tasks'] = tasks;
  turn(true); await tick();
  assert.match(list(), /Weekly report/);
  const before = page.calls.length;
  turn(true); await tick();
  assert.equal(page.calls.length, before, 'another setting is no reason to ask again');
  page.answers['/api/scheduler/tasks'] = off;
  turn(false); await tick();
  assert.equal(list(), t('error.code.schedulerDisabled'));
  page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.unavailable'); };
  await page.domain.loadSchedule();
  assert.equal(list(), t('error.code.schedulerUnavailable'));
  page.answers['/api/scheduler/tasks'] = () => { throw refused('api.request_failed', 'the file with the tasks is locked'); };
  await page.domain.loadSchedule();
  assert.equal(list(), 'the file with the tasks is locked');
  page.answers['/api/scheduler/tasks'] = () => ({ ok: true, tasks: [] });
  await page.domain.loadSchedule();
  assert.equal(list(), t('settings.steward.schedule.empty'));
});

async function memories() {
  const kind = (await load('steward-chips.js')).STEWARD_MEMORY_KINDS?.[0] || 'preference';
  const entries = [{ id: 'm1', text: 'one', updatedAt: 'v1' }, { id: 'm2', text: 'two', updatedAt: 'v1' }];
  page.answers['/api/steward/memory'] = () => ({ ok: true, groups: { [kind]: entries.map(entry => ({ ...entry })) } });
  $('cfgStewardMemoryPanel');
  page.domain.openPanel('memory'); await tick();
  return { entries, boxes: () => $('cfgStewardMemoryPanel').querySelectorAll('textarea') };
}
test('after one memory was changed, the next one keeps the cursor and the words', async () => {
  const { boxes } = await memories(), [first, second] = boxes(), sent = [];
  page.answers['/api/steward/memory/edit'] = body => { sent.push(body); return { ok: true, entry: { id: body.id, text: body.text, updatedAt: 'v2' } }; };
  first.focus(); first.value = 'one, changed';
  second.focus(); second.value = 'two, chan';
  await tick();
  assert.ok(second.isConnected);
  assert.equal(document.activeElement, second);
  assert.equal(second.value, 'two, chan');
  second.blur(); await tick();
  first.focus(); first.value = 'one, again'; first.blur(); await tick();
  assert.deepEqual(sent.map(body => [body.id, body.text, body.version]), [['m1', 'one, changed', 'v1'], ['m2', 'two, chan', 'v1'], ['m1', 'one, again', 'v2']]);
});
test('translation keeps a second memory edit while the first save is pending', async () => {
  const { boxes } = await memories(), [box] = boxes(), sent = [], pending = Promise.withResolvers();
  page.answers['/api/steward/memory/edit'] = async body => {
    sent.push([body.text, body.version]);
    if (sent.length === 1) await pending.promise;
    return { ok: true, entry: { text: body.text, updatedAt: 'v' + (sent.length + 1) } };
  };
  box.focus(); box.value = 'first'; box.blur();
  box.focus(); box.value = 'second';
  try {
    zh = texts['en-US'];
    globalThis.dispatchEvent(new Event('i18n:change'));
    assert.ok(box.isConnected && document.activeElement === box);
    assert.equal(box.getAttribute('aria-label'), t('settings.steward.memory.editLabel'));
    assert.ok(box.parentNode.textContent.includes(t('settings.steward.memory.delete')));
    pending.resolve(); await tick();
    box.blur(); await tick();
    assert.deepEqual(sent, [['first', 'v1'], ['second', 'v2']]);
  } finally { pending.resolve(); zh = texts['zh-CN']; }
});
test('a change that was refused keeps the words of the person', async () => {
  const { boxes, entries } = await memories();
  page.answers['/api/steward/memory/edit'] = () => { entries[0].text = 'written elsewhere'; entries[0].updatedAt = 'v9'; throw refused('version_conflict'); };
  const [first] = boxes();
  first.focus(); first.value = 'my words'; first.blur(); await tick();
  globalThis.dispatchEvent(new Event('i18n:change'));
  assert.equal(boxes()[0].value, 'my words');
  const sent = [];
  page.answers['/api/steward/memory/edit'] = body => { sent.push(body); return { ok: true, entry: { id: 'm1', text: body.text, updatedAt: 'v10' } }; };
  boxes()[0].focus(); boxes()[0].blur(); await tick();
  assert.equal(sent.length, 0, 'focus alone cannot overwrite the other edit');
  assert.match(first.parentNode.textContent, /written elsewhere/);
  await press(t('settings.steward.memory.replace'), first.parentNode);
  assert.deepEqual([sent[0].text, sent[0].version], ['my words', 'v9'], 'and can be saved over the other version');
});

test('the activity log shows and filters by the day of this computer', async () => {
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 1, rows: [{ seq: 1, at: '2026-12-23T23:30:00.000Z', tool: 'steward_thread_new', targetSessionId: 'sess_1' }] });
  page.domain.openPanel('decisions'); await tick();
  const shown = () => $('cfgStewardDecisions').querySelectorAll('tbody td').map(cell => cell.textContent)[0];
  assert.equal(shown(), '2026-12-24 07:30:00');
  const filter = day => { $('cfgStewardDecisionsDate').value = day; $('cfgStewardDecisionsDate').dispatchEvent(new Event('change')); };
  filter('2026-12-24'); assert.equal(shown(), '2026-12-24 07:30:00');
  filter('2026-12-23'); assert.equal(shown(), undefined);
  assert.equal($('cfgStewardDecisions').textContent, t('palette.empty'), 'there is something, only not on that day');
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 0, rows: [] });
  filter(''); page.domain.openPanel('decisions'); await tick();
  assert.equal($('cfgStewardDecisions').textContent, t('settings.steward.decisions.empty'));
});

test('the activity log says why in words, and never the opposite of what was done', async () => {
  const row = (seq, tool, basis, args = {}) => ({ seq, at: '2026-12-23T23:30:00.000Z', tool, targetSessionId: 'sess_1', basis, args }), why = name => t('settings.steward.decisions.' + name);
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 5, rows: [
    row(1, 'steward_thread_message', { inboxSeq: 7, auto: true, origin: 'steward-continue' }), row(2, 'steward_continue_stopped', { inboxSeq: 7, auto: true, origin: 'steward-continue', reason: 'three times in a row' }),
    row(3, 'user_stop', { origin: 'ui_stop', reason: 'user_stop' }), row(4, 'steward_thread_message', { origin: 'constructor', auto: true }), row(5, 'steward_thread_message', { inboxSeq: 9 })] });
  if (!$('cfgStewardNote')) markup('<p id="cfgStewardNote"></p>');
  page.domain.openPanel('decisions'); await tick();
  const line = seq => $('cfgStewardDecisions').querySelector('[data-decision-seq="' + seq + '"]'), basis = seq => line(seq).querySelector('.steward-decision-basis').textContent;
  assert.deepEqual([1, 2, 3, 4, 5].map(basis), [why('basisOrigin.continue'), why('basisInbox') + ' · three times in a row', why('basisOrigin.stop'), why('basisAuto'), why('basisInbox')]);
  const told = async seq => { line(seq).querySelectorAll('button').at(-1).click(); await tick(); return $('cfgStewardNote').textContent; };
  assert.match(await told(2), /three times in a row · steward_continue_stopped/, 'the reason stands in the details');
  assert.doesNotMatch(await told(3), /user_stop · user_stop/, 'a mark for programs is no reason');
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 0, rows: [] }); page.domain.openPanel('decisions'); await tick();
});

test('the two limits for all threads say that they need the steward, and cannot be set while it is off', async () => {
  for (const id of ['settingsSecTurns', 'settingsSecParallel']) { const from = index.indexOf(`id="${id}"`); markup('<section ' + index.slice(from, index.indexOf('</section>', from) + '</section>'.length)); }
  make('input', { id: 'stewardBoardMax' });
  const limits = ['cfgStewardGlobalMaxTurnsPerHour', 'cfgStewardMaxParallelThreads'];
  const said = id => $(id).closest('.field-block').querySelectorAll('[data-i18n="settings.limits.stewardOnly"]').filter(line => !line.hidden).length;
  const { createStewardBoard } = await load('steward-board.js');
  const board = createStewardBoard({ api: async () => ({ ok: true, running: [], queue: [], maxParallel: 5 }), state: page.state, t, isStewardMode: () => false });
  for (const on of [false, true, false]) {
    page.state.config.stewardEnabledV1 = on;
    page.domain.fillStewardSettings(); await board.refreshBoard();
    assert.deepEqual(limits.map(id => [$(id).disabled, said(id)]), limits.map(() => [!on, on ? 0 : 1]), 'steward on: ' + on);
    assert.equal($('stewardBoardMax').disabled, !on, 'the same limit above the list of threads');
    assert.equal($('stewardBoardMax').title, t(on ? 'stewardShell.board.maxParallelHint' : 'settings.limits.stewardOnly'));
    assert.equal($('cfgSubagentMaxPerTurn').disabled, false, 'other limits work without it');
  }
  for (const file of ['zh-CN', 'en-US']) assert.ok(JSON.parse(fs.readFileSync(path.join(PUBLIC, `locales/${file}.json`), 'utf8'))['settings.limits.stewardOnly']);
});

test('the switch of the steward frees and locks the limit above the list of threads at once', async () => {
  make('input', { id: 'cfgStewardEnabled', type: 'checkbox' }); make('input', { id: 'stewardBoardMax' });
  const { createStewardSettingsDomain } = await load('steward-settings.js'), { createStewardBoard } = await load('steward-board.js');
  const heard = {}, stream = { on: (name, listener) => (heard[name] ??= []).push(listener), publishLocal: (name, data) => (heard[name] || []).forEach(listener => listener(data)) };
  const api = async () => ({ ok: true, running: [], queue: [], maxParallel: 5 });
  const domain = createStewardSettingsDomain({ api, state: page.state, t, saveConfigPartial: async patch => { Object.assign(page.state.config, patch); return true; } });
  domain.bindStewardSettings(); domain.setEventStream(stream);
  createStewardBoard({ api, state: page.state, t, isStewardMode: () => false }).setEventStream(stream);
  for (const on of [false, true, false]) {
    $('cfgStewardEnabled').checked = on; $('cfgStewardEnabled').dispatchEvent(new Event('change')); await tick();
    assert.equal(page.state.config.stewardEnabledV1, on);
    assert.equal($('stewardBoardMax').disabled, !on, 'steward on: ' + on);
    assert.equal($('stewardBoardMax').title, t(on ? 'stewardShell.board.maxParallelHint' : 'settings.limits.stewardOnly'));
  }
});

test('W1 rejected save keeps the next editor and its draft', async () => {
  const { boxes } = await memories(), [first, second] = boxes();
  page.answers['/api/steward/memory/edit'] = () => { throw refused('text_too_long', 'too long', { max: 300 }); };
  first.focus(); first.value = 'A'.repeat(301); second.focus(); second.value = 'unfinished';
  await tick();
  assert.equal(boxes()[1].value, 'unfinished');
  assert.equal(document.activeElement, second);
  assert.equal(first.getAttribute('aria-invalid'), 'true');
  assert.match(first.parentNode.textContent, /300/);
});
test('W20 distinguish a manual edit, a known thread and missing attribution', async () => {
  const { boxes, entries } = await memories();
  page.state.sessions = [{ id: 's1', title: 'Project A' }];
  Object.assign(entries[0], { sourceSessionId: 'user_panel', sourceSeq: 0 });
  Object.assign(entries[1], { sourceSessionId: 's1', sourceSeq: 4 });
  entries.push({ id: 'm3', text: 'three' });
  page.domain.openPanel('memory'); await tick();
  const titles = boxes().map(box => box.parentNode.querySelectorAll('span').find(x => x.textContent === t('settings.steward.memory.source')).title);
  assert.match(titles[0], /手动/);
  assert.match(titles[1], /Project A.*4/);
  assert.doesNotMatch(titles[2], /0|undefined/);
});
test('W9 delete only the selected rejected note', async () => {
  const { boxes, entries } = await memories();
  entries[0].state = 'vetoed';
  page.domain.openPanel('memory'); await tick();
  const row = boxes()[0].parentNode, group = row.parentNode;
  await press('删除', row);
  await press('确认删除', row);
  assert.deepEqual(page.calls.find(([method,url]) => method === 'POST' && url.endsWith('/memory/clear'))?.[2], { confirm: 'delete', id: 'm1', version: 'v1' });
  assert.equal(boxes().length, 1);
  await press('删除', boxes()[0].parentNode);
  await press('确认删除', boxes()[0].parentNode);
  assert.equal(group.isConnected, false, 'no empty group');
});

test('both decision layouts show the memory and the thread, and the button only takes that pin back', async () => {
  const undoRef = { kind: 'thread_memory', sessionId: 'sess_1', thread: 'Weekly', given: [{ says: 'Units', key: 'project:units', mark: 'version' }] };
  const row = { tool: 'steward_thread_memory_set', targetSessionId: 'sess_1', mayAct: 'auto', undoRef };
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 1, rows: [row] });
  page.answers['/api/session/memory-pins'] = () => ({ ok: true, takeBack: 'gone' });
  for (const look of ['classic', 'next']) {
    document.documentElement.setAttribute('data-look', look);
    await page.domain.loadSection('decisions');
    const receipt = $('cfgStewardDecisions').querySelector('[data-receipt="thread-memory"]');
    assert.match(receipt.textContent, /Units/); assert.match(receipt.textContent, /Weekly/);
    await press(t('memoryReceipt.takeBack'), receipt);
    assert.deepEqual(page.calls.at(-1), ['POST', '/api/session/memory-pins', { sessionId: 'sess_1', action: 'take-back', key: 'project:units', mark: 'version' }]);
    assert.equal(receipt.querySelector('[role="status"]').textContent, t('memoryReceipt.gone'));
  }
});
