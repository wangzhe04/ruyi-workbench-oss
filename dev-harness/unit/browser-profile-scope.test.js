// Unit(107-F9b):测试浏览器的 profile 范围 —— run-all 收尸只收【这一件】的浏览器。
//
// 它修的是 F8 取证的测试框架缺陷：run-all.js 每件浏览器测试跑完调 stopRuyiTestBrowsers() 且不传目录，
// 不传目录 = 整台机器上所有 ruyi-/wcw- profile 的测试浏览器。`--parallel 4` 下一条车道收尾就把另外三条
// 车道正在用的浏览器杀掉，那几件的 CDP 调用永远不返回、挂到 120 s 超时。修法在 lib/browser-profile-scope.js
// （头注写全了：为什么改夹具进程的 os.tmpdir() 而不是设 TEMP —— 产品的 python 探针缓存在 TEMP 下）。
//
// 本件不开浏览器；除 K 外不杀任何进程：夹具侧用真子进程（node --require 那个文件）看它把 os.tmpdir() 指到了哪、
// 拦不拦根外的 profile；run-all 侧用一个假收尸器记下它被怎样调用。
//
// 主要检查项：
//   A 承重：装上范围的夹具里，mkdtemp(os.tmpdir()) 建的 profile 落在本件的根里 —— 收尸的针能扎到它，
//     别的车道的针扎不到它；
//   B 根外的 --user-data-dir 当场拦下（不许放出一个收尸收不到的浏览器），子进程根本没起；
//   C 根内的照常放行；
//   D 直跑（没有 run-all 注入的变量）什么都不做：os.tmpdir() 不动、根外的 profile 也不拦；
//   E reapScope 永远带范围：空范围一次都不调收尸器；有范围只调一次、针是「根＋分隔符」；根空了删、
//     根里有东西（截图、失败现场）一个字节不碰；
//   F run-all 里不带范围的收尸只剩开跑前那一处，每件收尾走的是 reapBrowserScope；
//   K 开跑前那一处只收没人管的：几棵工作树同时跑测试，谁开跑都不碰别人正开着的浏览器。
'use strict';

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it } = require('node:test');

const repo = path.resolve(__dirname, '../..');
const scopeLib = require(path.join(repo, 'dev-harness', 'lib', 'browser-profile-scope.js'));
const { SCOPE_ENV, SCOPE_FILE, createScope, reapScope } = scopeLib;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-browser-scope-unit-'));

// 在一个真子进程里跑一段探针：可选装上范围（--require 那个文件 + 注入环境变量），探针把读数打成一行 JSON。
function probe(script, { scope, extraEnv } = {}) {
  const env = { ...process.env, ...(extraEnv || {}) };
  delete env[SCOPE_ENV];
  if (scope) env[SCOPE_ENV] = scope;
  const args = scope ? ['--require', SCOPE_FILE, '-e', script] : ['-e', script];
  const r = cp.spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, timeout: 30000, env });
  const line = String(r.stdout || '').split(/\r?\n/).find(l => l.startsWith('PROBE '));
  return { status: r.status, out: line ? JSON.parse(line.slice(6)) : null, stderr: String(r.stderr || ''), stdout: String(r.stdout || '') };
}

// 探针：试着 spawnSync 一个「带 --user-data-dir 的子进程」（它只会写一个标记文件，不是浏览器）。
// 被拦下 → blocked:true 且标记文件不存在；放行 → 标记文件存在。
const SPAWN_WITH_PROFILE = `
  const cp = require('child_process'), fs = require('fs');
  const mark = process.env.PROBE_MARK, dir = process.env.PROBE_PROFILE;
  let blocked = false, message = '';
  try {
    const r = cp.spawnSync(process.execPath, ['-e', "require('fs').writeFileSync(process.env.PROBE_MARK, 'x')", '--', '--user-data-dir=' + dir], { windowsHide: true, timeout: 20000 });
    if (r.error) message = String(r.error);
  } catch (e) { blocked = true; message = e.message; }
  process.stdout.write('PROBE ' + JSON.stringify({ blocked, message, spawned: fs.existsSync(mark) }) + '\\n');
`;

