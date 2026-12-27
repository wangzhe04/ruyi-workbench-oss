'use strict';
// 3.1 首页一键任务卡不等冷能力探测(GET /api/playbooks → 06 listPlaybooksNonBlocking / capabilitiesForListing)的行为锁。进程内跑真代码:
//   [P1] evalPlaybookAvailability 吃临时矩阵(provisional):桌面组件「还在起」(desktopMcp.pending,或临时矩阵缺桌面格)→ status unknown,
//        available 仍 true、不报缺项、不给「未检测到 ai-computer-control」的原因;已经落定的格子(桌面 present:false 无 pending、
//        联网 false、视觉的配置层事实)照常判。完整矩阵里桌面 pending 同口径。
//   [P2] 冷缓存、桌面探测一直不落定:清单照样回来(拿临时矩阵、capabilitiesPending:true),不占回合入口「同一次探测只让一个回合等」
//        那一格;探测落定之后同一个口拿到完整矩阵、capabilitiesPending:false、桌面卡 available。
//   [P3] 缓存在但过期:清单立刻答旧值并提示重取，后台探测落定后看到新值。
//   [P4] 完整矩阵里桌面组件还在起:capabilitiesPending:true;服务入口等完整矩阵那一路(listPlaybooksWithAvailability)给同一份判定。
// 判据是因果的(探测由测试捏着不放),不量墙钟:修前清单路由 await getCapabilities,探测不落定就一直不回 —— [P2] 的守门 race 红在「挂住」。
// 新函数一律经 __eval 现取:RUYI_TEST_SERVER_JS 指到修前产物时只有用到它们的那几条红。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { releaseEnvironment } = require('../lib/release-checks');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-playbooks-nonblocking-'));
const envBefore = { ...process.env };
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { WCW_TEST_NO_NET_ANCHORS: '1' });
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
fs.writeFileSync(path.join(process.env.RUYI_HOME, 'config.json'), JSON.stringify({
  configSchema: 13, permissionMode: 'default', autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false,
  desktopMcp: { enabled: false, autodetect: false }, enableMcpDropIn: false, toolbox: { autoDiscover: false },
  providers: [], activeProvider: '', capabilityProbeUrl: '',
}));

const { loadServerInternals } = require('../lib/server-internals');
const srv = loadServerInternals(['evalPlaybookAvailability', 'invalidateCapabilityCache', 'peekCapabilities', 'readConfig', 'killAllMcpClients'], { withEval: true });
const ev = code => srv.__eval(code);
test('桌面控制缺失时，保留健康状态码并显示产品名', () => {
  assert.equal(ev("DESKTOP_CONTROL_DETAILS['not-installed']"), 'not-installed: Ruyi Computer Control not found');
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const HUNG = Symbol('hung');
async function guard(promise, ms = 15000) {
  let timer;
  try { return await Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve(HUNG), ms); })]); }
  finally { clearTimeout(timer); }
}

// Read from the shipped playbooks: a list written by hand went stale when one of them stopped needing the desktop component.
const PLAYBOOK_DIR = require('node:path').join(__dirname, '../../ruyi-workbench/resources/playbooks');
const DESKTOP_BUILTINS = require('node:fs').readdirSync(PLAYBOOK_DIR).filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(require('node:fs').readFileSync(require('node:path').join(PLAYBOOK_DIR, name), 'utf8')))
  .filter(row => (row.requires || []).includes('desktopMcp')).map(row => row.id).sort();
if (DESKTOP_BUILTINS.length < 3) throw new Error('too few playbooks need the desktop component: ' + DESKTOP_BUILTINS);
const NO_OPTIONAL = { ocr: false, uia: false, cv2: false, playwright: false };
const ACC_PRESENT = { present: true, toolCount: 3, optional: NO_OPTIONAL };
const ACC_STARTING = { present: false, toolCount: 0, optional: NO_OPTIONAL, pending: true };
const view = r => ({ status: r.status, available: r.available, unavailableReason: r.unavailableReason, missingCaps: r.missingCaps });
const UNKNOWN_OPEN = { status: 'unknown', available: true, unavailableReason: '', missingCaps: [] };
const rowsById = list => new Map(list.map(p => [p.id, p]));

let savedDesktopProbe = null;
const lands = [];
function holdDesktopProbe() {
  // 桌面那一路由测试决定何时落定:每次被调到都记下 resolve,落定时一并放行,收尾时也一并放行(不留永不落定的在飞探测)。
  globalThis.__pbnbDesktopProbe = () => new Promise(resolve => { lands.push(resolve); });
  ev('probeDesktopMcp = globalThis.__pbnbDesktopProbe');
}
function landDesktopProbe(value) { while (lands.length) lands.shift()(value); }

