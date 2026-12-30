#!/usr/bin/env node
'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// 如意工作台 server(第43波 构建期拼接模块化)
//
// 本文件(app/src/00-boot.js)是【源码模块】之一:app/server.js 是由 app/build.js
// 把 app/src/*.js 按 src/manifest.json 顺序拼接出的【产物】。改代码请改 src/ 对应
// 模块,然后 `node app/build.js` 重建产物;不要手改 app/server.js(会被下次构建覆盖)。
// 产物字节级可复现(build --check 校验),运行时零依赖单文件,气隙可审。
// ─────────────────────────────────────────────────────────────────────────────

const AGENT_LIMITS = Object.freeze({
  concurrency: 64, perTurn: 256, nodes: 256, proposals: 64,
  defaultConcurrency: 16, defaultPerTurn: 64, defaultNodes: 128,
});

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const cp = require('child_process');
const { StringDecoder } = require('string_decoder');
const zlib = require('zlib'); // v0.8-S4a: checkpoint journal gzips `before` content with the built-in zlib (gzipSync/gunzipSync) — NO npm.
const { URL, pathToFileURL } = require('url');

const APP_NAME = '如意 Ruyi'; // v0.8-S8 品牌落地(原 'Win Claude Workbench';去 Claude 化,开源商标合规)
const VERSION = '3.5.0';
// The preview is a distinct local install. Keep updater and file versions
// tied to the release base while the UI identifies the running preview.
const publicBuildInfo = { version: VERSION };
if (process.env.RUYI_PREVIEW_CHANNEL === '4.0') {
  publicBuildInfo.previewChannel = '4.0';
  const sample = process.env.RUYI_PREVIEW_MOTION_THREAD;
  if (/^sess_[a-f0-9]{16}$/.test(sample || '')) publicBuildInfo.previewMotionThread = sample;
}
// Unique per running server instance; lets an updater prove the process actually restarted
// after an overlay was applied (a version string alone can't prove a restart happened).
const OVERLAY_ID = crypto.randomBytes(6).toString('hex');
// Runtime execution admission/cancellation hooks; early declaration also serves session rewind.
const SessionExecutionHooks = {};
const ThreadRelayHooks = {};
const ActivityHooks = {}; // 10c: the record of what was done. Every place that does something worth knowing tells it there
const SharedResources = {}; // 06ga: one running program used by several agents in turn
const ThreadWorkspace = {}; // Bound in the composition root, after file receipts and privacy are available.
// A review ticket names one exact checkpoint and the bytes displayed for it.
// Only hashes are retained. One confirmed request consumes it before any await.
const CheckpointDiffReviews = (() => {
  const tickets = new Map();
  function issue(sessionId, turnSeq, entrySeq, proof) {
    if (tickets.size >= 256) tickets.delete(tickets.keys().next().value);
    const token = crypto.randomBytes(24).toString('hex');
    tickets.set(token, {sessionId, turnSeq, entrySeq, proof, until: Date.now() + 600000});
    return token;
  }
  function take(token, sessionId, turnSeq, entrySeq) {
    const ticket = tickets.get(token);
    if (!ticket || ticket.sessionId !== sessionId || ticket.turnSeq !== turnSeq || ticket.entrySeq !== entrySeq) return null;
    tickets.delete(token);
    return Date.now() < ticket.until ? ticket.proof : null;
  }
  return {issue,take};
})();
const ProxyModelHooks = {};
const DeliveryHooks = {};
const MediaImageHooks = {};
const RuyiHyperLink = {};
const WorkDataMaintenanceHooks = {};
const WorkDataSetupHooks = {};
const ComputerAwakeHooks = {}; // 3.4: 13bz (no automatic sleep while threads work) ← 13 start and end, 13ax closing
const DocumentReadingHooks = {}; // 3.4: 13bs (documents read on in the background) ← 12 file_search, 13d opening a thread, 13/13ax start and end
const DataBackupHooks = {}; // 3.2: 13bp (backup, restore, moving) → 13 routes, 13ax closing, 14 start
const DataStopHooks = {}; // 3.3: 13bs (data that is not opened) → 13 startServer. Without it the start fails; it never goes on unlooked.
// Desktop capabilities are consumed before any provider/CLI/helper can inherit env.
const desktopLifetimeBootstrap = (() => {
  let value = null;
  for (const key of Object.keys(process.env)) if (key.toUpperCase() === 'RUYI_DESKTOP_CONTROL_V1') {
    if (value !== null) throw Error('desktop_lifetime.bootstrap_invalid');
    value = process.env[key]; delete process.env[key];
  }
  return value;
})();
const DesktopLifetimeHooks = {};
const ShellScriptHooks = {}; // 04 fills withNativeExitCode ← 11 shellStart. A direct reference would be one more edge of the dependency cycle.
const DesktopHandsHooks = {}; // 3.4: 13by (the stop key of the desktop component) ← 04k each call, 10 each event, 12 keyboard_send_keys, 13 status and route
const DEFAULT_PORT = 8765;
const MAX_BODY_BYTES = 128 * 1024 * 1024;
// 127-114b(26 号文 §3/45 号文 §2 ②): ASR 转写入站专用上限 25 MB —— 早于上面的 128 MB 总闸判定
// (同一请求流里先撞哪条闸,决定 26 MB 夹具拿到的是 413 还是放行;反向:把本常量换成 MAX_BODY_BYTES
// 或把判定挪到 readBody 之后,asr-transcribe.e2e.js 的 24.9/26 MB 返回码对照当场红)。
const ASR_MAX_BODY_BYTES = 25 * 1024 * 1024;
// 14(2026-10):出厂权限档翻成「智能自动」。<14 的存量文件里没存过档的,迁移钉回当年的默认 'default'
// (01-config CONFIG_MIGRATIONS to:14)—— 新默认只给全新安装,不悄悄放开老用户。
// 13(128a,48 号文 §2):配置只落「改过的键」——显式键集合 configExplicitKeysV1 ＋ 稀疏落盘,没碰过的设置跟随
// 产品当前默认;迁移按显式键判。本号本身不挂迁移(推断每次读都跑),只标记「这份文件是稀疏格式写的」。
// 12(v2.8 / 107-T1): 126-111b/111d/111e 三个压缩开关翻成默认开,并对 schema<12 的存量配置做一次性
// 迁移(盘上显式写着的 false → true)。11 = v2.8 selectable Agent CLI driver (Claude Code / Kimi Code)。
const CONFIG_SCHEMA = 15;
// v0.8-S0: session file schema. Bumped independently of CONFIG_SCHEMA; normalizeSession backfills.
const SESSION_SCHEMA = 1;

function isPkg() {
  return typeof process.pkg !== 'undefined';
}

function exePath() {
  return isPkg() ? process.execPath : process.argv[1];
}

function appRoot() {
  return path.resolve(__dirname, '..');
}