describe('测试浏览器 profile 范围（107-F9b）', () => {
  it('A 承重：夹具里 mkdtemp(os.tmpdir()) 建的 profile 落在本件的根里，收尸的针扎得到、别的车道的针扎不到', () => {
    const scope = createScope(work);
    const otherLane = createScope(work);
    const p = probe(`
      const fs = require('fs'), os = require('os'), path = require('path');
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-settings-'));
      const profile = path.join(root, 'profile');
      process.stdout.write('PROBE ' + JSON.stringify({ tmpdir: os.tmpdir(), profile }) + '\\n');
    `, { scope });
    assert.ok(p.out, `探针要交回读数（status=${p.status} stderr=${p.stderr.slice(-300)}）`);
    assert.equal(p.out.tmpdir, scope,
      `装上范围之后夹具的 os.tmpdir() 必须是本件的根（实得 ${p.out.tmpdir} —— 夹具建的 profile 落在全机共用的临时目录里，按根收尸收不到它）`);
    // 收尸器（lib/browser-cleanup.js）带范围时的判据就是「命令行含这根针」：原样比对子串。
    const commandLineFragment = '--user-data-dir=' + p.out.profile;
    assert.ok(commandLineFragment.includes(scope + path.sep), '本件收尸的针（根＋分隔符）扎得到本件的浏览器');
    assert.ok(!commandLineFragment.includes(otherLane + path.sep), '别的车道收尸的针扎不到本件的浏览器（F8 的原形就是一条车道收尾杀了别的车道）');
  });

  it('B 根外的 --user-data-dir 当场拦下，子进程根本没起', () => {
    const scope = createScope(work);
    const outside = path.join(work, 'ruyi-not-in-scope-' + Date.now(), 'profile');
    const mark = path.join(work, 'mark-B-' + Date.now());
    const p = probe(SPAWN_WITH_PROFILE, { scope, extraEnv: { PROBE_MARK: mark, PROBE_PROFILE: outside } });
    assert.ok(p.out, `探针要交回读数（status=${p.status} stderr=${p.stderr.slice(-300)}）`);
    assert.equal(p.out.blocked, true, `根外的 profile 必须被拦下（实得放行 —— 这个浏览器按根收尸收不到，漏出来的 Edge 再没人收）`);
    assert.equal(p.out.spawned, false, '被拦下的那一发子进程不许起');
    assert.ok(/FAIL 测试浏览器 profile 越界/.test(p.stderr), 'stderr 打出 FAIL 横幅（run-all 的失败行摘录抓得到它）');
  });

  it('C 根内的照常放行', () => {
    const scope = createScope(work);
    const inside = path.join(scope, 'ruyi-x-abc', 'profile');
    const mark = path.join(work, 'mark-C-' + Date.now());
    const p = probe(SPAWN_WITH_PROFILE, { scope, extraEnv: { PROBE_MARK: mark, PROBE_PROFILE: inside } });
    assert.ok(p.out, `探针要交回读数（status=${p.status} stderr=${p.stderr.slice(-300)}）`);
    assert.equal(p.out.blocked, false, `根内的 profile 不许误拦（${p.out.message}）`);
    assert.equal(p.out.spawned, true, '根内那一发子进程照常起了');
  });

  it('D 直跑（没有 run-all 注入的变量）什么都不做', () => {
    const outside = path.join(work, 'ruyi-direct-run', 'profile');
    const mark = path.join(work, 'mark-D-' + Date.now());
    const t = probe(`process.stdout.write('PROBE ' + JSON.stringify({ tmpdir: require('os').tmpdir() }) + '\\n');`);
    assert.equal(t.out && t.out.tmpdir, os.tmpdir(), '直跑时 os.tmpdir() 原样不动');
    // 直跑时即使 --require 了这个文件（变量没设）也不装：用 --require 但不给变量。
    const env = { ...process.env, PROBE_MARK: mark, PROBE_PROFILE: outside };
    delete env[SCOPE_ENV];
    const r = cp.spawnSync(process.execPath, ['--require', SCOPE_FILE, '-e', SPAWN_WITH_PROFILE], { encoding: 'utf8', windowsHide: true, timeout: 30000, env });
    const line = String(r.stdout || '').split(/\r?\n/).find(l => l.startsWith('PROBE '));
    const out = line ? JSON.parse(line.slice(6)) : null;
    assert.ok(out && out.blocked === false && out.spawned === true, `没有注入变量时不查 profile（实得 ${JSON.stringify(out)}）`);
  });

  it('E reapScope 永远带范围：空范围不收；有范围只收一次、针是根＋分隔符；根空了删、有东西不碰', () => {
    const calls = [];
    const fake = needle => { calls.push(needle); return 3; };
    const r1 = reapScope('', fake);
    // 先断「没调」（理由在这一条），返回值放后面 —— 反向时红在哪一条就是理由。
    assert.deepEqual(calls, [], `空范围一次都不许调收尸器（实得 ${JSON.stringify(calls)} —— 收尸器拿到空针就是整机收尸，F8 的原形）`);
    assert.equal(r1, 0);
    assert.equal(reapScope(undefined, fake), 0);
    assert.deepEqual(calls, [], '没给范围（undefined）同样一次都不调');

    const empty = createScope(work);
    assert.equal(reapScope(empty, fake), 3, '返回收尸器报的个数');
    assert.deepEqual(calls, [empty + path.sep], '只调一次，针是「根＋分隔符」（不会顺带扎到名字以它开头的别的根）');
    assert.ok(!fs.existsSync(empty), '根空了就删');

    const kept = createScope(work);
    const shot = path.join(kept, 'ruyi-shots', 'frame.png');
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    fs.writeFileSync(shot, 'png');
    reapScope(kept, fake);
    assert.ok(fs.existsSync(shot), '根里夹具留下的东西（截图、失败现场）一个字节不碰');
    assert.equal(calls.length, 2);
    assert.ok(calls.every(n => n && n.length > path.sep.length), '每一次收尸都带着非空的针');
  });

  it('F run-all 里不带范围的收尸只剩开跑前那一处，每件收尾走 reapBrowserScope', () => {
    const src = fs.readFileSync(path.join(repo, 'dev-harness', 'run-all.js'), 'utf8');
    // 判【调用】的形状，不判「名字出现过」：空括号调用 = 整机收尸。
    const unscoped = [...src.matchAll(/\bstopRuyiTestBrowsers\s*\(\s*\)/g)].map(m => src.slice(0, m.index).split('\n').length);
    const mainAt = src.search(/\nasync function main\(\)\s*\{/);
    assert.ok(mainAt >= 0, 'run-all 的 main() 扫得到（扫不到 = 本条静默失效）');
    const mainLine = src.slice(0, mainAt + 1).split('\n').length;   // 「async function main」所在行
    assert.equal(unscoped.length, 1, `run-all 里不带范围的收尸只许一处（实得 ${unscoped.length} 处，行 ${unscoped.join('、')} —— 多出来的那处在车道跑着的时候会整机收尸）`);
    assert.ok(unscoped[0] > mainLine && unscoped[0] <= mainLine + 4, `那一处必须在 main() 开头（开跑前、还没有车道；实得第 ${unscoped[0]} 行，main 在第 ${mainLine} 行）`);
    const perCase = [...src.matchAll(/\breapBrowserScope\s*\(\s*browserScope\s*,\s*stopRuyiTestBrowsers\s*\)/g)];
    assert.ok(perCase.length >= 1, '每件收尾按本件的根收尸（reapBrowserScope(browserScope, stopRuyiTestBrowsers)）');
    assert.ok(/\['--require', FIXTURE_GUARD, \.\.\.scopeArgs, full\]/.test(src), '开浏览器的件以 --require 装上 browser-profile-scope');
  });

  it('G run-all 顺着 require 认出要开浏览器的件：名字带 .browser 的一件不漏，只认识收尸工具的不算', () => {
    const harness = path.join(repo, 'dev-harness'), named = fs.readdirSync(harness).filter(n => n.endsWith('.browser.e2e.js'));
    assert.ok(named.length > 100, `扫得到浏览器件（实得 ${named.length}）`);
    assert.deepEqual(named.filter(n => !scopeLib.opensBrowser(path.join(harness, n))), []);
    assert.equal(scopeLib.opensBrowser(path.join(harness, 'lib', 'browser-cleanup.js')), false);
    assert.equal(scopeLib.opensBrowser(path.join(harness, 'route-inventory.static.e2e.js')), false, '纯静态件不装');
    // 两层以外也认得出，互相 require 不会转圈。
    const dir = path.join(work, 'dev-harness'); fs.mkdirSync(dir, { recursive: true });
    const put = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return path.join(dir, name); };
    put('opens.js', "spawn(exe, ['--user-data-dir=' + dir]); require('./middle');"); put('middle.js', "require('./opens.js');"); put('plain.js', "require('./plain');");
    assert.deepEqual([put('far.js', "require('./middle')"), put('none.js', "require('./plain')")].map(f => scopeLib.opensBrowser(f)), [true, false]);
  });

  it('J 每个浏览器用例在 finally 按自己的临时 profile 清理，包括独立向导窗口', () => {
    const harness=path.join(repo,'dev-harness');
    const read=name=>fs.readFileSync(path.join(harness,name),'utf8').replace(/\r/g,'');
    // The runner can scope its own cleanup, but an unscoped call made by a
    // case itself still closes browsers on other lanes. Cover direct runs too.
    for (const name of fs.readdirSync(harness).filter(n=>n.endsWith('.e2e.js'))) {
      assert.doesNotMatch(read(name),/\bstopRuyiTestBrowsers\s*\(\s*(?:''|""|null|undefined)?\s*\)/,
        name+' 不能清理其他测试的浏览器');
    }
    for (const name of ['a11y-walkthrough','focus-rail','rail-pocket','walkthrough-round1','walkthrough-round2']) {
      const src=read(name+'.browser.e2e.js');
      const start=src.lastIndexOf('} finally {');
      const end=src.indexOf('\n}',start);
      assert.ok(start>=0 && end>start,name+' 必须在 finally 清理失败或成功的浏览器');
      const cleanup=src.slice(start,end);
      assert.match(src,/const root = fs\.mkdtempSync\(path\.join\(os\.tmpdir\(\), 'ruyi-/);
      assert.ok(src.includes("'--user-data-dir=' + profile"),name+' 只启动自建的浏览器目录');
      const owned=name==='rail-pocket'?['profile','wizardProfile']:['profile'];
      const calls=[...cleanup.matchAll(/\bstopRuyiTestBrowsers\s*\(\s*([^)]*)\)/g)].map(m=>m[1].trim());
      assert.deepEqual(calls.sort(),owned,name+' 对每个 profile 都有明确的清理范围');
      assert.ok(src.includes("const profile = path.join(root, 'profile')"));
      if (name==='rail-pocket') {
        assert.ok(src.includes("const wizardProfile = path.join(root, 'wizard-profile')"));
        assert.match(src,/launchBrowser\(executable, wizardDebugPort, wizardProfile,/);
      }
    }
  });

  it('G 拉起测试浏览器时家目录四个变量还原成真机的（纯函数：只认带 --user-data-dir 的调用，options 位置认不准就不改）', () => {
    const { withRealHomeEnv } = scopeLib;
    const env = { USERPROFILE: 'C:/fake', HOME: 'C:/fake', LOCALAPPDATA: 'C:/fakeL', APPDATA: 'C:/fakeR', PATH: 'p',
      RUYI_REAL_HOME: 'C:/Users/me', RUYI_REAL_LOCALAPPDATA: 'C:/Users/me/AppData/Local', RUYI_REAL_APPDATA: 'C:/Users/me/AppData/Roaming' };
    const real = { USERPROFILE: 'C:/Users/me', HOME: 'C:/Users/me', LOCALAPPDATA: 'C:/Users/me/AppData/Local', APPDATA: 'C:/Users/me/AppData/Roaming' };
    const browserArgs = ['--headless=new', '--user-data-dir=C:/tmp/scope/p', 'http://127.0.0.1:1/'];
    const a = withRealHomeEnv('spawn', ['msedge.exe', browserArgs, { windowsHide: true, stdio: 'ignore' }], env);
    assert.equal(a[2].windowsHide, true, '原有 options 保留');
    for (const k of Object.keys(real)) assert.equal(a[2].env[k], real[k], `${k} 还原成真机的`);
    assert.equal(a[2].env.PATH, 'p', '其余环境原样继承');
    const withData = withRealHomeEnv('spawn', ['msedge.exe', browserArgs, { env: { ...env, RUYI_HOME: 'C:/fake/.ruyi', WIN_CLAUDE_WORKBENCH_HOME: 'C:/fake/.w' } }], env);
    assert.ok(!('RUYI_HOME' in withData[2].env) && !('WIN_CLAUDE_WORKBENCH_HOME' in withData[2].env),
      '浏览器环境里去掉如意的数据家变量（否则 fixture-home-guard 会把「带 RUYI_HOME 却是真机家」拦下）');
    const b = withRealHomeEnv('spawn', ['msedge.exe', browserArgs], env);
    assert.equal(b[2].env.USERPROFILE, 'C:/Users/me', '没给 options 时补一个');
    const cb = () => {};
    const c = withRealHomeEnv('execFile', ['msedge.exe', browserArgs, cb], env);
    assert.equal(c[2].env.APPDATA, 'C:/Users/me/AppData/Roaming', '回调前插入 options');
    assert.equal(c[3], cb, '回调原样留在最后');
    const d = withRealHomeEnv('exec', ['"msedge.exe" --user-data-dir="C:/tmp/scope/p"', { cwd: 'x' }], env);
    assert.equal(d[1].cwd, 'x', 'exec 形态的 options 在第二个实参');
    assert.equal(d[1].env.HOME, 'C:/Users/me');
    const plain = ['node', ['-e', '1'], { env: { USERPROFILE: 'C:/fake' } }];
    assert.equal(withRealHomeEnv('spawn', plain, env), plain, '不是拉浏览器（没有 --user-data-dir）一律不动');
    const noReal = { USERPROFILE: 'C:/fake' };
    const e = ['msedge.exe', browserArgs, {}];
    assert.equal(withRealHomeEnv('spawn', e, noReal), e, '没有 RUYI_REAL_* 可还原（直跑/旧 run-all）就不动');
  });

  it('I 测试浏览器默认 zh-CN、不减少动态效果；件自己给了就不动；不是拉浏览器不动', () => {
    const { withBrowserDefaults } = scopeLib;
    const base = ['--headless=new', '--user-data-dir=C:/tmp/scope/p', 'http://127.0.0.1:1/'];
    const a = withBrowserDefaults(['msedge.exe', base, { stdio: 'ignore' }]);
    assert.deepEqual(a[1].slice(0, 3), base, '原有实参顺序不变');
    assert.deepEqual(a[1].slice(3), ['--lang=zh-CN', '--accept-lang=zh-CN', '--force-prefers-no-reduced-motion'], '缺的三项补在末尾');
    const dd = withBrowserDefaults(['node', ['-e', 'x', '--', '--user-data-dir=C:/tmp/scope/p']]);
    assert.deepEqual(dd[1].slice(0, 4), ['-e', 'x', '--', '--user-data-dir=C:/tmp/scope/p'], '一律补在末尾(不是浏览器的程序也不会把它们当成自己的选项)');
    assert.deepEqual(a[2], { stdio: 'ignore' }, 'options 原样');
    const own = ['--lang=en-US', '--force-prefers-reduced-motion', ...base];
    assert.deepEqual(withBrowserDefaults(['msedge.exe', own])[1], [...own, '--accept-lang=zh-CN'], '件自己给了 --lang / --force-prefers-* 就只补缺的那项');
    const plain = ['node', ['-e', '1']];
    assert.equal(withBrowserDefaults(plain), plain, '没有 --user-data-dir 一律不动');
    const shell = ['"msedge.exe" --user-data-dir=x'];
    assert.equal(withBrowserDefaults(shell), shell, '字符串命令形态不改');
  });

  it('H 装上范围的夹具里：带 --user-data-dir 的子进程看见真机家，普通子进程仍是假家', () => {
    const scope = createScope(work);
    const inside = path.join(scope, 'ruyi-x-h', 'profile');
    const script = `
      const cp = require('child_process');
      const show = "process.stdout.write(process.env.USERPROFILE + '|' + process.env.LOCALAPPDATA)";
      const viaBrowser = cp.spawnSync(process.execPath, ['-e', show, '--', '--user-data-dir=' + process.env.PROBE_PROFILE], { encoding: 'utf8', windowsHide: true }).stdout;
      const viaPlain = cp.spawnSync(process.execPath, ['-e', show], { encoding: 'utf8', windowsHide: true }).stdout;
      process.stdout.write('PROBE ' + JSON.stringify({ viaBrowser, viaPlain }) + '\\n');
    `;
    const p = probe(script, { scope, extraEnv: { PROBE_PROFILE: inside, USERPROFILE: 'FAKE_HOME', LOCALAPPDATA: 'FAKE_LOCAL', RUYI_HOME: path.join(work, 'fake-ruyi-home'),
      RUYI_REAL_HOME: 'REAL_HOME_X', RUYI_REAL_LOCALAPPDATA: 'REAL_LOCAL_X' } });
    assert.ok(p.out, `探针要交回读数（status=${p.status} stderr=${p.stderr.slice(-300)}）`);
    assert.equal(p.out.viaBrowser, 'REAL_HOME_X|REAL_LOCAL_X', '测试浏览器拿到真机家');
    assert.equal(p.out.viaPlain, 'FAKE_HOME|FAKE_LOCAL', '夹具起的其它子进程（服务等）照旧是假家');
  });
});

// K: a copy of node with the name chrome.exe stands in for the browser.
// node -e <code> with the arguments a browser has. The code only stays alive.
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const wait = ms => new Promise(done => setTimeout(done, ms));
const stays = 'setInterval(() => {}, 1000)';
const browserArgs = (profile, ...more) => ['-e', stays, '--', ...more, '--user-data-dir=' + profile, '--headless=new'];
// As lib/browser-fixture.js starts it: the address of the page right behind the folder. Its helpers do not have the address.
const fixtureArgs = profile => ['-e', stays, '--', '--headless=new', '--user-data-dir=' + profile, 'http://127.0.0.1:9/'];

it('K 开跑前的收尸只收没人管的：正在跑的测试的浏览器不动，测试已经不在的连同它的子进程一起收', { skip: process.platform !== 'win32' && '只有 Windows 这样收', timeout: 120000 }, async test => {
  const { stopRuyiTestBrowsers } = require('../lib/browser-cleanup');
  const exe = path.join(work, 'chrome.exe'), started = [], children = [];
  const begin = args => { const child = cp.spawn(exe, args, { stdio: 'ignore', windowsHide: true }); children.push(child); started.push(child.pid); return child; };
  let left = 0;
  // Also when it is red: they would keep this process alive. By their handles: a number may belong to somebody else by then.
  test.after(async () => { for (const child of children) child.kill(); if (left) { try { process.kill(left); } catch { /* gone */ } } await wait(200); });
  fs.copyFileSync(process.execPath, exe);
  const pages = ['ruyi-page', 'ruyi-page with a blank'].flatMap(name => {
    const profile = path.join(work, name, 'profile');
    return [fixtureArgs(profile), browserArgs(profile, '--type=renderer')].map(begin);
  });
  const driven = begin(browserArgs(path.join(work, 'ruyi-driven', 'profile')));
  const drivenHelper = begin(['-e', stays, '--', '--type=crashpad-handler', '--user-data-dir=' + path.join(work, 'ruyi-driven', 'profile'), '/prefetch:4']);
  // Started by a process that ends at once.
  left = Number(cp.execFileSync(process.execPath, ['-e', `
    const child = require('child_process').spawn(process.argv[1], JSON.parse(process.argv[2]), { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref(); process.stdout.write(String(child.pid));`, exe, JSON.stringify(browserArgs(path.join(work, 'ruyi-left', 'profile')))], { encoding: 'utf8' }));
  // A helper whose browser is gone. Its parent, this test, lives.
  const orphan = begin(browserArgs(path.join(work, 'wcw-orphan', 'profile'), '--type=utility'));
  const own = begin(browserArgs(path.join(work, 'my-own-browser'), '--log-file=' + path.join(work, 'ruyi-trace')));
  // What is a helper is not read out of the name of a folder.
  const odd = begin(fixtureArgs(path.join(work, 'x --type=y', 'ruyi-odd', 'profile')));
  started.push(left);
  await wait(300);
  for (const pid of started) assert.ok(alive(pid), 'all of them run before');

  // Only here: on a computer where others test, a fault of this choice would end the pages of all their browsers, which then never answer again.
  assert.equal(stopRuyiTestBrowsers('', { within: work }), 1, 'the helper whose browser is gone');
  assert.ok(alive(left), 'a young browser without a parent may still have its test: Edge can go on alone');
  assert.equal(stopRuyiTestBrowsers('', { within: work, grace: 0 }), 1, 'the browser whose test is gone');
  await wait(300);
  assert.deepEqual([...pages, odd].map(one => alive(one.pid)), [true, true, true, true, true], 'a browser with an address behind its folder keeps its helpers');
  assert.deepEqual({ driven: alive(driven.pid), helper: alive(drivenHelper.pid), left: alive(left), orphan: alive(orphan.pid), own: alive(own.pid) },
    { driven: true, helper: true, left: false, orphan: false, own: true });

  // With a folder it closes what is there, driven or not.
  assert.equal(stopRuyiTestBrowsers(path.join(work, 'ruyi-driven')), 2);
  await wait(300);
  assert.ok(!alive(driven.pid) && !alive(drivenHelper.pid) && alive(own.pid));
});

it('L 页面的进程没了：等着的和后来的命令当场失败，重载之后又能用', async test => {
  const { CdpClient } = require('../lib/browser-fixture'), before = globalThis.WebSocket;
  let socket;
  globalThis.WebSocket = class extends EventTarget {
    constructor() { super(); this.readyState = 1; this.sent = []; socket = this; setImmediate(() => this.dispatchEvent(new Event('open'))); }
    send(text) { const message = JSON.parse(text); this.sent.push(message.method); if (message.method === 'Page.reload') this.say({ id: message.id, result: {} }); }
    say(message) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) })); }
    close() {}
  };
  test.after(() => { globalThis.WebSocket = before; });
  const cdp = new CdpClient('ws://127.0.0.1:9/');
  await cdp.connect();
  const waiting = assert.rejects(cdp.evaluate('1'), /页面的进程没了/);
  socket.say({ method: 'Inspector.targetCrashed', params: {} });
  await waiting;
  const sent = socket.sent.length;
  await assert.rejects(cdp.evaluate('2'), /页面的进程没了/);
  assert.equal(socket.sent.length, sent, 'nothing is asked of a page that is gone');
  await cdp.send('Page.reload', {}, 1000, true);
  socket.say({ method: 'Inspector.targetReloadedAfterCrash', params: {} });
  const answer = cdp.evaluate('3');
  socket.say({ id: cdp.nextId - 1, result: { result: { value: 3 } } });
  assert.equal(await answer, 3);
});

it('M 重载等新页面时页面的进程没了：重载不算成功', async test => {
  const { CdpClient } = require('../lib/browser-fixture'), cdp = new CdpClient('ws://127.0.0.1:9/'), now = Date.now();
  let passed = 0;
  test.mock.method(Date, 'now', () => now + (passed += 1000));
  cdp.send = async method => { if (method === 'Page.reload') { cdp.gone = '页面的进程没了'; return {}; } throw new Error('gone'); };
  await assert.rejects(cdp.reload({}, 1000), /页面的进程没了/);
});

process.on('exit', () => { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* best-effort */ } });
