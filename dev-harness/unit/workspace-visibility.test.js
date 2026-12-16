#!/usr/bin/env node
'use strict';

// W7(用户 2026-09-24「如果是如意自己开的工作区,默认不显示在常用工作区中,不要让用户自己感知到」):
// public/js/util.js 里「常用工作区该显示哪几行」的两个纯函数。顶栏选择器的弹层与文件页的快捷条都经
// workspace-preferences.js 的 favoriteList() 读它们;保存仍用整张表(那一半按源码钉,见本文件 ④)。
//
// 钉住的事:
//   ① 数据目录里的路径一律不显示(管家会话自己的目录、子代理临时工作树都在那儿)—— 前缀按整段比;
//   ② 如意为任务开的、用户没收编(adopted !== true)的目录不显示;收编过的照常显示(以用户为准);
//   ③ 用户自己的工作区一行不少、顺序不变;分隔符两种写法、大小写都认;
//   ④ workspace-preferences.js 只在【显示】时过滤,调整优先级时存的是整张表(不把藏起来的行删掉)。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC_JS = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js');
let modulePromise;
const load = () => (modulePromise ||= import(pathToFileURL(path.join(PUBLIC_JS, 'util.js')).href));

const DATA_ROOT = 'C:\\Users\\u\\.ruyi-workbench';
const OWNED = [
  { path: 'C:\\Users\\u\\Ruyi\\下周A股走势分析', at: '' },
  { path: 'C:\\Users\\u\\Ruyi\\英伟达分析', at: '', adopted: true },
];

describe('isRuyiOwnedWorkspace', () => {
  it('① 数据目录本身与其下任何目录都算如意的;前缀按整段比', async () => {
    const { isRuyiOwnedWorkspace } = await load();
    const ctx = { dataRoot: DATA_ROOT, owned: [] };
    assert.equal(isRuyiOwnedWorkspace(DATA_ROOT, ctx), true);
    assert.equal(isRuyiOwnedWorkspace(DATA_ROOT + '\\agent-worktrees\\run_1', ctx), true);
    assert.equal(isRuyiOwnedWorkspace('c:/users/u/.ruyi-workbench/tmp/', ctx), true, '正斜杠 + 小写 + 尾斜杠同样认');
    assert.equal(isRuyiOwnedWorkspace(DATA_ROOT + '-backup', ctx), false, '同前缀的兄弟目录不算(整段比,不是字符串前缀)');
  });
  it('② 如意开的、没收编的算;收编过的不算', async () => {
    const { isRuyiOwnedWorkspace } = await load();
    const ctx = { dataRoot: DATA_ROOT, owned: OWNED };
    assert.equal(isRuyiOwnedWorkspace('C:/Users/u/Ruyi/下周A股走势分析/', ctx), true);
    assert.equal(isRuyiOwnedWorkspace('C:\\Users\\u\\Ruyi\\英伟达分析', ctx), false, '用户亲手加回常用的,以用户为准');
    assert.equal(isRuyiOwnedWorkspace('C:\\Users\\u\\Ruyi', ctx), false, '如意根本身不在表里,不猜');
  });
  it('③ 空值与缺参不炸', async () => {
    const { isRuyiOwnedWorkspace } = await load();
    assert.equal(isRuyiOwnedWorkspace('', {}), false);
    assert.equal(isRuyiOwnedWorkspace(null), false);
    assert.equal(isRuyiOwnedWorkspace('D:\\work', { owned: null }), false);
  });
});

describe('visibleFavoriteWorkspaces', () => {
  it('③ 用户的工作区一行不少、顺序不变;如意的与数据目录里的去掉', async () => {
    const { visibleFavoriteWorkspaces } = await load();
    const rows = [
      { path: 'C:\\Users\\u' },
      { path: 'C:\\Users\\u\\Ruyi\\下周A股走势分析' },
      { path: 'E:\\Claude\\ruyi-workbench-oss' },
      { path: DATA_ROOT },
      { path: 'C:\\Users\\u\\Ruyi\\英伟达分析' },
      { path: '' },
    ];
    const shown = visibleFavoriteWorkspaces(rows, { dataRoot: DATA_ROOT, owned: OWNED }).map(r => r.path);
    assert.deepEqual(shown, ['C:\\Users\\u', 'E:\\Claude\\ruyi-workbench-oss', 'C:\\Users\\u\\Ruyi\\英伟达分析']);
    // 返回的是原对象(不是拷贝):调用方拿它去原表里找位置交换。
    assert.equal(visibleFavoriteWorkspaces(rows, { dataRoot: DATA_ROOT, owned: OWNED })[0], rows[0]);
  });
  it('没有如意痕迹时原样返回', async () => {
    const { visibleFavoriteWorkspaces } = await load();
    const rows = [{ path: 'D:\\a' }, { path: 'D:\\b' }];
    assert.deepEqual(visibleFavoriteWorkspaces(rows, { dataRoot: '', owned: [] }), rows);
    assert.deepEqual(visibleFavoriteWorkspaces(null, {}), []);
  });
});