before(() => { savedDesktopProbe = ev('probeDesktopMcp'); });
after(async () => {
  landDesktopProbe(ACC_PRESENT);
  globalThis.__pbnbRestore = savedDesktopProbe;
  ev('probeDesktopMcp = globalThis.__pbnbRestore');
  delete globalThis.__pbnbRestore; delete globalThis.__pbnbDesktopProbe;
  try { srv.killAllMcpClients(); } catch { /* ignore */ }
  await sleep(200);
  for (const key of Object.keys(process.env)) if (!(key in envBefore)) delete process.env[key];
  Object.assign(process.env, envBefore);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
});

test('[P1] 临时矩阵:还在起的桌面格 → unknown 且不灰;已落定的格子照常判', () => {
  const ev1 = (requires, caps) => view(srv.evalPlaybookAvailability({ requires }, caps));
  // capabilitiesForTurn / capabilitiesForListing 冷缓存时拼的那一份的形状:联网没落定 null、桌面没落定 pending、本回合 config 没有 provider。
  const provisional = { provisional: true, network: { online: null }, desktopMcp: ACC_STARTING, provider: null, engine: 'claude' };
  assert.deepEqual(ev1(['desktopMcp'], provisional), UNKNOWN_OPEN, '修前:临时矩阵的桌面占位格判成 needs_config,卡片置灰并说「未检测到 ai-computer-control」');
  assert.deepEqual(ev1(['desktopMcp'], { ...provisional, desktopMcp: undefined }), UNKNOWN_OPEN, '临时矩阵缺桌面格 = 还没落定');
  assert.deepEqual(ev1(['network'], provisional), UNKNOWN_OPEN, '联网没落定(null)本来就是 unknown、不拦');
  assert.deepEqual(ev1([], provisional), { status: 'available', available: true, unavailableReason: '', missingCaps: [] });
  // 已经落定的格子是真探测结果:桌面确定不在(有失败记录 / 没配)、确定离线、配置层没有视觉 —— 照常灰、照常给原因。
  const settledAbsent = ev1(['desktopMcp'], { ...provisional, desktopMcp: { present: false, toolCount: 0, optional: NO_OPTIONAL } });
  assert.equal(settledAbsent.status, 'needs_config');
  assert.equal(settledAbsent.available, false);
  assert.deepEqual(settledAbsent.missingCaps, ['desktopMcp']);
  assert.match(settledAbsent.unavailableReason, /桌面控制/);
  assert.deepEqual(ev1(['network'], { ...provisional, network: { online: false } }), { status: 'unavailable', available: false, unavailableReason: '需要联网(当前离线)', missingCaps: ['network'] });
  assert.equal(ev1(['vision'], provisional).status, 'needs_config', 'provider:null 是配置层事实,临时矩阵里同样成立');
  // 多项取最重:还在起的桌面不贡献缺项,别的缺项照常报。
  const offlineAndStarting = ev1(['desktopMcp', 'network'], { ...provisional, network: { online: false } });
  assert.equal(offlineAndStarting.status, 'unavailable');
  assert.deepEqual(offlineAndStarting.missingCaps, ['network']);
  const visionAndStarting = ev1(['desktopMcp', 'vision'], provisional);
  assert.equal(visionAndStarting.status, 'needs_config');
  assert.deepEqual(visionAndStarting.missingCaps, ['vision']);
  assert.deepEqual(ev1(['desktopMcp', 'network'], provisional), UNKNOWN_OPEN, '两格都没落定:unknown,绝不是 available');
  // 完整矩阵(不带 provisional)里桌面组件还在起:同口径;在了就是在了,不在(无 pending)仍是 needs_config。
  const full = { network: { online: true }, provider: null, engine: 'claude' };
  assert.deepEqual(ev1(['desktopMcp'], { ...full, desktopMcp: ACC_STARTING }), UNKNOWN_OPEN);
  assert.equal(ev1(['desktopMcp'], { ...full, desktopMcp: { ...ACC_PRESENT, pending: true } }).status, 'available', 'present:true 优先于 pending');
  assert.equal(ev1(['desktopMcp'], { ...full, desktopMcp: { present: false } }).status, 'needs_config', '没有 pending 的 present:false 不变');
  assert.equal(ev1(['desktopMcp'], { ...full, desktopMcp: { present: false, pending: 'yes' } }).status, 'needs_config', '只认 pending === true');
  assert.deepEqual(ev1(['desktopMcp'], { network: { online: true } }), { status: 'unknown', available: false, unavailableReason: '未检测到桌面控制（Ruyi Computer Control）', missingCaps: ['desktopMcp'] },
    '非临时矩阵缺桌面格:旧口径不变(unknown,available 照旧 false)');
});