// 3.0 收口(原 v1.0-S9「建议 v2.0 收口」):数据目录缺省名改为 .ruyi-workbench。解析顺序:
//   RUYI_HOME → WIN_CLAUDE_WORKBENCH_HOME(旧变量名,只读兼容,不再往子进程里写)→ ~/.ruyi-workbench;
//   新目录还不存在、旧目录 ~/.win-claude-workbench 是真目录(迁移没成或还没轮到)时继续用旧目录 —— 数据不会因为改名「消失」。
// 迁移(把旧目录搬成新名、原处留一个指回来的目录联接)只在直接运行 serve 时做一次,见 migrateLegacyDataRoot。
const RUYI_DATA_DIR_NAME = '.ruyi-workbench';
const LEGACY_DATA_DIR_NAME = '.win-claude-workbench';
function defaultDataRoots() {
  const home = os.homedir();
  return { next: path.join(home, RUYI_DATA_DIR_NAME), legacy: path.join(home, LEGACY_DATA_DIR_NAME) };
}
function lstatOrNull(p) {
  try { return fs.lstatSync(p); } catch { return null; }
}
// ── 3.0 收口(B3):base 之外的长期启动根偏好 ──────────────────────────────────────────────
// 一次恢复成功后,后继流程把「下次正常 serve 从哪个根启动」写进 <home>/.ruyi/boot-root-v1.json
// (13aw)。它是【偏好】而不是权威:正常 serve 在 RUYI_HOME / WIN_CLAUDE_WORKBENCH_HOME 都为空时
// 同步读一次;记录坏了、目标目录被替换(dev/ino 不符)或只是链接,就回退缺省根,绝不改写或删除它。
// 目标里的 active manifest、所有权和 keeper 仍由 01z 的 bind 逐项复核,任何一项不成立都 fail closed。
// TEMP 里的 activation-v1 收据只在当次交接有效,永远不是长期权威 —— 这里只认这个文件。
// 00-boot 必须保持零前向依赖:编解码/校验放在这里,13aw 复用;13aw 反过来绝不参与启动根解析。
const BOOT_ROOT_PREFERENCE_DIR = '.ruyi';
const BOOT_ROOT_PREFERENCE_NAME = 'boot-root-v1.json';
const BOOT_ROOT_PREFERENCE_LIMIT = 16 * 1024;
const BOOT_ROOT_PREFERENCE_KIND = 'restored-boot-root';
const BOOT_ROOT_PREFERENCE_ID = /^[a-f0-9]{48}$/;
const BOOT_ROOT_PREFERENCE_SHA = /^[a-f0-9]{64}$/;
const BOOT_ROOT_PREFERENCE_KEYS = 'authority,base,baseIdentity,createdAt,kind,resultId,resultSha256,schema';
function bootRootPreferenceFold(value) { return process.platform === 'win32' ? String(value).toLowerCase() : String(value); }
function bootRootPreferenceAbsolute(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096
    && !/[\0\r\n]/.test(value) && Buffer.from(value, 'utf8').toString('utf8') === value
    && path.isAbsolute(value) && path.resolve(value) === value && path.parse(value).root !== value;
}
function bootRootPreferenceShape(value, expected) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === expected;
}
const bootRootPreferenceStamp = value => typeof value === 'string' && new Date(value).toISOString() === value;
function bootRootPreferenceAuthority(value) {
  return bootRootPreferenceShape(value, 'generation,id,mode,sha256')
    && Number.isSafeInteger(value.generation) && value.generation >= 0
    && ['plain', 'encrypted'].includes(value.mode)
    && (value.generation === 0
      ? value.id === null && value.sha256 === null
      : BOOT_ROOT_PREFERENCE_ID.test(value.id || '') && BOOT_ROOT_PREFERENCE_SHA.test(value.sha256 || ''));
}
// 严格八键:多一个字段、少一个字段、类型不对都算坏记录(与 13aw 的写入口同一个判据)。
function validateBootRootPreference(value) {
  try {
    return bootRootPreferenceShape(value, BOOT_ROOT_PREFERENCE_KEYS)
      && value.schema === 1 && value.kind === BOOT_ROOT_PREFERENCE_KIND
      && bootRootPreferenceAbsolute(value.base)
      && bootRootPreferenceShape(value.baseIdentity, 'dev,ino')
      && [value.baseIdentity.dev, value.baseIdentity.ino].every(item => typeof item === 'string' && /^\d{1,40}$/.test(item))
      && bootRootPreferenceAuthority(value.authority)
      && BOOT_ROOT_PREFERENCE_ID.test(value.resultId || '')
      && BOOT_ROOT_PREFERENCE_SHA.test(value.resultSha256 || '')
      && bootRootPreferenceStamp(value.createdAt);
  } catch { return false; }
}
function bootRootPreferenceFreeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) bootRootPreferenceFreeze(item);
    Object.freeze(value);
  }
  return value;
}
// 严格 UTF-8(往返相等)、有界、JSON 对象、八键校验;任何一项不成立都返回 null —— 启动根解析只把它
// 当成「没有偏好」,不抛错、不覆盖、不删文件。
function decodeBootRootPreference(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > BOOT_ROOT_PREFERENCE_LIMIT) return null;
  try {
    const text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes)) return null;
    const value = JSON.parse(text);
    return validateBootRootPreference(value) ? value : null;
  } catch { return null; }
}
function bootRootPreferenceFile(home = os.homedir()) {
  return path.join(home, BOOT_ROOT_PREFERENCE_DIR, BOOT_ROOT_PREFERENCE_NAME);
}
function bootRootPreferenceAlias(stat) {
  return stat.isSymbolicLink() || stat.reparsePoint === true || (typeof stat.reparseTag === 'number' && stat.reparseTag !== 0);
}
// 记录目录本身不许是链接/联接:否则「把 <home>/.ruyi 指到别处」就能绕过 03 对该文件的家目录持久化地板。
// 目录不存在 = 没有偏好;目录存在但不是真实目录 = 记录无效(只回退,不动它)。
function bootRootPreferenceDirectoryOk(dir, home) {
  let stat;
  try { stat = fs.lstatSync(dir); }
  catch (error) { return Boolean(error && error.code === 'ENOENT'); }
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.reparsePoint === true
    || (typeof stat.reparseTag === 'number' && stat.reparseTag !== 0)) return false;
  try {
    // Compare against the home's real path so a legitimate aliased home still works,
    // while a junction at <home>/.ruyi (which would dodge the 03 write floor) does not.
    return bootRootPreferenceFold(fs.realpathSync(dir)) === bootRootPreferenceFold(path.join(fs.realpathSync(home), BOOT_ROOT_PREFERENCE_DIR));
  } catch { return false; }
}
const BootRootPreference = Object.freeze({
  DIR: BOOT_ROOT_PREFERENCE_DIR, NAME: BOOT_ROOT_PREFERENCE_NAME,
  LIMIT: BOOT_ROOT_PREFERENCE_LIMIT, KIND: BOOT_ROOT_PREFERENCE_KIND,
  path: bootRootPreferenceFile,
  validate: validateBootRootPreference,
  decode: bytes => bootRootPreferenceFreeze(decodeBootRootPreference(bytes)),
});
// 目标必须是一条真实目录链(逐段 non-alias + realpath 相等),最后一段的 dev/ino 与记录一致。
// 目标被替换/搬走/改成链接时这里失败,启动根回退缺省 —— 绝不把别的目录当成恢复目标。
function bootRootPreferenceTargetMatches(target, expected) {
  let last = null;
  try {
    const parsed = path.parse(target);
    let cursor = parsed.root;
    for (const part of ['', ...target.slice(cursor.length).split(path.sep).filter(Boolean)]) {
      if (part) cursor = path.join(cursor, part);
      const stat = fs.lstatSync(cursor, { bigint: true });
      if (!stat.isDirectory() || stat.isSymbolicLink() || stat.reparsePoint === true
        || (typeof stat.reparseTag === 'number' && stat.reparseTag !== 0)) return false;
      if (bootRootPreferenceFold(fs.realpathSync(cursor)) !== bootRootPreferenceFold(cursor)) return false;
      last = stat;
    }
  } catch { return false; }
  return Boolean(last) && String(last.dev) === expected.dev && String(last.ino) === expected.ino;
}
// 受管代(genN)还要求目标里有一个普通的单链接 active-v1.json;它不在或不是普通文件就当作偏好无效。
// 记录里的 authority 只作诊断,不与当前 manifest 硬等值 —— 之后 enable/disable 改变 authority 不应让
// 启动根失效;真正的 manifest/owner 校验在 bind 里 fail closed。
function bootRootPreferenceGenerationReady(value) {
  if (!(value.authority.generation > 0)) return true;
  try {
    const stat = fs.lstatSync(path.join(value.base, '.work-data', 'active-v1.json'));
    return stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1;
  } catch { return false; }
}
// 进程只读一次:即便第一次读失败也不再重读。一次性恢复若在本进程里写偏好,下一次启动才生效。
let _bootRootPreferenceRead = false, _bootRootPreferenceValue = null, _bootRootPreferenceReason = 'unread';
function readBootRootPreferenceOnce() {
  if (_bootRootPreferenceRead) return _bootRootPreferenceValue;
  _bootRootPreferenceRead = true;
  let fd = null;
  try {
    const file = bootRootPreferenceFile();
    if (!bootRootPreferenceDirectoryOk(path.dirname(file), os.homedir())) { _bootRootPreferenceReason = 'invalid'; return null; }
    let before;
    try { before = fs.lstatSync(file, { bigint: true }); }
    catch (error) { _bootRootPreferenceReason = error && error.code === 'ENOENT' ? 'absent' : 'unreadable'; return null; }
    if (!before.isFile() || bootRootPreferenceAlias(before) || before.nlink !== 1n
      || before.size < 1n || before.size > BigInt(BOOT_ROOT_PREFERENCE_LIMIT)) { _bootRootPreferenceReason = 'invalid'; return null; }
    const identical = (left, right) => left.dev === right.dev && left.ino === right.ino && left.size === right.size
      && left.nlink === right.nlink && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
    // Bounded fd read with before/after identity+timestamp checks: a same-account
    // process replacing the record between lstat/open/read cannot be accepted.
    fd = fs.openSync(file, 'r');
    const opened = fs.fstatSync(fd, { bigint: true });
    if (!opened.isFile() || bootRootPreferenceAlias(opened) || opened.nlink !== 1n || !identical(opened, before)) { _bootRootPreferenceReason = 'invalid'; return null; }
    const buffer = Buffer.alloc(Number(before.size) + 1);
    let used = 0;
    while (used < buffer.length) {
      const read = fs.readSync(fd, buffer, used, buffer.length - used, null);
      if (read <= 0) break;
      used += read;
    }
    const after = fs.fstatSync(fd, { bigint: true });
    const visible = fs.lstatSync(file, { bigint: true });
    if (used !== Number(before.size) || !after.isFile() || bootRootPreferenceAlias(after) || after.nlink !== 1n || !identical(after, before)
      || !visible.isFile() || bootRootPreferenceAlias(visible) || visible.nlink !== 1n || !identical(visible, before)) {
      _bootRootPreferenceReason = 'invalid';
      return null;
    }
    const value = BootRootPreference.decode(buffer.subarray(0, used));
    if (!value) { _bootRootPreferenceReason = 'invalid'; return null; }
    if (!bootRootPreferenceTargetMatches(value.base, value.baseIdentity)) { _bootRootPreferenceReason = 'target-changed'; return null; }
    if (!bootRootPreferenceGenerationReady(value)) { _bootRootPreferenceReason = 'generation-unready'; return null; }
    _bootRootPreferenceValue = value;
    _bootRootPreferenceReason = 'active';
    return value;
  } catch { _bootRootPreferenceReason = 'invalid'; return null; }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* best effort */ } } }
}
// dataRoot() / dataRootAliases() 在文件遍历的热路径上逐项被调(03 isSensitiveDataPath);每次都 lstat 两个目录在大树上是秒级开销。
// 结果按「两个环境变量 + 家目录」记住:进程内能改变答案的只有这三样(迁移发生在启动时,迁移后清一次缓存)。
let _dataRootMemo = null;
// 01z fills these only for a validated active manifest. Legacy root strings remain unchanged.
let _workDataStableBase = null, _workDataStableAliases = null;
const WorkDataRootHooks = {};
function dataRootMemoKey() {
  return [process.env.RUYI_HOME || '', process.env.WIN_CLAUDE_WORKBENCH_HOME || '', os.homedir()].join('\0');
}
// 内部来源标记(env / preference / default / legacy):只给迁移闸与单测用,不进任何公开载荷。
let _dataRootSource = '';
function resolveDataRootUncached() {
  // 显式根环境变量永远优先;只有两个都为空时才看长期偏好。
  const explicit = process.env.RUYI_HOME || process.env.WIN_CLAUDE_WORKBENCH_HOME;
  if (explicit) {
    _dataRootSource = 'env';
    // Legacy CLI profiles may be relative to the launch directory. Keep absolute
    // roots and ambiguous Windows drive-relative paths under the existing checks.
    return path.isAbsolute(explicit) || (process.platform === 'win32' && /^[a-z]:/i.test(explicit))
      ? explicit : path.resolve(explicit);
  }
  const preference = readBootRootPreferenceOnce();
  if (preference) { _dataRootSource = 'preference'; return preference.base; }
  const { next, legacy } = defaultDataRoots();
  if (lstatOrNull(next)) { _dataRootSource = 'default'; return next; }
  const old = lstatOrNull(legacy);
  if (old && old.isDirectory() && !old.isSymbolicLink()) { _dataRootSource = 'legacy'; return legacy; }
  // 旧位置是用户自己建的链接 / 联接(数据挪去了别的盘)、新目录还没有:照旧用它。修前这里会落到一个空的新目录,
  // 配置、会话、密钥看起来全没了。迁移不搬链接(见 migrateLegacyDataRoot)。
  if (old && old.isSymbolicLink()) { try { if (fs.statSync(legacy).isDirectory()) { _dataRootSource = 'legacy'; return legacy; } } catch { /* 断链:当它不存在 */ } }
  _dataRootSource = 'default';
  return next;
}
function dataRoot() {
  if (_workDataStableBase !== null) return _workDataStableBase;
  const key = dataRootMemoKey();
  if (_dataRootMemo && _dataRootMemo.key === key && _dataRootMemo.root) return _dataRootMemo.root;
  const root = resolveDataRootUncached();
  _dataRootMemo = { key, root, aliases: null };
  return root;
}
// 3.2 搬家(13bo)用:数据文件夹换了位置之后,根、别名、偏好与 paths 必须一起换 —— 只改 paths 的话,runtime.json、
// 组件作品、给子进程的 RUYI_HOME 仍会落到旧位置。只在「还没有任何读写」的启动最前面,或「已经停收新活、之后只等重启」时调用。
function adoptDataRoot(root) {
  const from = paths.data;
  for (const name of Object.keys(paths)) paths[name] = path.join(root, path.relative(from, paths[name]));
  _bootRootPreferenceRead = true; _bootRootPreferenceValue = null; _bootRootPreferenceReason = 'moved';
  _dataRootMemo = { key: dataRootMemoKey(), root, aliases: null }; _dataRootSource = process.env.RUYI_HOME || process.env.WIN_CLAUDE_WORKBENCH_HOME ? 'env' : 'default';
  if (_workDataStableBase !== null) { _workDataStableBase = root; _workDataStableAliases = Object.freeze([]); }
}
// 记录里登记了别的数据位置、这次却没用上(文件夹不见了、被换掉了)时,给出原因与那个位置,供启动提示说清楚。
function missedDataRoot() {
  if (dataRootSource() === 'env' || ['active', 'absent', 'moved', 'unread'].includes(_bootRootPreferenceReason)) return null;
  let base = ''; try { base = decodeBootRootPreference(fs.readFileSync(bootRootPreferenceFile()))?.base || ''; } catch { /* 记录读不出:只报原因 */ }
  return { reason: _bootRootPreferenceReason, path: base };
}
// 迁移闸与单测读的来源:先确保解析过(模块加载时 paths 已经解析过,这里只是兜底)。
function dataRootSource() {
  dataRoot();
  return _dataRootSource;
}
// 数据根的别名:指向同一个目录的其它写法 —— 迁移后旧位置上留的目录联接,或者新位置是指向旧目录的链接。敏感子树判定
// (03 isSensitiveDataPath 与文件遍历的跳过)是按词法前缀比的,只认数据根本身的话,经别名的写法就能读到 config.json /
// runtime.json(token)/ 会话。**与环境变量无关**:Claude / Kimi 的 MCP 子进程总带 RUYI_HOME,修前在那里一律返回空,
// 旧路径上的联接就成了绕过口。判据是 realpath 相等(Windows 上不分大小写),数据根还不存在时不缓存、下次再算。
function dataRootAliases() {
  if (_workDataStableAliases !== null) return _workDataStableAliases;
  const root = dataRoot();
  if (_dataRootMemo && _dataRootMemo.root === root && Array.isArray(_dataRootMemo.aliases)) return _dataRootMemo.aliases;
  const norm = p => (process.platform === 'win32' ? String(p).toLowerCase() : String(p));
  let rootReal = '';
  try { rootReal = norm(fs.realpathSync(root)); } catch { return []; }
  const { next, legacy } = defaultDataRoots();
  const out = [];
  for (const candidate of [legacy, next]) {
    if (norm(path.resolve(candidate)) === norm(path.resolve(root))) continue;
    try { if (norm(fs.realpathSync(candidate)) === rootReal) out.push(candidate); } catch { /* 不存在 */ }
  }
  if (_dataRootMemo && _dataRootMemo.root === root) _dataRootMemo.aliases = out;
  return out;
}
function pidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || n === process.pid) return false;
  try { process.kill(n, 0); return true; } catch (e) { return Boolean(e && e.code === 'EPERM'); }
}
// 一次性迁移:~/.win-claude-workbench → ~/.ruyi-workbench,原处留目录联接(Windows 普通用户就能建;其它平台是目录符号链接)
// 指回新目录 —— 用户全局 Claude 配置里登记的 MCP 路径、计划任务、快捷方式里写死的旧路径照样能用。
// 只在:直接运行、缺省命令 serve、没有任何数据根环境变量、新目录不存在、旧目录是真目录、旧目录里没有别的活实例
// (runtime.json 的 pid 还活着就不动)时做。搬不动(被占用、跨卷、权限)就原样继续用旧目录,下次启动再试。
function migrateLegacyDataRoot() {
  if (process.env.RUYI_HOME || process.env.WIN_CLAUDE_WORKBENCH_HOME) return { moved: false, reason: 'env' };
  // 长期偏好已经生效时,缺省根不是本次启动的地方;把旧目录搬成 ~/.ruyi-workbench 会造出一个这次没用的新根。
  if (dataRootSource() === 'preference') return { moved: false, reason: 'boot-root-preference' };
  const { next, legacy } = defaultDataRoots();
  if (lstatOrNull(next)) return { moved: false, reason: 'next-exists' };
  const old = lstatOrNull(legacy);
  if (old && old.isSymbolicLink()) return { moved: false, reason: 'legacy-is-link' }; // 用户自己建的链接:不搬,dataRoot() 照旧用它
  if (!old || !old.isDirectory()) return { moved: false, reason: 'no-legacy' };
  try {
    const rt = JSON.parse(fs.readFileSync(path.join(legacy, 'runtime.json'), 'utf8'));
    if (rt && pidAlive(rt.pid)) return { moved: false, reason: 'legacy-in-use', pid: rt.pid };
  } catch { /* 没有 runtime.json 或读不了:没有活实例的证据,照常迁移 */ }
  try { fs.renameSync(legacy, next); } catch (e) { return { moved: false, reason: 'rename-failed', error: String(e && e.code || e) }; }
  _dataRootMemo = null; // 数据根从旧目录换成了新目录
  let junction = true;
  try { fs.symlinkSync(next, legacy, 'junction'); } catch { junction = false; }
  return { moved: true, from: legacy, to: next, junction };
}
// 缺省命令就是 serve(`Ruyi.exe`、`server.js`、`server.js serve --port N`、`server.js --port N`);mcp / install / doctor /
// mcp-config 这些子命令不迁移(MCP 子进程本来就由父进程经 RUYI_HOME 指到数据根)。
function isDirectServeInvocation() {
  if (require.main !== module) return false;
  return !process.argv.slice(2).some(a => ['mcp', 'install', 'doctor', 'mcp-config'].includes(String(a)));
}
// Migration writes are deferred until startServer owns both source and destination.
let DATA_ROOT_MIGRATION = null;


function externalRoot() {
  return isPkg() ? path.dirname(process.execPath) : appRoot();
}

// True only in a checkout of the source, where the repository around ruyi-workbench/ belongs to the program. An unpacked release ends at its
// own folder. The script that builds the packages is in every checkout and in no package. runtime/node/node.exe is not the sign, because
// RuyiDesktop.exe also starts a release without that file, with the Node on PATH.
function isSourceCheckout() {
  return !isPkg() && fs.existsSync(path.join(appRoot(), 'tools', 'package-offline.ps1'));
}

// A Full offline release ships one verified CPython beside ACC. ACC already starts that interpreter
// by absolute path, but ordinary task commands (`python ...`) inherit the server PATH. Without this
// bridge a clean intranet machine either reports Python missing or falls through to an unrelated
// system Python that cannot import openpyxl/winsdk. Expose the bundled interpreter process-wide so
// native provider tools, Claude CLI children, PowerShell tasks, and direct Ruyi.exe launches agree.
function exposeBundledPythonRuntime() {
  if (process.platform !== 'win32') return '';
  const pythonDir = path.join(externalRoot(), 'mcp', 'ai-computer-control', 'python_embed');
  const pythonExe = path.join(pythonDir, 'python.exe');
  try { if (!fs.existsSync(pythonExe)) return ''; } catch { return ''; }
  const currentPath = String(process.env.PATH || process.env.Path || '');
  const pathDirs = currentPath.split(path.delimiter).filter(Boolean);
  if (!pathDirs.some(dir => path.resolve(dir).toLowerCase() === path.resolve(pythonDir).toLowerCase())) {
    process.env.PATH = [pythonDir, ...pathDirs].join(path.delimiter);
  }
  process.env.PYTHON = pythonExe;
  process.env.PYTHONUTF8 = '1';
  // Keep the signed release runtime immutable when user scripts import source-only packages.
  process.env.PYTHONDONTWRITEBYTECODE = '1';
  process.env.RUYI_BUNDLED_PYTHON = pythonExe;
  return pythonExe;
}

const BUNDLED_PYTHON_RUNTIME = exposeBundledPythonRuntime();

// 随包 ripgrep(app/vendor-bin/rg.exe)对模型开的每一个子进程都可见 —— 与上面随包 Python 同一个模具:
// 进程级 PATH 前置一次,Claude Code、原生 shell_start/powershell_run/script_run、
// 子代理与 MCP stdio 子进程全部继承,不必在十几个 spawn 点各拼一遍 env。修前只有 file_search 快路径
// 认得它,模型在终端里敲 rg 是 command not found。
// 更糟的是修前 probeRg 找的是 appRoot()/vendor-bin —— appRoot() 是 server.js 的【上一级】(产品根),
// 而 rg.exe 随仓/随包/随 overlay 都在 app/vendor-bin(与 staticBase() 的 app/public 同一个 app 目录),
// 于是随包那份从来没被认出来过,体检上的「有 ripgrep」全靠用户自己 PATH 上碰巧有的 rg。
// 只认这一个锚定目录 <外部根>/app/vendor-bin(源码运行时外部根就是 appRoot());它必须是真目录、
// 不是符号链接/目录联接—— 工作区可控的路径绝不进 PATH。
// 不碰 USE_BUILTIN_RIPGREP:Claude Code 默认用它自带的 rg,这里只是让 Bash 里的裸 rg 找得到。
// RUYI_PATH_BEFORE_VENDOR 留住前置之前的 PATH,probeRg 靠它区分「系统装的 rg」与「随包的 rg」。
function ruyiVendorBinDir() {
  const dir = path.join(externalRoot(), 'app', 'vendor-bin');
  try {
    const st = fs.lstatSync(dir);
    return st.isDirectory() && !st.isSymbolicLink() ? dir : '';
  } catch { return ''; }
}
function samePathEntry(a, b) {
  const norm = p => { const r = path.resolve(String(p || '').trim().replace(/^"|"$/g, '')); return process.platform === 'win32' ? r.toLowerCase() : r; };
  try { return norm(a) === norm(b); } catch { return false; }
}
const RUYI_PATH_BEFORE_VENDOR = String(process.env.PATH || process.env.Path || '');
function exposeVendorBinOnPath() {
  const dir = ruyiVendorBinDir();
  if (!dir) return '';
  const rest = RUYI_PATH_BEFORE_VENDOR.split(path.delimiter).filter(entry => entry && !samePathEntry(entry, dir));
  process.env.PATH = [dir, ...rest].join(path.delimiter);
  return dir;
}
const RUYI_VENDOR_BIN_ON_PATH = exposeVendorBinOnPath();

