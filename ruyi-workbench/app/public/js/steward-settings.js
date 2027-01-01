'use strict';
import { stewardExemptCategoryLabel } from './permission-summary.js';
import { bindModelSelect, fillProviderSelect, providerModels } from './model-catalog.js';
import { stewardThreadRoute } from './model-choice.js';
import { validExecutionSnapshot } from './run-health.js';
import { appendSettingsReceipt } from './steward-settings-receipt.js';

import { threadShownTitle } from './thread-facts.js';
import { toast, toastKeptCopies } from './util.js';
import {
  STEWARD_PERMISSION_MODES,
  STEWARD_PERMISSION_CONFIRM_MODES,
  permissionConfirmSpec,
  permissionLabelKey,
  permissionHintKey,
  judgesItself, resolveEngineRoute,
  stewardEscapeStack,
  // 117n-M1：工具人话表与 DOM 基础件三兄弟（doc/byId/el）＋ clear/button 都搬到 steward-chips.js
  // 集中定义。STEWARD_TOOL_LABEL_KEYS 原来就定义在本文件里，现在从这里引用，仍然 export 出去
  // （下面那行 re-export）——老的 `import { STEWARD_TOOL_LABEL_KEYS } from './steward-settings.js'`
  // 用法（本波之前 steward-conversation.js 就是这么用的）不受影响。
  STEWARD_TOOL_LABEL_KEYS,
  doc,
  byId,
  el,
  clear,
  button,
  writeNote,
  apiErrorWords,
  newTasksSay, questionSays, saidForGood, together,
} from './steward-chips.js';
export { STEWARD_TOOL_LABEL_KEYS };
// 117n-M1②：错误信封解包不再自己写一份弱化版（漏了 error instanceof Error 分支，api() 抛出的
// 原始 Error 会退化成「[object Object]」那一类）——改成引用 steward-conversation.js 的权威实现，
// 它正确调用 net.js 的 apiErrorInfo 解结构化信封。
import { stewardReason } from './steward-conversation.js';   // 原因先按码说，内部代号不填进给用户看的句子
// 117 波 F5a：头部两枚常驻控件的字形全部取自 icons.js 的 ICONS 表（本模块零 SVG 路径常量）。
// permissionIconName 是【纯派生】（档位名 → 盾内字形名），不是第二份四档表 —— 四档的唯一判据
// 仍然是 steward-chips.js 的 STEWARD_PERMISSION_MODES，本文件一个档位名字面量都没有。
import { icon, permissionIconName } from './icons.js';
import { stewardChatProviders, stewardNonChatKind, stewardModelTarget } from './util.js';
import { CONFIG_CHANGED_EVENT } from './util.js';
import { isNextLook } from './look.js';
import { apiErrorSentence } from './api-error-i18n.js';
// 121-K7（§7.2 表首行／§13.5 登记③）：「多久之后」那句人话只有 js/rail-pocket.js 那一份
// （口袋、焦点栏「接下来」与本页这张表说同一句话，不各写一个 Intl.RelativeTimeFormat）。
// 123-M2：本页改成可建可改之后，列表要的是【全量】任务行（describeKey / state / policy），
// 而 rail-pocket 的 normalizeScheduleTasks 只留 K7 要的四个字段——所以取数那一发在本文件自己发，
// 不再复用 readScheduleTasks；排序也换成「暂停与算不出下一次的也要在表里」（upcomingSchedules
// 按设计会把它们滤掉，那是「接下来」要的语义，不是这张表要的）。
import { scheduleWhenLabel } from './rail-pocket.js';
import { apiErrorInfo } from './net.js';
// 40 号文 P0①：危险动作的确认件与文案键都住 js/confirm-panel.js（33 号文 §4「四套收一套」的那一份）。
// 本文件只调，不自己拼键、更不用 globalThis.confirm（119 波已把原生框清零）。
import { confirmDanger } from './confirm-panel.js';

// 第117波 117e：管家设置（27 号文 §5 117e 行 / §8.6「权限的界面表达」/ §4「面板」/ §11.1 拍板 6·7）。
//
// 两片地盘，一个模块：
//   ① 设置弹窗的「管家」页签（#stab-steward）——七组 <section>：总开关与壳、新线程默认权限、
//      管家可以自己做的事、模型与预算、新开线程用什么模型（117l-A3：强/快两档）、
//      管家记得的关于你、行动流水；
//   ② 管家壳头部右上角的两个常驻控件（§8.2）——盾牌（新线程默认权限）与一键停机／唤醒。
// W6 设置重组：本模块接线的控件有几组换了页（id 一个没改，本模块按 id 找，不认识它们在哪一页）——
// 全局默认权限去了「权限与安全」、回合／并发上限去了「用量与限额」、管家与强／快两档的模型去了「模型分配」。
// 两片共用一份判据：权限四档的档位表、人话键与「全自动」二次确认文案【全部从 steward-chips.js
// import】（确认文案键与「哪一档要二次确认」的正身是 js/confirm-panel.js，那边定义、chips 就地
// re-export），本模块【不定义第二份四档表】（静态锁看住：settings 里零 'acceptEdits' 之类的字面量枚举）。
//
// 边界：
//   · 零 innerHTML／insertAdjacentHTML／document.write —— 全部 createElement + textContent；
//   · 零 setInterval／setTimeout —— 设置页不轮询，停机态由「打开页签／按下按钮／壳层轮询喂进来」
//     三个确定性时刻刷新（壳层那一处是 steward-shell.js 已有的唯一计时器，本模块不另起）；
//   · 配置写口只有注入的 saveConfigPartial（= POST /api/config），本模块不自己拼那条请求；
//   · 记忆导出惰性委托 privacy-export，保护与文件编码由宿主负责。
//
// 一条产品纪律（§8.6）：切到「全自动」要二次确认。116-3 B1 之后这是【两半】——界面这一半出弹窗
// （用的还是 chips 那五条文案，不写第二份），服务端那一半由 `POST /api/config` 的 applyConfigPatch
// 守着（缺 confirm:true 就 409 permission.confirm_required，与 13d 的线程级 PATCH 同一个错误码）。
// 所以本模块的写口在弹窗点过之后必须把 confirm:true 一起带上。

export const STEWARD_MEMORY_KINDS = Object.freeze(['profile', 'preference', 'habit', 'focus', 'policy']);
export const STEWARD_DECISIONS_PAGE = 50;          // 一屏多少条（后端缺省也是 50）
export const STEWARD_DECISIONS_MAX = 200;          // 后端硬顶，「加载更多」到此为止
export const STEWARD_SETTINGS_TAB = 'steward';     // data-stab 值，头像菜单三项都切到它

// 行动流水的「做了什么」列：与 13h 的 STEWARD_TOOL_LABELS 同一批键，但人话住 i18n（前端自己一份
// 映射，不从后端拿文案——后端那份是给模型看的，两边受众不同）。表外的工具原样显示工具名。
// 117n-M1：这张纯常量表搬到 steward-chips.js 去了（本文件顶部 import 它，并原样 re-export）。

// 三态「重启后自动续跑」：null = 跟随线程的自动续跑设置（后端 stewardAutoActions.resume 的三态）。
const RESUME_TO_SELECT = Object.freeze({ true: 'on', false: 'off' });
const SELECT_TO_RESUME = Object.freeze({ on: true, off: false });

// 这两条上限归管家的仲裁执行（13n）：管家关着时一条也不管用，不让人以为设了就拦得住。
const SCHEDULE_REFUSED = {
  playbook_changed: 'settings.steward.schedule.form.templateChanged', playbook_inputs_invalid: 'settings.steward.schedule.form.inputsInvalid',
  playbook_checks_required: 'settings.steward.schedule.form.checksRequired', invalid_timezone: 'settings.steward.schedule.form.zoneInvalid',
  invalid_cron: 'settings.steward.schedule.form.cronInvalid', already_past: 'settings.steward.schedule.form.past',
};
function scheduleRefusal(code, t) {
  const known = Object.keys(SCHEDULE_REFUSED).find(name => String(code).includes(name));
  return known ? t(SCHEDULE_REFUSED[known]) : '';
}
// 表单里第一处没填的（按屏上的次序）；给的是文案键，都填了是空串。写错的由服务端说，见上面那张表。
function scheduleFormGap({ title, schedule, payload, target }) {
  if (!title) return 'settings.steward.schedule.form.needs.title';
  if (schedule.kind === 'once' && !/^\d{4}-\d\d-\d\d$/.test(schedule.date)) return 'settings.steward.schedule.form.needs.date';
  if (schedule.kind === 'weekly' && !schedule.days.length) return 'settings.steward.schedule.form.needs.days';
  if (schedule.kind === 'monthly' && !(Number.isInteger(schedule.dayOfMonth) && schedule.dayOfMonth >= 1 && schedule.dayOfMonth <= 31)) return 'settings.steward.schedule.form.needs.dayOfMonth';
  if (schedule.kind !== 'cron' && !schedule.at) return 'settings.steward.schedule.form.needs.at';
  if (payload.kind === 'playbook' && !payload.playbookId) return 'settings.steward.schedule.form.needs.playbook';
  if (payload.kind !== 'playbook' && !payload.text) return 'settings.steward.schedule.form.needs.text';
  return target?.mode === 'existing-session' && !target.sessionId ? 'settings.steward.schedule.form.needs.thread' : '';
}
// 这一次为什么没跑成、接下来怎么办。hasThread：由管家自己看的、到点提醒这些没有线程可打开。
function scheduleRecoveryKey(error, hasThread) {
  // 06j SCHEDULER_MAY_HAVE_EXECUTED（13s 记 needs_you）：回合没正常收尾，但此前已成功执行过有副作用的操作。
  // 先于下面按原因给的提示：这时最要紧的是别原样重跑，免得把已经发出的东西再发一遍。
  if (typeof error === 'string' && error.startsWith('may_have_executed:')) return hasThread ? 'settings.steward.schedule.recovery.mayHaveExecuted' : 'settings.steward.schedule.recovery.mayHaveExecutedNoThread';
  switch (error) {
    case 'empty_reply': return 'settings.steward.schedule.recovery.emptyReply';
    case 'output_limit': return 'settings.steward.schedule.recovery.outputLimit';
    case 'context_exceeded': return 'settings.steward.schedule.recovery.contextExceeded';
    case 'content_filter': return 'settings.steward.schedule.recovery.contentFiltered';
    case 'tool_loop': return 'settings.steward.schedule.recovery.toolLoop';
    case 'tool_call_limit': return 'settings.steward.schedule.recovery.toolCallLimit';
    case 'budget_guard': return 'settings.steward.schedule.recovery.budgetGuard';
    case 'provider_misconfigured': return 'settings.steward.schedule.recovery.providerConfig';
    // 由管家自己看的那一种（13t schedulerStewardLook）没跑的原因
    case 'steward_off': case 'steward_cost': return 'settings.steward.schedule.recovery.stewardOff';
    case 'steward_no_model': return 'settings.steward.schedule.recovery.stewardNoModel';
    case 'steward_busy': return 'settings.steward.schedule.recovery.stewardBusy';
    case 'steward_model': return 'settings.steward.schedule.recovery.stewardModel';
    case 'stopped': return 'settings.steward.schedule.recovery.stopped';
    case 'not_started': return 'settings.steward.schedule.recovery.notStarted';
    case 'thread_changed': return 'settings.steward.schedule.recovery.changed';
    case 'withdrawn': return 'settings.steward.schedule.recovery.withdrawn'; case 'carried_on': return 'settings.steward.schedule.recovery.carriedOn'; case 'network_down': return 'settings.steward.schedule.recovery.network'; case 'no_model': return 'settings.steward.schedule.recovery.noModel'; case 'agreed_hold': return 'settings.steward.schedule.recovery.agreedHold'; case 'agreed_hold_once': return 'settings.steward.schedule.recovery.agreedHoldOnce'; case 'desktop_stopped': return 'settings.steward.schedule.recovery.desktopStopped'; case 'person_took_over': return 'settings.steward.schedule.recovery.personTookOver'; case 'task_daily_cap': return 'settings.steward.schedule.recovery.dayFull'; case 'global_daily_cap': return 'settings.steward.schedule.recovery.dayFullAll';
  }
  if (/target_session_not_found/.test(error)) return 'settings.steward.schedule.recovery.targetMissing';
  if (/target_busy|queue_timeout/.test(error)) return 'settings.steward.schedule.recovery.targetBusy';
  if (/permission_denied/.test(error)) return 'settings.steward.schedule.recovery.approval';
  if (/interrupted/.test(error)) return hasThread ? 'settings.steward.schedule.recovery.unknown' : 'settings.steward.schedule.recovery.unknownNoThread';
  return 'settings.steward.schedule.recovery.failedRun';
}
function limitsNeedSteward(fields, enabled) {
  for (const node of fields) {
    if (!node) continue;
    node.disabled = !enabled;
    const only = node.parentElement.querySelector('[data-i18n="settings.limits.stewardOnly"]'); if (only) only.hidden = enabled;
  }
}
// A language change must leave the editor, save callbacks and any conflict in place.
const memoryLabels = new WeakMap();
function memoryLabel(node, words) {
  memoryLabels.set(node, words);
  node.textContent = words();
  return node;
}
function translateMemory(panel, t) {
  for (const group of panel.querySelectorAll('.steward-memory-group')) {
    group.firstElementChild.textContent = t(`settings.steward.memory.kind.${group.dataset.kind}`);
  }
  const empty = panel.querySelector('.steward-memory-empty');
  if (empty) empty.textContent = t('settings.steward.memory.empty');
  for (const text of panel.querySelectorAll('textarea')) text.setAttribute('aria-label', t('settings.steward.memory.editLabel'));
  for (const node of panel.querySelectorAll('span, button')) {
    const words = memoryLabels.get(node);
    if (words) node.textContent = words();
  }
}
function memoryRow(entry, { state, t, tCount, editMemory, vetoMemory, restoreMemory, deleteMemory }) {
  const item = el('div', 'steward-memory-item');
  item.dataset.memoryId = String(entry.id || '');
  item.dataset.state = String(entry.state || 'active');
  const text = el('textarea', 'steward-memory-text');
  text.value = String(entry.text || '');
  text.rows = 2;
  text.dataset.version = String(entry.updatedAt || '');
  text.setAttribute('aria-label', t('settings.steward.memory.editLabel'));
  text.addEventListener('blur', () => {
    const next = text.value.trim();
    if (text.dataset.conflict || text.dataset.saving) return;
    if (!next || next === entry.text) {
      text.value = entry.text;
      text.removeAttribute('aria-invalid');
      item.querySelector('.field-error')?.remove();
      return;
    }
    editMemory(entry, next, text);
  });
  item.appendChild(text);

  const meta = el('div', 'steward-memory-meta');
  const caption = (words, cls = '') => meta.appendChild(memoryLabel(el('span', cls), words));
  if (entry.isNew === true) caption(() => t('settings.steward.memory.new'), 'steward-memory-new');
  // 126-M02：过期条目**照常列在面板上**（时效是过滤不是删除），只是带一枚标 —— 用户看得见
  // 「它到期了」，仍可否决。判据是服务端算好的 expired，
  // 前端不自己解析日期（与 isNew 同一个模具：可见层不造第二套判据）。
  if (entry.expired === true) {
    const badge = el('span', 'steward-memory-expired');
    meta.appendChild(memoryLabel(badge, () => {
      badge.title = t('settings.steward.memory.expiredHint', { at: String(entry.expiresAt || '') });
      return t('settings.steward.memory.expired');
    }));
  }
  caption(() => t('settings.steward.memory.confidence', { value: Number(entry.confidence || 0).toFixed(2) }));
  caption(() => tCount('settings.steward.memory.used', Number(entry.useCount || 0)));
  if (entry.basis === 'activity') caption(() => t('settings.steward.memory.inferred'));
  // 来源悬停（§8.7「使用可解释」）：会话与 seq 走 title，不占版面。
  const source = el('span');
  meta.appendChild(memoryLabel(source, () => {
    const id = entry.sourceSessionId;
    const thread = state?.sessions?.find(row => row.id === id);
    source.title = id === 'user_panel' ? t('settings.steward.memory.manual')
      : id && entry.sourceSeq > 0 ? t('settings.steward.memory.sourceDetail', { sessionId: threadShownTitle(thread, id), seq: entry.sourceSeq })
      : t('settings.steward.memory.unknown');
    if (entry.sourceQuote) source.title += '\n' + String(entry.sourceQuote);
    return t('settings.steward.memory.source');
  }));
  const vetoed = String(entry.state) === 'vetoed';
  meta.appendChild(memoryLabel(button('steward-memory-btn', '', () => vetoed ? restoreMemory(entry) : vetoMemory(entry)),
    () => t(vetoed ? 'settings.steward.memory.restore' : 'settings.steward.memory.veto')));
  const remove = button('steward-memory-btn', '', async () => {
    if (!remove.dataset.confirm) {
      remove.dataset.confirm = 'yes';
      remove.textContent = t('settings.steward.memory.deleteSure');
      return;
    }
    remove.disabled = true;
    await deleteMemory(entry, remove.closest('.steward-memory-item'));
    remove.disabled = false;
  });
  remove.addEventListener('blur', () => {
    delete remove.dataset.confirm;
    remove.textContent = t('settings.steward.memory.delete');
  });
  meta.appendChild(memoryLabel(remove, () => t(remove.dataset.confirm ? 'settings.steward.memory.deleteSure' : 'settings.steward.memory.delete')));
  item.appendChild(meta);
  return item;
}


