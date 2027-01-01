'use strict';
// 权限请求的「人话」——工作台权限弹窗（interaction-prompts.js）与管家「事项待决」（steward-decisions.js）共用这一份。
// 体验走查 #12：修前弹窗正文是「file_write」＋ 整段 JSON 参数 —— 那是给程序员看的。先用一句人话说清
// 「要干什么、对哪个文件」，要写入的内容给个预览；原始工具名与 JSON 收进「技术详情」。
// 3.1 走查（事项待决）：管家页那一侧修前只印「权限请求 powershell_run」与 JSON，弹窗里的「⚠ 无法自动撤销」也没有。
// 两处若各写一份人话，迟早一处说「删除文件」一处说「file_delete」—— 所以搬进这片纯叶子：零 DOM、零状态，
// 翻译函数 t 与工具动词 humanizeToolName 都由调用方递进来（弹窗用自己域里那一个，管家页经组合根注入同一个）。
import { fileBasename } from './util.js';
import { tCount as countedText, getLocale } from './i18n.js';
import { motionCard } from './motion-card.js';
import { fileNote, fileWarning, needsFileDetails, reviewedFiles } from './permission-files.js';

export const PERMISSION_PREVIEW_MAX_LINES = 12;
// 预览再加一道字数顶：一行几万字的命令不该把清单撑成一整屏（按码点截，不劈开代理对）。
export const PERMISSION_PREVIEW_MAX_CHARS = 4000;
export const PERMISSION_HEADLINE_MAX_CHARS = 120;

// Tier badge visuals — read 绿 / edit 黄 / exec 红。前端不从工具名反推档位：服务端在 permission_request
// 事件与待决条目上都带 `tier`。
const TIER_META = Object.freeze({
  read: Object.freeze({ labelKey: 'permission.read', cls: 'read' }),
  edit: Object.freeze({ labelKey: 'permission.edit', cls: 'edit' }),
  exec: Object.freeze({ labelKey: 'permission.execute', cls: 'exec' }),
});
export function permissionTier(tier) { return Object.hasOwn(TIER_META, tier) ? tier : 'exec'; }
export function permissionTierMeta(tier, t) {
  const meta = TIER_META[permissionTier(tier)];
  return { ...meta, label: t(meta.labelKey) };
}

// 127 波 2-quater B2：管家「永久豁免」的类别键 → 人话键。表内写死七个（与 06i STEWARD_EXEMPT_CATEGORY_LABELS
// 同一组键）：t() 是扁平查找，拼出来的键不在表里会渲染成 [key]，所以不拼键；表外的类别原样显示机器键（诚实兜底）。
// 行动流水（steward-settings.js）与事项待决共用这一张。
export const STEWARD_EXEMPT_CATEGORY_KEYS = Object.freeze({
  delete_data: 'settings.steward.decisions.exemptCategory.deleteData',
  system_change: 'settings.steward.decisions.exemptCategory.systemChange',
  install: 'settings.steward.decisions.exemptCategory.install',
  outbound_send: 'settings.steward.decisions.exemptCategory.outboundSend',
  push_remote: 'settings.steward.decisions.exemptCategory.pushRemote',
  close_program: 'settings.steward.decisions.exemptCategory.closeProgram',
  spend_money: 'settings.steward.decisions.exemptCategory.spendMoney',
});
export function stewardExemptCategoryLabel(category, t) {
  const key = STEWARD_EXEMPT_CATEGORY_KEYS[String(category || '')];
  return typeof key === 'string' ? t(key) : String(category || '');
}

// ownFolder（服务端给的事实）：这次调用交给随包组件，只写它自己的文件夹。没有它就不替同名的别家组件说这句话。
const BUNDLED_TOOL = /^(?:toolbox_voice__|mcp__toolbox-voice__)(voice_[a-z]+)$/;
export const bundledToolName = name => BUNDLED_TOOL.exec(String(name || ''))?.[1] || '';
// 弹窗上的动词：名字像随包组件、服务端却没认，就照原样显示，不替别家的程序说「配音」。
export const permissionVerb = (tool, { humanizeToolName, ownFolder = false }) => {
  if (ownFolder) return humanizeToolName('toolbox_voice__' + String(tool || '').split('__').pop());
  return bundledToolName(tool) ? String(tool) : humanizeToolName(tool);
};