test('[P2] 冷缓存、桌面探测不落定:清单照样回来(临时矩阵、capabilitiesPending:true),落定后拿到完整矩阵', async () => {
  holdDesktopProbe();
  srv.invalidateCapabilityCache();
  const config = await srv.readConfig();
  const listNonBlocking = ev('listPlaybooksNonBlocking');
  const first = await guard(listNonBlocking(config));
  assert.notEqual(first, HUNG, '修前:清单路由 await 完整探测,桌面那一路不落定就一直不回');
  assert.equal(first.capabilitiesPending, true, '临时矩阵:capabilitiesPending:true');
  const byId = rowsById(first.playbooks);
  assert.ok(DESKTOP_BUILTINS.every(id => byId.has(id)), '内置桌面卡都在清单里');
  for (const id of DESKTOP_BUILTINS) assert.deepEqual(view(byId.get(id)), UNKNOWN_OPEN, `${id}:还在检测 → unknown、不灰、不说「未检测到」`);
  assert.equal(byId.get('batch-rename').status, 'available', '不要能力的卡照常 available');
  assert.equal(srv.peekCapabilities(), null, '临时矩阵不进能力缓存');
  assert.notEqual(ev('_capInflightPartial && _capInflightPartial.turnWaited'), true, '清单不占回合入口「只让一个回合等」那一格');
  // 回合入口照旧会等一下这次在飞的探测(没被清单抢掉那一格):同样拿到临时矩阵。
  const turnCaps = await guard(ev('capabilitiesForTurn')(config));
  assert.notEqual(turnCaps, HUNG);
  assert.equal(turnCaps.provisional, true);
  landDesktopProbe(ACC_PRESENT);
  for (let i = 0; i < 100 && !srv.peekCapabilities(); i++) await sleep(20);
  assert.ok(srv.peekCapabilities(), '探测落定、写进缓存');
  const second = await guard(listNonBlocking(config));
  assert.equal(second.capabilitiesPending, false, '完整矩阵:capabilitiesPending:false');
  const byId2 = rowsById(second.playbooks);
  for (const id of DESKTOP_BUILTINS) assert.equal(byId2.get(id).status, 'available', `${id}:桌面组件在 → available`);
});

test('[P3] 缓存过期:清单立刻答旧值,顺手起一次后台重探', async () => {
  holdDesktopProbe();
  const config = await srv.readConfig();
  srv.invalidateCapabilityCache();
  ev(`_capCache = { at: Date.now() - 600000, ttl: 60000, value: { network: { online: null, checkedAt: '' }, provider: null, binaries: {}, gitCli: false, desktopMcp: ${JSON.stringify(ACC_PRESENT)}, engine: 'claude' } }`);
  const out = await guard(ev('listPlaybooksNonBlocking')(config));
  assert.notEqual(out, HUNG);
  assert.equal(out.capabilitiesPending, true, '过期矩阵仍会变，前端须按 pending 继续重取');
  assert.equal(srv.peekCapabilities().provisional, undefined, '只标记本次清单，不能改写全局缓存');
  assert.equal(rowsById(out.playbooks).get('merge-excel').status, 'available', '答的是旧值');
  assert.equal(ev('!!_capInflight'), true, '过期就顺手起一次后台重探');
  const retry = await guard(ev('listPlaybooksNonBlocking')(config));
  assert.equal(retry.capabilitiesPending, true);
  assert.equal(lands.length, 1, '未落定时连续重取共用一次探测');
  landDesktopProbe({ present: false, toolCount: 0, optional: NO_OPTIONAL });
  await guard(ev('_capInflight'));
  const settled = await guard(ev('listPlaybooksNonBlocking')(config));
  assert.equal(settled.capabilitiesPending, false);
  assert.equal(rowsById(settled.playbooks).get('merge-excel').status, 'needs_config', '前端重取时能看到新探测值');
});

test('[P4] 完整矩阵里桌面组件还在起:capabilitiesPending:true;服务入口那一路给同一份判定', async () => {
  const config = await srv.readConfig();
  const seed = desktop => { srv.invalidateCapabilityCache(); ev(`_capCache = { at: Date.now(), ttl: 5000, value: { network: { online: null, checkedAt: '' }, provider: null, binaries: {}, gitCli: false, desktopMcp: ${JSON.stringify(desktop)}, engine: 'claude' } }`); };
  seed(ACC_STARTING);
  const starting = await guard(ev('listPlaybooksNonBlocking')(config));
  assert.equal(starting.capabilitiesPending, true, '桌面组件还在起:矩阵还会变');
  assert.deepEqual(view(rowsById(starting.playbooks).get('merge-excel')), UNKNOWN_OPEN);
  const fullPath = await guard(ev('listPlaybooksWithAvailability')(config));
  assert.deepEqual(view(rowsById(fullPath).get('merge-excel')), UNKNOWN_OPEN, '完整矩阵那一路(服务入口 / 管家工具)同一判定');
  seed({ present: false, toolCount: 0, optional: NO_OPTIONAL });
  const absent = await guard(ev('listPlaybooksNonBlocking')(config));
  assert.equal(absent.capabilitiesPending, false, '确定不在:矩阵定了');
  assert.equal(rowsById(absent.playbooks).get('merge-excel').status, 'needs_config');
  srv.invalidateCapabilityCache();
});