function basisText(row, t) {
  const basis = (row && row.basis) || {};
  const parts = [];
  if (basis.inboxSeq) parts.push(t('settings.steward.decisions.basisInbox', { seq: String(basis.inboxSeq) }));
  if (basis.auto === true) parts.push(t('settings.steward.decisions.basisAuto'));
  if (basis.origin) parts.push(String(basis.origin));
  if (basis.reason) parts.push(String(basis.reason));
  if (basis.interventionId) parts.push(String(basis.interventionId));
  if (Array.isArray(basis.memoryIds) && basis.memoryIds.length) {
    parts.push(t('settings.steward.decisions.basisMemory', { count: basis.memoryIds.length }));
  }
  // 127 波 2-quater B2：代批的类别与管家写的理由。整格经 el() 的 textContent 上屏（本文件零 innerHTML），
  // 理由是模型写的字、服务端已中和截 200，这里仍只当纯文本。
  const delegation = (basis.delegation && typeof basis.delegation === 'object') ? basis.delegation : null;
  if (delegation) {
    const categories = (Array.isArray(delegation.categories) ? delegation.categories : [])
      .map(key => stewardExemptCategoryLabel(key, t))
      .filter(Boolean);
    parts.push(t('settings.steward.decisions.basisDelegation', { categories: categories.join(t('common.listSeparator')), note: String(delegation.riskNote || '') }));
  }
  return parts.join(' · ');
}

// 「撤销」只在 undoRef 带得动锚点时才给（§3.5：写工具返回 undoRef；没有锚点的一律给「详情」）。
function undoTarget(row) {
  const undoRef = (row && row.undoRef) || null;
  if (!undoRef || typeof undoRef !== 'object' || undoRef.kind === 'none'
      || !undoRef.execution || !validExecutionSnapshot(undoRef.execution)) return null;
  const seq = Number(undoRef.rewindTargetTurnSeq);
  const sessionId = String(undoRef.sessionId || '');
  return Number.isFinite(seq) && seq > 0 && sessionId ? { sessionId, seq, execution: { ...undoRef.execution } } : null;
}

// 流水记的是 UTC；这里看的人、选日子的人用的是这台电脑的时间。
function localStamp(at) {
  const when = new Date(String(at || ''));
  if (Number.isNaN(when.getTime())) return String(at || '');
  return new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().replace('T', ' ').slice(0, 19);
}

function stewardThreadDefault(cfg, t) {
  const target = stewardThreadRoute(cfg);
  return target.provider ? [target.provider.label || target.provider.id, target.model].filter(Boolean).join(' · ') : t(target.said);
}

function nonChatReason(t, kind, model) {
  return t(kind === 'speech' ? 'settings.steward.fallback.speechModel' : 'settings.steward.fallback.embeddingModel', { model });
}

// 目录刷新会重建选项，并补回用户保存的自定义值。若补回的是非对话模型，保留可见的错误提示但禁止再选。
function bindStewardChatModel(select, { provider, value, emptyLabel, t }) {
  if (!select) return;
  const markInvalid = () => {
    const source = provider();
    const selected = stewardModelTarget(source, select.value);
    select.setAttribute('aria-invalid', String(Boolean(selected.nonChat)));
    // 列表里的常规选项已过滤，只需检查默认项和可能补回的保存项。
    for (const option of new Set([select.options[0], ...select.selectedOptions])) {
      if (!option) continue;
      const target = stewardModelTarget(source, option.value);
      if (!target.nonChat) continue;
      option.disabled = true;
      option.textContent = nonChatReason(t, target.nonChat, target.model);
    }
  };
  bindModelSelect(select, {
    models: () => providerModels(provider()).filter(model => !stewardNonChatKind(model)),
    value, emptyLabel, onRefresh: markInvalid,
  });
  markInvalid();
}

// 只根据已保存的配置显示下一轮顺序，不探测服务。空模型随端点默认值变化，去重时必须先解析。
function stewardFallbackPlan(cfg, t) {
  const all = Array.isArray(cfg.providers) ? cfg.providers.filter(Boolean) : [];
  const candidates = stewardChatProviders(cfg).filter(p => p.id && p.type === 'openai-compat'
    && p.id !== 'claude-cli' && !p.id.startsWith('toolbox-') && p.enabled !== false && p.baseUrl);
  function label(provider) {
    const name = provider.label || provider.id;
    return name !== provider.id && all.some(p => p !== provider && (p.label || p.id) === name)
      ? name + ' · ' + provider.id : name;
  }
  const providers = candidates.map(p => ({ id: p.id, label: label(p) }));
  const resolve = entry => {
    const provider = all.find(p => p.id === entry.providerId);
    const { model, nonChat } = stewardModelTarget(provider, entry.model);
    const name = [provider ? label(provider) : entry.providerId, model].filter(Boolean).join(' · ');
    const reason = !provider ? t('settings.steward.fallback.missing')
      : provider.enabled === false ? t('settings.steward.fallback.disabled')
      : nonChat ? nonChatReason(t, nonChat, model)
      : !candidates.includes(provider) ? t('settings.steward.fallback.unsupported')
      : !model ? t('settings.steward.fallback.noModel') : '';
    return { name, model, reason, key: JSON.stringify([entry.providerId, model]) };
  };
  // 管家跟随全局对话端点，不继承最近打开的线程或它的模型。
  const primaryId = cfg.stewardProviderId || cfg.activeProvider;
  const primary = primaryId && primaryId !== 'claude-cli'
    ? resolve({ providerId: primaryId, model: cfg.stewardModel }) : null;
  const seen = new Set();
  const describe = entry => {
    const slot = resolve(entry);
    if (!slot.reason && primary?.key === slot.key) slot.reason = t('settings.steward.fallback.samePrimary');
    if (!slot.reason && seen.has(slot.key)) slot.reason = t('settings.steward.fallback.duplicate');
    return slot;
  };
  const rows = (Array.isArray(cfg.stewardFallbacksV1) ? cfg.stewardFallbacksV1 : [])
    .filter(row => row?.providerId).slice(0, 8).map(row => ({ providerId: row.providerId, model: row.model || '' }));
  const slots = rows.map(entry => {
    const slot = describe(entry);
    if (!slot.reason) seen.add(slot.key);
    return slot;
  });
  return { providers, candidates, primary, rows, slots, describe };
}

function createStewardModelControls({ config, t, saveConfig }) {
  // 117l-A3：三个 select 共用一份「providers + 『跟随主端点』」填充逻辑——管家自己的服务商、
  // 新开线程「强模型」的服务商、「快速模型」的服务商。savedId 由调用方各自传各自的落盘值；
  // 不在列表里也不是空串时补一条「保存的值」占位（与原来 renderProviderSelect 的既有语义一致）。
  // W6：三枚 select 随「模型分配」页搬家（id 与接线不变）；选项本身交给 model-catalog.js 的 fillProviderSelect ——
  // 全设置页「服务商 ＋ 跟随」这件事只有那一个构建器（修前这里、基础页主端点、子代理、句尾改错各写一份）。
  function fillProviderOptions(select, savedId) {
    const providers = stewardChatProviders(config());
    fillProviderSelect(select, {
      providers,
      value: String(savedId || ''),
      follow: t(select?.id === 'cfgStewardProviderId' ? 'settings.steward.providerFollow' : 'settings.steward.threadModels.auto'),
      savedLabel: value => t('settings.steward.providerSaved', { value }),
    });
  }

  function modelSource(providerId) {
    const c = config(), id = byId(providerId)?.value || c.activeProvider;
    return c.providers?.find(p => p?.id === id);
  }

  function fillStewardModel(modelId, providerId, value) {
    const select = byId(modelId);
    if (!select) return;
    const automatic = modelId !== 'cfgStewardModel' && !byId(providerId)?.value;
    select.disabled = automatic;
    if (automatic) {
      select.removeAttribute('aria-invalid');
      bindModelSelect(select, { models: () => [], value: '', emptyLabel: () => stewardThreadDefault(config(), t) });
      return;
    }
    bindStewardChatModel(select, {
      provider: () => modelSource(providerId), t, value: value || '',
      emptyLabel: () => t(byId(providerId)?.value ? 'settings.models.providerDefault' : 'settings.models.followModel'),
    });
  }

  // 默认是非对话模型时先等用户选定对话模型，再一起保存。
  function saveStewardModel(modelId, sourceId, tier, changeProvider) {
    const select = byId(modelId), providerId = byId(sourceId)?.value || '';
    if (changeProvider) fillStewardModel(modelId, sourceId, '');
    if (!changeProvider && tier && !providerId) return;
    const model = changeProvider ? '' : String(select.value || '').trim();
    const source = modelSource(sourceId);
    if ((!tier || providerId) && source && (!stewardChatProviders(config()).includes(source) || stewardModelTarget(source, model).nonChat)) {
      if (!changeProvider) fillStewardModel(modelId, sourceId, model);
      select?.focus();
      return;
    }
    if (select) select.setAttribute('aria-invalid', 'false');
    if (!tier) return saveConfig({ stewardProviderId: providerId, stewardModel: model });
    const current = (config().stewardThreadModels && typeof config().stewardThreadModels === 'object') ? config().stewardThreadModels : {};
    const currentTier = (current[tier] && typeof current[tier] === 'object') ? current[tier] : {};
    return saveConfig({ stewardThreadModels: { ...current, [tier]: { ...currentTier, providerId, model } } });
  }

  function renderProviderSelect() {
    const threadModels = (config().stewardThreadModels && typeof config().stewardThreadModels === 'object') ? config().stewardThreadModels : {};
    const strong = (threadModels.strong && typeof threadModels.strong === 'object') ? threadModels.strong : {};
    const fast = (threadModels.fast && typeof threadModels.fast === 'object') ? threadModels.fast : {};
    fillProviderOptions(byId('cfgStewardProviderId'), config().stewardProviderId);
    fillProviderOptions(byId('cfgStewardStrongProviderId'), strong.providerId);
    fillProviderOptions(byId('cfgStewardFastProviderId'), fast.providerId);
  }

  // 保存、外部配置刷新、切换语言都会重画。只在焦点仍落在此处时跟随移动的条目。
  let fallbackSaving = false, displayedRows = [];
  function renderStewardFallbacks(resetModel = false) {
    const host = byId('cfgStewardFallbackList'), source = byId('cfgStewardFallbackProvider'), model = byId('cfgStewardFallbackModel');
    const add = byId('cfgStewardFallbackAdd'), status = byId('cfgStewardFallbackStatus');
    if (!host || !source || !model || !add || !status) return;
    const plan = stewardFallbackPlan(config(), t);
    const { providers, primary, rows, slots } = plan;
    const summary = byId('cfgStewardFallbackPrimary');
    const info = !primary ? t('settings.steward.fallback.noPrimary')
      : t('settings.steward.fallback.primary', { name: primary.name }) + (primary.reason ? ' · ' + primary.reason : '');
    if (summary.textContent !== info) summary.textContent = info;
    summary.dataset.state = primary && !primary.reason ? 'ready' : 'warning';
    byId('cfgStewardFallbackCount').textContent = t('settings.steward.fallback.count', { count: rows.length });
    byId('cfgStewardFallbackKeys').hidden = rows.length < 2;

    const atLimit = rows.length >= 8;
    const provider = plan.candidates.find(p => p.id === source.value);
    fillProviderSelect(source, { providers, value: provider?.id || '', follow: t('settings.steward.fallback.choose') });
    const chosen = () => stewardChatProviders(config()).find(p => p.id === source.value);
    bindStewardChatModel(model, {
      provider: chosen, t,
      value: provider && !resetModel ? model.value : '',
      emptyLabel: () => {
        const current = stewardModelTarget(chosen()).model;
        return current ? t('settings.steward.fallback.default', { model: current }) : t('settings.models.providerDefault');
      },
    });
    const wanted = { providerId: source.value, model: model.value };
    const issue = provider ? plan.describe(wanted).reason : '';
    source.disabled = fallbackSaving || atLimit || !providers.length;
    model.disabled = source.disabled || !provider;
    add.disabled = model.disabled || !!issue;
    status.textContent = atLimit ? t('settings.steward.fallback.limit') : issue
      || (!providers.length ? t('settings.steward.fallback.unavailable') : !rows.length && !provider ? t('settings.steward.fallback.empty') : '');
    const focused = doc().activeElement;
    const held = host.contains(focused) ? focused.dataset : null;
    const heldEntry = held && displayedRows[held.index];
    displayedRows = rows;
    host.setAttribute('aria-busy', String(fallbackSaving));
    clear(host);
    function focusRow(index, action) {
      const line = host.children[index];
      const target = line?.querySelector('[data-move="' + action + '"]');
      if (target && !target.disabled) target.focus();
      else if (line) Array.from(line.querySelectorAll('button')).find(node => !node.disabled)?.focus();
      else if (!source.disabled) source.focus();
      else byId('cfgStewardProviderId')?.focus();
    }
    async function store(next, target, action) {
      if (fallbackSaving) return;
      const latest = stewardFallbackPlan(config(), t);
      if (JSON.stringify(rows) !== JSON.stringify(latest.rows)) return renderStewardFallbacks();
      if (next.length > rows.length && latest.describe(wanted).reason) return renderStewardFallbacks();
      const previous = host.contains(doc().activeElement) ? doc().activeElement.dataset : null;
      fallbackSaving = true;
      renderStewardFallbacks();
      let saved = false;
      try { saved = await saveConfig({ stewardFallbacksV1: next }); }
      finally {
        fallbackSaving = false;
        renderStewardFallbacks();
        if (!saved) status.textContent = t('settings.steward.saveFailed');
        if (doc().activeElement === doc().body || doc().activeElement === add) {
          if (saved) focusRow(target, action);
          else if (previous) focusRow(Number(previous.index), previous.move);
          else if (!add.disabled) add.focus();
        }
      }
    }
    add.onclick = () => {
      if (add.disabled || !provider) return;
      const next = [...rows, wanted];
      void store(next, next.length === 8 ? rows.length : -1, -1);
    };
    rows.forEach((entry, index) => {
      const slot = slots[index], line = el('div', 'steward-fallback-row');
      line.setAttribute('role', 'listitem');
      const name = (index + 1) + '. ' + slot.name;
      const description = el('div', 'steward-fallback-name', name);
      if (!entry.model && slot.model) description.appendChild(el('span', 'muted', t('settings.steward.fallback.follows')));
      if (slot.reason) description.appendChild(el('span', 'steward-fallback-reason', t('settings.steward.fallback.skip', { reason: slot.reason })));
      const actions = el('div', 'steward-fallback-actions');
      const move = (delta, action) => {
        const target = index + delta;
        if (target < 0 || target >= rows.length) return;
        const next = rows.slice();
        next.splice(index, 1);
        if (delta) next.splice(target, 0, entry);
        void store(next, Math.min(target, next.length - 1), action);
      };
      function control(key, delta) {
        const action = button('btn btn-sm', t(key), () => move(delta, delta));
        action.dataset.index = String(index);
        action.dataset.move = String(delta);
        action.disabled = fallbackSaving || index + delta < 0 || index + delta >= rows.length;
        action.setAttribute('aria-label', [t(key), name, slot.reason].filter(Boolean).join(' · '));
        action.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
        action.addEventListener('keydown', event => {
          if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) move(event.key === 'ArrowUp' ? -1 : 1, delta);
        });
        actions.appendChild(action);
      }
      control('settings.steward.fallback.up', -1);
      control('settings.steward.fallback.down', 1);
      control('common.remove', 0);
      line.append(description, actions);
      host.appendChild(line);
    });
    if (heldEntry && !fallbackSaving) {
      const index = rows.findIndex(row => row.providerId === heldEntry.providerId && row.model === heldEntry.model);
      focusRow(index, held.move);
    }
  }

  return { renderProviderSelect, renderStewardFallbacks, fillStewardModel, saveStewardModel };
}