// 换行不只 \n 一种：\r、U+2028、U+2029、U+0085 都会让后半句变成另一条命令。
const LINE_BREAK = /\r\n|[\n\r\u0085\u2028\u2029]/;
const splitLines = value => String(value ?? '').split(LINE_BREAK);
// 控制字符、改变书写方向的和零宽的字符都写成码位 —— 折掉或照原样吐出去，屏上看到的就不是要跑的那一句。
export const visibleText = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,
  c => '⟨U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '⟩');
const oneLine = value => visibleText(splitLines(String(value ?? '').trim()).join(' ⏎ ')).replace(/\s+/g, ' ').trim();
const fileLine = value => visibleText(splitLines(value).join(' ⏎ '));

// 会执行一段文字的几种工具：屏上要看得见那段文字本身。
const COMMAND_TOOLS = Object.freeze({ powershell_run: 'command', Bash: 'command', PowerShell: 'command', script_run: 'code', shell_start: 'command', shell_send: 'input' });
// 把一个网址或一句查询发到网上去的工具：问的就是「这一串要不要发出去」，所以那一串也得看得见。带 mcp__xx__ 前缀的同样是它。
// 只收除了这一串再没有别的内容会发出去的：http_request 与各家的 fetch 还可能带方法和正文，它们照旧看技术详情。
const WEB_TOOLS = Object.freeze({ web_fetch: 'url', WebFetch: 'url', FetchURL: 'url', browser_open: 'url', web_search: 'query', WebSearch: 'query' });
const webField = tool => { const bare = String(tool || '').replace(/^.*__/, ''); return Object.hasOwn(WEB_TOOLS, bare) ? WEB_TOOLS[bare] : ''; };
const siteOf = text => { try { return new URL(text.trim()).host; } catch { return ''; } };
// 代叫工具（tool_invoke_*，经命令行引擎来时带前缀）：真正要跑的是参数里点名的那一个，对它点一次头不能算到下一次头上。
export const isToolProxy = tool => /(?:^|__)tool_invoke_/.test(String(tool || ''));
// 对这一条点的头，能不能也算到别的请求头上。执行档的、带着大段数据往外发的、服务端说每次都要问的（写到工作文件夹外面）都不行。
export const consentSpreads = payload => permissionTier(payload?.tier) !== 'exec' && payload?.carriesData !== true && payload?.alwaysAsk !== true;
// 「这条线程里不再问我」作不作数：代叫的也不行，点过一次头，同一档里不相干的目标就都放行了。
export const consentLasts = payload => !isToolProxy(payload?.toolName) && consentSpreads(payload);
export const isCommandTool = tool => Object.hasOwn(COMMAND_TOOLS, tool) || webField(tool) !== '';
// 这些字段屏上有（下面那句话、预览或文件夹），或者不改变会发生什么。别的字段一旦有值，就不能说「全在这里了」。
const TOLD_FIELDS = Object.freeze({
  powershell_run: ['command', 'cwd', 'timeoutMs', 'description'], script_run: ['language', 'code', 'cwd', 'timeoutMs', 'description'],
  shell_start: ['command', 'cwd', 'timeoutMs', 'name'],
});