const paths = {
  data: dataRoot(),
  config: path.join(dataRoot(), 'config.json'),
  sessions: path.join(dataRoot(), 'sessions'),
  uploads: path.join(dataRoot(), 'uploads'),
  logs: path.join(dataRoot(), 'logs'),
  generated: path.join(dataRoot(), 'generated'),
  checkpoints: path.join(dataRoot(), 'checkpoints'), // v0.8-S4a: file-checkpoint journal (per-session)
  playbooks: path.join(dataRoot(), 'playbooks'), // v0.9-S2: user-authored playbooks (built-ins ship in resources/)
  skills: path.join(dataRoot(), 'skills'), // v1 技能体系: 用户级技能 skills/<id>/SKILL.md(内置技能仍在 resources/,项目技能在 <cwd>/.ruyi/skills)
  webcache: path.join(dataRoot(), 'webcache'), // v0.9-S9: web_fetch main-text cache (<sha256(url)>.json), offline-reusable
  agentRuns: path.join(dataRoot(), 'agent-runs'), // persistent DAG workflow state, grouped by session
  agentWorkflows: path.join(dataRoot(), 'agent-workflows'), // personal reusable DAG templates
  agentWorktrees: path.join(dataRoot(), 'agent-worktrees'), // optional isolated write-agent worktrees (outside the repo)
  usage: path.join(dataRoot(), 'usage'),
  memory: path.join(dataRoot(), 'memory'), // v2 跨会话记忆(团队模式 v2 Phase3): global/ 与 project/<projectKey>/ // v1.4-OSS 用量看板: append-only monthly cost ledgers usage/YYYY-MM.jsonl
};

// v1 技能体系: 技能/目录名的安全字符集(供落盘 skills/<id>/、防路径穿越)。复用同 playbook id 的形状。
const SKILL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const LEGACY_API_ERROR_CODES = new Map([
  ['missing or invalid workbench token', 'auth.token_invalid'],
  ['bad token', 'auth.token_invalid'],
  ['invalid sessionId', 'session.id_invalid'],
  ['sessionId required', 'session.id_required'],
  ['session not found', 'session.not_found'],
  ['method not allowed', 'api.method_not_allowed'],
  ['host not allowed', 'api.host_rejected'],
  ['unknown action', 'request.action_unknown'],
  // 128b:撤回相关的三句裸串给稳定码(否则一律落成 api.request_failed,前端只能把原串 'rewind_superseded' 摆给用户看)。
  ['rewind_superseded', 'session.rewind_superseded'],
  ['session.rewound_during_write', 'session.rewound_during_write'],
  ['session.history_changed_during_compact', 'session.history_changed_during_compact'],
  // 只有英文的那些句子(线程的「压缩」「撤回」、班组的「暂停／继续」):同一个道理,中文页面上修前原样端出英文。
  ['no conversation history to compact', 'compact.nothing_yet'],
  ['no provider history to compact', 'compact.nothing_yet'],
  ['no user turns to summarize', 'compact.nothing_yet'],
  ['no external compaction model selected', 'compact.no_model'],
  ['configured compaction provider is unavailable', 'compact.no_model'],
  ['active engine is not an OpenAI-compatible provider', 'compact.service_gone'],
  ['target turn not found in this session', 'session.turn_gone'],
  ['agent run not found', 'agent_run.not_found'],
  ['工作流当前未运行', 'agent_run.not_running'],
  ['请先等待或停止当前运行', 'agent_run.still_running'],
  // 只有中文的那些句子:给稳定码,页面才能用自己的语言说(文案在 locales 的 error.code.*)。message 原样保留。
  // 登记的是界面上按得出来的;只有命令行、接口调用才碰得到的不收。带变量的句子在路由里直接用 apiFailure。
  ['回合进行中，请先停止或等待完成', 'thread.turn_running'],
  ['回合进行中,请先停止', 'thread.turn_running'],
  ['班组 Run 进行中,请先停止', 'agent_run.still_running'],
  ['请先等待当前运行结束', 'agent_run.still_running'],
  ['运行中的工作流不能删除', 'agent_run.delete_running'],
  ['运行已结束;可在新运行中执行该任务', 'agent_run.already_ended'],
  ['提案不存在', 'agent_run.proposal_gone'],
  ['运行已结束或提案已处理', 'agent_run.proposal_handled'],
  ['当前没有进行中的回合', 'steer.not_in_queue'],
  ['队列为空', 'steer.not_in_queue'],
  ['未找到该插话内容', 'steer.not_in_queue'],
  ['Claude 引擎的插话已即时注入,无法撤回', 'steer.cannot_take_back'],
  ['cwd 不在允许的工作区内', 'workspace.not_allowed'],
  ['文件不存在', 'file.missing'],
  ['当前文件不存在', 'file.missing'],
  ['文件已删除，请使用 Diff 查看删除前内容', 'editor.file_deleted'],
  ['不是支持的代码/文本文件', 'editor.not_text'],
  ['该路径属于应用内部数据(配置/会话/记忆等),已禁止预览', 'file.internal_data'],
  ['无法打开资源管理器(系统未提供 PowerShell/Explorer)', 'file.explorer_failed'],
  ['无法确定此链接所属的工作目录', 'file.link_folder_unknown'],
  ['请提供文件夹的绝对路径', 'mcp.folder_invalid'],
  ['该文件夹缺少有效的 ruyi-mcp.json 清单', 'mcp.manifest_missing'],
  ['清单无效:至少需要 id 与 command 两个字段', 'mcp.manifest_invalid'],
  ['toolbox- 开头的 id 留给扩展组件，请在清单里换一个 id', 'mcp.id_reserved'],
  ['外部 MCP 数量已达上限(最多 10 个),请先移除一个再导入', 'mcp.too_many'],
  ['没有可导入的条目', 'mcp.nothing_to_import'],
  ['请提供 overlay zip 包的绝对路径', 'overlay.zip_invalid'],
  ['zip 包不存在或不是 .zip 文件', 'overlay.zip_invalid'],
  ['解压后未找到 overlay 包(缺 payload/update-manifest.json)', 'overlay.not_a_package'],
  ['PS1 调用失败', 'overlay.tool_failed'],
  ['无效工作流：需要唯一 id 和标题；节点 id 不重复、任务非空，依赖只能指向其它已有节点', 'agent_workflow.invalid'],
  ['无效的 playbook(缺 id/title/promptTemplate)', 'playbook.incomplete'],
  ['Claude 默认压缩请使用原生 /compact；或先选择通用压缩模型', 'claude.compact_native'],
]);

// Keep the legacy message as an optional diagnostic while ensuring every HTTP error has a stable,
// language-neutral machine code. Individual routes can still use apiFailure() for a richer code/params.
function normalizeApiErrorPayload(data) {
  if (!data || data.ok !== false || typeof data.error !== 'string') return data;
  const message = data.error;
  const { error, ...rest } = data;
  return {
    ...rest,
    error: {
      code: LEGACY_API_ERROR_CODES.get(message) || 'api.request_failed',
      params: {},
      message,
    },
  };
}

function json(data, status = 200, headers = {}) {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    body: JSON.stringify(normalizeApiErrorPayload(data)),   // no indentation: a long thread is a third smaller, and nobody reads these bytes by eye
  };
}

// P2 API error contract. Error codes and params are stable/localization-friendly; message remains a
// diagnostic fallback for older callers while the front end migrates away from sentence matching.
function apiFailure(code, params = {}, message = '', status = 400) {
  return json({
    ok: false,
    error: {
      code: String(code || 'api.unknown'),
      params: params && typeof params === 'object' && !Array.isArray(params) ? params : {},
      ...(message ? { message: String(message) } : {}),
    },
  }, status);
}

// 架构还债批 1 #7:按 sessionId 操作的路由最常见的两句失败。修前 40 余处各自手写裸串
// json({ ok:false, error:'invalid sessionId' }, 400) / 'session not found' 404,靠上面那张遗留映射表
// 兜底翻成稳定码 —— 拼错一个字就悄悄落成 api.request_failed。出参与遗留写法逐字节相同(code/params/message 同序)。
function apiSessionIdInvalid() { return apiFailure('session.id_invalid', {}, 'invalid sessionId', 400); }
function apiSessionNotFound() { return apiFailure('session.not_found', {}, 'session not found', 404); }

function text(data, status = 200, headers = {}) {
  return {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...headers },
    body: data,
  };
}

// 按 key 串行的写链(架构还债批 1 #3):同一个 key 上的 work 一个接一个跑,前一个失败不挡后一个;
// 链尾结算后(成功或失败)若仍是自己就从 map 里摘掉,不留长寿条目。返回的就是这一次 work 的 promise ——
// 调用方要结果就 await 它,要吞错就自己 catch(helper 只保证链本身不产生未处理的拒绝)。
// 修前 02 / 08 里七处各自手写同一段 previous.catch().then(work) → set → 自清;需要额外收尾动作的
// (appendIntervention 的推送与压缩计数、saveSession 的在飞快照)仍然手写,不走这里。
function runKeyedChain(chains, key, work) {
  const previous = chains.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  chains.set(key, current);
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.track) WorkDataMaintenanceHooks.track(current, key);
  current.then(() => {}, () => {}).then(() => { if (chains.get(key) === current) chains.delete(key); });
  return current;
}

// Silence is counted in the time that this program was awake. While the computer sleeps nobody can be heard: a turn that is looked at again after the
// night was not silent for eight hours. A tick that comes much too late shows that everything stood still, and when.
const AwakeTime = (() => {
  const gaps = [];
  let last = Date.now(), ticker = null;
  function look() {
    const now = Date.now();
    while (gaps.length && gaps.at(-1).to > now) gaps.pop();
    if (now - last > 20000) { gaps.push({ from: last, to: now }); if (gaps.length > 200) gaps.shift(); }
    return last = now;
  }
  // Loading this program starts no timer: the server does when it starts, or the first question. What was before the first tick is not known and is no sleep.
  function watch() { if (ticker) return; last = Date.now(); ticker = setInterval(look, 5000); ticker?.unref?.(); }
  // Milliseconds since `at`, without the sleep in between.
  const since = at => {
    watch(); const now = look(); return Math.max(0, now - at) - gaps.reduce((sum, gap) => sum + Math.max(0, gap.to - Math.max(at, gap.from)), 0);
  };
  return Object.freeze({ since, watch });
})();

// 路径段解码:decodeURIComponent 遇到坏的百分号编码(如 `%zz`)会抛 URIError,落到顶层就是 500 + http_unhandled。
// 路由拿到 null 按「这个 id 不存在/不合法」回 4xx(先例:/api/missions/:id/interventions/:iv/decision)。
function safeDecodeURIComponent(segment) {
  try { return decodeURIComponent(String(segment == null ? '' : segment)); } catch { return null; }
}

// 开头的 UTF-8 BOM(U+FEFF)先剥掉再解析:Windows 记事本/PowerShell 5.1 另存的 JSON 常带 BOM,JSON.parse 对它抛 SyntaxError,
// 修前 config.json、各类用户手改的清单被当成「损坏」(config 还会因此回滚到 .prev 覆盖用户的编辑)。只处理字符串入参。
function safeJsonParse(raw, fallback = null) {
  try {
    return JSON.parse((typeof raw === 'string' && raw.charCodeAt(0) === 0xFEFF) ? raw.slice(1) : raw);
  } catch {
    return fallback;
  }
}

// 117q-B1(30 号文 §4.1):子进程 stdout 的 NDJSON 逐行喂入器。为什么必须走 StringDecoder ——
// chunk 边界不保证落在字符边界上,而 CJK 是 3 字节:对每个 chunk 单独 toString('utf8') 会把
// 被切开的汉字静默变成 U+FFFD,后续续接字节也解码成垃圾。这是一个以中文为主的产品的主干道。
// flush() 负责子进程关闭后把 decoder 里的残字与最后那半行交出去(三者协议都是「一行一个 JSON」)。
// ── 控制台输出:PowerShell 源头编码 + Node 侧按行解码(PowerShell / cmd / 原生命令)────────────────────────
// 两层,各管一头:
// ① 源头(PS_UTF8_OUTPUT_PREAMBLE,04 withQuietProgress 与 11 shellStart 的脚本头加上):powershell.exe 把输出按【控制台代码页】编码。
//    非中文代码页的机器(en-US:OEM 437 / ANSI 1252)上中文在源头就被写成 `?`(0x3f)—— Write-Output '中文'、Get-ChildItem -Name
//    列中文文件名、cmd /c dir 全是 `????`,信息已经丢了,Node 侧无从还原。2026-10 在 en-US 机器上实测:windowsHide 起的子进程
//    有自己的隐藏控制台,脚本头设 [Console]::OutputEncoding 有效(中文输出 / 文件名 / cmd /c dir / Write-Host / stderr 全对)。
//    旧注释说这类 PS 方案「在无窗口 spawn 下会静默失效」,在这台机器上不成立。必须用 UTF8Encoding($false)(无 BOM):
//    [Text.Encoding]::UTF8 带 BOM,会污染首行;脚本里 `chcp 65001` 实测无效。设置失败(try/catch 吞掉)
//    就退回修前行为,由下面 ② 兜底。`$OutputEncoding` 同步是管道往原生命令喂字符串时用的编码(5.1 默认 ASCII,中文也会变 `?`)。
// ② Node 侧兜底:中文 Windows 上设置失败、个别原生命令自己写 GBK(不看控制台代码页)、git/node/python(UTF-8 模式)
//    写 UTF-8 —— 同一份输出里两种编码混着来很常见。
//    【按行】判定 —— 合法 UTF-8 就按 UTF-8,否则按 GB18030(GBK 的超集)。按行而不是整段:修前整段只要有一处不是
//    合法 UTF-8 就整段按 GBK 解,混排输出里的 UTF-8 部分反被解坏。换行符 0x0A 在两种编码里都不会出现在多字节字符中间,
//    所以按它切是安全的。纯 ASCII 行两种解法结果一样。源头设成 UTF-8 后输出被 UTF-8 优先分支正确接住。
//
// 共享控制台的副作用(2026-10 实测结论):[Console]::OutputEncoding 的 setter 最终是 SetConsoleOutputCP,理论上改的是
// 【当前控制台】的代码页。但本进程起 PowerShell 一律是 windowsHide + 管道 stdio(libuv 此时加 CREATE_NO_WINDOW),子进程拿到的是
// 【自己新建的隐藏控制台】,不与本进程共享。探针(node 挂真控制台,先 chcp 850 做哨兵):生产形态的子进程初始代码页是 437
// (自己的控制台)、设完 65001,node 所在控制台仍是 850;对照组(stdin 继承 → 子进程共享 node 的控制台,初始看到 850)设 65001 后,
// PS 进程退出时 node 的控制台也被还原回 850(Windows PowerShell 5.1 / .NET 在退出时还原代码页)。所以两种形态都碰不到
// 启动本进程的那个终端:RuyiDesktop.exe(CreateNoWindow + 重定向)、Start-Workbench.cmd(Start-Process -WindowStyle Hidden)、
// 直接 `node server.js serve`(可见控制台,是 node 自己的,子进程不共享)。即便将来有路径让它漏出去,Node 写 TTY 走
// WriteConsoleW(UTF-16)不受代码页影响,后续子进程输出 UTF-8 也被 ② 正确解码,风险仅限于终端里别的程序的显示编码。
const PS_UTF8_OUTPUT_PREAMBLE = 'try{[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)}catch{};$OutputEncoding=[Console]::OutputEncoding;';
let _consoleGbDecoder = null;
const _consoleUtf8Strict = new TextDecoder('utf-8', { fatal: true });
function decodeConsoleSegment(buf) {
  if (!buf || !buf.length) return '';
  try { return _consoleUtf8Strict.decode(buf); } catch { /* 不是合法 UTF-8 */ }
  try {
    if (!_consoleGbDecoder) { try { _consoleGbDecoder = new TextDecoder('gb18030'); } catch { _consoleGbDecoder = new TextDecoder('gbk'); } }
    return _consoleGbDecoder.decode(buf);
  } catch { return Buffer.from(buf).toString('utf8'); } // 这个 node 没带 GBK 的 ICU:退回 UTF-8(至少不崩)
}
function decodeConsoleText(buf) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
  let out = '', start = 0;
  for (let i = data.indexOf(0x0a); i >= 0; i = data.indexOf(0x0a, start)) {
    out += decodeConsoleSegment(data.subarray(start, i + 1));
    start = i + 1;
  }
  return out + decodeConsoleSegment(data.subarray(start));
}
// 流式版本:整行才解码;没有换行的尾巴先攒着(多字节字符可能被 chunk 切开),由调用方在空闲时 flush()
// (交互式 shell 的提示符、「是否继续? [Y/N]」这类不带换行的输出)或在进程结束时 end()。
// 尾巴上一个没写完的多字节字符有多少字节(0 = 尾巴完整):UTF-8 看最后一个起始字节还差几个续字节;
// 否则按 GBK 看结尾连续高位字节的个数是否为奇数(双字节字符只到了前一半)。空闲 flush 时把它留到下一次。
function consoleIncompleteTail(buf) {
  const n = buf.length;
  for (let back = 1; back <= Math.min(3, n); back++) {
    const b = buf[n - back];
    if (b >= 0x80 && b < 0xc0) continue;            // UTF-8 续字节,继续往前找起始字节
    if (b >= 0xc0) {
      const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2;
      if (back < need) { try { _consoleUtf8Strict.decode(buf.subarray(0, n - back)); return back; } catch { /* 前面也不是 UTF-8:按 GBK 看 */ } }
    }
    break;
  }
  let high = 0;
  while (high < n && buf[n - 1 - high] >= 0x80) high += 1;
  return high % 2 === 1 ? 1 : 0;
}
function createConsoleLineDecoder() {
  let pending = Buffer.alloc(0);
  const take = () => { const rest = pending; pending = Buffer.alloc(0); return decodeConsoleText(rest); };
  return {
    write(chunk) {
      const data = pending.length ? Buffer.concat([pending, chunk]) : Buffer.from(chunk);
      const cut = data.lastIndexOf(0x0a);
      if (cut < 0) { pending = data; return pending.length > 256 * 1024 ? take() : ''; }
      pending = data.subarray(cut + 1);
      return decodeConsoleText(data.subarray(0, cut + 1));
    },
    // 空闲时吐出不带换行的尾巴(提示符之类),但没写完的那个字符留着 —— 写方可能正停在两个字节之间。
    flush() {
      const keep = consoleIncompleteTail(pending);
      if (!keep) return take();
      const head = pending.subarray(0, pending.length - keep);
      pending = pending.subarray(pending.length - keep);
      return decodeConsoleText(head);
    },
    end: take,
    get pendingBytes() { return pending.length; },
  };
}