// 走查 P1:首跑向导「选一个工作文件夹」换成专用文件夹时,要不要顺手拿掉首跑自动带进来的「整个用户目录」那一行。
// 判据只认【头一回走向导时、没人碰过的出厂默认】:向导没走完也没跳过(onboarding 记录为空)、一个文件夹都还没亲手选过
// (recentWorkspaces 为空)、一条线程都还没有(sessions 是空数组)、排第一且就是 homeDir、读写执行仍全开、没备注。
describe('untouchedHomeWorkspace', () => {
  const HOME = 'C:\\Users\\u';
  const fresh = () => ({ defaultWorkspace: HOME, workspaces: [{ path: HOME, read: true, write: true, execute: true }], recentWorkspaces: [], onboarding: null });
  it('首跑出厂默认:返回那一行;分隔符写法、大小写、尾斜杠都认', async () => {
    const { untouchedHomeWorkspace } = await load();
    const cfg = fresh();
    assert.equal(untouchedHomeWorkspace(cfg, HOME, []), cfg.workspaces[0]);
    assert.equal(untouchedHomeWorkspace({ ...cfg, defaultWorkspace: 'c:/users/u/' }, 'C:/Users/U', []), cfg.workspaces[0]);
  });
  it('用户碰过的一律不动:改过权限、写过备注、亲手选过、不排第一、默认不是它', async () => {
    const { untouchedHomeWorkspace } = await load();
    for (const flag of ['read', 'write', 'execute']) {
      const cfg = fresh(); cfg.workspaces[0][flag] = false;
      assert.equal(untouchedHomeWorkspace(cfg, HOME, []), null, `${flag}=false 是用户改过的`);
    }
    assert.equal(untouchedHomeWorkspace({ ...fresh(), workspaces: [{ path: HOME, note: '我的家目录' }] }, HOME, []), null, '写过备注');
    assert.equal(untouchedHomeWorkspace({ ...fresh(), recentWorkspaces: ['c:/users/u'] }, HOME, []), null, '亲手选过(在最近用过里)');
    assert.equal(untouchedHomeWorkspace({ ...fresh(), workspaces: [{ path: 'D:\\work' }, { path: HOME }] }, HOME, []), null, '不排第一');
    assert.equal(untouchedHomeWorkspace({ ...fresh(), defaultWorkspace: 'D:\\work' }, HOME, []), null, '默认不是它');
  });
  // 审查发现:设置页「工作区权限」把整个用户目录加回来、设回默认时不写 recentWorkspaces、不留备注 —— 那一行与首跑那一行
  // 长得一模一样。只要向导走完／跳过过,或者用户已经亲手选过任何一个文件夹,清单里的家目录就是用户的,不许再被向导拿掉。
  it('向导走完或跳过之后(设置页加回来的家目录):不动', async () => {
    const { untouchedHomeWorkspace } = await load();
    const done = { ...fresh(), onboarding: { completedAt: '2026-12-01T00:00:00.000Z', version: 1, skipped: false } };
    assert.equal(untouchedHomeWorkspace(done, HOME, []), null, '向导走完过:之后清单里的家目录是用户的');
    const skipped = { ...fresh(), onboarding: { completedAt: null, version: 1, skipped: true } };
    assert.equal(untouchedHomeWorkspace(skipped, HOME, []), null, '「以后再说」跳过过:同样不动');
    // 版本号这类别的字段不算记录:没有 completedAt、没有 skipped 的空壳仍是「头一回」。
    const shell = { ...fresh(), onboarding: { completedAt: null, version: 1, skipped: false } };
    assert.equal(untouchedHomeWorkspace(shell, HOME, []), shell.workspaces[0]);
  });
  it('已经亲手选过任何一个文件夹(recentWorkspaces 非空):不动 —— 首跑那一轮换过专用文件夹、再在设置里把家目录加回来的人', async () => {
    const { untouchedHomeWorkspace } = await load();
    assert.equal(untouchedHomeWorkspace({ ...fresh(), recentWorkspaces: ['C:\\Users\\u\\Documents\\如意工作区'] }, HOME, []), null);
    assert.equal(untouchedHomeWorkspace({ ...fresh(), recentWorkspaces: ['', '  '] }, HOME, []) !== null, true, '空串不算选过');
  });
  // 第二轮审查发现:从更早的版本升上来的老用户 —— 没有向导记录、也从没用选择器挑过文件夹(recent 为空),家目录那一行是
  // to:10 迁移种的,可他们一直在里面开线程。这一行已经是他们在用的;删了服务商后从管家「接一个模型」卡重开向导、点「用一个
  // 专用文件夹」,不许把它拿掉。判据与 shouldShowOnboarding/isFirstRun 同一个「首跑」:有线程就不是首跑。
  it('已经有线程(老用户):不动;不知道有没有线程(没给 sessions)也按「有」算', async () => {
    const { untouchedHomeWorkspace } = await load();
    assert.equal(untouchedHomeWorkspace(fresh(), HOME, [{ id: 's1', title: '老线程', cwd: HOME }]), null, '有一条线程就不是首跑');
    assert.equal(untouchedHomeWorkspace(fresh(), HOME), null, '没给 sessions:不猜,不动');
    assert.equal(untouchedHomeWorkspace(fresh(), HOME, null), null, 'sessions 不是数组:不猜,不动');
    const cfg = fresh();
    assert.equal(untouchedHomeWorkspace(cfg, HOME, []), cfg.workspaces[0], '对照:零线程的真首跑照旧返回那一行');
  });
  it('缺参不炸、不猜', async () => {
    const { untouchedHomeWorkspace } = await load();
    assert.equal(untouchedHomeWorkspace(fresh(), '', []), null, '不知道家目录就不判');
    assert.equal(untouchedHomeWorkspace(null, HOME, []), null);
    assert.equal(untouchedHomeWorkspace({ workspaces: [] , defaultWorkspace: HOME }, HOME, []), null, '清单里本来就没有它');
  });
});