const winPath = value => String(value || '').trim().replace(/\//g, '\\');
const samePlace = (a, b) => { const plain = v => winPath(v).replace(/\\+$/, '').toLowerCase(); return plain(a) === plain(b); };
const folderOf = value => { const p = winPath(value), at = p.lastIndexOf('\\'); return at < 0 ? '' : at === 2 && p[1] === ':' ? p.slice(0, 3) : p.slice(0, at); };
// 这一步在哪个文件夹：就是线程自己的文件夹时不说（回空串），不知道线程在哪儿时照说。
export function permissionFolder(tool, input, threadFolder = '') {
  const i = input && typeof input === 'object' ? input : {};
  const at = isCommandTool(tool) ? i.cwd : tool === 'file_move' || tool === 'file_copy' ? folderOf(i.items ? i.items.length === 1 && i.items[0]?.from : i.from) : folderOf(i.path || i.dest);
  const folder = typeof at === 'string' ? at.trim() : '';
  return !folder || folder === '.' || threadFolder && samePlace(folder, threadFolder) ? '' : visibleText(splitLines(folder).join(' ⏎ '));
}

// 只认得的几种给人话；认不出的回 null，正文照旧只有人话动词＋技术详情（不编造）。
export function permissionPlainSummary(tool, input, { t, humanizeToolName = name => String(name || ''), ownFolder = false } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const file = p => fileBasename(String(p || '')) || String(p || '');
  const lineCount = text => { const v = String(text ?? '').replace(/\r?\n$/, ''); return v ? splitLines(v).length : 0; };   // 末尾那个换行不算一行
  const own = ownFolder ? String(tool || '').split('__').pop() : '';   // 服务端认过的随包组件：前缀撞名时会带短哈希，只看工具自己的名字
  if (own === 'voice_generate' && Array.isArray(i.lines)) {
    const lines = i.lines.map(l => typeof l === 'string' ? l : [l?.speaker, l?.text].filter(Boolean).join(': '));
    return { text: t(lines.length === 1 ? 'permission.plain.voice.one' : 'permission.plain.voice.other', { count: lines.length }), preview: lines.join('\n') };
  }
  if (own === 'voice_cancel') return { text: t('permission.plain.voiceStop'), preview: '' };
  if (tool === 'retry_node' && i.to) {
    const route = r => [r?.engine, r?.provider, r?.model].filter(Boolean).join(' / ');
    const details = Array.isArray(i.routes) ? i.routes.map(r => [r?.nodeId, r?.toolTier, route(r)].filter(Boolean).join(' · ')) : [];
    const nodes = details.length ? details.join('\n') : Array.isArray(i.reset) ? i.reset.join(', ') : '';
    return { text: t('permission.plain.retryNode', { node:i.nodeId, from:route(i.from), to:route(i.to) }),
      preview: [nodes, i.taskAmend].filter(Boolean).join('\n') };
  }
  if (tool === 'orchestrate_agents' && Array.isArray(i.providers)) return { text: t('permission.plain.helperProvider', { provider: i.providers.join(', ') }), preview: (Array.isArray(i.nodes) ? i.nodes : []).map(n => [n?.id, n?.provider, n?.model, n?.toolTier, n?.task].filter(Boolean).join(' · ')).join('\n') };
  if (tool === 'file_write' && i.path) return { text: t('permission.plain.write', { file: file(i.path), lines: lineCount(i.content) }), preview: String(i.content ?? '') };
  if (tool === 'file_edit' && i.path) return { text: t('permission.plain.edit', { file: file(i.path) }), preview: i.newText != null ? String(i.newText) : '' };
  if (tool === 'file_delete') return i.path && !i.paths ? { text: t(i.recursive ? 'look.ask.delete.whole' : 'permission.plain.delete', { file: fileLine(file(i.path)) }), preview: '' } : null;
  if (tool === 'file_move' || tool === 'file_copy') {
    const item = i.items ? i.items.length === 1 && i.items[0] : i;
    return item?.from && item.to ? { text: t(tool === 'file_move' ? 'permission.plain.move' : 'permission.plain.copy', { from: file(item.from), to: String(item.to) }), preview: '' } : null;
  }
  if (['powershell_run', 'Bash', 'PowerShell'].includes(tool) && i.command) return { text: t('permission.plain.command'), preview: String(i.command) };
  if (tool === 'shell_start') return { text: t(i.command ? 'permission.plain.shellRun' : 'permission.plain.shellStart'), preview: String(i.command || '') };
  if (tool === 'shell_send' && i.input) return { text: t('permission.plain.shellSend', { shell: visibleText(i.shellId || '') }), preview: String(i.input) };
  if (tool === 'script_run' && i.code) return { text: t('permission.plain.script', { language: String(i.language || '') }), preview: String(i.code) };
  if (tool === 'motion_build') return { text: t('permission.plain.motionBuild', { file: file(i.dest) }), preview: String(i.path || '') };
  if (tool === 'media_generate') return { text: t('permission.plain.generateMedia', { file: file(i.dest) }), preview: String(i.prompt || i.taskId || '') };
  if (tool === 'http_download' && i.url) return { text: t('permission.plain.download', { url: String(i.url), file: file(i.dest) }), preview: '' };
  const sent = webField(tool) ? i[webField(tool)] : '';
  if (sent && typeof sent === 'string') return { text: t('permission.plain.onFile', { verb: humanizeToolName(tool), file: clipText(oneLine(siteOf(sent) || sent), 60) }), preview: sent };
  if (i.valuesUnknown === true) return { text: t('permission.plain.valuesUnknown', { verb: humanizeToolName(tool) }), preview: String(i.request || '') };   // cards recorded for Kimi Code, which named no values
  if (i.path) return { text: t('permission.plain.onFile', { verb: humanizeToolName(tool), file: file(i.path) }), preview: '' };
  return null;
}

// 按码点截断（不劈开代理对），超出补一个省略号。
export function clipText(value, max) {
  const chars = Array.from(String(value ?? ''));
  return chars.length > max ? chars.slice(0, Math.max(0, max - 1)).join('') + '…' : chars.join('');
}

// 预览：前 PERMISSION_PREVIEW_MAX_LINES 行，多出的给一句「……还有 N 行」；再按字数顶截一次。
// whole：要跑的命令整段都给（框里可以滚动），只留一道防卡死的总量。
export function permissionPreviewText(preview, t, { whole = false } = {}) {
  const lines = splitLines(preview), most = whole ? 2000 : PERMISSION_PREVIEW_MAX_LINES;
  const head = visibleText(lines.slice(0, most).join('\n'));
  const more = lines.length > most ? '\n' + t('permission.plain.more', { count: lines.length - most }) : '';
  return clipText(head, whole ? 200000 : PERMISSION_PREVIEW_MAX_CHARS) + more;
}

// 一行标题：「执行命令：Remove-Item …」。命令、脚本用预览；文件操作保留文件名，
// 没有预览就用人话那一句；两样都没有就只给动词（认不出的工具不编造参数）。空白折成单个空格、按码点截。
export function permissionHeadline(tool, input, { t, humanizeToolName = name => String(name || ''), ownFolder = false } = {}) {
  return clipText(headlineOf(tool, input, { t, humanizeToolName, ownFolder }).text, PERMISSION_HEADLINE_MAX_CHARS);
}
function headlineOf(tool, input, { t, humanizeToolName, ownFolder }) {
  const plain = permissionPlainSummary(tool, input, { t, humanizeToolName, ownFolder });
  const command = isCommandTool(tool) && !input?.valuesUnknown && plain?.preview;
  const detail = oneLine(command || plain?.text);
  // 脚本用什么语言跑也是内容的一部分。
  const language = tool === 'script_run' && input?.language && !/^powershell$/i.test(input.language) ? ' ' + visibleText(input.language) : '';
  const verb = (permissionVerb(tool, { humanizeToolName, ownFolder }) || String(tool || '')) + language;
  return { text: !detail || !command ? detail || verb : t('decisions.permission.headline', { verb, detail }), detailed: !!detail };
}

// 为什么停下来问：删数据、关程序……，或者这一次带着大段数据往外发。弹窗、小窗、右栏与「事项待决」同一份说法。
export function permissionReasons(payload, t) {
  return [...new Set([...(payload?.exemptCategories || []), ...(payload?.carriesData === true ? ['outbound_send'] : [])])].map(key => stewardExemptCategoryLabel(key, t)).join(' · ');
}

// 动作任务里的时刻：当天只说几点，别的日子带上月日。
function clockTime(value, short) {
  const day = new Date(value);
  if (Number.isNaN(day.getTime())) return String(value);
  const clock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  return short ? day.toLocaleTimeString(getLocale(), clock) : day.toLocaleString(getLocale(), { month: 'numeric', day: 'numeric', ...clock });
}

// 小窗、右栏、对话里的卡共用的一条判据：屏上这几句是不是已经是全部内容（complete）。是，才可以就地「允许」；不是，就给「看详情」。
//   · 只读的不改东西，可撤销的改动按一下就能退回；
//   · 联网请求带着大段数据（carriesData）的那一问：永远先点开，看清是什么、发到哪儿；
//   · 其余的要整句都在：没截断、没有第二行、每个会改变结果的字段都写出来了。往开着的终端里打字不算 —— 那个终端此刻在哪个文件夹没人知道。
export function describePermission(payload, { t, tCount = countedText, humanizeToolName = name => String(name || ''), threadFolder = '', now, time = clockTime } = {}) {
  // 带着 job（动作任务的事实）的请求：说什么只看 motion-card.js，工具名和参数收进技术详情。屏上的一句从来不是全部内容。
  const card = payload?.job ? motionCard(payload.job, { t, tCount, now, time }) : null;
  if (card) {
    return {
      // brief：小窗、线程、右栏里只放得下开头；整段在对话框里。
      title: visibleText(card.title), text: visibleText(card.text), words: card.words.map(visibleText), brief: clipText(card.words.map(visibleText).join(' · '), 240), facts: card.facts.map(visibleText),
      harmless: card.harmless, warning: card.warning, sent: card.sent, folder: '', note: permissionReasons(payload, t), complete: false,
    };
  }
  const target = payload?.displayTarget || { name: payload?.toolName || '', input: payload?.input };
  const input = target.input && typeof target.input === 'object' ? target.input : {}, name = String(target.name || ''), ownFolder = payload?.ownFolder === true;
  const { text: full, detailed } = headlineOf(name, input, { t, humanizeToolName, ownFolder });
  // A generic path field cannot stand in for either end of a move or the contents of an archive.
  const pathsShown = name === 'file_move' || name === 'file_copy'
    ? typeof input.from === 'string' && typeof input.to === 'string' && full.includes(fileBasename(input.from)) && full.includes(input.to)
    : !isToolProxy(name) && !/(?:^|__)(?:file_move|file_copy|archive_zip|archive_unzip)$/.test(name);
  const pathsExact = [input.path, input.dest, input.from, input.to].every(p => typeof p !== 'string' || oneLine(p) === p);
  const whole = pathsShown && pathsExact && [...full].length < PERMISSION_HEADLINE_MAX_CHARS && !full.includes('⏎');
  const told = Object.hasOwn(TOLD_FIELDS, name) && Object.entries(input).every(([key, value]) => TOLD_FIELDS[name].includes(key) || value === undefined || value === null || value === '' || value === false);
  const folder = ownFolder ? '' : permissionFolder(name, input, threadFolder);
  const files = reviewedFiles(payload), paths = files?.paths || [];
  const count = Object.hasOwn(COMMAND_TOOLS, name) ? t('look.ask.blind') : fileNote(files, t, false, payload?.revertible);
  const preview = count && [count, ...paths.slice(0, 3).map(fileLine), ...(paths.length > 3 ? ['…'] : [])].join(' · ');
  const brief = clipText(preview, 240), warning = fileWarning(payload, files, t);
  return {
    text: clipText(full, PERMISSION_HEADLINE_MAX_CHARS),
    ...(brief && { brief }), ...(warning && { warning }),
    ...(files?.partial && { partial: true }),
    ...(paths.length > 3 || paths.length && brief !== preview ? { fileList: paths.map(fileLine) } : {}),
    folder: folder ? t('permission.plain.folder', { folder }) : '',
    note: permissionReasons(payload, t),
    complete: whole && !needsFileDetails(files) && brief === preview && !input.items && payload?.carriesData !== true && input.valuesUnknown !== true && (permissionTier(payload?.tier) === 'read' || payload?.revertible === true && detailed || told),
  };
}