// 走查 W1·F4:【文本文件】字节 → 文本(附件 textPreview、/api/file/preview 用)。修前一律按 UTF-8 解:GBK 的 .txt/.csv(中文 Windows
// 上最常见的「另存为」结果)、带 BOM 的 UTF-16LE(PowerShell Out-File 的默认输出)满屏 U+FFFD,而且附件预览还会原样进
// 喂给模型的 <attached_files>。判据与 11b FileTextIo.sniffEncoding / decodeBuffer(…, 'auto') 同口径:BOM(UTF-8 / UTF-16LE / UTF-16BE)优先 →
// 严格 UTF-8 → 严格 GB18030 → 都不是就宽松 UTF-8(坏字节显示 U+FFFD)。UTF-8 BOM 留在文本里(同修前与 file_read),UTF-16 的 BOM 剥掉。
// 本函数住在 00-boot 而不直接用 FileTextIo:11b 是工具层,03/04(基础层)引用它会新增一条反向层级的依赖边(module-dependency-graph
// 静态锁拒绝);改判据要两边同改,unit/text-file-decode.test.js 在一张字节样本网格上逐格比对两者的输出。
// complete=false:buf 只是文件的前缀(被截断在 N 字节处),尾部切在多字节字符中间不算非法、也不留半个字符的 U+FFFD;
// 修前截断预览是 toString('utf8'),切开的尾字符会多一个 U+FFFD。
function decodeTextFileBytes(buf, complete = true) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
  const stream = complete === false;
  const td = (label, fatal) => new TextDecoder(label, { fatal, ignoreBOM: true });
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return td('utf-8', false).decode(b, { stream });
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return td('utf-16le', false).decode(b.subarray(2), { stream });
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return td('utf-16be', false).decode(b.subarray(2), { stream });
  try { return td('utf-8', true).decode(b, { stream }); } catch { /* 不是合法 UTF-8 */ }
  try { return td('gb18030', true).decode(b, { stream }); } catch { /* 也不是 GBK,或这个 Node 没带 GB18030 的 ICU */ }
  return td('utf-8', false).decode(b, { stream });
}

function createNdjsonLineFeeder(onLine) {
  const decoder = new StringDecoder('utf8');
  let remainder = '';
  return {
    push(chunk) {
      // hunt2-engines#4:只在【新到的这段】里找换行。修前每块都把整段残行拼上再 split 一遍 —— 一条 20MB 的单行
      // (大 tool_result / base64 图片)按 64KB 分块喂进来是 O(n²),实测 8 秒、50MB 近一分钟阻塞事件循环。
      // 新段里没有换行就只追加(V8 字符串拼接是摊还 O(1)),有换行时整段 split 一次,残行随即清空 —— 整体线性。
      const text = decoder.write(chunk);
      if (!text) return;
      if (text.indexOf('\n') < 0) { remainder += text; return; }
      const lines = (remainder + text).split(/\r?\n/);
      remainder = lines.pop() || '';
      for (const line of lines) onLine(line);
    },
    flush() {
      remainder += decoder.end();
      if (remainder.trim()) onLine(remainder);
      remainder = '';
    },
  };
}

// hunt2-engines#17:CLI 子进程的诊断文本(stderr、stdout 里的非 JSON 行)原来无上限累积,回合结束整段落进会话文件 ——
// 一个刷屏的 CLI 能把一条会话撑到上百 MB,之后每次读写会话都要搬它。这里只留头尾各一半(默认共 64K 字符):
// 启动错误多在头部、致命错误多在尾部,中间用一行说明省略了多少。累加是摊还 O(1)(尾巴超过两倍半额才裁一次)。
const CLI_DIAGNOSTIC_TEXT_CAP = 64 * 1024;
function createCappedDiagnosticText(cap = CLI_DIAGNOSTIC_TEXT_CAP) {
  const half = Math.max(1, Math.floor(cap / 2));
  let head = '';
  let tail = '';
  let dropped = 0;
  return {
    append(text) {
      let rest = String(text || '');
      if (!rest) return;
      if (head.length < half) {
        const take = rest.slice(0, half - head.length);
        head += take;
        rest = rest.slice(take.length);
        if (!rest) return;
      }
      tail += rest;
      if (tail.length > half * 2) { dropped += tail.length - half; tail = tail.slice(-half); }
    },
    toString() {
      const omitted = dropped + Math.max(0, tail.length - half);
      return omitted ? `${head}\n…[已省略 ${omitted} 字符]…\n${tail.slice(-half)}` : head + tail;
    },
  };
}

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

// P2-8(30号文§3 总表 + §4「中和伪造围栏标签」判据): 防提示词注入的判据 —— 曾在 06d/06e/06/09 手写 6 遍
// (workbench-memory / workbench-memory-core / mission-ledger / project-memory / skill-index /
// workbench-plan-approved),六处形状完全一致(gi 标志 + 可选斜杠捕获组),判据一致全靠人工复制维持。把不可信
// 文本里可能出现的 `<TAG`/`</TAG` 前括号换成方括号,让模型吐出来的文本不能提前闭合/伪造调用方外层拼接的固定
// 字面围栏(如 <workbench-memory>…</workbench-memory>)。方括号与尖括号同为 1 字符/1 字节,替换不改变长度,
// 不影响调用方紧随其后的字符/字节预算截断算术。只做这一步替换 —— 调用方各自原有的空白折叠(`\s+`→' ')/
// trim/null 兜底/截断等链式处理保持原样,不并入本函数(各处链式处理的必要差异见各调用点)。
function neutralizeFenceTag(text, tagName) {
  return String(text).replace(new RegExp('<(/?)' + tagName, 'gi'), '[$1' + tagName);
}

// P2-9(30号文§3 总表 + §8.9②): 工具分级排序表 —— 现有 07-autonomy.js/08-agent-runs.js(×3)/
// 09b-replan-ledger.js(×2)六处独立声明字面量 `{read:0,edit:1,exec:2}`,判据一致(数值越大权限越宽)全靠
// 人工复制维持。这是【权限升级判据】—— 08/09b 拿它判"子代理这次调用的工具是否超出授权层级"、"replan
// 补丁是否试图把节点 tier 抬高",分叉的后果是越权。117q-B5 曾把它落在 07-autonomy.js,但 09b 此前从未
// 消费 07 的任何符号,那次收编因此新增了一条循环边 09b-replan-ledger.js->07-autonomy.js,被迫登记进
// module-dependency-policy.json 的白名单(117q-B7 已撤回该条目 —— 移完后 09b 不再引用 07 的任何符号,
// 那条边真的不存在了)。落回本文件(00-boot.js)则 07/08/09b 三个消费者全部已经依赖 00-boot,新增边数
// 为零——它本就只是一张纯查表常量,没有任何 autonomy 语义。冻结防意外改写。
const TOOL_TIER_RANK = Object.freeze({ read: 0, edit: 1, exec: 2 });

// P2-16(30号文§3 总表): argsHash 指纹算法两份字面相同 —— 06f-autonomy-grants.js::consumeGrant(用量事件,
// 收对象 args)与 09b-replan-ledger.js::recordNodeContinuation(节点续点 pending 步骤,收预先算好的
// argsStr 字符串)各自手写一遍 sha1+hex 截 12 位。收拢两处 best-effort 语义:入参已经是字符串就直接用,
// 否则 JSON.stringify(args || {});任何异常兜底返回空串(与两处原有 try/catch 兜底行为一致,不让指纹计算
// 炸调用方主流程)。纯函数,只吃入参、无 IO。
function hashArgs(args) {
  try {
    const str = typeof args === 'string' ? args : JSON.stringify(args || {});
    return crypto.createHash('sha1').update(str).digest('hex').slice(0, 12);
  } catch {
    return '';
  }
}

// The start record is read once, when the program loads. Until this process holds the lock of the folder it names, another
// one can have moved the data to its usual place. Going on would make an empty folder under the old name and show no chats.
function confirmDataRoot() {
  if (dataRootSource() !== 'preference') return; const mine = _bootRootPreferenceValue; let now = null;
  try { now = decodeBootRootPreference(fs.readFileSync(bootRootPreferenceFile())); } catch { /* gone */ }
  if (now && now.base === mine.base && bootRootPreferenceTargetMatches(mine.base, mine.baseIdentity)) return;
  throw Object.assign(new Error(`数据文件夹刚刚换了位置，这次没有启动，也没有新建任何文件夹：${mine.base}。请重新打开如意。 / The data folder has just been moved. Nothing was created; please open Ruyi again.`), { code: 'data_backup.place_changed', ruyiStartErrorKind: 'data-dir-owned' });
}
// 3.3:这次启动不打开数据文件夹(13bs DataStop)。从这一刻起,这个进程里谁要建目录就报错,日志一行也不写。
let dataRootLeftAlone = false;
function leaveDataRootAlone() { dataRootLeftAlone = true; }
async function ensureDirs() {
  if (dataRootLeftAlone) throw Object.assign(new Error('data_signs.left_alone'), { code: 'data_signs.left_alone' });
  if (dataRootSource() === 'preference' && !lstatOrNull(dataRoot())) confirmDataRoot();
  await Promise.all([
    fsp.mkdir(paths.data, { recursive: true }),
    fsp.mkdir(paths.sessions, { recursive: true }),
    fsp.mkdir(paths.uploads, { recursive: true }),
    fsp.mkdir(paths.logs, { recursive: true }),
    fsp.mkdir(paths.generated, { recursive: true }),
    fsp.mkdir(paths.checkpoints, { recursive: true }),
    fsp.mkdir(paths.playbooks, { recursive: true }), // v0.9-S2
    fsp.mkdir(paths.skills, { recursive: true }), // v1 技能体系: 用户级技能目录
    fsp.mkdir(paths.webcache, { recursive: true }), // v0.9-S9
    fsp.mkdir(paths.agentRuns, { recursive: true }),
    fsp.mkdir(paths.agentWorkflows, { recursive: true }),
    fsp.mkdir(paths.agentWorktrees, { recursive: true }),
    fsp.mkdir(paths.usage, { recursive: true }), // v1.4-OSS 用量看板: append-only monthly ledgers
    fsp.mkdir(paths.memory, { recursive: true }), // v2 跨会话记忆: 记忆库根(global/ 与 project/<projectKey>/ 按需建)
  ]);
}

// ===== v1.4-OSS 用量/成本账本 (append-only monthly ledger) ================================================
// Each finished turn (both engines) appends ONE JSON line to usage/YYYY-MM.jsonl (month = the row's UTC ts).
// Design: APPEND-ONLY, never read-modify-write, so concurrent 多会话 turns cannot corrupt a shared index the
// way a read-modify-write index could. Empty / zero-token turns are skipped. A ledger write failure is
// fire-and-forget (a non-critical persistence, like the rest) and must NEVER break the turn. Corrupt lines are
// skipped at read time (safeJsonParse per line). COST SEMANTICS: every recorded `cost` is a NOTIONAL/estimate
// figure, never an assertion of real billing (a Claude subscription or a third-party Coding Plan may not bill
// per token at all). `costTrusted:false` marks rows whose currency amount is plan-based / not a meaningful
// spend (see the Claude third-party endpoint path); aggregation keeps those OUT of the real costsByCurrency.
let usageLedgerChain = Promise.resolve();
// 128f-⑥:还没轮到的那几行(见 appendUsageLedger)。退出路径上的同步补写只动 state==='queued' 的。
const usageLedgerPending = [];
// 退出监听器里只能同步 I/O(async 版永远跑不完 —— 与 02 的 flushSessionIndexSync 同一个理由)。返回补写了几行。
function flushUsageLedgerSync() {
  let written = 0;
  for (const item of usageLedgerPending) {
    if (!item || item.state !== 'queued') continue;
    try { fs.mkdirSync(path.dirname(item.file), { recursive: true }); fs.appendFileSync(item.file, item.line, 'utf8'); item.state = 'done'; written += 1; }
    catch { /* best effort:退出路径上不许抛 */ }
  }
  return written;
}

// Resolve the ledger source + cost-trust for a Claude CLI turn. modelsApiBase EMPTY = Anthropic direct ->
// source 'claude-cli', CLI total_cost_usd usable as a NOTIONAL USD estimate. NON-EMPTY = a third-party
// Anthropic-compatible endpoint (e.g. a vendor Coding Plan) whose CLI-reported cost is computed with
// ANTHROPIC pricing and is therefore WRONG for that vendor (and often a flat monthly plan) -> record tokens
// only, cost null, costTrusted false, and tag the source by its known preset id (else host) so grouping stays
// honest (Claude 官方 vs 第三方端点). Runs at turn time, so CLAUDE_ENDPOINT_PRESETS (declared later) is available.
function claudeLedgerSource(config) {
  let base = (config && typeof config.modelsApiBase === 'string') ? config.modelsApiBase.trim() : '';
  // v1.4-OSS 用量看板(补): 当 config.modelsApiBase 为空时,CLI 子进程仍会继承 OS 环境里的 ANTHROPIC_BASE_URL /
  // ANTHROPIC_BASE(effectiveAnthropicEnv 只在 modelsApiBase 非空时覆盖它们,否则原样穿透)。纯用环境变量把
  // Claude CLI 路由到第三方端点时,CLI 报的 total_cost_usd 仍按 Anthropic 计价、对该厂商不可信 —— 据此把
  // costTrusted 判为 false,与显式 modelsApiBase 的第三方路径一致。
  if (!base) base = String(process.env.ANTHROPIC_BASE_URL || process.env.ANTHROPIC_BASE || '').trim();
  if (!base) return { provider: 'claude-cli', costTrusted: true };
  let tag = '';
  try {
    for (const p of CLAUDE_ENDPOINT_PRESETS) { if (p && p.baseUrl && base.startsWith(p.baseUrl)) { tag = p.id; break; } }
    if (!tag) tag = 'claude-endpoint:' + new URL(base).host;
  } catch { tag = 'claude-endpoint:unknown'; }
  return { provider: tag, costTrusted: false };
}