// 走查 P1:长路径「中间省略」的切分。前段(到最后一个分隔符为止)可以被省略号吃掉,后段(分隔符+最后一级名字)永远完整;
// 两段拼回去就是原路径(textContent 仍是完整路径)。落 DOM 与样式那一半在浏览器件(onboarding-workspace.browser)里量。
describe('splitPathTail', () => {
  it('Windows 与正斜杠路径都切在最后一个分隔符前;拼回去等于原串', async () => {
    const { splitPathTail } = await load();
    for (const [full, head, tail] of [
      ['C:\\Users\\u\\Documents\\如意工作区', 'C:\\Users\\u\\Documents', '\\如意工作区'],
      ['D:/work/reports', 'D:/work', '/reports'],
      ['C:\\a\\b\\', 'C:\\a', '\\b\\'],
      ['C:\\Users', 'C:', '\\Users'],
      ['/home/u/proj', '/home/u', '/proj'],
    ]) {
      const parts = splitPathTail(full);
      assert.deepEqual(parts, { head, tail }, full);
      assert.equal(parts.head + parts.tail, full);
    }
  });
  it('没有可切的上一级:整串都是后段', async () => {
    const { splitPathTail } = await load();
    assert.deepEqual(splitPathTail('C:\\'), { head: '', tail: 'C:\\' });
    assert.deepEqual(splitPathTail('/home'), { head: '', tail: '/home' });
    assert.deepEqual(splitPathTail('relative'), { head: '', tail: 'relative' });
    assert.deepEqual(splitPathTail(null), { head: '', tail: '' });
  });
});

describe('workspace-preferences 接线(源码)', () => {
  const src = fs.readFileSync(path.join(PUBLIC_JS, 'workspace-preferences.js'), 'utf8');
  const bodyOf = name => {
    const start = src.indexOf(`function ${name}(`);
    const end = src.indexOf('\n}\n', start);
    return start < 0 ? '' : src.slice(start, end < 0 ? undefined : end);
  };
  it('④ 显示走过滤(favoriteList),保存走整张表(allFavorites)', () => {
    assert.match(bodyOf('favoriteList'), /visibleFavoriteWorkspaces\(allFavorites\(\)/);
    assert.match(bodyOf('favoriteList'), /state\.status && state\.status\.dataRoot/);
    assert.match(bodyOf('favoriteList'), /state\.config\.stewardManagedWorkspaces/);
    // 调整优先级:下标来自显示列表,落到整张表上交换位置后存整张表。
    assert.match(bodyOf('reorderFavorite'), /const ws = allFavorites\(\);/);
    assert.match(bodyOf('reorderFavorite'), /persistWorkspaces\(ws, /);
    assert.match(bodyOf('promoteFavorite'), /const ws = allFavorites\(\);/);
    // 两个显示面(弹层列表、文件页快捷条)都经 favoriteList。
    assert.match(bodyOf('renderWorkspaceFavChips'), /const ws = favoriteList\(\);/);
    assert.match(src, /const refresh = \(\) => \{\s*\n\s*const ws = favoriteList\(\);/);
  });
});