export function createStewardSettingsDomain({
  // 117j UX-F1：总开关关掉的那一刻，如果用户正站在管家壳里，必须【立刻】回经典。修前只把配置写了，
  // 壳还留在原地，而状态行已经说「已回到经典」—— 说的和看到的不是一回事。壳的准入判定单点在
  // steward-shell.js 的 syncStewardShellAvailability（它内部就有 fail-closed 回退那一支），
  // 这里只负责在写完配置之后把它踢一脚，不自己再判一遍「能不能进管家壳」。
  syncShellAvailability = () => 'classic',
  api = async () => null,
  state = null,
  t = key => key,
  tCount = (key, count) => t(key + '.other', { count }),
  saveConfigPartial = async () => false,
  openSettingsTab = () => {},
  // 117b 的 presence 子域（纯投影 derivePresence 的驱动口）。停机／唤醒要立刻把头像切到
  // sleeping，不能等下一次壳层轮询——§8.3「停机覆盖一切」是个即时语义。
  presence = null,
} = {}) {
  const config = () => (state && state.config) || {};

  let bound = false;
  let seeding = false;          // fillStewardSettings 期间抑制 change 回写（否则每次刷新都在存）
  let stopped = false;          // 最近一次已知的停机态（来自 GET /api/steward/state）
  let memoryLoaded = false;
  let lastMemoryPayload = null;
  let memoryShowsDisabled = false;   // W2-F7a：记忆块此刻画的是「管家没开」那一句（切语言时只重写这一句，不读配置）
  let decisionsShowDisabled = false;
  let decisionsLoaded = false;
  let decisionsLimit = STEWARD_DECISIONS_PAGE;
  let decisionRows = [];
  let shieldOpen = false; const newTasks = () => resolveEngineRoute(null, config());   // the engine a new task begins with: in the new look the name of a level depends on it
  // 117n-M1：doc/byId/el/clear/button 从 steward-chips.js import（六个消费方零本地重复定义）。

  // 117i：管家壳头部右上角那两枚常驻小图标（原型 .head 的 .ib：34px 圆、只有线条，没有底）。
  // 零 innerHTML —— SVG 全部由 icons.js 的 icon() 用 createElementNS 建；文字留在一个只给读屏的
  // span 里，所以按钮的 textContent 仍然逐字是那句人话（既有断言读的就是它）。
  //
  // F5a：本模块【不再自己写 SVG 路径常量】。F5a 之前这里躺着两份孤本 —— ICON_SHIELD 与
  // ICON_STOP，后者画的是「圆里一个方块」，与线程「停止」（icons.js 的实心方块 stop）同形不同义：
  // 用户没法从字形分辨停的是管家还是这条线程。现在停机／唤醒是电源符（已停机加一道斜杠），
  // 盾牌按档位取不同的盾内字形，两者的字形都住 icons.js 的那一张表。
  function paintIconButton(node, iconName, label, size = 18) {
    if (!doc()) return;
    clear(node);
    const glyph = icon(iconName, size);
    if (glyph) node.appendChild(glyph);
    node.appendChild(el('span', 'steward-icon-label', label));
  }
  // 盾牌是【胶囊】不是圆键（§11.13.1 F 追加：图标不再要求人猜）：盾内字形 ＋ 看得见的档位名 ＋ 角标。
  // 角标只能是图标，不能是文字字符 —— 按钮的 textContent 必须仍然逐字等于档位名（既有断言读的就是它）。
  function paintShieldButton(node, iconName, label) {
    if (!doc()) return;
    clear(node);
    const glyph = icon(iconName, 17);
    if (glyph) node.appendChild(glyph);
    node.appendChild(el('span', 'steward-shield-label', label));
    const caret = icon('caret', 12);
    if (caret) { caret.classList.add('steward-shield-caret'); node.appendChild(caret); }
  }
  // 117n-M1：button/clear 从 steward-chips.js import（六个消费方零本地重复定义）。

  function note(message, tone) {
    const target = writeNote('cfgStewardNote', message);
    if (!target) return;
    // dataset.tone 只对这一个元素有意义，故意不进共享写手（否则其余四处会顺带清掉别人的 tone）。
    if (tone) target.dataset.tone = tone; else delete target.dataset.tone;
  }
  function problem(message) {
    note(message, 'err');
    try { toast(message, 'err'); } catch { /* toast 是旁路，失败不该吞掉这次操作的结论 */ }
  }
  // 117n-M1②：稳定信封 → 人话不再自己写弱化版（原来的本地 errorText 少了 error instanceof Error
  // 分支——api() 抛出的原始 Error 会退化成「[object Object]」那一类）。直接引用
  // steward-conversation.js 的权威实现 stewardReason（先按码；正确调用 net.js 的 apiErrorInfo 解结构化
  // 信封），两处（这里与对话流）从此是同一条纪律的同一份实现，不是「同一条纪律的两份抄本」。

  async function call(pathname, options, fail = problem) {
    try {
      const response = await api(pathname, options);
      if (response && response.ok === false) {
        fail(t('settings.steward.failed', { error: stewardReason(response, t) }), response);
        return null;
      }
      return response;
    } catch (error) {
      fail(t('settings.steward.failed', { error: stewardReason(error, t) }), error);
      return null;
    }
  }

  // 配置写口：单键或多键补丁。失败 toast 并把控件回填成落盘值（不留下「界面上改了、盘上没改」）。
  async function saveConfig(patch) {
    const okFlag = await saveConfigPartial(patch);
    if (!okFlag) { note(t('settings.steward.saveFailed'), 'err'); fillStewardSettings(); return false; }
    note(t('settings.steward.saved'));
    return true;
  }

  const num = (node, fallback) => {
    const raw = Number(node && node.value);
    return Number.isFinite(raw) ? raw : fallback;
  };

  /* ═══════════════ ① 总开关与壳 ═══════════════ */

  // 启停：POST /api/steward/{start,stop}。它们【不改配置】——配置落盘由 saveConfigPartial 负责。
  async function stewardStart() { return call('/api/steward/start', { method: 'POST' }); }
  async function stewardStop() { return call('/api/steward/stop', { method: 'POST' }); }

  // 顺序是有讲究的，两条都别调过来：
  //   打开 → 先落盘 stewardEnabledV1:true，再 start（start 自己会读 config，开关还没落盘时它必然
  //          409 steward.disabled）；
  //   关闭 → 先 stop，再落盘 false（先落盘的话 stop 会被同一道开关闸挡在门外，在途回合就停不下来）。
  async function toggleEnabled(next) {
    const box = byId('cfgStewardEnabled');
    if (next === true) {
      if (!await saveConfig({ stewardEnabledV1: true })) { if (box) box.checked = false; return false; }
      const started = await stewardStart();
      if (!started) { if (box) box.checked = false; await saveConfig({ stewardEnabledV1: false }); return false; }
      stopped = false;
    } else {
      await stewardStop();
      if (!await saveConfig({ stewardEnabledV1: false })) { if (box) box.checked = true; return false; }
      stopped = true;
    }
    fillStewardSettings();
    // 开关变了:口袋(定时任务数、记忆角标)按新状态重读一次,关着的不再被问;左栏头上那个上限跟着能改或不能改。
    for (const name of ['steward.memory.changed', 'steward.arbiter.changed']) try { if (settingsEventStream && typeof settingsEventStream.publishLocal === 'function') settingsEventStream.publishLocal(name, {}); } catch { /* 旁路 */ }
    // UX-F1：配置已落盘（saveConfigPartial 顺手把 state.config 换成了服务端回的那一份），此刻再跑
    // 一次准入判定 —— 开关关着且人在管家壳里，它会 recoverStewardShell() 把壳与本机偏好一起改回经典。
    try { syncShellAvailability(); } catch (error) { console.warn('[steward] syncShellAvailability failed', error); }
    return true;
  }

  // 一键停机／唤醒（§8.6「常驻且永远可点」）：只动运行态，不动配置。
  async function toggleStopped() {
    const next = !stopped;
    const response = next ? await stewardStop() : await stewardStart();
    if (!response) return false;
    setStopped(next);
    return true;
  }

  // 壳层轮询（steward-shell.js 的那一处 setInterval）把最新的 stopped 喂进来，两边显示不打架。
  function setStopped(next) {
    stopped = next === true;
    renderRunState();
    return stopped;
  }

  async function refreshRunState() {
    const response = await call('/api/steward/state');
    if (response) stopped = response.stopped === true;
    renderRunState();
    return stopped;
  }

  function renderRunState() {
    const enabled = config().stewardEnabledV1 === true;
    // 头像与按钮读同一份真值（§8.3：sleeping = 开关关【或】已停机，且覆盖一切）。这一处是设置页
    // 与头部按钮改变运行态之后的即时投影 —— 不等下一次壳层轮询，也不等下一次 refreshStatus。
    // presence 缺席（依赖没接上）时只是没有头像可画，其余照常。
    try { if (presence && typeof presence.set === 'function') presence.set({ enabled, stopped }); } catch { /* presence 是旁路 */ }
    const label = stopped ? t('settings.steward.wake') : t('settings.steward.stop');
    for (const id of ['cfgStewardStopBtn', 'stewardStopBtn']) {
      const node = byId(id);
      if (!node) continue;
      // 设置页那一枚是普通文字按钮；管家壳头部那一枚按原型 .head 是个 34px 的图标圆键 ——
      // 图标 ＋ 只给读屏看的同一句话（textContent 仍然逐字等于 label，界面上不再是一颗大按钮）。
      // F5a：字形是【电源符】，已停机时同一枚加一道斜杠 —— 停的是管家，不是某一条线程。
      if (id === 'stewardStopBtn') paintIconButton(node, stopped ? 'powerOff' : 'power', label);
      else node.textContent = label;
      node.dataset.stopped = stopped ? 'true' : 'false'; node.classList?.toggle('is-off', byId('cfgStewardEnabled')?.checked !== true);   // css/looks/next.css
      node.title = label;
      node.setAttribute('aria-label', label);
    }
    const shellBtn = byId('cfgStewardShellBtn');
    if (shellBtn) shellBtn.disabled = !enabled;
    // 管家关着时没有可停的东西:「一键停机」不提供(状态行已写「管家已关闭」)。
    const cfgStop = byId('cfgStewardStopBtn');
    if (cfgStop) cfgStop.hidden = !enabled;
    const stateText = byId('cfgStewardRunState');
    if (stateText) {
      stateText.textContent = !enabled
        ? t('settings.steward.stateOff')
        : (stopped ? t('settings.steward.stateStopped') : t('settings.steward.stateRunning'));
    }
  }

  // 「切到管家界面」不自己写 data-shell-mode（那是 117a 的单一写入点）：改基础页那个既有的
  // 壳模式选择器并触发它自己的 change，持久化／准入判定／fail-closed 全部白拿。
  function switchToStewardShell() {
    const select = byId('cfgShellMode');
    if (!select) return false;
    select.value = 'steward';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  /* ═══════════════ ② 新线程默认权限（四档表来自 steward-chips.js）═══════════════ */

  function currentPermission() {
    const mode = String(config().permissionMode || '');
    return STEWARD_PERMISSION_MODES.includes(mode) ? mode : STEWARD_PERMISSION_MODES[0];
  }

  function renderPermissionSelect() {
    const select = byId('cfgStewardDefaultPermission');
    if (!select) return;
    clear(select);
    for (const mode of STEWARD_PERMISSION_MODES) {
      const option = el('option', '', t(permissionLabelKey(mode, newTasks())));
      option.value = mode;
      select.appendChild(option);
    }
    // 配置里可能是 bypass 之类的 CLI 原生内部值：保留一条「保存的值」占位，不静默改写用户的盘。
    const saved = String(config().permissionMode || '');
    if (saved && !STEWARD_PERMISSION_MODES.includes(saved)) {
      const stale = el('option', '', t('settings.steward.permissionSaved', { value: saved }));
      stale.value = saved;
      select.appendChild(stale);
    }
    select.value = saved || STEWARD_PERMISSION_MODES[0];
    const hint = byId('cfgStewardPermissionHint');
    if (hint) hint.textContent = together([t(permissionHintKey(currentPermission(), newTasks()) || 'settings.steward.permissionUnknown'), isNextLook() && saidForGood(config()) && ' ' + t('look.rights.waived')]);
  }

  function hidePermissionConfirm() {
    const box = byId('cfgStewardPermissionConfirm'); if (box) box.hidden = true;
  }

  // 二次确认：文案与顺序【就是】js/confirm-panel.js 登记表里那一份（permissionConfirmSpec：智能自动是 §8.6
  // 那五条 STEWARD_CONFIRM_KEYS，全自动是它自己的四条；经 chips re-export 取得），不复制第二份。
  function showPermissionConfirm(mode, onAccept, onCancel) {
    const box = byId('cfgStewardPermissionConfirm');
    if (!box) { onAccept(); return; }
    const spec = permissionConfirmSpec(mode, judgesItself(mode, newTasks()));
    const title = byId('cfgStewardPermissionConfirmTitle');
    if (title) title.textContent = t(spec.titleKey);
    const list = byId('cfgStewardPermissionConfirmList');
    clear(list);
    if (list) for (const key of questionSays(spec, mode, config(), state)) list.appendChild(el('li', '', t(key)));
    const cancel = byId('cfgStewardPermissionCancel');
    const accept = byId('cfgStewardPermissionOk');
    if (cancel) { cancel.textContent = t(spec.cancelKey); cancel.onclick = () => { hidePermissionConfirm(); onCancel(); }; }
    if (accept) { accept.textContent = t(spec.okKey); accept.onclick = () => { hidePermissionConfirm(); onAccept(mode); }; }
    box.hidden = false;
    if (accept) accept.focus();
  }

  // 全局 permissionMode 的唯一写口。切「全自动」先出确认（界面这一半），服务端的 applyConfigPatch
  // 另有一道同码的 409 门（116-3 B1）——两半都在，脚本与界面走同一条纪律。
  async function setDefaultPermission(mode) {
    if (!STEWARD_PERMISSION_MODES.includes(mode)) return false;
    // 116-3 B1:服务端 applyConfigPatch 现在也有这道门(切「全自动」缺 confirm:true → 409
    // permission.confirm_required)。走到这里时确认弹窗已经点过「知道了」——两处写口
    //(设置页的选择器与管家盾牌菜单)都经 showPermissionConfirm 才调本函数,所以带上这个事实。
    if (!await saveConfig({ permissionMode: mode, confirm: true })) return false;
    // 经典壳顶栏的安全 chip 与隐藏的 permSelect 读的是同一份 config：把值同步过去，
    // 免得在下一次 refreshStatus 之前两处显示不一致（真正的重绘仍归 provider-settings）。
    const legacy = byId('permSelect');
    if (legacy) legacy.value = mode;
    renderPermissionSelect();
    renderShield();
    return true;
  }

  function onPermissionChange(event) {
    hidePermissionConfirm();
    const mode = String(event.target.value || '');
    if (!STEWARD_PERMISSION_MODES.includes(mode)) { renderPermissionSelect(); return; }
    if (STEWARD_PERMISSION_CONFIRM_MODES.includes(mode)) {
      showPermissionConfirm(mode, accepted => setDefaultPermission(accepted), () => renderPermissionSelect());
      return;
    }
    setDefaultPermission(mode);
  }

  /* ═══════════════ 盾牌（管家壳头部，§8.2 右上两个常驻图标之一）═══════════════ */

  // 117j copy-P2-4：盾牌菜单进 Esc 栈，关掉时把焦点还给盾牌键（键盘用户按完 Esc 要知道回到了哪里）。
  let releaseShieldEscape = null;
  function closeShield() {
    const menu = byId('stewardShieldMenu');
    if (menu) { menu.hidden = true; clear(menu); }
    const btn = byId('stewardShieldBtn');
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      try { btn.focus(); } catch { /* 宿主没有 focus 的环境 */ }
    }
    shieldOpen = false;
    if (releaseShieldEscape) { releaseShieldEscape(); releaseShieldEscape = null; }
  }

  function renderShield() {
    const btn = byId('stewardShieldBtn');
    if (!btn) return;
    const mode = currentPermission();
    // F5a：盾牌是家族标，档位画在盾【里面】（问号／铅笔／清单线／闪电）；档位名同时以文字常驻，
    // 图标不是唯一信号。字形名由档位名派生，本函数不认识任何一个档位名。
    paintShieldButton(btn, permissionIconName(mode), t(permissionLabelKey(mode, newTasks())));
    btn.dataset.permission = mode;
    btn.title = t('settings.steward.shieldTitle', { mode: t(permissionLabelKey(mode, newTasks())) });
    btn.setAttribute('aria-label', btn.title);
  }

  // 二次确认就地展开在盾牌菜单里：文案就是 permissionConfirmSpec 那一份（含 STEWARD_CONFIRM_KEYS），不复制第二份。
  function showShieldConfirm(menu, mode) {
    clear(menu);
    const spec = permissionConfirmSpec(mode, judgesItself(mode, newTasks()));
    const box = el('div', 'steward-chip-confirm');
    box.dataset.permissionMode = mode;
    box.appendChild(el('strong', '', t(spec.titleKey)));
    const list = el('ul');
    for (const key of questionSays(spec, mode, config(), state)) list.appendChild(el('li', '', t(key)));
    box.appendChild(list);
    const actions = el('div', 'steward-chip-confirm-actions');
    const cancel = el('button', 'steward-drawer-btn', t(spec.cancelKey));
    cancel.type = 'button';
    cancel.dataset.confirm = 'cancel';
    cancel.onclick = () => closeShield();
    const accept = el('button', 'steward-drawer-btn', t(spec.okKey));
    accept.type = 'button';
    accept.dataset.confirm = 'ok';
    accept.onclick = () => { closeShield(); setDefaultPermission(mode); };
    actions.append(cancel, accept);
    box.appendChild(actions);
    menu.appendChild(box);
    try { (isNextLook() ? cancel : accept).focus(); } catch { /* 宿主没有 focus 的环境 */ }   // new look: as below the box, the careful answer has the keyboard
  }

  function toggleShield() {
    const menu = byId('stewardShieldMenu');
    const btn = byId('stewardShieldBtn');
    if (!menu || !btn) return;
    if (shieldOpen) { closeShield(); return; }
    clear(menu);
    const current = currentPermission();
    for (const mode of STEWARD_PERMISSION_MODES) {
      const option = el('button', 'steward-shield-option');
      option.type = 'button';
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', current === mode ? 'true' : 'false');
      option.dataset.permissionMode = mode;
      option.append(
        el('span', 'steward-shield-option-label', t(permissionLabelKey(mode, newTasks()))),
        el('span', 'steward-shield-option-hint', t(permissionHintKey(mode, newTasks()))),
      );
      option.onclick = () => { if (mode === current && isNextLook()) { closeShield(); return; }   // new look: the line one is on already asks nothing
        // 2026-09-24 用户反馈：切「智能自动」跳去设置页再确认，不直观。改成就地在菜单里确认
        // （与线程 chip 菜单的 showAutoConfirm 同一个模具、同一份五条文案）。
        if (STEWARD_PERMISSION_CONFIRM_MODES.includes(mode)) {
          showShieldConfirm(menu, mode);
          return;
        }
        closeShield();
        setDefaultPermission(mode);
      };
      menu.appendChild(option);
    }
    if (isNextLook()) menu.appendChild(el('p', 'look-note', together([...newTasksSay(config(), state).map(key => t(key)), saidForGood(config()) && t('look.rights.waived')]))); menu.hidden = false;
    menu.id = menu.id || 'stewardShieldMenu';
    btn.setAttribute('aria-controls', 'stewardShieldMenu');   // copy-P2-4
    btn.setAttribute('aria-expanded', 'true');
    shieldOpen = true;
    releaseShieldEscape = stewardEscapeStack.push(
      () => { if (!shieldOpen) return false; closeShield(); return true; },
      // 117k：点别处收回。盾牌菜单与盾牌键自己不算「别处」。
      node => {
        const own = byId('stewardShieldMenu');
        const trigger = byId('stewardShieldBtn');
        return Boolean(node && ((own && own.contains(node)) || (trigger && trigger.contains(node))));
      },
    );
  }

  /* ═══════════════ ⑤ 记忆面板（§4「面板」）═══════════════ */

  const memoryItem = entry => memoryRow(entry, { state, t, tCount, editMemory, vetoMemory, restoreMemory, deleteMemory });
  async function deleteMemory(entry, row) {
    const body = JSON.stringify({ confirm: 'delete', id: entry.id, version: entry.updatedAt });
    if (!await call('/api/steward/memory/clear', { method: 'POST', body })) return;
    settingsEventStream?.publishLocal?.('steward.memory.changed', {});
    const group = row?.parentNode;
    if (!group?.isConnected) return;
    const rows = lastMemoryPayload.groups[group.dataset.kind];
    rows.splice(rows.indexOf(entry), 1);
    row.remove();
    if (!rows.length) group.remove();
    if (!Object.values(lastMemoryPayload.groups).some(list => list.length)) renderMemory(lastMemoryPayload);
  }

  function renderMemory(payload) {
    const panel = byId('cfgStewardMemoryPanel');
    if (!panel) return;
    lastMemoryPayload = payload;
    clear(panel);
    const groups = (payload && payload.groups) || {};
    let any = false;
    for (const kind of STEWARD_MEMORY_KINDS) {
      const rows = Array.isArray(groups[kind]) ? groups[kind] : [];
      if (!rows.length) continue;
      any = true;
      const group = el('div', 'steward-memory-group');
      group.dataset.kind = kind;
      group.appendChild(el('h5', 'steward-memory-group-title', t(`settings.steward.memory.kind.${kind}`)));
      for (const entry of rows) group.appendChild(memoryItem(entry));
      panel.appendChild(group);
    }
    if (!any) panel.appendChild(el('p', 'steward-memory-empty', t('settings.steward.memory.empty')));
  }

  async function loadMemory() {
    if (config().stewardEnabledV1 !== true) {
      const panel = byId('cfgStewardMemoryPanel');
      clear(panel);
      if (panel) panel.appendChild(el('p', 'steward-memory-empty', t('settings.steward.memory.disabled')));
      memoryLoaded = false;
      memoryShowsDisabled = true;
      return null;
    }
    const payload = await call('/api/steward/memory');
    if (!payload) return null;
    memoryLoaded = true;
    memoryShowsDisabled = false;
    renderMemory(payload);
    return payload;
  }

  async function editMemory(entry, text, box, version = entry.updatedAt) {
    const item = box.parentNode;
    let conflict = false;
    box.dataset.saving = 'yes';
    delete box.dataset.conflict;
    item.querySelector('.field-error')?.remove();
    const response = await call('/api/steward/memory/edit', {
      method: 'POST', body: JSON.stringify({ id: entry.id, text, version }),
    }, (message, error) => {
      conflict = apiErrorInfo(error).code === 'version_conflict';
      box.setAttribute('aria-invalid', 'true');
      item.lastElementChild.appendChild(el('span', 'field-error', message));
    });
    delete box.dataset.saving;
    if (!item.isConnected) return;
    if (!response) {
      if (!conflict) return;
      box.dataset.conflict = 'yes';
      const payload = await call('/api/steward/memory');
      const current = Object.values(payload?.groups || {}).flat().find(row => row.id === entry.id);
      if (current && item.isConnected) {
        const warning = item.querySelector('.field-error');
        const replace = button('steward-memory-btn', '', () => editMemory(entry, box.value.trim(), box, current.updatedAt));
        warning.replaceChildren(memoryLabel(el('span'), () => t('settings.steward.memory.changed', { text: current.text })),
          memoryLabel(replace, () => t('settings.steward.memory.replace')));
      }
      return;
    }
    box.removeAttribute('aria-invalid');
    note(t('settings.steward.memory.editDone'));
    Object.assign(entry, response.entry);
    box.dataset.version = String(entry.updatedAt || '');
    if (box.value.trim() !== text && doc().activeElement !== box && box.value.trim()) return editMemory(entry, box.value.trim(), box);
    if (doc().activeElement !== box) box.value = entry.text;
    const meta = item.lastElementChild;
    if (!meta.contains(doc().activeElement)) meta.replaceWith(memoryItem(entry).lastElementChild);
  }
  async function vetoMemory(entry) {
    if (!await call('/api/steward/memory/veto', { method: 'POST', body: JSON.stringify({ id: entry.id }) })) return null;
    note(t('settings.steward.memory.vetoDone'));
    return loadMemory();
  }
  async function restoreMemory(entry) {
    if (!await call('/api/steward/memory/restore', { method: 'POST', body: JSON.stringify({ id: entry.id }) })) return null;
    note(t('settings.steward.memory.restoreDone'));
    return loadMemory();
  }

  // 宿主准备完整副本，共用下载器复验后交给浏览器；惰性 import
  // 保持此设置模块可在不提供浏览器全局量的纯契约测试中加载。
  async function exportMemory(plaintext = false) {
    const { downloadPrivacyExport } = await import('./privacy-export.js');
    return downloadPrivacyExport({ kind: 'memory', plaintext });
  }

  function toggleClearConfirm(show) {
    const box = byId('cfgStewardMemoryClearConfirm');
    if (!box) return;
    box.hidden = !show;
    const input = byId('cfgStewardMemoryClearInput');
    if (input) { input.value = ''; if (show) input.focus(); }
  }

  async function clearMemory() {
    const input = byId('cfgStewardMemoryClearInput');
    const typed = String((input && input.value) || '').trim();
    // 后端要求 confirm 逐字 'clear'；前端先自查一次，免得把一次误按发成一条请求。
    if (typed !== 'clear') { problem(t('settings.steward.memory.clearNeedsWord')); return null; }
    if (!await call('/api/steward/memory/clear', { method: 'POST', body: JSON.stringify({ confirm: 'clear' }) })) return null;
    toggleClearConfirm(false);
    note(t('settings.steward.memory.clearDone'));
    // 128f-⑫（审计 D）：口袋只在点开、收件箱来新东西、线程换状态、定时任务变动时刷 —— 清空记忆这四样都不是，
    // 角标就一直挂着旧数。页内广播一帧（不经服务端），口袋订了它。
    if (settingsEventStream && typeof settingsEventStream.publishLocal === 'function') settingsEventStream.publishLocal('steward.memory.changed', {});
    return loadMemory();
  }

  /* ═══════════════ ⑥ 行动流水（§8.6 末条）═══════════════ */

  function toolLabel(tool) {
    const key = STEWARD_TOOL_LABEL_KEYS[String(tool || '')];
    return key ? t(key) : String(tool || '');
  }
  function permissionText(mode) {
    const key = permissionLabelKey(String(mode || ''));
    return key ? t(key) : (String(mode || '') || t('settings.steward.decisions.noPermission'));
  }

  async function undoDecision(row) {
    const target = undoTarget(row);
    if (!target) return null;
    const response = await call('/api/session/rewind', {
      method: 'POST',
      body: JSON.stringify({ sessionId: target.sessionId, targetTurnSeq: target.seq, rollbackFiles: true,
        guardExecution: true, expectedExecution: target.execution }),
    });
    if (!response) return null;
    // 回退没成真就不说「已撤销」（§8.1 原则 2 诚实优先）。
    note(response.ok === true ? t('settings.steward.decisions.undone') : t('settings.steward.decisions.undoFailed'), response.ok === true ? '' : 'err'); toastKeptCopies(response.filesReverted);
    // 128f-⑫（审计 D）：修前表不重读 —— 那一行仍挂着「撤销」、仍是撤销之前的样子，要关了设置再打开才对。
    if (response.ok === true) await loadDecisions();
    return response;
  }

  function decisionDetail(row) {
    const undoRef = (row && row.undoRef) || {};
    return t('settings.steward.decisions.detail', {
      tool: String(row.tool || ''),
      kind: String(undoRef.kind || t('settings.steward.decisions.noUndo')),
      args: JSON.stringify(row.args || {}),
    });
  }

  function visibleDecisions() {
    const threadSelect = byId('cfgStewardDecisionsThread');
    const dateInput = byId('cfgStewardDecisionsDate');
    const thread = String((threadSelect && threadSelect.value) || '');
    const day = String((dateInput && dateInput.value) || '');
    return decisionRows.filter(row => {
      if (thread && String(row.targetSessionId || '') !== thread) return false;
      if (day && localStamp(row.at).slice(0, 10) !== day) return false;
      return true;
    });
  }

  function renderDecisionsThreadFilter() {
    const select = byId('cfgStewardDecisionsThread');
    if (!select) return;
    const previous = select.value;
    clear(select);
    const all = el('option', '', t('settings.steward.decisions.allThreads'));
    all.value = '';
    select.appendChild(all);
    for (const sessionId of [...new Set(decisionRows.map(row => String(row.targetSessionId || '')).filter(Boolean))]) {
      const option = el('option', '', isNextLook() ? threadName(sessionId) : sessionId);
      option.value = sessionId;
      select.appendChild(option);
    }
    select.value = [...select.options].some(option => option.value === previous) ? previous : '';
  }

  const threadName = id => threadShownTitle(state?.sessions?.find(row => String(row.id) === id), id);
  // The new look: a list under the days. The rights of the thread are in the details.
  function logRows(host, rows) {
    let day = '', list = null;
    const midnight = at => new Date(at).setHours(0, 0, 0, 0);
    for (const row of rows) {
      const at = new Date(String(row.at || '')), known = !Number.isNaN(at.getTime()), ago = known ? Math.round((midnight(Date.now()) - midnight(at)) / 86400000) : -1;
      const head = !known ? '' : ago === 0 ? t('session.today') : ago === 1 ? t('look.shelf.yesterday') : at.toLocaleDateString(lang() || undefined, { month: 'long', day: 'numeric' });
      if (!list || head !== day) { day = head; host.appendChild(el('h5', '', head)); list = host.appendChild(el('ul', 'look-log')); }
      const item = el('li'), what = el('div', 'look-log-what', toolLabel(row.tool)), thread = String(row.targetSessionId || ''), said = basisText(row, t), basis = said === t('settings.steward.decisions.basisAuto') ? '' : said, acts = el('span', 'look-log-acts');
      item.dataset.decisionSeq = String(row.seq || 0); item.dataset.thread = thread;
      item.append(el('time', '', known ? at.toLocaleTimeString(lang() || undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''), what);
      if (row.tool === 'steward_config_set' && row.undoRef?.receipt) appendSettingsReceipt(what, { ok: true, receipt: row.undoRef.receipt, undoRef: row.undoRef }, { t, api: call, refresh: loadDecisions });
      if (thread) { const go = button('look-log-thread', threadName(thread), () => { if (typeof openThreadHandler === 'function') openThreadHandler(thread); }); go.title = go.textContent; item.append(go); }
      if (basis) item.append(el('p', 'steward-decision-basis', basis));
      const more = button('look-log-more', t('settings.steward.decisions.details'), () => { more.setAttribute('aria-expanded', String(words.hidden)); words.hidden = !words.hidden; });
      const words = el('p', 'steward-decision-basis', [!basis && said, permissionText(row.permissionMode), decisionDetail(row)].filter(Boolean).join(' · ')); words.hidden = true; more.setAttribute('aria-expanded', 'false');
      if (undoTarget(row)) acts.append(button('steward-decision-btn', t('settings.steward.decisions.undo'), () => undoDecision(row)));
      acts.append(more); item.append(acts, words); list.appendChild(item);
    }
  }

  function renderDecisions() {
    const host = byId('cfgStewardDecisions');
    if (!host) return;
    clear(host);
    const rows = visibleDecisions();
    if (!rows.length) {
      host.appendChild(el('p', 'steward-decisions-empty', t(decisionRows.length ? 'palette.empty' : 'settings.steward.decisions.empty')));   // 有流水、只是没有合这个条件的
      return;
    }
    if (isNextLook()) { logRows(host, rows); return; }
    const table = el('table');
    const head = el('tr');
    for (const key of ['at', 'what', 'thread', 'permission', 'basis', 'undo']) {
      head.appendChild(el('th', '', t(`settings.steward.decisions.col.${key}`)));
    }
    table.appendChild(el('thead')).appendChild(head);
    const body = el('tbody');
    for (const row of rows) {
      const tr = el('tr');
      tr.dataset.decisionSeq = String(row.seq || 0);
      tr.dataset.thread = String(row.targetSessionId || '');
      tr.appendChild(el('td', '', localStamp(row.at)));
      const what = el('td', '', toolLabel(row.tool));
      if (row.tool === 'steward_config_set' && row.undoRef?.receipt) appendSettingsReceipt(what, { ok: true, receipt: row.undoRef.receipt, undoRef: row.undoRef }, { t, api: call, refresh: loadDecisions });
      tr.appendChild(what);
      tr.appendChild(el('td', '', String(row.targetSessionId || '')));
      tr.appendChild(el('td', '', permissionText(row.permissionMode)));
      tr.appendChild(el('td', 'steward-decision-basis', basisText(row, t)));
      const actions = el('td');
      if (undoTarget(row)) actions.appendChild(button('steward-decision-btn', t('settings.steward.decisions.undo'), () => undoDecision(row)));
      else actions.appendChild(button('steward-decision-btn', t('settings.steward.decisions.details'), () => note(decisionDetail(row))));
      tr.appendChild(actions);
      body.appendChild(tr);
    }
    table.appendChild(body);
    host.appendChild(table);
  }

  async function loadDecisions() {
    if (config().stewardEnabledV1 !== true) {
      const host = byId('cfgStewardDecisions');
      clear(host);
      if (host) host.appendChild(el('p', 'steward-decisions-empty', t('settings.steward.decisions.disabled')));
      decisionsLoaded = false;
      decisionsShowDisabled = true;
      return null;
    }
    const payload = await call(`/api/steward/decisions?limit=${encodeURIComponent(decisionsLimit)}`);
    if (!payload) return null;
    decisionsLoaded = true;
    decisionsShowDisabled = false;
    decisionRows = Array.isArray(payload.rows) ? payload.rows : [];
    renderDecisionsThreadFilter();
    renderDecisions();
    const more = byId('cfgStewardDecisionsMoreBtn');
    if (more) more.disabled = decisionsLimit >= STEWARD_DECISIONS_MAX || Number(payload.total || 0) <= decisionRows.length;
    return payload;
  }

  async function loadMoreDecisions() {
    decisionsLimit = Math.min(STEWARD_DECISIONS_MAX, decisionsLimit + STEWARD_DECISIONS_PAGE);
    return loadDecisions();
  }

  /* ═══════════════ ④ 模型与预算 ═══════════════ */

  const { renderProviderSelect, renderStewardFallbacks, fillStewardModel, saveStewardModel } = createStewardModelControls({ config, t, saveConfig });

  /* ═══════════════ ④d 定时任务（121-K7 立面，123-M2 接真数据；37 号文 §3.6）═══════════════ */
  // 121-K7 那一版是【只读】的（后端零实现，读不到就说「还没有定时任务」）。M1 把六条 API 落地
  // 之后，这一块改成【可建可改】：列表 ＋ 行内三个动作 ＋ 展开最近 5 次 ＋ 新建表单。
  //
  // 三条纪律：
  //   · 零 innerHTML —— 表单是 index.html 里的静态 DOM（五档计划各自的字段用 hidden 切换，
  //     不重画），列表行全部 createElement + textContent；
  //   · 无「路径 ＋ 复制」反模式（28 号 §2 / 27 号 §8.1）—— 产出线程只有一枚「打开这条线程」，
  //     它在如意里打开，界面上一个路径字符都不印；
  //   · 计划的人话【不在这里第二次判定】：服务端的 describeSchedule（06j 纯函数）给键与参数，
  //     本文件只把它翻成本地语言。weekly 那一支的 dayKeys 是键的数组,逐个翻完再拼。
  // 读列表仍走 js/rail-pocket.js 的 readScheduleTasks（口袋计数、焦点栏「接下来」与这张表同一发、
  // 同一序），但**这张表要的是全量字段**（describeKey / state / policy），所以另存一份原始行 ——
  // normalizeScheduleTasks 那一份只留 K7 要的四个字段，够不着徽标与展开。
  const SCHEDULE_TASKS_PATH = '/api/scheduler/tasks';
  const SCHEDULE_RUNS_LIMIT = 5;
  const fullAuto = 'bypass';
  const mayScheduleFullAuto = () => STEWARD_PERMISSION_CONFIRM_MODES.includes(currentPermission());
  let schedulePermissionSeeded = false;
  let scheduleEditingId = '', scheduleTemplates = [], schedulePreviewBody = '', scheduleTemplatesTicket = 0, scheduleEditingEpoch = 0,
    scheduleFormUsed = false;   // 表单里还是上一条任务的内容（改过它，或刚建成一条）
  // 五档计划各自要显示哪几个字段块（表单里的其余块 hidden）。表在这里只有一份。
  const SCHEDULE_KIND_FIELDS = Object.freeze({
    once: ['at', 'date'], daily: ['at'], weekly: ['at', 'days'], monthly: ['at', 'dom'], cron: ['cron'],
  });
  const SCHEDULE_FIELD_BLOCKS = Object.freeze({
    at: 'cfgStewardScheduleAtBlock', date: 'cfgStewardScheduleDateBlock',
    days: 'cfgStewardScheduleDaysBlock', dom: 'cfgStewardScheduleDomBlock', cron: 'cfgStewardScheduleCronBlock',
  });
  // 触发模式与结果各自的人话键。**这两张表是界面侧 J10／J11 的落点**：
  //   · J10 —— 补跑必须显示成「补跑」，不能冒充「准时」；
  //   · J11 —— 崩溃后那一次是「结果未知，先核对」，不能显示成「成功」。
  const SCHEDULE_MODE_KEYS = Object.freeze({
    ontime: 'scheduler.mode.ontime', late: 'scheduler.mode.late', manual: 'scheduler.mode.manual',
  });
  const SCHEDULE_OUTCOME_KEYS = Object.freeze({
    succeeded: 'scheduler.outcome.succeeded', failed: 'scheduler.outcome.failed',
    needs_you: 'scheduler.outcome.needs_you', skipped: 'scheduler.outcome.skipped',
    unknown: 'scheduler.outcome.unknown',
  });
  let scheduleLoaded = false;
  let settingsEventStream = null;   // 128f-⑫：setEventStream 记下来，清空记忆之后页内广播用
  let scheduleRows = [];        // 最近一次读到的【全量】任务行
  let scheduleProblem = null;   // 最近一次没读到的原因（功能关着、表读不出来）；读到了就是空
  let scheduleSwitchedOn = false;   // 读它的那一刻「运行定时任务」开着没有
  let scheduleOpenRuns = '';    // 当前展开的是哪一条（同时只展开一条，省一发请求也省一屏噪音）
  let openThreadHandler = null; // 迟绑定：点 sessionId 在【如意内】打开那条线程（不给路径）

  const lang = () => (doc() && doc().documentElement && doc().documentElement.lang) || '';
  // 06j 的 describeSchedule 只回键与参数（纯函数不认识语言）。weekly 的通用那一支带 dayKeys，
  // 逐个翻完再用一个也走目录的连接符拼起来。
  function scheduleDescribeText(task) {
    const key = String((task && task.describeKey) || '');
    if (!key) return '';
    const params = (task && task.describeParams && typeof task.describeParams === 'object') ? task.describeParams : {};
    if (Array.isArray(params.dayKeys)) {
      return t(key, { ...params, days: params.dayKeys.map(dayKey => t(dayKey)).join(t('scheduler.dowJoin')) });
    }
    return t(key, params);
  }
  function scheduleResultBadge(state) {
    const outcome = String((state && state.lastResult) || '');
    if (!outcome) return { text: t('settings.steward.schedule.never'), outcome: '', mode: '' };
    const mode = String((state && state.lastMode) || '');
    const outcomeText = t(SCHEDULE_OUTCOME_KEYS[outcome] || 'scheduler.outcome.unknown');
    const modeText = mode && SCHEDULE_MODE_KEYS[mode] ? t(SCHEDULE_MODE_KEYS[mode]) : '';
    return { text: modeText ? `${outcomeText} · ${modeText}` : outcomeText, outcome, mode };
  }

  function scheduleRunRow(run) {
    const item = el('li', 'steward-schedule-run');
    const firedAt = Date.parse(String(run.firedAt || run.dueAt || ''));
    item.appendChild(el('span', 'steward-schedule-run-when',
      Number.isFinite(firedAt) ? new Date(firedAt).toLocaleString(lang() || undefined) : ''));
    const badge = scheduleResultBadge({ lastResult: run.outcome, lastMode: run.mode });
    const chip = el('span', 'steward-schedule-badge', badge.text);
    chip.dataset.outcome = badge.outcome;
    chip.dataset.mode = badge.mode;
    item.appendChild(chip);
    if (run.snapshot?.payload?.kind === 'playbook') item.appendChild(el('span', 'field-help muted', run.snapshot.payload.template.title));
    if (run.error) {
      const key = scheduleRecoveryKey(run.error, Boolean(run.sessionId));
      item.appendChild(el('span', 'field-help muted', run.again ? t('settings.steward.schedule.recovery.again', { time: new Date(run.again).toLocaleTimeString(lang() || undefined, { hour: '2-digit', minute: '2-digit' }) }) : t(key)));
    }
    if (run.sessionId) {
      // 唯一的落点：在如意里打开那条线程。**不印路径、不给复制**（28 号 §2 的 UX 红线）。
      const open = button('steward-schedule-run-open', t('settings.steward.schedule.openThread'),
        () => { if (typeof openThreadHandler === 'function') openThreadHandler(String(run.sessionId)); });
      open.dataset.sessionId = String(run.sessionId);
      item.appendChild(open);
    }
    return item;
  }

  // 40 号文 P0③：取回 runs 的这一趟里，整张表可能被一帧 schedule.changed 重画过 —— 那时手上这个
  // host 已经脱离文档，往里 append 等于画给空气看（scheduler-ui.browser 的 B3 就是这么红的）。
  // 认「用户要看的是哪一条」这件事，落点重新找一次。
  function liveRunsHost(taskId, host) {
    if (host && host.isConnected) return host;
    const root = doc();
    const row = root ? root.querySelector(`#cfgStewardSchedule .steward-schedule-row[data-task-id="${CSS.escape(String(taskId))}"]`) : null;
    return row ? row.querySelector('.steward-schedule-runs') : null;
  }
  // 代码走查 C13：每次点击领一张号。取回来的时候号已经不是最新的（这期间用户又点过：收起了、或换了一条）
  // 就什么都不画 —— 修前快速点两下，旧请求回来会把用户刚收起的面板重新打开。表重画不领号，照旧认回来。
  let runsTicket = 0;
  async function toggleRuns(taskId, host) {
    const ticket = ++runsTicket;
    if (scheduleOpenRuns === taskId) { scheduleOpenRuns = ''; host.hidden = true; clear(host); return 0; }
    scheduleOpenRuns = taskId;
    clear(host);
    host.hidden = false;
    const response = await call(`${SCHEDULE_TASKS_PATH}/${encodeURIComponent(taskId)}/runs?limit=${SCHEDULE_RUNS_LIMIT}`);
    if (ticket !== runsTicket) return 0;
    const live = liveRunsHost(taskId, host);
    if (!live) return 0;                 // 那一条整个没了（被删）：没有落点，也就没什么可画
    scheduleOpenRuns = taskId;           // 重画把它清空过，重新认回来
    clear(live);
    live.hidden = false;
    const runs = (response && Array.isArray(response.runs)) ? response.runs : [];
    if (!runs.length) { live.appendChild(el('li', 'steward-schedule-empty', t('settings.steward.schedule.runsEmpty'))); return 0; }
    for (const run of runs) live.appendChild(scheduleRunRow(run));
    return runs.length;
  }

  async function scheduleAction(pathname, options) {
    const response = await call(pathname, options);
    if (response?.savePending) toast(t('settings.steward.schedule.savePending'), 'warn');
    if (response) await loadSchedule();
    return !!response;
  }

  function scheduleTaskRow(task) {
    const state = (task && task.state && typeof task.state === 'object') ? task.state : {};
    const item = el('li', 'steward-schedule-row');
    item.dataset.taskId = String(task.id || '');
    item.dataset.enabled = state.enabled === false ? 'false' : 'true';
    const head = el('div', 'steward-schedule-head');
    head.appendChild(el('span', 'steward-schedule-name', String(task.title || task.name || '')));
    const described = scheduleDescribeText(task);
    if (described) head.appendChild(el('span', 'steward-schedule-plan', described));
    const nextMs = Date.parse(String(task.nextRunAt || ''));
    const when = state.enabled === false
      ? t('settings.steward.schedule.paused')
      : (Number.isFinite(nextMs) ? t('settings.steward.schedule.next', { when: scheduleWhenLabel(nextMs, lang()) }) : state.lastResult === 'succeeded' ? '' : t('settings.steward.schedule.noMore'));
    if (when) head.appendChild(el('span', 'steward-schedule-when', when));
    const badge = scheduleResultBadge(state);
    const chip = el('span', 'steward-schedule-badge', badge.text);
    chip.dataset.outcome = badge.outcome;
    chip.dataset.mode = badge.mode;
    head.appendChild(chip);
    if (task.target?.steward === true) head.appendChild(el('span', 'field-help muted', t('settings.steward.schedule.bySteward')));
    else if (task.payload?.kind === 'prompt' || task.payload?.kind === 'playbook') {
      const own = permissionLabelKey(savedSchedulePermission(task)), key = own || 'settings.steward.schedule.permission.global';
      if (own || !isNextLook()) head.appendChild(el('span', 'field-help muted', t('settings.steward.schedule.permission.saved', { mode: t(key) })));
    }
    if (task.payload?.kind === 'playbook') head.appendChild(el('span', 'field-help muted', task.payload.template.title));
    if (state.queuedOccurrence || state.inFlightSnapshot) head.appendChild(el('span', 'field-help muted', t('settings.steward.schedule.waitingCopy')));
    item.appendChild(head);

    const actions = el('div', 'steward-schedule-actions');
    const id = encodeURIComponent(String(task.id || ''));
    actions.appendChild(button('steward-schedule-act', t('settings.steward.schedule.edit'), () => editSchedule(task)));
    actions.appendChild(button('steward-schedule-act',
      t(state.enabled === false ? 'settings.steward.schedule.resume' : 'settings.steward.schedule.pause'),
      () => scheduleAction(`${SCHEDULE_TASKS_PATH}/${id}`, {
        method: 'PATCH', body: JSON.stringify({ enabled: state.enabled === false }),
      })));
    // 40 号文 P0①：「立即运行」与「删除」两枚不可逆动作先问一句。confirmDanger 的契约是
    // 「返回 false 一律表示没得到允许」（取消／✕／Esc／点背影／键写错都算），所以必须 await 之后再动手。
    const taskTitle = String(task.title || task.name || '');
    actions.appendChild(button('steward-schedule-act', t('settings.steward.schedule.runNow'),
      async () => {
        if (!await confirmDanger({ name: 'scheduleRunNow', bodyParams: { title: taskTitle } })) return false;
        return scheduleAction(`${SCHEDULE_TASKS_PATH}/${id}/run-now`, { method: 'POST' });
      }));
    const runsHost = el('ul', 'steward-schedule-runs');
    runsHost.hidden = true;
    actions.appendChild(button('steward-schedule-act', t('settings.steward.schedule.runs'),
      () => toggleRuns(String(task.id || ''), runsHost)));
    actions.appendChild(button('steward-schedule-act steward-schedule-del', t('settings.steward.schedule.delete'),
      async () => {
        if (!await confirmDanger({ name: 'scheduleDelete', bodyParams: { title: taskTitle } })) return false;
        return scheduleAction(`${SCHEDULE_TASKS_PATH}/${id}`, { method: 'DELETE' });
      }));
    item.appendChild(actions);
    item.appendChild(runsHost);
    return item;
  }

  // 排序：与口袋／「接下来」同一序（下次触发升序），但**暂停与算不出下一次的也要在表里**——
  // upcomingSchedules 会把它们滤掉（那是「接下来」要的语义，不是这张表要的）。
  function scheduleSorted(tasks) {
    return [...tasks].sort((a, b) => {
      const ax = Date.parse(String(a.nextRunAt || '')) || Number.MAX_SAFE_INTEGER;
      const bx = Date.parse(String(b.nextRunAt || '')) || Number.MAX_SAFE_INTEGER;
      return ax - bx;
    });
  }

  function renderSchedule(tasks) {
    const list = byId('cfgStewardSchedule');
    if (!list) return 0;
    clear(list);
    const rows = scheduleSorted(tasks);
    if (!rows.length) {
      // 没读到就说为什么没读到：任务都还在，一句「还没有定时任务」会让人再建一遍。
      const why = scheduleProblem ? scheduleErrorReason({ error: scheduleProblem }) : '';
      list.appendChild(el('li', 'steward-schedule-empty', why || t('settings.steward.schedule.empty')));
      return 0;
    }
    for (const task of rows) list.appendChild(scheduleTaskRow(task));
    return rows.length;
  }
  // 重画之后把用户展开着的那一格展开回来。**落点重新找**（重画换了节点），那一条被删了就什么都不做。
  function reopenRuns(taskId) {
    const host = liveRunsHost(taskId, null);
    if (!host) return Promise.resolve(0);     // 那一条被删了：没什么可展开的
    return toggleRuns(taskId, host);
  }
  // 40 号文 P0③：推送来的刷新不该把用户正看着的那一格收起来 —— 别处（管家建了一条／到点跑完了）
  // 派来的一帧会重建整张表。
  //
  // 127-F6：那一版把「记住展开的是哪一条」记在【这一趟起跑时】，于是只护住了「按下这一帧之前
  // 就展开着的」那一条；**在这一发在飞的那几百毫秒里展开的，照样被扔掉**，而本块零计时器、
  // 再也没有下一次纠正。真红的形状（scheduler-ui.browser B3/B4，探针实测）：按了刷新键（一发
  // GET /api/scheduler/tasks 在飞）、紧接着点「最近几次」，两发的答复差 3 ms 回来 —— runs 那一行
  // 先画上、随即被这次重画整张表扔掉，「最近几次」从此恒空，B4 于是拿着空对象打出 mode=undefined。
  // 修法：把「展开着哪一条」读在【重画这一刻】，并且只在 loadSchedule 这一处判 —— 推送、按刷新键、
  // 做完一个动作三条路从此同一个口径（原来推送一条路自己判一遍，正是两处判据分家的那个缝）。
  async function loadSchedule() {
    let payload = null;
    scheduleSwitchedOn = config().schedulerEnabledV1 === true;
    try { payload = await api(SCHEDULE_TASKS_PATH); scheduleProblem = null; } catch (error) { payload = null; scheduleProblem = error; }
    scheduleRows = (payload && Array.isArray(payload.tasks)) ? payload.tasks : [];
    scheduleLoaded = true;
    const openId = scheduleOpenRuns;    // 读在重画这一刻：这一发在飞期间展开的那一条也算
    scheduleOpenRuns = '';
    const rows = renderSchedule(scheduleRows);
    if (openId) void reopenRuns(openId);
    return rows;
  }

  /* ── 新建表单 ─────────────────────────────────────────────────────────── */
  function scheduleFormError(message) {
    const node = byId('cfgStewardScheduleFormError');
    if (node) node.textContent = String(message || '');
  }
  // 五档各显示各自那几块。同时 prompt 载荷才有「在哪儿跑 / 哪一条线程 / 权限档」。
  // A blank saved permission means "follow global". Only a fresh thread task gets the new default.
  function savedSchedulePermission(task) {
    const mode = task.autonomy?.permissionMode;
    return mode === fullAuto && task.autonomy?.fullAutoConfirmed !== true ? '' : mode || '';
  }
  function syncSchedulePermission() {
    const select = byId('cfgStewardSchedulePermission'), hint = byId('cfgStewardSchedulePermissionHint');
    if (!select || byId('cfgStewardScheduleForm')?.hidden || byId('cfgStewardSchedulePermissionBlock')?.hidden) return;
    const allowed = mayScheduleFullAuto(), option = select.querySelector('option[value="bypass"]');
    if (option) option.disabled = !allowed;
    if (!scheduleEditingId && !schedulePermissionSeeded) {
      select.value = allowed ? fullAuto : '';
      schedulePermissionSeeded = true;
    }
    if (hint) {
      const key = !allowed ? 'settings.steward.schedule.permission.limited'
        : select.value === fullAuto ? 'settings.steward.schedule.permission.wide' : 'settings.steward.schedule.permission.ceiling';
      hint.textContent = t(key, { smart: t(permissionLabelKey(STEWARD_PERMISSION_CONFIRM_MODES[0])), full: t(permissionLabelKey(fullAuto)) });
    }
  }
  function syncScheduleForm() {
    const kind = String((byId('cfgStewardScheduleKind') || {}).value || 'once');
    const wanted = SCHEDULE_KIND_FIELDS[kind] || SCHEDULE_KIND_FIELDS.once;
    for (const [field, blockId] of Object.entries(SCHEDULE_FIELD_BLOCKS)) {
      const block = byId(blockId);
      if (block) block.hidden = !wanted.includes(field);
    }
    const payloadKind = String((byId('cfgStewardSchedulePayloadKind') || {}).value || 'reminder');
    const isPrompt = payloadKind !== 'reminder';
    const playbookBlock = byId('cfgStewardSchedulePlaybookBlock');
    if (playbookBlock) playbookBlock.hidden = payloadKind !== 'playbook';
    const textBlock = byId('cfgStewardScheduleTextBlock');
    if (textBlock) textBlock.hidden = payloadKind === 'playbook';
    for (const field of (byId('cfgStewardScheduleInputs')?.querySelectorAll('[data-input-key]') || [])) field.disabled = payloadKind !== 'playbook';
    const targetBlock = byId('cfgStewardScheduleTargetBlock');
    if (targetBlock) targetBlock.hidden = !isPrompt;
    // 170-10：由管家自己看。新建时才能选（管家得开着）；已有的任务只有本来就是这一种的才列着这一项。没有线程，也就没有权限和档位可说。
    const target = byId('cfgStewardScheduleTarget'), choice = byId('cfgStewardScheduleTargetSteward'), editing = scheduleRows.find(row => row.id === scheduleEditingId);
    const may = payloadKind === 'prompt' && (scheduleEditingId ? editing?.target?.steward === true : config().stewardEnabledV1 === true);
    if (choice) choice.hidden = choice.disabled = !may;
    if (target?.value === 'steward' && !may && isPrompt) target.value = 'new-session';
    const own = may && target?.value === 'steward', hint = byId('cfgStewardScheduleStewardHint');
    if (hint) hint.hidden = !own;
    const permissionBlock = byId('cfgStewardSchedulePermissionBlock');
    if (permissionBlock) permissionBlock.hidden = !isPrompt || own;
    syncSchedulePermission();
    const existing = isPrompt && String((byId('cfgStewardScheduleTarget') || {}).value || '') === 'existing-session';
    const sessionBlock = byId('cfgStewardScheduleSessionBlock');
    if (sessionBlock) sessionBlock.hidden = !existing;
    // 127 波 2-ter S-a：档位只对「开新线程」有意义（既有线程有它自己的引擎）——与服务端 06j 同一口径。
    const tierBlock = byId('cfgStewardScheduleTierBlock');
    if (tierBlock) tierBlock.hidden = !(isPrompt && !existing && !own);
    return kind;
  }
  // 「哪一条线程」的候选来自左栏已经取回来的那一份（GET /api/missions），不裸发第二份请求。
  // keep：这条任务本来就在哪条线程里跑。它不在最近的名单里也要在，否则一存就把线程弄丢了。
  async function fillScheduleSessions(epoch = scheduleEditingEpoch, keep = '') {
    const select = byId('cfgStewardScheduleSessionId');
    if (!select) return 0;
    let rows = [];
    try {
      const payload = await api('/api/missions?limit=50');
      rows = (payload && Array.isArray(payload.missions)) ? payload.missions : [];
    } catch { rows = []; }
    if (keep && !rows.some(row => row && row.sessionId === keep)) {
      const own = await api('/api/missions?sessionIds=' + encodeURIComponent(keep)).catch(() => null);
      rows = [...rows, ((own && Array.isArray(own.missions)) ? own.missions : []).find(row => row && row.sessionId === keep) || { sessionId: keep }];
    }
    if (epoch !== scheduleEditingEpoch || byId('cfgStewardScheduleForm')?.hidden) return 0;
    clear(select);
    for (const row of rows) {
      const sessionId = String((row && row.sessionId) || '');
      if (!sessionId) continue;
      const option = el('option', '', (row.missionTitle || row.title ? threadShownTitle({ title: row.missionTitle || row.title }, t('session.untitled')) : sessionId));
      option.value = sessionId;
      select.appendChild(option);
    }
    return select.options.length;
  }
  function fillScheduleInputs(values = null, checks = null) {
    const host = byId('cfgStewardScheduleInputs'), select = byId('cfgStewardSchedulePlaybook');
    if (!host || !select) return;
    const template = scheduleTemplates[Number(select.value)];
    clear(host);
    for (const input of (template?.inputs || [])) {
      const wrap = el('label', 'field-block');
      wrap.appendChild(el('span', '', input.label + (input.required ? ' *' : '') + ' · ' + t('playbook.reuse.type.' + input.type)));
      const field = el(input.type === 'text' ? 'textarea' : 'input', '');
      if (input.type === 'text') field.rows = 2; else field.type = 'text';
      field.dataset.inputKey = input.key; field.dataset.inputType = input.type;
      field.maxLength = 4000; field.required = input.required === true;
      field.disabled = byId('cfgStewardSchedulePayloadKind')?.value !== 'playbook';
      field.value = values?.[input.key] || '';
      wrap.appendChild(field); host.appendChild(wrap);
    }
    const node = byId('cfgStewardScheduleChecks');
    if (node) node.value = (checks || template?.reuse?.checks || []).join('\n');
    schedulePreviewBody = '';
  }
  function schedulePlaybookDraft() {
    const template = scheduleTemplates[Number(byId('cfgStewardSchedulePlaybook')?.value)];
    if (!template) return null;
    const values = {};
    for (const field of (byId('cfgStewardScheduleInputs')?.querySelectorAll('[data-input-key]') || [])) values[field.dataset.inputKey] = field.value;
    return { payload: { kind: 'playbook', template, values, checks: String(byId('cfgStewardScheduleChecks')?.value || '').split('\n') } };
  }
  async function fillSchedulePlaybooks(task = null, epoch = scheduleEditingEpoch, preserveDraft = false) {
    if (epoch !== scheduleEditingEpoch || byId('cfgStewardScheduleForm')?.hidden) return;
    const select = byId('cfgStewardSchedulePlaybook'); if (!select) return;
    const ticket = ++scheduleTemplatesTicket;
    scheduleFormError('');
    try {
      const response = await api('/api/playbooks');
      if (epoch !== scheduleEditingEpoch || ticket !== scheduleTemplatesTicket || byId('cfgStewardScheduleForm')?.hidden) return;
      if (preserveDraft) task = schedulePlaybookDraft(); // read latest typing before replacing options
      scheduleTemplates = response?.playbooks || [];
      const pinned = task?.payload?.kind === 'playbook' ? task.payload.template : null;
      if (pinned && !scheduleTemplates.some(pb => pb.id === pinned.id && pb.revision === pinned.revision)) scheduleTemplates.unshift(pinned);
      clear(select);
      for (const [index, template] of scheduleTemplates.entries()) {
        const option = el('option', '', template.title + (template === pinned ? ' · ' + t('settings.steward.schedule.savedCopy') : ''));
        option.value = String(index); select.appendChild(option);
      }
      if (pinned) select.value = String(scheduleTemplates.findIndex(pb => pb.id === pinned.id && pb.revision === pinned.revision));
      fillScheduleInputs(task?.payload?.values, task?.payload?.checks);
    } catch (error) {
      if (epoch === scheduleEditingEpoch && ticket === scheduleTemplatesTicket && !byId('cfgStewardScheduleForm')?.hidden) scheduleFormError(t('settings.steward.schedule.form.failed', { reason: scheduleErrorReason({ error }) }));
    }
  }
  async function editSchedule(task) {
    scheduleEditingId = task.id;
    toggleScheduleForm(true);
    const epoch = scheduleEditingEpoch;
    const put = (id, value) => { const node = byId('cfgStewardSchedule' + id); if (node) node.value = value == null ? '' : String(value); };
    put('Title', task.title); put('Kind', task.schedule.kind); put('At', task.schedule.at);
    put('Date', task.schedule.date); put('Dom', task.schedule.dayOfMonth || 1); put('Cron', task.schedule.expr);
    put('Timezone', task.schedule.tz === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : task.schedule.tz);
    put('PayloadKind', task.payload.kind); put('Text', task.payload.text); put('Target', task.target.steward === true ? 'steward' : task.target.fresh === true ? 'always-new' : task.target.mode);
    put('Permission', savedSchedulePermission(task)); put('Tier', task.target.tier);
    syncScheduleForm();
    put('OnMissed', task.policy.onMissed); put('Grace', task.policy.graceMinutes);
    const days = byId('cfgStewardScheduleDaysBlock');
    if (days) for (const node of days.querySelectorAll('input[data-dow]')) node.checked = (task.schedule.days || []).includes(Number(node.dataset.dow));
    await fillScheduleSessions(epoch, String(task.target.sessionId || ''));
    if (epoch !== scheduleEditingEpoch) return;
    put('SessionId', task.target.sessionId);
    await fillSchedulePlaybooks(task, epoch);
    if (epoch !== scheduleEditingEpoch) return;
    syncScheduleForm();
  }
  function scheduleFormPlan(kind) {
    const at = String((byId('cfgStewardScheduleAt') || {}).value || '');
    if (kind === 'cron') return { kind, expr: String((byId('cfgStewardScheduleCron') || {}).value || '') };
    if (kind === 'once') return { kind, at, date: String((byId('cfgStewardScheduleDate') || {}).value || '') };
    if (kind === 'weekly') {
      const box = byId('cfgStewardScheduleDaysBlock');
      const days = box ? [...box.querySelectorAll('input[data-dow]')].filter(node => node.checked).map(node => Number(node.dataset.dow)) : [];
      return { kind, at, days };
    }
    if (kind === 'monthly') return { kind, at, dayOfMonth: Number((byId('cfgStewardScheduleDom') || {}).value) };
    return { kind, at };
  }
  // 走查 W1-14：「建这一条」没有在途锁，网慢时双击就 POST 两次建出两条任务。在途标志 + 禁用按钮，finally 恢复。
  let scheduleSubmitting = false;
  async function submitSchedule() {
    if (scheduleSubmitting) return false;
    scheduleSubmitting = true;
    const submitBtn = byId('cfgStewardScheduleSubmitBtn');
    if (submitBtn) submitBtn.disabled = true;
    try { return await submitScheduleOnce(); }
    finally { scheduleSubmitting = false; if (submitBtn) submitBtn.disabled = false; }
  }
  async function submitScheduleOnce() {
    const epoch = scheduleEditingEpoch;
    scheduleFormError('');
    const body = scheduleFormBody();
    if (scheduleFormIncomplete(body)) return false;
    if (body.payload.kind === 'playbook' && schedulePreviewBody !== JSON.stringify(body)) {
      await previewSchedule();
      return false;
    }
    if (body.autonomy?.permissionMode === fullAuto) {
      if (!mayScheduleFullAuto()) {
        syncSchedulePermission();
        scheduleFormError(t('settings.steward.schedule.permission.chooseLower'));
        return false;
      }
      const spec = permissionConfirmSpec(fullAuto);
      const accepted = await confirmDanger({ ...spec, listKeys: questionSays(spec, fullAuto, config(), state),
        bodyKey: 'settings.steward.schedule.permission.confirm', bodyParams: { title: body.title } });
      if (!accepted || epoch !== scheduleEditingEpoch || JSON.stringify(body) !== JSON.stringify(scheduleFormBody())) return false;
      if (!mayScheduleFullAuto()) {
        syncSchedulePermission();
        scheduleFormError(t('settings.steward.schedule.permission.chooseLower'));
        return false;
      }
      // Only this save owns the approval. Never send it with previews or retain it on the next edit.
      body.autonomy.fullAutoConfirmed = true;
    }
    let response = null;
    try { response = await api(scheduleEditingId ? `${SCHEDULE_TASKS_PATH}/${encodeURIComponent(scheduleEditingId)}` : SCHEDULE_TASKS_PATH, { method: scheduleEditingId ? 'PATCH' : 'POST', body: JSON.stringify(body) }); }
    catch (error) { response = { ok: false, error }; }
    if (epoch !== scheduleEditingEpoch) return false;
    if (!response || response.ok !== true) {
      scheduleFormError(t('settings.steward.schedule.form.failed', { reason: scheduleErrorReason(response) }));
      return false;
    }
    toggleScheduleForm(false);
    scheduleFormUsed = true;
    await loadSchedule();
    return true;
  }
  function scheduleFormBody() {
    const kind = String((byId('cfgStewardScheduleKind') || {}).value || 'once');
    const payloadKind = String((byId('cfgStewardSchedulePayloadKind') || {}).value || 'reminder');
    const body = {
      title: String((byId('cfgStewardScheduleTitle') || {}).value || '').trim(),
      schedule: scheduleFormPlan(kind),
      payload: { kind: payloadKind, text: String((byId('cfgStewardScheduleText') || {}).value || '').trim() },
    };
    body.schedule.tz = String(byId('cfgStewardScheduleTimezone')?.value || 'local');
    body.policy = { ...(scheduleRows.find(row => row.id === scheduleEditingId)?.policy || {}),
      onMissed: String(byId('cfgStewardScheduleOnMissed')?.value || 'run-once-late'), graceMinutes: Number(byId('cfgStewardScheduleGrace')?.value || 0) };
    if (scheduleEditingId) body.taskId = scheduleEditingId;
    if (payloadKind === 'playbook') {
      const template = scheduleTemplates[Number(byId('cfgStewardSchedulePlaybook')?.value)];
      const values = {};
      for (const field of (byId('cfgStewardScheduleInputs')?.querySelectorAll('[data-input-key]') || [])) values[field.dataset.inputKey] = field.value;
      body.payload = { kind: 'playbook', playbookId: template?.id || '', revision: template?.revision || '', values,
        checks: String(byId('cfgStewardScheduleChecks')?.value || '').split('\n').map(check => check.trim()).filter(Boolean) };
    }
    if (payloadKind !== 'reminder') {
      const mode = String((byId('cfgStewardScheduleTarget') || {}).value || 'new-session');
      body.target = mode === 'existing-session'
        ? { mode, sessionId: String((byId('cfgStewardScheduleSessionId') || {}).value || '') }
        : mode === 'always-new' ? { mode: 'new-session', fresh: true } : mode === 'steward' ? { mode: 'new-session', steward: true } : { mode };
      // 选了档位才带 tier；「跟随全局」不落键（与不传 tier 的任务逐字节同形）。
      const tier = mode === 'existing-session' || mode === 'steward' ? '' : String((byId('cfgStewardScheduleTier') || {}).value || '');
      if (tier) body.target.tier = tier;
      const permission = String((byId('cfgStewardSchedulePermission') || {}).value || '');
      if (mode !== 'steward' && (permission || scheduleEditingId)) body.autonomy = { permissionMode: permission };
    }
    return body;
  }
  const scheduleErrorReason = response => { const info = apiErrorInfo(response?.error || response); return scheduleRefusal(info.code, t) || (/^(?:api\.(?:request_failed|internal_error)$|privacy\.|credential)/.test(info.code) ? apiErrorWords(response?.error || response, t) : apiErrorSentence(info, t)) || stewardReason(response?.error || response, t); };
  function scheduleFormIncomplete(body) {
    const gap = scheduleFormGap(body);
    if (gap) scheduleFormError(t('settings.steward.schedule.form.failed', { reason: t(gap) }));
    return Boolean(gap);
  }
  async function previewSchedule() {
    const epoch = scheduleEditingEpoch;
    const body = scheduleFormBody(), list = byId('cfgStewardSchedulePreview');
    if (list) clear(list);
    if (scheduleFormIncomplete(body)) return false;
    let response;
    try { response = await api(`${SCHEDULE_TASKS_PATH}/preview`, { method: 'POST', body: JSON.stringify(body) }); }
    catch (error) { response = { error }; }
    if (epoch !== scheduleEditingEpoch) return false;
    if (!response?.ok) { scheduleFormError(t('settings.steward.schedule.form.failed', { reason: scheduleErrorReason(response) })); return false; }
    if (JSON.stringify(body) !== JSON.stringify(scheduleFormBody())) return false;
    for (const value of response.times) {
      const timeZone = response.timezone === 'local' ? undefined : response.timezone;
      list?.appendChild(el('li', '', new Date(value).toLocaleString(lang() === 'en' ? 'en-US' : 'zh-CN', { timeZone, timeZoneName: 'short' })));
    }
    schedulePreviewBody = JSON.stringify(body);
    scheduleFormError(t('settings.steward.schedule.form.previewReady'));
    return true;
  }
  function toggleScheduleForm(open) {
    // Every open/close starts a new owner, including create and switching tasks.
    scheduleEditingEpoch++;
    scheduleTemplatesTicket++;
    schedulePreviewBody = '';
    const preview = byId('cfgStewardSchedulePreview'); if (preview) clear(preview);
    const form = byId('cfgStewardScheduleForm');
    if (!form) return false;
    form.hidden = !open; form.dispatchEvent(new Event('settings:clean', { bubbles: true }));   // settings-unsaved.js
    const submit = byId('cfgStewardScheduleSubmitBtn');
    if (submit) { const key = scheduleEditingId ? 'common.save' : 'settings.steward.schedule.form.submit'; submit.dataset.i18n = key; submit.textContent = t(key); }
    if (open) {
      scheduleFormError('');
      // 新建从空白开始：上一条的线程和权限不能跟过来。写了一半、先收起来的那份不算，还在。
      if (scheduleEditingId) scheduleFormUsed = true;
      else if (scheduleFormUsed) { form.reset(); scheduleFormUsed = false; schedulePermissionSeeded = false; }
      const date = byId('cfgStewardScheduleDate');
      if (date && !date.value) date.value = localStamp(new Date(Date.now() + 86400000).toISOString()).slice(0, 10);   // 本机的明天，不是 UTC 的
      syncScheduleForm();
      if (!scheduleEditingId) {
        void fillScheduleSessions();
        const zone = byId('cfgStewardScheduleTimezone'); if (zone) zone.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
        void fillSchedulePlaybooks();
      }
    } else {
      scheduleEditingId = ''; schedulePreviewBody = '';
    }
    return open;
  }
  byId('settingsModal')?.addEventListener('ruyi:modalclosed', () => toggleScheduleForm(false));

  /* ═══════════════ 填充与接线 ═══════════════ */

  // 权限与自理的那几格。只有这几格会被别的窗口推着换：正在打字的数字框不能跟着重填。
  function fillRights() {
    const c = config(), box = byId('cfgStewardEnabled'); seeding = true;
    try {
      if (box) box.checked = c.stewardEnabledV1 === true;
      renderRunState(); renderPermissionSelect(); renderShield(); limitsNeedSteward(['cfgStewardGlobalMaxTurnsPerHour', 'cfgStewardMaxParallelThreads'].map(byId), c.stewardEnabledV1 === true);
      const auto = (c.stewardAutoActions && typeof c.stewardAutoActions === 'object') ? c.stewardAutoActions : {};
      const retry = byId('cfgStewardAutoRetry'); if (retry) retry.checked = auto.retry !== false;
      const relay = byId('cfgStewardAutoRelay'); if (relay) relay.checked = auto.relay === true;
      const newThread = byId('cfgStewardAutoNewThread'); if (newThread) newThread.checked = auto.newThread !== false;
      // 129g：代答默认【关】，所以判的是 === true（与 relay 同向，与 retry/newThread 反向）。
      const answer = byId('cfgStewardAutoAnswer'); if (answer) answer.checked = auto.answer === true;
      const sched = byId('cfgStewardAutoSchedule'); if (sched) sched.checked = auto.schedule !== false;
      const cont = byId('cfgStewardAutoContinue'); if (cont) cont.checked = auto.continueUnfinished !== false;
      const resume = byId('cfgStewardAutoResume'); if (resume) resume.value = RESUME_TO_SELECT[String(auto.resume)] || '';
      // 127 波 2-quater B2：管家代批。默认开（缺字段 = 开），与上面那一格同方向：判 !== false。
      const exemptDelegation = byId('cfgStewardExemptDelegation'); if (exemptDelegation) exemptDelegation.checked = c.stewardExemptDelegationV1 !== false;
    } finally { seeding = false; }
  }

  function fillStewardSettings() {
    if (!byId('stab-steward')) return false;
    const c = config(); fillRights(); seeding = true;
    try {
      renderProviderSelect();
      renderStewardFallbacks();
      fillStewardModel('cfgStewardModel', 'cfgStewardProviderId', c.stewardModel);
      // 117l-A3：强/快两档各自的模型名文本框（providerId 由上面 renderProviderSelect 里的
      // fillProviderOptions 播种，这里只补 model 字段）。
      const threadModels = (c.stewardThreadModels && typeof c.stewardThreadModels === 'object') ? c.stewardThreadModels : {};
      fillStewardModel('cfgStewardStrongModel', 'cfgStewardStrongProviderId', threadModels.strong?.model);
      fillStewardModel('cfgStewardFastModel', 'cfgStewardFastProviderId', threadModels.fast?.model);
      const poll = byId('cfgStewardPollMs'); if (poll) poll.value = String(Math.round(Number(c.stewardPollMs || 5000) / 1000));
      const visitIdle = byId('cfgStewardVisitIdle'); if (visitIdle) visitIdle.value = String(Number(c.stewardVisitIdleMinutes || 60));
      const turns = byId('cfgStewardMaxTurnsPerHour'); if (turns) turns.value = String(Number(c.stewardMaxTurnsPerHour || 12));
      const shared = byId('cfgStewardWorkspaceParallel'); if (shared) shared.checked = c.stewardWorkspaceParallelV1 === true;
      const parallel = byId('cfgStewardMaxParallelThreads'); if (parallel) parallel.value = String(Number(c.stewardMaxParallelThreads || 5));
      const globalTurns = byId('cfgStewardGlobalMaxTurnsPerHour'); if (globalTurns) globalTurns.value = String(Number(c.stewardGlobalMaxTurnsPerHour || 120));
      // 116-5b:默认开(缺字段 = 开),所以判的是 !== false 而不是 === true。
      const brief = byId('cfgStewardThreadBrief'); if (brief) brief.checked = c.stewardThreadBriefV1 !== false;
      const retention = byId('cfgStewardRetention');
      if (retention) retention.value = ['visit', '24h', 'forever'].includes(c.stewardConversationRetention) ? c.stewardConversationRetention : '24h';   // 136:缺省回 24h(与 01-config 默认同值)
      // 136:上下文预算两格与人设两格。数字框读不到就留空,让服务端回来的那个数说话(与 threadIndexRecent
      // 同一手法,客户端不抄第二份钳位);人设两格是字符串,缺省即空串。
      const ctxBudget = byId('cfgStewardContextBudget'); if (ctxBudget) ctxBudget.value = Number.isFinite(Number(c.stewardContextBudgetTokens)) ? String(Number(c.stewardContextBudgetTokens)) : '';
      const budgetRatio = byId('cfgStewardBudgetRatio'); if (budgetRatio) budgetRatio.value = Number.isFinite(Number(c.stewardContextBudgetRatio)) ? String(Number(c.stewardContextBudgetRatio)) : '';
      const personaName = byId('cfgStewardPersonaName'); if (personaName) personaName.value = String(c.stewardPersonaName || '');
      const personaStyle = byId('cfgStewardPersonaStyle'); if (personaStyle) personaStyle.value = String(c.stewardPersonaStyle || '');
      // 121-K7（§13.5 登记③）：「最近 N 条」窗口。缺省与钳位都在 src/01-config.js 一处
      // （THREAD_INDEX_RECENT_DEFAULT/MIN/MAX），这里【不写第二份区间】—— 读不到就留空，
      // 让服务端回来的那个数说话（min/max 只挂在 <input> 上给浏览器做输入提示）。
      const indexRecent = byId('cfgStewardThreadIndexRecent');
      if (indexRecent) indexRecent.value = Number.isFinite(Number(c.threadIndexRecent)) ? String(Number(c.threadIndexRecent)) : '';
      // 40 号文 P0②：安静卡「稍后」推迟多久。同一手法——服务端那个数说话,客户端不抄第二份钳位。
      const snoozeMinutes = byId('cfgStewardQuietSnoozeMinutes');
      if (snoozeMinutes) snoozeMinutes.value = Number.isFinite(Number(c.quietCardSnoozeMinutes)) ? String(Number(c.quietCardSnoozeMinutes)) : '';
    } finally {
      seeding = false;
    }
    return true;
  }

  // change 即存（与基础页同风格）。seeding 期间一律不回写。
  // 走查 W1-4：数字框清空（或被浏览器判成非数字）时 node.value === ''，Number('') 是 0 —— 修前清空一个框就写 0，
  // 被服务端钳到最小值而框里仍是空的。
  // 与设置目录（settings-catalog.js：输入无效 → 不写盘，按落盘值回显）同一口径，统一收在这一道门里：
  // number 输入留空 → 不调处理器、整块按落盘值回填。
  function onChange(id, handler) {
    const node = byId(id);
    if (!node) return;
    node.addEventListener('change', event => {
      if (seeding) return;
      if (node.type === 'number' && String(node.value == null ? '' : node.value).trim() === '') { fillStewardSettings(); return; }
      handler(event);
    });
  }

  // 点「管家」视角而管家总开关关着:说清原因,并给一个直达设置的按钮(不是静默不动)。
  function showStewardOffNotice() {
    try { toast(t('settings.steward.offNotice'), 'warn', { label: t('settings.steward.offNoticeGo'), onClick: () => { openSettingsTab(STEWARD_SETTINGS_TAB); fillStewardSettings(); } }); }
    catch { /* 提示是旁路 */ }
  }

  function bindStewardSettings() {
    if (bound || !doc()) return false;
    bound = true;
    try { doc().addEventListener('steward:unavailable', showStewardOffNotice); } catch { /* 无 document 时没有视角钮 */ }
    // 「运行定时任务」刚被打开或关掉：下面那张表说的还是之前的事，跟着换。盾牌同理：默认档可以在别处改（新界面输入框下面的「新任务也这样」、引导），引擎换了它的名字也会换。
    // push：别的窗口改的（thread-head.js settingsHeard）。这一页上的开关也跟着换：开着的确认和盾牌菜单收起来，里面的理由可能不成立了。
    try { doc().addEventListener(CONFIG_CHANGED_EVENT, event => { renderShield(); if (event?.detail?.source === 'push') { hidePermissionConfirm(); if (shieldOpen) closeShield(); fillRights(); } if (scheduleLoaded && scheduleSwitchedOn !== (config().schedulerEnabledV1 === true)) void loadSchedule(); }); } catch { /* 同上 */ }

    onChange('cfgStewardEnabled', event => { renderRunState(); return toggleEnabled(event.target.checked === true).finally(renderRunState); });
    const shellBtn = byId('cfgStewardShellBtn');
    if (shellBtn) shellBtn.onclick = () => switchToStewardShell();
    for (const id of ['cfgStewardStopBtn', 'stewardStopBtn']) {
      const node = byId(id);
      if (node) { node.onclick = () => toggleStopped(); node.disabled = false; }   // index.html has it disabled until it can be pressed
    }
    const shield = byId('stewardShieldBtn');
    if (shield) shield.onclick = () => toggleShield();

    onChange('cfgStewardDefaultPermission', onPermissionChange);

    const autoPatch = () => {
      const resume = byId('cfgStewardAutoResume');
      const raw = String((resume && resume.value) || '');
      return {
        retry: byId('cfgStewardAutoRetry') ? byId('cfgStewardAutoRetry').checked === true : true,
        resume: Object.prototype.hasOwnProperty.call(SELECT_TO_RESUME, raw) ? SELECT_TO_RESUME[raw] : null,
        relay: byId('cfgStewardAutoRelay') ? byId('cfgStewardAutoRelay').checked === true : false,
        newThread: byId('cfgStewardAutoNewThread') ? byId('cfgStewardAutoNewThread').checked === true : true,
        answer: byId('cfgStewardAutoAnswer') ? byId('cfgStewardAutoAnswer').checked === true : false,
        schedule: byId('cfgStewardAutoSchedule') ? byId('cfgStewardAutoSchedule').checked === true : true,
        continueUnfinished: byId('cfgStewardAutoContinue') ? byId('cfgStewardAutoContinue').checked === true : true,
      };
    };
    // 只送刚按的那一格，别的由服务端照此刻的留着（06k）：整份送的话，别的窗口刚关掉的一格，会被这里一个旧的勾又打开。
    // 机械锁在 dev-harness/steward-config.static.e2e.js：后端 DEF_AA 的每个键都必须在 autoPatch() 里出现。
    for (const [id, key] of Object.entries({ cfgStewardAutoRetry: 'retry', cfgStewardAutoResume: 'resume', cfgStewardAutoRelay: 'relay', cfgStewardAutoNewThread: 'newThread', cfgStewardAutoAnswer: 'answer', cfgStewardAutoSchedule: 'schedule', cfgStewardAutoContinue: 'continueUnfinished' })) {
      onChange(id, () => saveConfig({ stewardAutoActions: { [key]: autoPatch()[key] } }));
    }

    onChange('cfgStewardThreadBrief', event => saveConfig({ stewardThreadBriefV1: event.target.checked === true }));
    // 127 波 2-quater B2：走用户自己的 POST /api/config（与上面同一条 saveConfig），不经管家 —— 这个键在 06i 是
    // forbidden 档，steward_config_set 碰不到它。
    onChange('cfgStewardExemptDelegation', event => saveConfig({ stewardExemptDelegationV1: event.target.checked === true }));
    onChange('cfgStewardProviderId', () => saveStewardModel('cfgStewardModel', 'cfgStewardProviderId', '', true));
    onChange('cfgStewardModel', () => saveStewardModel('cfgStewardModel', 'cfgStewardProviderId', '', false));
    onChange('cfgStewardFallbackProvider', () => renderStewardFallbacks(true));
    onChange('cfgStewardFallbackModel', () => renderStewardFallbacks());
    doc().addEventListener(CONFIG_CHANGED_EVENT, () => renderStewardFallbacks());
    onChange('cfgStewardStrongProviderId', () => saveStewardModel('cfgStewardStrongModel', 'cfgStewardStrongProviderId', 'strong', true));
    onChange('cfgStewardStrongModel', () => saveStewardModel('cfgStewardStrongModel', 'cfgStewardStrongProviderId', 'strong', false));
    onChange('cfgStewardFastProviderId', () => saveStewardModel('cfgStewardFastModel', 'cfgStewardFastProviderId', 'fast', true));
    onChange('cfgStewardFastModel', () => saveStewardModel('cfgStewardFastModel', 'cfgStewardFastProviderId', 'fast', false));
    // 秒进毫秒出：界面按秒（下限 5），落盘按毫秒（后端 clamp [5000,120000]）。
    onChange('cfgStewardPollMs', event => saveConfig({ stewardPollMs: Math.max(5, num(event.target, 5)) * 1000 }));
    onChange('cfgStewardVisitIdle', event => saveConfig({ stewardVisitIdleMinutes: num(event.target, 60) }));
    onChange('cfgStewardMaxTurnsPerHour', event => saveConfig({ stewardMaxTurnsPerHour: num(event.target, 12) }));
    // 128f-⑫（审计 F）：存成功之后页内广播一帧 —— 左栏头上那个「同时最多 N 条」读的是仲裁面，不是这份配置。
    onChange('cfgStewardWorkspaceParallel', async event => {
      const input = event.target;
      if (!await saveConfig({ stewardWorkspaceParallelV1: input.checked })) input.checked = config().stewardWorkspaceParallelV1 === true;
    });
    onChange('cfgStewardMaxParallelThreads', async event => {
      const saved = await saveConfig({ stewardMaxParallelThreads: num(event.target, 5) });
      if (saved && settingsEventStream && typeof settingsEventStream.publishLocal === 'function') settingsEventStream.publishLocal('steward.arbiter.changed', {});
      return saved;
    });
    onChange('cfgStewardGlobalMaxTurnsPerHour', event => saveConfig({ stewardGlobalMaxTurnsPerHour: num(event.target, 120) }));
    onChange('cfgStewardRetention', event => saveConfig({ stewardConversationRetention: String(event.target.value || '24h') }));   // 136:缺省回 24h
    // 136:预算两格 —— 送原样数字、服务端 normalizeConfig 钳完再回填(与 cfgStewardThreadIndexRecent 同一模具,
    // 客户端不抄第二份钳位)。tokens 键在 06i 是 forbidden(密钥正则),管家改不了,只能在这里改。
    onChange('cfgStewardContextBudget', async event => {
      if (!await saveConfig({ stewardContextBudgetTokens: num(event.target, 1000000) })) return;
      const clamped = Number(config().stewardContextBudgetTokens);
      if (Number.isFinite(clamped)) event.target.value = String(clamped);
    });
    onChange('cfgStewardBudgetRatio', async event => {
      if (!await saveConfig({ stewardContextBudgetRatio: num(event.target, 0.6) })) return;
      const clamped = Number(config().stewardContextBudgetRatio);
      if (Number.isFinite(clamped)) event.target.value = String(clamped);
    });
    // 136:人设两格 —— 客户端先 trim+截断(上限与 01-config 归一同值:20/200),服务端再兜一道。
    onChange('cfgStewardPersonaName', event => saveConfig({ stewardPersonaName: String(event.target.value || '').trim().slice(0, 20) }));
    onChange('cfgStewardPersonaStyle', event => saveConfig({ stewardPersonaStyle: String(event.target.value || '').trim().slice(0, 200) }));
    // 121-K7（§13.5 登记③）：写回原样送数字，钳位由服务端 normalizeConfig 做（客户端不抄第二份
    // [10,200]）；落盘之后 fillStewardSettings 会把钳过的值回填到框里。
    onChange('cfgStewardThreadIndexRecent', async event => {
      if (!await saveConfig({ threadIndexRecent: num(event.target, 30) })) return;
      // 落盘之后把【服务端钳过的那个数】写回框里 —— 用户填 5，服务端给 10，框里就得是 10，
      // 否则界面在说一件不成立的事。只补这一个框（不整页重播种，那会打断别处正在输入的值）。
      const clamped = Number(config().threadIndexRecent);
      if (Number.isFinite(clamped)) event.target.value = String(clamped);
    });
    // 40 号文 P0②：与上面那一条同一个模具（送原样数字、服务端钳 [1,1440]、把钳过的写回框里）。
    onChange('cfgStewardQuietSnoozeMinutes', async event => {
      if (!await saveConfig({ quietCardSnoozeMinutes: num(event.target, 30) })) return;
      const clamped = Number(config().quietCardSnoozeMinutes);
      if (Number.isFinite(clamped)) event.target.value = String(clamped);
    });

    const refreshSchedule = byId('cfgStewardScheduleRefreshBtn');
    if (refreshSchedule) refreshSchedule.onclick = () => loadSchedule();
    // 123-M2（§3.6）：新建表单。计划四档＋cron 高级用同一张 SCHEDULE_KIND_FIELDS 表切字段块，
    // 不重画表单（零 innerHTML 的另一半：DOM 是静态的，JS 只改 hidden 与 value）。
    const newSchedule = byId('cfgStewardScheduleNewBtn');
    if (newSchedule) newSchedule.onclick = () => { scheduleEditingId = ''; return toggleScheduleForm(byId('cfgStewardScheduleForm') ? byId('cfgStewardScheduleForm').hidden : true); };
    const previewScheduleBtn = byId('cfgStewardSchedulePreviewBtn'); if (previewScheduleBtn) previewScheduleBtn.onclick = () => previewSchedule();
    const templateSelect = byId('cfgStewardSchedulePlaybook'); if (templateSelect) templateSelect.onchange = () => fillScheduleInputs();
    const reloadTemplates = byId('cfgStewardSchedulePlaybookRefresh'); if (reloadTemplates) reloadTemplates.onclick = () => fillSchedulePlaybooks(null, scheduleEditingEpoch, true);
    const cancelSchedule = byId('cfgStewardScheduleCancelBtn');
    if (cancelSchedule) cancelSchedule.onclick = () => toggleScheduleForm(false);
    const scheduleForm = byId('cfgStewardScheduleForm');
    if (scheduleForm) scheduleForm.addEventListener('submit', event => { event.preventDefault(); void submitSchedule(); });
    byId('cfgStewardSchedulePermission')?.addEventListener('change', syncSchedulePermission);
    doc()?.addEventListener(CONFIG_CHANGED_EVENT, syncSchedulePermission);
    for (const id of ['cfgStewardScheduleKind', 'cfgStewardSchedulePayloadKind', 'cfgStewardScheduleTarget']) {
      const node = byId(id);
      if (node) node.addEventListener('change', () => syncScheduleForm());
    }

    const refreshMemory = byId('cfgStewardMemoryRefreshBtn');
    if (refreshMemory) refreshMemory.onclick = () => loadMemory();
    const exportBtn = byId('cfgStewardMemoryExportBtn');
    if (exportBtn) exportBtn.onclick = () => exportMemory();
    const plainExport = byId('cfgStewardMemoryExportPlainBtn');
    if (plainExport) plainExport.onclick = () => exportMemory(true);
    const clearBtn = byId('cfgStewardMemoryClearBtn');
    if (clearBtn) clearBtn.onclick = () => toggleClearConfirm(true);
    const clearCancel = byId('cfgStewardMemoryClearCancel');
    if (clearCancel) clearCancel.onclick = () => toggleClearConfirm(false);
    const clearOk = byId('cfgStewardMemoryClearOk');
    if (clearOk) clearOk.onclick = () => clearMemory();

    const refreshDecisions = byId('cfgStewardDecisionsRefreshBtn');
    if (refreshDecisions) refreshDecisions.onclick = () => { decisionsLimit = STEWARD_DECISIONS_PAGE; loadDecisions(); };
    const moreDecisions = byId('cfgStewardDecisionsMoreBtn');
    if (moreDecisions) moreDecisions.onclick = () => loadMoreDecisions();
    for (const id of ['cfgStewardDecisionsThread', 'cfgStewardDecisionsDate']) {
      const node = byId(id);
      if (node) node.addEventListener('change', () => renderDecisions());
    }

    // 页签自己的按钮就是「打开这一页」的唯一确定性时刻：懒加载两个面板，不在 fillSettings 里
    // 每次后台刷新都去打两条请求。
    const tabButton = doc().querySelector(`#settingsTabs button[data-stab="${STEWARD_SETTINGS_TAB}"]`);
    if (tabButton) tabButton.addEventListener('click', () => openPanel(''));
    return true;
  }

  // 121-K7：头像菜单只剩「细节」「设置」（§2.4／§9 K7），三样管家的东西搬进左栏栏底的口袋
  // （js/rail-pocket.js）—— 口袋、头像菜单里的「设置」与盾牌确认走的仍是这一个入口：
  // 切到「管家」页签，需要时把目标区块滚进视野，并按需拉一次面板数据。
  // section 名就是下面这张表，**不在别处再列一遍**（口袋那一份表里写的是同样这几个字符串）。
  const PANEL_SECTIONS = Object.freeze({
    schedule: 'cfgStewardGroupSchedule',
    memory: 'cfgStewardGroupMemory',
    decisions: 'cfgStewardGroupDecisions',
    index: 'cfgStewardGroupIndex',
  });
  // U16 走查：运行时切语言（不刷新页面）时，「只看『xxx』」这条提示条是当时那一次 showOnlySection
  // 用 t() 焊死的字面量，之后没人再叫它重算，于是停在旧语言。onlyBarRef 记住「现在正显示哪一块的
  // 提示条」，i18n:change 来了就照原样重画一遍（同一个 bar 节点、同一个 target，只是文案换新）。
  let onlyBarRef = null;
  function paintOnlyBar(tab, target, bar) {
    clear(bar);
    const labelId = target.getAttribute('aria-labelledby');
    const heading = labelId ? byId(labelId) : null;
    bar.appendChild(el('span', 'steward-only-title', t('stewardShell.settings.onlyTitle', { name: heading ? heading.textContent.trim() : '' })));
    bar.appendChild(button('ghost steward-only-all', t('stewardShell.settings.showAll'), () => {
      delete tab.dataset.only;
      target.classList.remove('is-only');
      bar.remove();
      target.scrollIntoView({ block: 'start' });
      onlyBarRef = null;
    }));
  }
  // 走查 #6：左栏三个入口各自是一块「独立面板」—— 管家页只留那一段，其余收起，顶上一条说明 ＋「显示全部」。
  // 不再把人扔进 3000 多 px 的整页里找。切页签（switchSettingsTab）或再次打开设置时自动回到整页。
  function showOnlySection(tab, target, section) {
    for (const node of tab.querySelectorAll(':scope > .is-only')) node.classList.remove('is-only');
    target.classList.add('is-only');
    tab.dataset.only = section;
    let bar = tab.querySelector(':scope > .steward-only-bar');   // 动态节点:不用字面量 id(dom-contract ① 要求字面量 id 都在 index.html 里)
    if (!bar) {
      bar = el('div', 'steward-only-bar');
      tab.insertBefore(bar, tab.firstChild);
    }
    onlyBarRef = { tab, target, bar };
    paintOnlyBar(tab, target, bar);
  }
  function openPanel(section, providerId = '') {
    if (section === 'providers') { openSettingsTab('providers', providerId); return ''; }   // 管家对话里的「改密钥」：直接到不认密钥的那一家
    openSettingsTab(STEWARD_SETTINGS_TAB);
    fillStewardSettings();
    const loads = [refreshRunState()];
    // 走查 S-07：修前三块都只在「首次打开」时拉，之后再从口袋进来看到的是第一次那份旧列表（口袋角标却写着「新」）。
    // 现在【被点名的那一段】每次打开都重载；没点名的段仍只在没载过时才拉（不为没人看的列表发请求）。
    const wanted = String(section || '');
    if (wanted === 'memory' || !memoryLoaded) loads.push(loadMemory());
    if (wanted === 'decisions' || !decisionsLoaded) loads.push(loadDecisions());
    if (wanted === 'schedule' || !scheduleLoaded) loads.push(loadSchedule());
    const targetId = PANEL_SECTIONS[String(section || '')] || '';
    const target = targetId ? byId(targetId) : null;
    // 焦点跟到目标段落（preventScroll），openModal 随后那一拍看见焦点已在弹层里就不再抢回页首——
    // 修前它把焦点给页首第一个控件，滚动随之被拽回「管家总开关」，三个左栏入口都落在顶上。
    const tab = byId('stab-steward');
    if (tab && target && section !== 'index') showOnlySection(tab, target, String(section));   // 「线程索引」不是左栏入口，照旧整页定位
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'start' });
      // 只挑可用且看得见的控件（加载中的下拉是 disabled，focus() 落空，焦点就又被 openModal 拽回页首）；
      // 一个都没有就把焦点落在段落本身（tabindex=-1，只作程序性落点，Tab 走不到）。
      const candidates = target.querySelectorAll ? [...target.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')] : [];
      const first = candidates.find(node => !node.disabled && node.offsetParent !== null);
      if (!first && typeof target.setAttribute === 'function' && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      const landing = first || target;
      if (typeof landing.focus === 'function') { try { landing.focus({ preventScroll: true }); } catch { /* ignore */ } }
      // 三块列表与运行态是异步加载的：落点那一刻它们还空着，回包画出来之后段落被挤下去／撑长，末段（行动流水）
      // 会停在视口下半截。全部落定时焦点还在这一段里（用户没去别处）就再对一次位。
      void Promise.allSettled(loads).then(() => {
        if (globalThis.document && target.contains(globalThis.document.activeElement)) target.scrollIntoView({ block: 'start' });
      });
    }
    return section || '';
  }

  // U16 走查：运行时切语言（不刷新页面）时，「一键停机」按钮与定时任务空态/「只看」提示条都是
  // 上一次数据到达那一刻用 t() 焊死的字面量 —— 之后没人再叫它们重算，停在旧语言。听 i18n.js
  // setLocale 末尾派的那一发全局 i18n:change（§ i18n.js 头注，rail-pocket.js／composer-voice.js
  // 已经在用同一条路），把还有效的那几处就地重画一遍：数据不重新拉，只换文案。
  try {
    globalThis.addEventListener('i18n:change', () => {
      renderRunState();
      renderShield();
      if (scheduleLoaded) renderSchedule(scheduleRows);
      renderStewardFallbacks();
      syncSchedulePermission();
      if (onlyBarRef && onlyBarRef.bar && onlyBarRef.bar.isConnected) paintOnlyBar(onlyBarRef.tab, onlyBarRef.target, onlyBarRef.bar);
      // W2-F7a：「管家」设置页的记忆与决策两块（含它们的空态／未启用句）同样是数据到达那一刻 t() 焊死的 —— 修前切语言后停在旧语言。
      // 按【上次画的是什么】重画，不读配置（配置这一刻怎样不关这一步的事）：画的是数据就按上一次的数据原样重画（不重拉），
      // 画的是「管家没开」那一句就重写那一句，没画过的没东西可换。
      try {
        const memoryPanel = byId('cfgStewardMemoryPanel');
        if (memoryShowsDisabled && memoryPanel) { clear(memoryPanel); memoryPanel.appendChild(el('p', 'steward-memory-empty', t('settings.steward.memory.disabled'))); }
        else if (memoryLoaded && memoryPanel) translateMemory(memoryPanel, t);
        const decisionsHost = byId('cfgStewardDecisions');
        if (decisionsShowDisabled && decisionsHost) { clear(decisionsHost); decisionsHost.appendChild(el('p', 'steward-decisions-empty', t('settings.steward.decisions.disabled'))); }
        else if (decisionsLoaded) { renderDecisionsThreadFilter(); renderDecisions(); }
      } catch { /* 重画失败不该影响别的 i18n:change 监听 */ }
    });
  } catch { /* ignore */ }

  return Object.freeze({
    bindStewardSettings,
    fillStewardSettings,
    openPanel,
    refreshRunState,
    setStopped, toggleStopped,
    renderShield,
    // 测试与 117g/117h 复用：当前已知的停机态（只读快照）。
    isStopped: () => stopped,
    // 123-M2（§3.6）：定时任务展开的最近几次里，点产出线程要在【如意内】打开它。
    // 走 setter 而不是构造参数——构造那一行被 steward-settings.static 逐字钉着（新依赖一律迟绑定，
    // 与 drawer.setClassicWindow / setMissionRows 同一条纪律）。
    setOpenThread: handler => { openThreadHandler = typeof handler === 'function' ? handler : null; },
    // 40 号文 P0③：定时任务块订阅 schedule.changed（13r 那条帧只转发 taskId/phase/outcome 与 id，
    // 正文不进这条线）。口袋（rail-pocket）与焦点栏「接下来」（steward-drawer）早就订了，这一块没订
    // ——于是「管家自己建了一条」「到点跑完了」这两件事，在设置页要手动按刷新才看得见，而用户刚在
    // 这一页上盯着它。**仍然零计时器**：只是把「做完一个动作才刷」扩成「别处改了也刷」。
    // 没打开过这一块（scheduleLoaded 假）就不刷：不为一个没人看的列表发请求。
    setEventStream: stream => {
      if (!stream || typeof stream.on !== 'function') return false;
      settingsEventStream = stream;   // 128f-⑫：清空记忆之后页内广播用
      try { stream.on('schedule.changed', () => { if (scheduleLoaded) void loadSchedule(); }); }
      catch { return false; }   // 推送是旁路：订不上也不能影响这一页能用
      return true;
    },
    // One of the three lists, read again, wherever it stands (js/look-steward.js).
    loadSection: section => ({ schedule: loadSchedule, decisions: loadDecisions, memory: loadMemory })[section]?.(),
    // 真夹具的确定性刷新口（本块没有计时器：只在打开页签、按刷新、做完一个动作这三个时刻刷）。
    loadSchedule,
  });
}