// v1.4-OSS 用量看板(补): shared Claude-turn billing-field resolver. Extracted from the main-turn ledger append
// so BOTH the main chat turn AND a Claude sub-agent node bill identically. Cost precedence (诚实计费):
//  (1) config.claudePricing set -> tokens×price, a meaningful estimate for direct + third-party endpoints,
//      costTrusted:true; (2) else, Anthropic-direct only (claudeLedgerSource costTrusted), the CLI's reported
//      total_cost_usd as a NOTIONAL USD figure; (3) else (third-party, unpriced) cost null + costTrusted false
//      (its CLI cost is Anthropic-priced and wrong for that vendor, often a flat monthly plan not billed per token).
// computeCostFromPricing is a hoisted function declaration, so the forward reference here is safe at call time.
function claudeCostFields(config, inTok, outTok, costUsd) {
  const { provider, costTrusted: directTrust } = claudeLedgerSource(config);
  let cost = null, currency = null, costTrusted = directTrust;
  const priced = computeCostFromPricing(config && config.claudePricing, inTok, outTok);
  if (priced.currency) { cost = priced.cost; currency = priced.currency; costTrusted = true; }
  else if (directTrust) { const c = Number(costUsd); if (Number.isFinite(c)) { cost = c; currency = 'USD'; } }
  return { provider, cost, currency, costTrusted };
}

// Validate optional per-million-token pricing. Provider pricing may add cachedInputPerM and exact model
// overrides; legacy {inputPerM,outputPerM,currency} remains byte-stable after normalization.
function normalizePricing(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const parseRate = value => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  };
  const inP = parseRate(raw.inputPerM), outP = parseRate(raw.outputPerM), cachedP = parseRate(raw.cachedInputPerM);
  const cur = (typeof raw.currency === 'string') ? raw.currency.trim().slice(0, 8) : '';
  const modelRows = [];
  const seen = new Set();
  for (const row of (Array.isArray(raw.models) ? raw.models : []).slice(0, 100)) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const model = typeof row.model === 'string' ? row.model.trim().slice(0, 240) : '';
    if (!model || seen.has(model)) continue;
    const modelIn = parseRate(row.inputPerM), modelOut = parseRate(row.outputPerM), modelCached = parseRate(row.cachedInputPerM);
    if (modelIn == null && modelOut == null && modelCached == null) continue;
    seen.add(model);
    modelRows.push({
      model,
      ...(modelIn == null ? {} : { inputPerM: modelIn }),
      ...(modelOut == null ? {} : { outputPerM: modelOut }),
      ...(modelCached == null ? {} : { cachedInputPerM: modelCached }),
    });
  }
  if (!cur || (inP == null && outP == null && cachedP == null && !modelRows.length)) return null;
  return {
    inputPerM: inP == null ? 0 : inP,
    outputPerM: outP == null ? 0 : outP,
    currency: cur,
    ...(cachedP == null ? {} : { cachedInputPerM: cachedP }),
    ...(modelRows.length ? { models: modelRows } : {}),
  };
}
function cachedInputTokensFromUsage(usage, missing = 0) {
  if (!usage || typeof usage !== 'object') return missing;
  // DeepSeek 原生口径是顶层 prompt_cache_hit_tokens(与 prompt_cache_miss_tokens 成对,prompt_tokens 含两者)。
  // 它不带 prompt_tokens_details,修前缓存命中恒按 0 记 —— 用量账与回合成本把命中的输入全按未命中价算。
  // 有的中转站另外补一格写着 0 的占位:哪一格报了命中就用哪一格。
  const said = [usage.prompt_tokens_details?.cached_tokens, usage.input_tokens_details?.cached_tokens,
    usage.prompt_tokens_details?.cache_read_input_tokens, usage.input_tokens_details?.cache_read_input_tokens,
    usage.cache_read_input_tokens, usage.cached_tokens, usage.prompt_cache_hit_tokens].filter(v => v != null);
  const raw = said.find(v => Number(v) > 0) ?? said[0];
  if (typeof raw !== 'number' && !(typeof raw === 'string' && raw.trim())) return missing;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : missing;
}
// Cached input is part of input tokens for OpenAI-compatible usage frames. Charge the non-cached remainder at
// inputPerM and cached tokens at cachedInputPerM; when the cache price is unset, conservatively use inputPerM.
function computeCostFromPricing(pricing, inTok, outTok, cachedInTok = 0) {
  const p = normalizePricing(pricing);
  if (!p) return { cost: null, currency: null };
  const input = Math.max(0, Number(inTok) || 0);
  const cached = Math.min(input, Math.max(0, Number(cachedInTok) || 0));
  const cachedRate = Number.isFinite(Number(p.cachedInputPerM)) ? Number(p.cachedInputPerM) : p.inputPerM;
  const cost = (input - cached) / 1e6 * p.inputPerM + cached / 1e6 * cachedRate + (Number(outTok) || 0) / 1e6 * p.outputPerM;
  return { cost: Number.isFinite(cost) ? cost : null, currency: p.currency };
}
// Exact model override wins within one provider; missing cached price continues to fall back to that row's input rate.
function computeProviderCost(provider, inTok, outTok, cachedInTok = 0, model = '') {
  const pricing = normalizePricing(provider && provider.pricing);
  if (!pricing) return { cost: null, currency: null };
  const modelId = String(model || provider && provider.model || '').trim();
  const override = Array.isArray(pricing.models) ? pricing.models.find(row => row.model === modelId) : null;
  const resolved = override ? {
    inputPerM: override.inputPerM == null ? pricing.inputPerM : override.inputPerM,
    outputPerM: override.outputPerM == null ? pricing.outputPerM : override.outputPerM,
    cachedInputPerM: override.cachedInputPerM ?? pricing.cachedInputPerM ?? override.inputPerM ?? pricing.inputPerM,   // 都没填缓存价:按这个模型自己的输入价
    currency: pricing.currency,
  } : pricing;
  return computeCostFromPricing(resolved, inTok, outTok, cachedInTok);
}

// 一次小请求(起草、起名、修 JSON、核对)的费用行。端点没报用量就不记、不估;记账绝不影响调用它的那件事。
function bookAuxUsage(provider, completion, note, sessionId, turnSeq, agentKey) {
  try {
    const u = completion && completion.usage;
    if (!u) return;
    const inTok = Number(u.prompt_tokens ?? u.input_tokens) || 0, outTok = Number(u.completion_tokens ?? u.output_tokens) || 0;
    if (inTok <= 0 && outTok <= 0) return;
    const cachedInTok = cachedInputTokensFromUsage(u), model = completion.model || provider.model || '';
    const { cost, currency } = computeProviderCost(provider, inTok, outTok, cachedInTok, model);
    appendUsageLedger({ sessionId, engine: 'openai', provider: provider.id, model, inTok, outTok, cachedInTok, cost, currency, estimated: false, turnSeq, kind: 'aux', note, agentKey });
  } catch { /* 记账绝不可影响起草、核对与节点执行 */ }
}

function appendUsageLedger(entry) {
  try {
    const inTok = Math.max(0, Math.round(Number(entry.inTok) || 0));
    const outTok = Math.max(0, Math.round(Number(entry.outTok) || 0));
    const cachedInTok = Math.min(inTok, Math.max(0, Math.round(Number(entry.cachedInTok) || 0)));
    // NB: Number(null) === 0, so guard null/undefined explicitly — a tokens-only turn must stay cost:null.
    const costNum = (entry.cost == null) ? NaN : Number(entry.cost);
    // v1.4-OSS 用量看板(补): skip a truly empty row — zero tokens AND no trusted positive cost. A row that reports
    // a real cost but no per-token usage (e.g. a Claude-plan aux call billed a flat amount) is KEPT so its spend
    // is not silently lost. costNum is computed above so this guard can see it.
    if (inTok <= 0 && outTok <= 0 && !(Number.isFinite(costNum) && costNum > 0)) return;
    const ts = (typeof entry.ts === 'string' && entry.ts) ? entry.ts : nowIso();
    const rec = {
      ts,
      sessionId: String(entry.sessionId || ''),
      engine: entry.engine === 'claude' ? 'claude' : 'openai',
      provider: String(entry.provider || ''),
      model: String(entry.model || ''),
      inTok, outTok, cachedInTok,
      cost: Number.isFinite(costNum) ? costNum : null,
      currency: (typeof entry.currency === 'string' && entry.currency) ? entry.currency : null,
      costTrusted: entry.costTrusted !== false, // false = plan-based / notional (kept out of real cost totals)
      estimated: entry.estimated === true,
      turnSeq: Number(entry.turnSeq) || 0,
      // v1.4-OSS 用量看板(补): kind is three-valued — 'turn' (top-level chat turn), 'subagent' (an Agent 工作流 /
      // orchestrate_agents DAG node), or 'aux' (a non-turn helper call: 压缩摘要 / playbook 起草 等). Old rows without a
      // kind read as 'turn' (向后兼容). agentKey/subagentId are stamped only for sub-agent rows so the dashboard
      // can attribute a DAG node's spend; both truncated to a sane length.
      kind: entry.kind === 'subagent' ? 'subagent' : (entry.kind === 'aux' ? 'aux' : 'turn'),
    };
    if (entry.agentKey != null && String(entry.agentKey)) rec.agentKey = String(entry.agentKey).slice(0, 120);
    if (entry.subagentId != null && String(entry.subagentId)) rec.subagentId = String(entry.subagentId).slice(0, 120);
    if (entry.runId != null && String(entry.runId)) rec.runId = String(entry.runId).slice(0, 120); // 代理模式 v2:代理 run 归属(subagent/aux 行)
    // v1.4-OSS 用量看板(补): optional note tags an aux row's sub-kind (e.g. 'compact' / 'playbook-draft'), ≤40 chars.
    if (entry.note != null && String(entry.note)) rec.note = String(entry.note).slice(0, 40);
    const line = JSON.stringify(rec) + '\n';
    const file = path.join(paths.usage, ts.slice(0, 7) + '.jsonl');
    // 128f-⑥:排队的这一行先登记进 usageLedgerPending(状态 queued)—— 退出路径(SIGINT／SIGTERM／未捕获异常都走
    // process.exit)上链还没轮到它,flushUsageLedgerSync 用同步 I/O 把 queued 的补写掉;正在写的那一行(writing)
    // 不补:它落没落盘不知道,补了可能记两遍(费用翻倍比少一行更糟)。
    const pending = { file, line, state: 'queued' };
    usageLedgerPending.push(pending);
    // One global append chain so multi-session concurrent writes never interleave a half-line.
    usageLedgerChain = usageLedgerChain.then(async () => {
      try {
        if (pending.state === 'queued') {
          pending.state = 'writing';
          await fsp.mkdir(paths.usage, { recursive: true });
          await fsp.appendFile(file, line, 'utf8');
          pending.state = 'done';
        }
      } finally {
        const at = usageLedgerPending.indexOf(pending);
        if (at >= 0) usageLedgerPending.splice(at, 1);
      }
      markPretenderIndexDirty(rec.sessionId, 'usage'); // 75c: lazily refresh only this Mission's usage aggregate
      if (rec.kind === 'turn') bumpMissionChangeSeq(rec.sessionId, {
        type: 'budget',
        cursor: { turnSeq: rec.turnSeq, engine: rec.engine },
        detail: { inTok: rec.inTok, outTok: rec.outTok, cachedInTok: rec.cachedInTok, cost: rec.cost, currency: rec.currency || '', estimated: rec.estimated },
      });
    }).catch(() => {}); // fire-and-forget: a ledger failure must never wedge the chain or the turn
  } catch { /* never let accounting break a turn */ }
}

