'use strict';
// 权限请求的「人话」——工作台权限弹窗（interaction-prompts.js）与管家「事项待决」（steward-decisions.js）共用这一份。
// 体验走查 #12：修前弹窗正文是「file_write」＋ 整段 JSON 参数 —— 那是给程序员看的。先用一句人话说清
// 「要干什么、对哪个文件」，要写入的内容给个预览；原始工具名与 JSON 收进「技术详情」。
// 3.1 走查（事项待决）：管家页那一侧修前只印「权限请求 powershell_run」与 JSON，弹窗里的「⚠ 无法自动撤销」也没有。
// 两处若各写一份人话，迟早一处说「删除文件」一处说「file_delete」—— 所以搬进这片纯叶子：零 DOM、零状态，
// 翻译函数 t 与工具动词 humanizeToolName 都由调用方递进来（弹窗用自己域里那一个，管家页经组合根注入同一个）。
import { fileBasename } from './util.js';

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

// 127 波 2-quater B2：管家「永久豁免」的类别键 → 人话键。表内写死五个（与 06i STEWARD_EXEMPT_CATEGORY_LABELS
// 同一组键）：t() 是扁平查找，拼出来的键不在表里会渲染成 [key]，所以不拼键；表外的类别原样显示机器键（诚实兜底）。
// 行动流水（steward-settings.js）与事项待决共用这一张。
export const STEWARD_EXEMPT_CATEGORY_KEYS = Object.freeze({
  delete_data: 'settings.steward.decisions.exemptCategory.deleteData',
  system_change: 'settings.steward.decisions.exemptCategory.systemChange',
  install: 'settings.steward.decisions.exemptCategory.install',
  outbound_send: 'settings.steward.decisions.exemptCategory.outboundSend',
  push_remote: 'settings.steward.decisions.exemptCategory.pushRemote',
});
export function stewardExemptCategoryLabel(category, t) {
  const key = STEWARD_EXEMPT_CATEGORY_KEYS[String(category || '')];
  return typeof key === 'string' ? t(key) : String(category || '');
}

// 只认得的几种给人话；认不出的回 null，正文照旧只有人话动词＋技术详情（不编造）。
export function permissionPlainSummary(tool, input, { t, humanizeToolName = name => String(name || '') } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const file = p => fileBasename(String(p || '')) || String(p || '');
  const lineCount = text => { const v = String(text ?? '').replace(/\r?\n$/, ''); return v ? v.split(/\r?\n/).length : 0; };   // 末尾那个换行不算一行
  if (tool === 'retry_node' && i.to) {
    const route = r => [r?.engine, r?.provider, r?.model].filter(Boolean).join(' / ');
    const details = Array.isArray(i.routes) ? i.routes.map(r => [r?.nodeId, r?.toolTier, route(r)].filter(Boolean).join(' · ')) : [];
    const nodes = details.length ? details.join('\n') : Array.isArray(i.reset) ? i.reset.join(', ') : '';
    return { text: t('permission.plain.retryNode', { node:i.nodeId, from:route(i.from), to:route(i.to) }),
      preview: [nodes, i.taskAmend].filter(Boolean).join('\n') };
  }
  if (tool === 'file_write' && i.path) return { text: t('permission.plain.write', { file: file(i.path), lines: lineCount(i.content) }), preview: String(i.content ?? '') };
  if (tool === 'file_edit' && i.path) return { text: t('permission.plain.edit', { file: file(i.path) }), preview: i.newText != null ? String(i.newText) : '' };
  if (tool === 'file_delete' && i.path) return { text: t('permission.plain.delete', { file: file(i.path) }), preview: '' };
  if ((tool === 'file_move' || tool === 'file_copy') && (i.from || i.to)) return { text: t(tool === 'file_move' ? 'permission.plain.move' : 'permission.plain.copy', { from: file(i.from), to: String(i.to || '') }), preview: '' };
  if (tool === 'powershell_run' && i.command) return { text: t('permission.plain.command'), preview: String(i.command) };
  if (tool === 'script_run' && i.code) return { text: t('permission.plain.script', { language: String(i.language || '') }), preview: String(i.code) };
  if (tool === 'motion_build') return { text: t('permission.plain.motionBuild', { file: file(i.dest) }), preview: String(i.path || '') };
  if (tool === 'media_generate') return { text: t('permission.plain.generateMedia', { file: file(i.dest) }), preview: String(i.prompt || i.taskId || '') };
  if (tool === 'http_download' && i.url) return { text: t('permission.plain.download', { url: String(i.url), file: file(i.dest) }), preview: '' };
  if (i.path) return { text: t('permission.plain.onFile', { verb: humanizeToolName(tool), file: file(i.path) }), preview: '' };
  return null;
}

// 按码点截断（不劈开代理对），超出补一个省略号。
export function clipText(value, max) {
  const chars = Array.from(String(value ?? ''));
  return chars.length > max ? chars.slice(0, Math.max(0, max - 1)).join('') + '…' : chars.join('');
}

// 预览：前 PERMISSION_PREVIEW_MAX_LINES 行，多出的给一句「……还有 N 行」；再按字数顶截一次。
export function permissionPreviewText(preview, t) {
  const lines = String(preview ?? '').split(/\r?\n/);
  const head = lines.slice(0, PERMISSION_PREVIEW_MAX_LINES).join('\n');
  const more = lines.length > PERMISSION_PREVIEW_MAX_LINES ? '\n' + t('permission.plain.more', { count: lines.length - PERMISSION_PREVIEW_MAX_LINES }) : '';
  return clipText(head, PERMISSION_PREVIEW_MAX_CHARS) + more;
}

// 一行标题：「执行命令：Remove-Item …」。命令、脚本用预览；文件操作保留文件名，
// 没有预览就用人话那一句；两样都没有就只给动词（认不出的工具不编造参数）。空白折成单个空格、按码点截。
export function permissionHeadline(tool, input, { t, humanizeToolName = name => String(name || '') } = {}) {
  const verb = humanizeToolName(tool) || String(tool || '');
  const plain = permissionPlainSummary(tool, input, { t, humanizeToolName });
  const detail = String((plain && (['powershell_run', 'script_run'].includes(tool) ? plain.preview : plain.text)) || '').replace(/\s+/g, ' ').trim();
  if (!detail || !['powershell_run', 'script_run'].includes(tool)) return clipText(detail || verb, PERMISSION_HEADLINE_MAX_CHARS);
  return clipText(t('decisions.permission.headline', { verb, detail }), PERMISSION_HEADLINE_MAX_CHARS);
}