// Local-calendar day key (YYYY-MM-DD) for byDay bucketing (matches the today/month local range boundaries).
function usageDayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// 61-A3:给模型看的本地时间(provider 引擎每条 user 消息落历史时带一行,文案在 06b turnTime)。分钟粒度;
// weekday 0 = 周日;offset 形如 UTC+08:00(日志 ts 是 UTC,模型要换算时靠它)。
function localTurnTimeParts(ms) {
  const d = new Date(ms);
  const p2 = n => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const abs = Math.abs(off);
  return {
    stamp: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`,
    weekday: d.getDay(),
    offset: `UTC${off >= 0 ? '+' : '-'}${p2(Math.floor(abs / 60))}:${p2(abs % 60)}`,
  };
}
// 性能批 P1:账大体按时间追加,相邻行多半同一天。记住上一次算出的那一天的 [本地 0 点, 次日 0 点),落在里面就复用日键 ——
// 日键只由 ms 决定,区间内处处相同,所以结果与逐行 usageDayKey 相同(NaN 永远不落在区间里,照旧逐次现算)。
// 边界按日历字段现造(new Date(年, 月, 日) / 日 + 1):午夜跳 DST 的时区(开罗、哈瓦那、贝鲁特、圣地亚哥……)那一天
// 的 0 点不存在,setHours(0) 会落到 01:00,若再从它 setDate(+1) 推次日边界就错成次日 01:00,次日 0–1 点的行被记到前一天。
function usageDayKeyMemo() {
  let lo = NaN, hi = NaN, key = '';
  return ms => {
    if (ms >= lo && ms < hi) return key;
    key = usageDayKey(ms);
    const d = new Date(ms);
    lo = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    hi = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    return key;
  };
}
// Lower-bound instant (ms) for a range. today/month use the LOCAL calendar; week = last 7x24h; all = 0.
function usageRangeLowerMs(range, now) {
  const d = new Date(now);
  if (range === 'today') { d.setHours(0, 0, 0, 0); return d.getTime(); }
  if (range === 'week') return now - 7 * 24 * 60 * 60 * 1000;
  if (range === 'all') return 0;
  d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); // 'month' (default)
}
// Read every ledger row with ts >= lowerMs. Reads only month files that can contain such rows (file month key
// >= the lower bound's UTC month; monotonic, so no qualifying row is missed). Corrupt lines are skipped, and a
// missing usage dir (old install) yields [] rather than throwing.
async function readUsageRows(lowerMs, { strict } = {}) {
  const rows = [];
  let files = [];
  try { files = (await fsp.readdir(paths.usage)).sort(); } catch (error) { if (strict && error.code !== 'ENOENT') throw error; return rows; }
  const lowerKey = lowerMs > 0 ? new Date(lowerMs).toISOString().slice(0, 7) : '';
  for (const f of files) {
    if (!/^\d{4}-\d{2}\.jsonl$/.test(f)) continue;
    if (lowerKey && f.slice(0, 7) < lowerKey) continue; // whole month precedes the lower bound
    let raw = '';
    try { raw = await fsp.readFile(path.join(paths.usage, f), 'utf8'); } catch (error) { if (strict && error.code !== 'ENOENT') throw error; continue; }
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const rec = safeJsonParse(line, null);
      if (!rec || typeof rec !== 'object') continue; // corrupt line skipped
      const t = Date.parse(rec.ts);
      if (!Number.isFinite(t) || (lowerMs > 0 && t < lowerMs)) continue;
      rows.push(rec);
    }
  }
  return rows;
}

// ── 性能批 P1:用量账缓存 ────────────────────────────────────────────────────────────────────────
// 修前每个读者(看板、预算、任务卡用量、管家熔断/仲裁/用量工具)每次都 readUsageRows:把所有月份整份读出、逐行
// JSON.parse。每跑一轮对话 13e 就打一次 usage 脏页,下一次看板读因此整读一遍账 —— 2000 会话 / 30 万行(70 MB)时
// 单这一步 1.5 s,而且大半是同步解析,SSE 流跟着顿。
// 这里把解析结果按月份文件常驻成列(定长数组 + 值字典),文件只长不改时只解析新增的尾巴:
//   · 判据:stat 的 size/mtime 没变 → 原样复用;同一个文件(ino 没变)、【变长了】、且上次已解析部分末尾那 ≤256 字节
//     (约一整行,含毫秒级 ts)原样还在 → 只读新增部分;其余一切(截短、同尺寸改写、换文件、核对不上)这一个月整份重读。
//     只提交到最后一个换行,没写完的那半行每次按原逻辑现解析、不入列。程序自己对账只追加(appendUsageLedger /
//     flushUsageLedgerSync);外部编辑里只有「在中间改、同时又变长、末尾 256 字节恰好没动」这一种查不出,要等进程重启
//     (缓存只在内存里)。
//   · 对外只有 forEachUsageRow(lowerMs, fn):次序(readdir 次序的月份文件 → 文件内行序)、过滤(月份键 + ts 下界 +
//     坏行/坏 ts 跳过)与 readUsageRows 逐条相同,调用方原来的累加代码一字不改,浮点累加次序因此也不变。
//   · fn 拿到的是【复用的】视图对象:只许在回调里读,不许留引用。数值列存的是 Number(原值)(六个消费方本来就先
//     Number() 再用),字符串类字段原值入字典(连类型一起保真:typeof 判断照旧),costTrusted 只在原值 === false
//     时为 false,estimated 只在原值 === true 时为 true —— 与消费方的判据一一对应。多出一个 tsMs(= Date.parse(ts))。
//   · RUYI_USAGE_CACHE=0 退回修前的整读路径(逃生口,也是 unit/usage-ledger-cache 差分测试的对照组)。
const USAGE_CACHE_CHECK_BYTES = 256;
const USAGE_CACHE_YIELD_LINES = 4000;
const USAGE_CACHE_YIELD_ROWS = 25000;   // 遍历时每这么多行让一次(约 10 ms 一片)   // 整月首次解析时每这么多行让一次事件循环(70 MB 的账不再一口气占住主线程)
const USAGE_CACHE_ROW_BYTES = 8 * 5 + 1 + 4 * 7;   // 五个 Float64 列 + 标志位 + 七个字典号
const usageLedgerCache = {
  months: new Map(),            // 月份文件名 -> { size, mtimeMs, committed, check, cols, tail }
  dict: [], dictIndex: new Map(), dictObjectIndex: new Map(),
  chain: Promise.resolve(),
  stats: { refreshes: 0, fullParses: 0, incrementalParses: 0, bytesParsed: 0 },
  // 变更日志:每次刷新里哪些会话的行变了(整月重读 / 删月份记为 all)。13e 按它只刷那几条会话的用量 ——
  // 本进程追加的与外部写进来的一视同仁,不再靠源指纹猜(审查轮:外部写账与本进程追加同时发生时会被漏掉)。
  changeSeq: 0,
  changeLog: [],                // { seq, all, ids: Set<string> },最多 USAGE_CHANGE_LOG_MAX 条
  changeFloor: 0,               // 早于这个序号的日志已丢弃,问得更早的一律答 all
};
const USAGE_CHANGE_LOG_MAX = 512;
function usageNoteChange(all, ids) {
  if (!all && (!ids || !ids.size)) return;
  usageLedgerCache.changeSeq += 1;
  usageLedgerCache.changeLog.push({ seq: usageLedgerCache.changeSeq, all: Boolean(all), ids: ids || new Set() });
  while (usageLedgerCache.changeLog.length > USAGE_CHANGE_LOG_MAX) usageLedgerCache.changeFloor = usageLedgerCache.changeLog.shift().seq;
}
function usageColsSessionIds(cols, from, into) {
  if (!cols) return into;
  for (let i = from; i < cols.n; i++) into.add(String(usageLedgerCache.dict[cols.sessionId[i]]));
  return into;
}
function usageLedgerCacheDisabled() { return process.env.RUYI_USAGE_CACHE === '0'; }
// 对象 / 数组值(只可能来自外部写坏的行)按内容去重:原样交给消费方的是同内容的第一份实例 —— typeof、String()
// 的结果都不变,而按引用去重会让每一行都在字典里新占一格、永不回收。
function usageDictId(value) {
  if (value !== null && typeof value === 'object') {
    let key = '';
    try { key = JSON.stringify(value); } catch { key = '?'; }
    let id = usageLedgerCache.dictObjectIndex.get(key);
    if (id === undefined) { id = usageLedgerCache.dict.length; usageLedgerCache.dict.push(value); usageLedgerCache.dictObjectIndex.set(key, id); }
    return id;
  }
  let id = usageLedgerCache.dictIndex.get(value);
  if (id === undefined) { id = usageLedgerCache.dict.length; usageLedgerCache.dict.push(value); usageLedgerCache.dictIndex.set(value, id); }
  return id;
}
const USAGE_DICT_COLUMNS = ['sessionId', 'engine', 'provider', 'model', 'currency', 'kind', 'note'];
function usageColumns(capacity) {
  const cap = Math.max(4, capacity | 0);
  const cols = { n: 0, cap, tsMs: new Float64Array(cap), inTok: new Float64Array(cap), outTok: new Float64Array(cap), cachedInTok: new Float64Array(cap), cost: new Float64Array(cap), flags: new Uint8Array(cap), tsRaw: new Map() };
  for (const key of USAGE_DICT_COLUMNS) cols[key] = new Uint32Array(cap);
  return cols;
}
function usageColumnsGrow(cols) {
  // 小列倍增;大列(整月解析完收紧过的)每次只多留 1/8 —— 一个月几万行,追加一行就翻倍太浪费
  const cap = cols.cap < 4096 ? cols.cap * 2 : cols.cap + (cols.cap >> 3);
  for (const key of ['tsMs', 'inTok', 'outTok', 'cachedInTok', 'cost', 'flags', ...USAGE_DICT_COLUMNS]) {
    const next = new cols[key].constructor(cap); next.set(cols[key]); cols[key] = next;
  }
  cols.cap = cap;
}
// ts 原串是不是 toISOString 的规范写法(是的话不必另存,用 tsMs 就能原样还原)。逐行 new Date().toISOString() 太贵,
// 按形状判:24 位、各分隔符在位、全是数字、小时不是 24(V8 把 24 点进位到次日);日期部分合不合法(2 月 30 日之类
// V8 也会进位)按「上一行的那一天」缓存,同一天只真算一次。判不准的情形一律当非规范、另存原串 —— 只多占点内存,不会错。
const usageTsDateMemo = { date: '', ok: false };
function usageTsIsCanonical(ts) {
  if (typeof ts !== 'string' || ts.length !== 24) return false;
  if (ts.charCodeAt(4) !== 45 || ts.charCodeAt(7) !== 45 || ts.charCodeAt(10) !== 84 || ts.charCodeAt(13) !== 58
    || ts.charCodeAt(16) !== 58 || ts.charCodeAt(19) !== 46 || ts.charCodeAt(23) !== 90) return false;
  for (const k of [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18, 20, 21, 22]) { const c = ts.charCodeAt(k); if (c < 48 || c > 57) return false; }
  if (ts.charCodeAt(11) === 50 && ts.charCodeAt(12) === 52) return false;   // 24 点
  if (!ts.startsWith(usageTsDateMemo.date) || usageTsDateMemo.date === '') {
    const date = ts.slice(0, 10);
    const probe = date + 'T00:00:00.000Z';
    const t = Date.parse(probe);
    usageTsDateMemo.date = date;
    usageTsDateMemo.ok = Number.isFinite(t) && new Date(t).toISOString() === probe;
  }
  return usageTsDateMemo.ok;
}
// 字典号:相邻行的会话/引擎/模型多半相同,每列记住上一个值,命中就不查 Map。
function usageColumnsDictMemo() {
  return { sessionId: [NaN, 0], engine: [NaN, 0], provider: [NaN, 0], model: [NaN, 0], currency: [NaN, 0], kind: [NaN, 0], note: [NaN, 0] };
}
function usageDictIdMemo(memo, value) {
  if (memo[0] === value) return memo[1];   // NaN 初值永不相等;JSON 里也出不来 NaN
  const id = usageDictId(value);
  memo[0] = value; memo[1] = id;
  return id;
}
// 一行 → 列。与 readUsageRows 的逐行判据相同:空白行、解析不出对象、ts 解析不出有限数的行都跳过。
function usageColumnsPushLine(cols, line) {
  if (!line.trim()) return false;
  const rec = safeJsonParse(line, null);
  if (!rec || typeof rec !== 'object') return false;
  const t = Date.parse(rec.ts);
  if (!Number.isFinite(t)) return false;
  if (cols.n === cols.cap) usageColumnsGrow(cols);
  const i = cols.n++;
  cols.tsMs[i] = t;
  // ts 原串只在它不是 toISOString 的规范写法时才另存(byModel.lastAt 要原样回显那一行的 ts)
  if (!usageTsIsCanonical(rec.ts)) cols.tsRaw.set(i, rec.ts);
  cols.inTok[i] = Number(rec.inTok); cols.outTok[i] = Number(rec.outTok); cols.cachedInTok[i] = Number(rec.cachedInTok); cols.cost[i] = Number(rec.cost);
  cols.flags[i] = (rec.costTrusted === false ? 1 : 0) | (rec.estimated === true ? 2 : 0);
  const memo = cols.dictMemo || (cols.dictMemo = usageColumnsDictMemo());
  cols.sessionId[i] = usageDictIdMemo(memo.sessionId, rec.sessionId);
  cols.engine[i] = usageDictIdMemo(memo.engine, rec.engine);
  cols.provider[i] = usageDictIdMemo(memo.provider, rec.provider);
  cols.model[i] = usageDictIdMemo(memo.model, rec.model);
  cols.currency[i] = usageDictIdMemo(memo.currency, rec.currency);
  cols.kind[i] = usageDictIdMemo(memo.kind, rec.kind);
  cols.note[i] = usageDictIdMemo(memo.note, rec.note);
  return true;
}
// 解析一段文本进 cols。yieldBetween 时每 USAGE_CACHE_YIELD_LINES 行让一次事件循环(只用于还没发布出去的新列)。
async function usageColumnsParseText(cols, text, yieldBetween) {
  const lines = text.split('\n');
  for (let k = 0; k < lines.length; k++) {
    let line = lines[k];
    if (line.endsWith('\r')) line = line.slice(0, -1);
    usageColumnsPushLine(cols, line);
    if (yieldBetween && k % USAGE_CACHE_YIELD_LINES === USAGE_CACHE_YIELD_LINES - 1) await new Promise(resolve => setImmediate(resolve));
  }
}
// 整月解析完把列收紧到实际行数(首次解析按字节估的容量会多出两成)。之后追加仍按倍增长。
function usageColumnsShrink(cols) {
  const cap = Math.max(4, cols.n);
  if (cap >= cols.cap) return cols;
  for (const key of ['tsMs', 'inTok', 'outTok', 'cachedInTok', 'cost', 'flags', ...USAGE_DICT_COLUMNS]) cols[key] = cols[key].slice(0, cap);
  cols.cap = cap;
  return cols;
}
function usageColumnsAppend(dst, src) {
  for (let j = 0; j < src.n; j++) {
    if (dst.n === dst.cap) usageColumnsGrow(dst);
    const i = dst.n++;
    for (const key of ['tsMs', 'inTok', 'outTok', 'cachedInTok', 'cost', 'flags', ...USAGE_DICT_COLUMNS]) dst[key][i] = src[key][j];
    if (src.tsRaw.has(j)) dst.tsRaw.set(i, src.tsRaw.get(j));
  }
}
// buf 的 [0, lastNL] 是完整行、之后是没写完的尾巴(不入列,每次随条目现解析一份)。
// 0x0A 不会出现在 UTF-8 多字节序列内部,在它上面切不会劈开字符,逐段解码与整份解码结果相同。
function usageSplitComplete(buf) {
  const lastNl = buf.lastIndexOf(0x0a);
  const complete = lastNl >= 0 ? buf.subarray(0, lastNl + 1) : buf.subarray(0, 0);
  return { complete, rest: buf.subarray(complete.length) };
}
function usageNextCheck(previous, complete) {
  const take = complete.subarray(Math.max(0, complete.length - USAGE_CACHE_CHECK_BYTES));   // 只拷末尾,不把整块拼一遍
  const source = take.length >= USAGE_CACHE_CHECK_BYTES ? take : Buffer.concat([previous, take]);
  return Buffer.from(source.subarray(Math.max(0, source.length - USAGE_CACHE_CHECK_BYTES)));
}
async function usageParseTail(rest) {
  if (!rest.length) return null;
  const tail = usageColumns(4);
  await usageColumnsParseText(tail, rest.toString('utf8'), false);
  return tail;
}
async function usageMonthFullParse(file, st) {
  const buf = await fsp.readFile(file);
  const { complete, rest } = usageSplitComplete(buf);
  const cols = usageColumns(Math.ceil(complete.length / 200) + 16);
  // 新列还没发布(不在 months 里),分片让出期间别的读者看到的仍是旧条目。
  if (complete.length) await usageColumnsParseText(cols, complete.toString('utf8'), true);
  usageColumnsShrink(cols);
  usageLedgerCache.stats.fullParses += 1;
  usageLedgerCache.stats.bytesParsed += buf.length;
  return { size: buf.length, mtimeMs: st.mtimeMs, ino: st.ino, committed: complete.length, check: usageNextCheck(Buffer.alloc(0), complete), cols, tail: await usageParseTail(rest) };
}
// 读 [committed - check.length, size):先核对旧末尾那几个字节还在原位,再吞新增部分。核不上就返回 null(调用方整月重读)。
// 新增行先解析进临时列;并进共享列与换上新条目由调用方在同一个同步段里做 —— 别的读者看不到「行已入列、旧尾巴
// 还挂着」那种半截状态(那会把同一行数两遍)。
async function usageMonthIncremental(file, entry, st) {
  const start = entry.committed - entry.check.length;
  const length = st.size - start;
  const fh = await fsp.open(file, 'r');
  let buf;
  try {
    buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, start);
    if (bytesRead !== length) return null;
  } finally { await fh.close(); }
  if (!buf.subarray(0, entry.check.length).equals(entry.check)) return null;
  const { complete, rest } = usageSplitComplete(buf.subarray(entry.check.length));
  const fresh = usageColumns(16);
  if (complete.length) await usageColumnsParseText(fresh, complete.toString('utf8'), false);
  const tail = await usageParseTail(rest);
  const parsedBytes = buf.length - entry.check.length;
  // 返回提交函数:由调用方在【同一个同步段】里并列 + 换条目。
  return () => {
    usageColumnsAppend(entry.cols, fresh);
    usageLedgerCache.stats.incrementalParses += 1;
    usageLedgerCache.stats.bytesParsed += parsedBytes;
    return { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino, committed: entry.committed + complete.length, check: usageNextCheck(entry.check, complete), cols: entry.cols, tail };
  };
}
async function refreshUsageLedgerCacheNow() {
  usageLedgerCache.stats.refreshes += 1;
  let files = [];
  try { files = await fsp.readdir(paths.usage); } catch (error) {
    if (usageLedgerCache.months.size) usageNoteChange(true);
    usageLedgerCache.months.clear();
    return error.code === 'ENOENT' ? [] : Object.assign([], { unread: [['9999-99', error]] });
  }
  const order = files.filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort();   // 与 readUsageRows 同一次序
  const present = new Set(order);
  for (const name of [...usageLedgerCache.months.keys()]) if (!present.has(name)) { usageLedgerCache.months.delete(name); usageNoteChange(true); }
  for (const name of order) {
    const file = path.join(paths.usage, name);
    try {
      const st = await fsp.stat(file);
      const entry = usageLedgerCache.months.get(name);
      if (entry && entry.size === st.size && entry.mtimeMs === st.mtimeMs) continue;
      // 同尺寸只换了 mtime = 原地改写(追加一定变长)→ 整月重读
      const commit = entry && st.ino === entry.ino && st.size > entry.size && st.size >= entry.committed ? await usageMonthIncremental(file, entry, st).catch(() => null) : null;
      if (commit) {
        const before = entry.cols.n;
        const next = commit();
        usageLedgerCache.months.set(name, next);
        const ids = usageColsSessionIds(entry.tail, 0, usageColsSessionIds(next.cols, before, new Set()));
        usageNoteChange(false, usageColsSessionIds(next.tail, 0, ids));
      } else {
        const next = await usageMonthFullParse(file, st);
        usageLedgerCache.months.set(name, next);
        // 新出现的月份只牵涉它自己那些行的会话;已有月份被整份重读(截短、改写)就当全部都可能变了
        if (entry) usageNoteChange(true);
        else usageNoteChange(false, usageColsSessionIds(next.tail, 0, usageColsSessionIds(next.cols, 0, new Set())));
      }
    } catch (error) {   // 读不了的月份与修前一样当它不存在;要如实说「读不出来」的读者(strict)从 unread 知道
      if (error.code !== 'ENOENT') (order.unread ||= []).push([name, error]);
      if (usageLedgerCache.months.delete(name)) usageNoteChange(true);
    }
  }
  return order;
}
// 刷新串行:每个调用拿到的都是【它发起之后】才开始的那一次刷新 —— 刚写进账的行对下一个读者一定可见。
function refreshUsageLedgerCache() {
  const run = usageLedgerCache.chain.then(refreshUsageLedgerCacheNow, refreshUsageLedgerCacheNow);
  usageLedgerCache.chain = run.catch(() => []);
  return run;
}
// opts.sessionIds(可选,Set<string>):只遍历这些会话的行 —— 次序与全量遍历里筛出来的一样,聚合结果逐位相同;
// 列里先比字典号,不命中的行连视图都不填(每轮对话后只刷那几条会话的用量时,30 万行的账只花几毫秒)。
// opts.strict:要看的月份里有一份此刻读不了(正被别的程序占着)就抛,不当成空账 —— 170-9「管家花了多少」读不出来时不能说成 0。
async function forEachUsageRow(lowerMs, fn, opts = {}) {
  const onlySessions = opts && opts.sessionIds instanceof Set ? opts.sessionIds : null;
  if (usageLedgerCacheDisabled()) {
    for (const rec of await readUsageRows(lowerMs, opts)) {
      if (onlySessions && !onlySessions.has(rec.sessionId)) continue;
      rec.tsMs = Date.parse(rec.ts); rec.tsRaw = rec.ts; fn(rec);
    }
    return;
  }
  // 读账失败与修前 readUsageRows 同口径:当空账(不抛)。回调里抛的错照旧往外冒。
  let order = [];
  try { order = await refreshUsageLedgerCache(); } catch (error) { if (opts.strict) throw error; return; }
  const lowerKey = lowerMs > 0 ? new Date(lowerMs).toISOString().slice(0, 7) : '';
  const unread = opts.strict && order.unread && order.unread.find(([name]) => name.slice(0, 7) >= lowerKey);
  if (unread) throw unread[1];
  const dict = usageLedgerCache.dict;
  let wantIds = null;
  if (onlySessions) {
    wantIds = new Set();
    for (const sid of onlySessions) { const id = usageLedgerCache.dictIndex.get(sid); if (id !== undefined) wantIds.add(id); }
    if (!wantIds.size) return;
  }
  // 性能批 P4:先同步拍一份快照(每个月的列对象、当时的行数、当时的尾巴),再按快照遍历、每 USAGE_CACHE_YIELD_ROWS 行
  // 让一次事件循环 —— 30 万行的看板不再一口气占住主线程 170 ms。遍历期间新追加的行不在快照里(调用那一刻的一致视图):
  // 追加只会往列尾写、整月重读换的是新列对象,快照里 [0, n) 的内容始终不变,不会重、不会漏。
  const plan = [];
  for (const name of order) {
    if (lowerKey && name.slice(0, 7) < lowerKey) continue;
    const entry = usageLedgerCache.months.get(name);
    if (!entry) continue;
    plan.push([entry.cols, entry.cols.n]);
    if (entry.tail) plan.push([entry.tail, entry.tail.n]);
  }
  const view = new UsageRowView();
  // 让出按「交给回调的行」计;被筛掉的行只比一个字典号,按大 16 倍的间隔另计(只刷几条会话时别白等十几拍)。
  let visited = 0, skipped = 0;
  for (const [c, n] of plan) {
    for (let i = 0; i < n; i++) {
      if (visited >= USAGE_CACHE_YIELD_ROWS || skipped >= USAGE_CACHE_YIELD_ROWS * 16) { visited = 0; skipped = 0; await new Promise(resolve => setImmediate(resolve)); }
      if (wantIds && !wantIds.has(c.sessionId[i])) { skipped++; continue; }
      const t = c.tsMs[i];
      if (lowerMs > 0 && t < lowerMs) { skipped++; continue; }
      visited++;
      const flags = c.flags[i];
      view.tsMs = t; view.tsRaw = c.tsRaw.size ? c.tsRaw.get(i) : undefined;
      view.inTok = c.inTok[i]; view.outTok = c.outTok[i]; view.cachedInTok = c.cachedInTok[i]; view.cost = c.cost[i];
      view.costTrusted = (flags & 1) === 0; view.estimated = (flags & 2) !== 0;
      view.sessionId = dict[c.sessionId[i]]; view.engine = dict[c.engine[i]]; view.provider = dict[c.provider[i]]; view.model = dict[c.model[i]];
      view.currency = dict[c.currency[i]]; view.kind = dict[c.kind[i]]; view.note = dict[c.note[i]];
      fn(view);
    }
  }
}
// What today cost, each currency by itself: amounts of two currencies are never added up. A daily limit is a plain number, and any one
// currency can reach it, so the answer is the currency with the largest sum. Plan-based amounts do not count (costTrusted).
async function usageTodayCost(keep) {
  const now = Date.now(), today = usageDayKey(now), dayKeyOf = usageDayKeyMemo(), sums = new Map();
  // 性能批 P1:只有今天的行会被计入,下界取本地今天 0 点 —— 旧月份整份跳过,结果与整读逐条判日相同。
  await forEachUsageRow(usageRangeLowerMs('today', now), row => {
    if (!row || (keep && !keep(row)) || dayKeyOf(row.tsMs) !== today || row.costTrusted === false) return;
    const value = Number(row.cost), currency = row.currency || '';
    if (Number.isFinite(value)) sums.set(currency, (sums.get(currency) || 0) + value);
  });
  let top = { cost: 0, currency: '' };
  for (const [currency, sum] of sums) if (sum > top.cost) top = { cost: Math.round(sum * 1e6) / 1e6, currency };
  return top;
}
// 视图:字段在构造时一次定形(defineProperty 之后再挂字段会让 V8 把对象降成字典模式,每行十几次读写全变慢);
// ts 走原型上的 getter,按需拼规范串。tsRaw:只有原值不是 toISOString 规范写法时才有值(回退路径下恒为原值)——
// 需要原样回显 ts 的地方(看板 byModel.lastAt)用 tsRaw ?? 规范串,免得每行都拼一次串。
class UsageRowView {
  constructor() {
    this.tsMs = 0; this.tsRaw = undefined;
    this.inTok = 0; this.outTok = 0; this.cachedInTok = 0; this.cost = 0;
    this.costTrusted = true; this.estimated = false;
    this.sessionId = undefined; this.engine = undefined; this.provider = undefined; this.model = undefined;
    this.currency = undefined; this.kind = undefined; this.note = undefined;
  }
  get ts() { return this.tsRaw !== undefined ? this.tsRaw : new Date(this.tsMs).toISOString(); }
}
// 自 seq 之后账本变过哪些会话(先刷新一次缓存)。seq 为 null / 早于日志下限 → all。返回的 seq 是刷新之后的当前序号。
async function usageLedgerChangesSince(seq) {
  if (usageLedgerCacheDisabled()) return { seq: 0, all: true, sessionIds: new Set() };
  try { await refreshUsageLedgerCache(); } catch { /* 刷新失败:按当前已知的回答 */ }
  const current = usageLedgerCache.changeSeq;
  if (seq == null || !Number.isFinite(seq) || seq < usageLedgerCache.changeFloor) return { seq: current, all: true, sessionIds: new Set() };
  const sessionIds = new Set();
  let all = false;
  for (const entry of usageLedgerCache.changeLog) {
    if (entry.seq <= seq) continue;
    if (entry.all) { all = true; break; }
    for (const id of entry.ids) sessionIds.add(id);
  }
  return { seq: current, all, sessionIds };
}
function usageLedgerCacheStats() {
  let rows = 0, residentBytes = 0;
  for (const entry of usageLedgerCache.months.values()) { rows += entry.cols.n; residentBytes += entry.cols.cap * USAGE_CACHE_ROW_BYTES; }
  return { ...usageLedgerCache.stats, months: usageLedgerCache.months.size, rows, residentBytes, dictSize: usageLedgerCache.dict.length };
}
// Aggregate the ledger for a range into the /api/usage/summary shape. costsByCurrency holds ONLY trusted,
// non-plan-based costs; planBasedTurns counts turns whose cost is plan-based/notional (surfaced separately).
// Dimensions: engine / provider / session / day / model (117x-M1 added byModel; see its comment in the loop).
async function buildUsageSummary(range) {
  const config = await readConfig().catch(() => ({}));
  const now = Date.now();
  // provider/source id -> display label (native providers + Claude direct + known Claude endpoints).
  const labels = new Map([['claude-cli', 'Claude CLI (Anthropic)']]);
  for (const p of (Array.isArray(config.providers) ? config.providers : [])) if (p && p.id) labels.set(String(p.id), String(p.label || p.id));
  for (const p of CLAUDE_ENDPOINT_PRESETS) if (p && p.id) labels.set(String(p.id), String(p.label || p.id));
  // session id -> title from the lightweight metadata index (no full-session scan).
  const titles = new Map();
  // 128f-⑧(Brief §4.2 第 22 条后半):修前直读盘上索引 —— 索引写是去抖 ~200 ms 的,刚改名的会话在这一窗里还是旧标题。
  // 与 listSessions 同一个叠法:盘上 → 在飞 → 排队(新的在后,墓碑删掉)。
  try {
    const idx = await readSessionIndex();
    const merged = overlayUnflushedSessionIndex(new Map((Array.isArray(idx) ? idx : []).filter(e => e && e.id).map(e => [String(e.id), e])));
    for (const [id, e] of merged) titles.set(String(id), (e && e.title) || '');
  } catch { /* index optional */ }

  const addCost = (bucket, cur, cost) => { bucket[cur] = (bucket[cur] || 0) + cost; };
  const totals = { inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, subagentTurns: 0, auxCalls: 0, estimatedTurns: 0, planBasedTurns: 0, costsByCurrency: {} };
  const byEngine = new Map(), byProvider = new Map(), bySession = new Map(), byDay = new Map(), byModel = new Map();
  const dayKeyOf = usageDayKeyMemo();
  const modelKeys = new Map();   // eng -> pid -> mid -> JSON 键(每个三元组只 stringify 一次)
  const modelKeyOf = (eng, pid, mid) => {
    let byPid = modelKeys.get(eng); if (!byPid) modelKeys.set(eng, byPid = new Map());
    let byMid = byPid.get(pid); if (!byMid) byPid.set(pid, byMid = new Map());
    let key = byMid.get(mid); if (key === undefined) byMid.set(mid, key = JSON.stringify([eng, pid, mid]));
    return key;
  };

  await forEachUsageRow(usageRangeLowerMs(range, now), r => {
    const inTok = Number(r.inTok) || 0, outTok = Number(r.outTok) || 0, cachedInTok = Math.min(inTok, Number(r.cachedInTok) || 0);
    const cost = Number(r.cost), cur = (typeof r.currency === 'string' && r.currency) ? r.currency : null;
    const trusted = r.costTrusted !== false;
    const hasCost = trusted && cur && Number.isFinite(cost);
    totals.inTok += inTok; totals.outTok += outTok; totals.cachedInTok += cachedInTok; totals.turns += 1;
    if (r.kind === 'subagent') totals.subagentTurns += 1; // v1.4-OSS 用量看板(补): DAG/子代理回合独立计数
    if (r.kind === 'aux') totals.auxCalls += 1; // v1.4-OSS 用量看板(补): 辅助调用(压缩/起草等)独立计数
    if (r.estimated === true) totals.estimatedTurns += 1;
    if (!trusted) totals.planBasedTurns += 1;
    if (hasCost) addCost(totals.costsByCurrency, cur, cost);
    const eng = r.engine === 'claude' ? 'claude' : 'openai';
    let em = byEngine.get(eng); if (!em) byEngine.set(eng, em = { engine: eng, inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, planBasedTurns: 0, costsByCurrency: {} });
    em.inTok += inTok; em.outTok += outTok; em.cachedInTok += cachedInTok; em.turns += 1; if (!trusted) em.planBasedTurns += 1; if (hasCost) addCost(em.costsByCurrency, cur, cost);
    const pid = String(r.provider || '');
    let pm = byProvider.get(pid); if (!pm) byProvider.set(pid, pm = { provider: pid, label: labels.get(pid) || pid, inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, planBasedTurns: 0, costsByCurrency: {} });
    pm.inTok += inTok; pm.outTok += outTok; pm.cachedInTok += cachedInTok; pm.turns += 1; if (!trusted) pm.planBasedTurns += 1; if (hasCost) addCost(pm.costsByCurrency, cur, cost);
    const sid = String(r.sessionId || '');
    let sm = bySession.get(sid); if (!sm) bySession.set(sid, sm = { sessionId: sid, title: titles.get(sid) || '', inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, planBasedTurns: 0, costsByCurrency: {} });
    sm.inTok += inTok; sm.outTok += outTok; sm.cachedInTok += cachedInTok; sm.turns += 1; if (!trusted) sm.planBasedTurns += 1; if (hasCost) addCost(sm.costsByCurrency, cur, cost);
    const tsMs = r.tsMs;
    const dk = dayKeyOf(tsMs);
    let dm = byDay.get(dk); if (!dm) byDay.set(dk, dm = { date: dk, inTok: 0, outTok: 0, cachedInTok: 0, costsByCurrency: {} });
    dm.inTok += inTok; dm.outTok += outTok; dm.cachedInTok += cachedInTok; if (hasCost) addCost(dm.costsByCurrency, cur, cost);
    // 117x-M1: byModel. Keyed by the (engine, provider, model) TRIPLE, not by model id alone: the same id can be
    // served by two providers, and collapsing them would force us to invent one provider/engine for the entry.
    // Rows whose `model` is empty are SKIPPED entirely (NOT bucketed into a "未记录模型" group): byModel exists to
    // drive the model selector's 常用置顶/副行, and an entry with no id can neither be selected nor pinned — 设计页
    // §11.17.7 ④ spells it out: 「把 model 字段删掉 -> 该条不进 byModel 而不是记成空串」. Consequence (and the
    // invariant its lock pins): sum(byModel.turns) === sum(byEngine.turns) - (rows carrying an empty model).
    // Everything else reuses the exact same 口径 as the four dimensions above (addCost/roundB/finishGroup), so a
    // model entry's planBased flag and costsByCurrency mean precisely what a provider entry's do.
    const mid = String(r.model || '');
    if (mid) {
      const mk = modelKeyOf(eng, pid, mid); // JSON-array key: unambiguous whatever characters an id carries
      let mm = byModel.get(mk);
      if (!mm) byModel.set(mk, mm = { model: mid, provider: pid, label: labels.get(pid) || pid, engine: eng, inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, planBasedTurns: 0, costsByCurrency: {}, lastAt: '', lastMs: 0, lastTsRaw: undefined });
      mm.inTok += inTok; mm.outTok += outTok; mm.cachedInTok += cachedInTok; mm.turns += 1; if (!trusted) mm.planBasedTurns += 1; if (hasCost) addCost(mm.costsByCurrency, cur, cost);
      // lastAt = the ts of this group's MOST RECENT ledger row, kept as that row's own ISO string so it reads
      // exactly like the `ts` on the line it came from (设计页 §11.17.2「常用」按最近一次使用时间排序). A row whose
      // ts does not parse is ignored FOR lastAt ONLY — it still counts in this entry's tokens/turns — so lastAt can
      // never become 'Invalid Date'/NaN; a group with no parseable ts at all keeps the empty string. (readUsageRows
      // already drops unparseable-ts rows before we get here, so this is defence in depth, not a live path.)
      // 性能批 P1:只记最大时刻与那一行的原串(没有原串 = 规范写法),收尾再成串 —— 与逐行 String(r.ts) 结果相同。
      if (Number.isFinite(tsMs) && tsMs > mm.lastMs) { mm.lastMs = tsMs; mm.lastTsRaw = r.tsRaw; }
    }
  });
  // Round every currency bucket to 6 dp to shed binary-float noise (0.30000000000000004 -> 0.3), and derive a
  // per-entry planBased flag: true ONLY when the entry has plan-based turns AND no trusted cost to show (so a
  // mixed entry that still has a real cost keeps showing it, and the front-end can honestly badge 计划内计费).
  const round6 = n => Math.round((Number(n) || 0) * 1e6) / 1e6;
  const roundB = b => { for (const k of Object.keys(b)) b[k] = round6(b[k]); return b; };
  const finishGroup = m => { roundB(m.costsByCurrency); m.planBased = m.planBasedTurns > 0 && Object.keys(m.costsByCurrency).length === 0; };
  roundB(totals.costsByCurrency);
  for (const m of byEngine.values()) finishGroup(m);
  for (const m of byProvider.values()) finishGroup(m);
  for (const m of bySession.values()) finishGroup(m);
  for (const m of byModel.values()) finishGroup(m); // same 口径 as the three groups above, deliberately not a second one
  for (const m of byDay.values()) roundB(m.costsByCurrency);

  // Budget: CURRENT local month's TRUSTED spend in the budget currency (independent of `range`).
  let budget = null;
  const ub = config.usageBudget;
  if (ub && typeof ub === 'object' && Number(ub.monthly) > 0 && typeof ub.currency === 'string' && ub.currency) {
    const spent = Object.assign(Object.create(null), { [ub.currency]: 0 });   // 按币种各记各的:预算只算自己的币种,别的不换算、单列出来
    await forEachUsageRow(usageRangeLowerMs('month', now), r => { const c = Number(r.cost); if (r.costTrusted !== false && Number.isFinite(c) && c && typeof r.currency === 'string' && r.currency) spent[r.currency] = (spent[r.currency] || 0) + c; });
    const { [ub.currency]: own, ...uncounted } = roundB(spent);
    budget = { monthly: Number(ub.monthly), currency: ub.currency, spentThisMonth: own, uncounted };
  }
  return {
    ok: true, range, totals,
    byEngine: [...byEngine.values()],
    byProvider: [...byProvider.values()],
    // 117x-M1: most-recently-used first (lastAt desc), then busier first, then model id — a total order, so the
    // payload never silently depends on Map insertion order. NOT sliced, unlike bySession: the selector shows a
    // 「上次用 · 共 M 回合」副行 for EVERY model it lists, and a slice would both starve that副行 and break the
    // sum(byModel.turns) === sum(byEngine.turns) - empty-model-rows invariant. lastMs is scratch, stripped here.
    byModel: [...byModel.values()]
      .sort((a, b) => (b.lastMs - a.lastMs) || (b.turns - a.turns) || (a.model < b.model ? -1 : (a.model > b.model ? 1 : 0)))
      .map(({ lastMs, lastTsRaw, ...rest }) => ({ ...rest, lastAt: lastMs > 0 ? String(lastTsRaw !== undefined ? lastTsRaw : new Date(lastMs).toISOString()) : rest.lastAt })),
    bySession: [...bySession.values()].sort((a, b) => (b.inTok + b.outTok) - (a.inTok + a.outTok)).slice(0, 20),
    byDay: [...byDay.values()].sort((a, b) => a.date < b.date ? -1 : (a.date > b.date ? 1 : 0)),
    budget,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// 第 121 波 K2a(34 号文 §6.1;27 号文 `:20` 预告的那一步):进程内事件总线。
//
// 为什么住在 00-boot:它的订阅者(13r-event-stream.js)排在最后,而生产者散落在 02/04/05/09/13i/13q
// —— 总线必须比【所有】生产者都早,生产者才只需要一条后向引用。00-boot 是全仓第一个模块,且每一个
// 生产者所在模块对它的依赖边【本来就存在】(见 docs/architecture/module-dependency-graph.json),
// 所以这一步一条新边都不加,forwardEdges 不动。
//
// 三条纪律:
//   ① 零订阅者时 emit 是 no-op,且【永不抛】—— 观察面绝不反噬写路径(同 logEvent 的口径);
//   ② 订阅者自己抛的异常就地吞掉并继续派给下一个,一个坏订阅者不许拖垮生产者;
//   ③ 总线【不落盘、不持久化、不跨进程】。它只是「谁写了什么」到「谁想知道」之间的一条线,
//      重启即空;任何需要重启后还在的事实都必须另有落盘的权威源(会话头/NDJSON)。
const RUYI_EVENT_SUBSCRIBERS = new Set();
const RUYI_EVENTS = {
  // 返回退订函数(约定同 DOM/Node 的 off 语义:重复退订无副作用)。
  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    RUYI_EVENT_SUBSCRIBERS.add(fn);
    return () => { RUYI_EVENT_SUBSCRIBERS.delete(fn); };
  },
  emit(name, payload) {
    if (!RUYI_EVENT_SUBSCRIBERS.size) return;           // 纪律①:零订阅者 = 零开销
    for (const fn of RUYI_EVENT_SUBSCRIBERS) {
      try { fn(String(name || ''), payload); } catch { /* 纪律②:订阅者的错不许回流到写路径 */ }
    }
  },
  subscriberCount() { return RUYI_EVENT_SUBSCRIBERS.size; },
};
// 事件流模块(13r-event-stream.js)的延迟绑定命名空间 —— 先例是 06i 的 StewardHooks 与 06c 的
// AgentLoopHooks。13-http-router.js 排在 13r 【之前】,直接写 handleEventStreamRoutes 会是一条
// 新前向边;它只写 `EventStreamHooks.handleApiRoutes`(13 → 00-boot 是既有后向边),13r 加载时
// Object.assign 填充实现。未填充(理论上不可能)时那一行是无操作。
const EventStreamHooks = {};

// ── 迁移中心(56 号文 §3,W2):其它 Agent CLI 的家目录 + 如意包根判定 + 安装登记表 ─────────────────
// 迁移中心的实现住在 13u-migration-center.js(零入边);13b 的路由经这张表迟绑定调进去(13b → 00-boot 是
// 既有后向边),与 EventStreamHooks 同款。未填充时路由回 503,不会误走别的分支。
const MigrationHooks = {};

// 子代理的记忆核心胶囊(走查 #15)的延迟绑定口。08-agent-runs 要在子代理系统提示里放用户的核心偏好,但直接引 06d 的
// resolveMemoryPreflight / buildMemoryConflictMap 会给 08 添一条【环内】新边(06d 已在那个强连通分量里,依赖图的环债上限不许涨)。
// 所以 08 只读 `SubAgentMemoryHooks.coreSnapshot`(08 → 00-boot 是既有后向边),由 09-workflow 加载时 Object.assign 填实现
// (09 本来就依赖 06d)。未填充时调用方当「没有胶囊」处理,子任务照跑。契约:coreSnapshot({ parentSession, workingDir, task, config })
// → Promise<{ entries: 已激活核心条目[], conflicts: Map|null }>,绝不抛(调用方也 try 包着)。
const SubAgentMemoryHooks = {};
// 子工作区(12b-agent-sub-workspaces.js)的延迟绑定口：08 / 09 / 13d 只经它调进去，12b 零入边，不进依赖环。
const SubWorkspaceHooks = {};

// Late internal MCP adapters keep capability/CLI business owners outside the runtime module cycle.
const InternalMcpHooks = {};
const CliBusinessHooks = {};

// 其它 Agent CLI 的用户级目录。一律在【调用时】按 os.homedir() 与各家的覆盖变量解析(不缓存):测试把
// USERPROFILE/HOME 指到临时家,这里立刻跟着走 —— 这就是「测试绝不碰真机家目录」的那一道闸。
//   Claude Code:~/.claude 与 ~/.claude.json;Codex:$CODEX_HOME,缺省 ~/.codex;
//   Kimi Code:$KIMI_CODE_HOME,缺省 ~/.kimi-code(3.3 写它时用的同一口径);Gemini CLI:~/.gemini。
function agentCliHomes() {
  const home = os.homedir();
  return {
    home,
    claude: path.join(home, '.claude'),
    claudeJson: path.join(home, '.claude.json'),
    codex: String(process.env.CODEX_HOME || '').trim() || path.join(home, '.codex'),
    kimi: String(process.env.KIMI_CODE_HOME || '').trim() || path.join(home, '.kimi-code'),
    gemini: path.join(home, '.gemini'),
  };
}

// 给人看的路径:家目录前缀写成 ~(只影响显示,不参与任何判定)。
function tildePath(p) {
  const s = String(p || '');
  const home = os.homedir();
  if (!home || !s) return s;
  const a = process.platform === 'win32' ? s.toLowerCase() : s;
  const h = process.platform === 'win32' ? home.toLowerCase() : home;
  if (a === h) return '~';
  if (a.startsWith(h) && (s[home.length] === '\\' || s[home.length] === '/')) return '~' + s.slice(home.length).replace(/\\/g, '/');
  return s;
}

// 路径比较键:resolve + 去尾分隔符;Windows 下大小写不敏感。
function samePathKey(p) {
  let s = path.resolve(String(p || ''));
  if (process.platform === 'win32') s = s.toLowerCase();
  return s.length > 3 ? s.replace(/[\\/]+$/, '') : s;
}

// 如意包根标记:<root>/app/server.js 是文件,且 <root>/package.json 的 name 是 ruyi-workbench 或
// <root>/Start-Workbench.cmd 在。两条都要:只有 app/server.js 的目录可能是别的 Node 项目。
// 返回 { root, version } 或 null。只读、从不抛。
function ruyiPackageInfo(dir) {
  try {
    const root = path.resolve(String(dir || ''));
    if (!fs.statSync(path.join(root, 'app', 'server.js')).isFile()) return null;
    let named = false; let version = '';
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      named = Boolean(pkg && pkg.name === 'ruyi-workbench');
      if (pkg && typeof pkg.version === 'string') version = pkg.version.slice(0, 40);
    } catch { /* 没有或坏的 package.json:只能靠启动脚本认 */ }
    if (!named && !fs.existsSync(path.join(root, 'Start-Workbench.cmd'))) return null;
    return { root, version };
  } catch { return null; }
}

// 从一个绝对路径沿祖先链往上找【最近】的如意包根(最多 12 层)。不全盘扫描、不列举任何目录。
// 最近优先:源码树 ruyi-workbench/ 下的 dist/Ruyi-vX 是另一个包,应认成 dist/Ruyi-vX 而不是外层。
// cache(可选 Map)按目录键记忆结果,一次扫描里同一棵树只 stat 一遍。
function findRuyiPackageRootFor(p, cache) {
  const raw = String(p || '').trim();
  if (!raw || !path.isAbsolute(raw)) return null;
  let dir = path.resolve(raw);
  const seen = [];
  for (let i = 0; i < 12; i++) {
    const key = samePathKey(dir);
    if (cache && cache.has(key)) { const hit = cache.get(key); for (const k of seen) cache.set(k, hit); return hit; }
    seen.push(key);
    const info = ruyiPackageInfo(dir);
    if (info) { if (cache) for (const k of seen) cache.set(k, info); return info; }
    const parent = path.dirname(dir);
    if (!parent || parent === dir) break;
    dir = parent;
  }
  if (cache) for (const k of seen) cache.set(k, null);
  return null;
}

// 安装登记表 <data>/install-registry.json:每个启动过的包一行
//   { packageRoot, version, launchMode, firstSeenAt, lastLaunchedAt, pid }
// 所有包共用同一个数据根(dataRoot()),所以「本机都有哪些包启动过」只能记在这里。只记账、不做决定。
const INSTALL_REGISTRY_SCHEMA = 1;
const INSTALL_REGISTRY_MAX = 64;
function installRegistryPath() { return path.join(paths.data, 'install-registry.json'); }
function readInstallRegistry() {
  try {
    const raw = safeJsonParse(fs.readFileSync(installRegistryPath(), 'utf8'), null);
    const rows = raw && Array.isArray(raw.packages) ? raw.packages : [];
    const packages = [];
    const seen = new Set();
    for (const r of rows) {
      if (!r || typeof r.packageRoot !== 'string' || !path.isAbsolute(r.packageRoot)) continue;
      const key = samePathKey(r.packageRoot);
      if (seen.has(key)) continue;
      seen.add(key);
      packages.push({
        packageRoot: path.resolve(r.packageRoot),
        version: typeof r.version === 'string' ? r.version.slice(0, 40) : '',
        launchMode: typeof r.launchMode === 'string' ? r.launchMode.slice(0, 16) : '',
        firstSeenAt: typeof r.firstSeenAt === 'string' ? r.firstSeenAt.slice(0, 40) : '',
        lastLaunchedAt: typeof r.lastLaunchedAt === 'string' ? r.lastLaunchedAt.slice(0, 40) : '',
        pid: Number.isInteger(r.pid) && r.pid > 0 ? r.pid : 0,
      });
    }
    return { schema: INSTALL_REGISTRY_SCHEMA, packages };
  } catch { return { schema: INSTALL_REGISTRY_SCHEMA, packages: [] }; }
}
// 本包这次启动:登记(或刷新)一行。失败只吞掉 —— 登记表是旁路账,绝不挡启动。
async function recordInstallLaunch(launchMode) {
  try {
    const reg = readInstallRegistry();
    const root = path.resolve(externalRoot());
    const key = samePathKey(root);
    const now = nowIso();
    let row = reg.packages.find(r => samePathKey(r.packageRoot) === key);
    if (!row) { row = { packageRoot: root, firstSeenAt: now }; reg.packages.push(row); }
    row.version = VERSION;
    row.launchMode = String(launchMode || '').slice(0, 16);
    row.lastLaunchedAt = now;
    row.pid = process.pid;
    // 目录已不在的行顺手剔掉(老包被用户手动删了);按最近启动倒序,封顶。
    const packages = reg.packages
      .filter(r => samePathKey(r.packageRoot) === key || fs.existsSync(r.packageRoot))
      .sort((a, b) => String(b.lastLaunchedAt || '').localeCompare(String(a.lastLaunchedAt || '')))
      .slice(0, INSTALL_REGISTRY_MAX);
    await fsp.mkdir(paths.data, { recursive: true });
    await atomicWriteJson(installRegistryPath(), { schema: INSTALL_REGISTRY_SCHEMA, updatedAt: now, packages });
    return { ok: true, packageRoot: root };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
}

const SessionFullTextHooks = {};
const SemanticRuntimeHooks = {};
const MemorySemanticHooks = {};
const ObservationRecoveryHooks = {};

// 150 号文 S1:语义层失败分两类。守卫类(撤权、取消、会话/库 stale、privacy.*、work_data*、执行权)必须原样
// 交给回合主人;其余一切从语义层抛出的异常只代表「语义不可用」,调用方退回自己的关键词基线并标
// semantic.status:'unavailable'。调用方交给语义层的回验回调要先经 SemanticFailurePolicy.guard 包一层:回调里抛出的
// 任何东西都记为守卫失败(它们是调用方自己的权威复核,码各不相同,不能靠前缀猜)。
const SemanticFailurePolicy = (() => {
  const marked = new WeakSet();
  const isObject = value => !!value && (typeof value === 'object' || typeof value === 'function');
  function isGuard(error) {
    if (isObject(error) && (marked.has(error) || error.memorySemanticGuardFailure === true || error.name === 'AbortError')) return true;
    const code = String(error?.code || ''), message = String(error?.message || '');
    return /^(?:ABORT_ERR|work_data|privacy[._]|SESSION_EXECUTION|STEWARD_TURN_CANCELLED)/.test(code)
      || /^memory_semantic\.(?:guard_failed|stale|aborted)$/.test(code)
      || /^(?:memory_semantic\.(?:guard_failed|stale|aborted)|semantic\.aborted)$/.test(message);
  }
  // 只有「真 Error(跨 realm 也认)、信号没取消、不是守卫」才降级;冻结哨兵、裸值等非 Error 抛出物一律原样上抛。
  function degradable(error, signal) {
    return isObject(error) && Object.prototype.toString.call(error) === '[object Error]' && signal?.aborted !== true && !isGuard(error);
  }
  function guard(fn) {
    if (typeof fn !== 'function') return fn;
    return async (...args) => {
      try { return await fn(...args); } catch (error) { if (isObject(error)) marked.add(error); throw error; }
    };
  }
  return Object.freeze({ isGuard, degradable, guard });
})();
