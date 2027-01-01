'use strict';
import { bindDisclosureSource } from './js/disclosure-source.js';
import { downloadPrivacyExport, copyDisclosureSource } from './js/privacy-export.js';
/* ============================================================
   如意 Ruyi — client (overlay v0.3;原 Win Claude Workbench,v0.8-S8 品牌落地)
   ============================================================ */
// v1.3-FE1 前端模块化 Phase 1:纯搬家,import 回同名绑定。state.js = state 骨架 + 消息窗口化常量(并挂 window.state 兼容层);
// util.js = 无状态 DOM/格式化小工具;net.js = token 读取 + 带鉴权头的 api() 封装。
// index.html 的 <script src="/app.js"> 已加 type="module" 以启用 import(head 内预绘脚本不受影响)。
import { state, MSG_WINDOW_THRESHOLD } from './js/state.js';
import { $, el, keepEndInView, escapeHtml, fmtTime, fmtTokens, toast, toastKeptCopies, autoGrow, growTyped, paintSessionMeta, bindKeyboardClick } from './js/util.js';
import { sayToThread } from './js/thread-say.js'; import { authHeaders, api, apiErrorInfo, apiErrText as rawApiErrText, readNdjsonStream, initToken, setNetworkErrorMessage } from './js/net.js';
import { icon, hydrateIcons } from './js/icons.js';
import { initI18n, setLocale, t, tCount } from './js/i18n.js';
import { activeTurnUserIsPersisted } from './js/turn-narrative.js';
import { createChatScrollController, enableSmoothWheelScroll } from './js/chat-scroll.js';
import { createSettingsOperationsDomain } from './js/settings-operations.js';
import { mountReference } from './js/reference-player.js';
import { openHyperLinkProject, warmHyperLink } from './js/hyperlink-open.js'; // the panel itself loads when it is opened
import { createFileBrowserDomain } from './js/file-browser.js';
import { artifactGroupsOf, isTextishPath, collectSessionArtifacts, createArtifactChangesDomain } from './js/artifact-changes.js';
import { createThreadTranscript } from './js/thread-transcript.js';
import { createOperationsObservabilityDomain } from './js/operations-observability.js';
import { createUsageDashboardDomain } from './js/usage-dashboard.js';
import { createAgentRolesDomain } from './js/agent-roles.js';
import { createSkillsMemoryDomain } from './js/skills-memory.js';
import { createProviderSettingsDomain } from './js/provider-settings.js';
import { offerFirstService } from './js/look-first.js';
import { createAgentWorkflowsDomain } from './js/agent-workflows.js';
import { createNavigationControlsDomain } from './js/navigation-controls.js'; import { createSettingsSkillsDomain } from './js/settings-skills.js'; // 设置页「技能与模板」
import { privacyFailure, privacyVoiceFailure } from './js/privacy-failure.js';
import { createApiErrorPresenter } from './js/api-error-i18n.js';
import { createMaintenanceGate } from './js/work-data-maintenance-gate.js'; // 151-U3
import { createMemoryBadgeAttacher } from './js/memory-check-badge.js'; // 151-U4
import { bindConversationFileLinks } from './js/conversation-file-links.js';
import { createSessionExperienceDomain } from './js/session-experience.js';
import { createInteractionPromptsDomain } from './js/interaction-prompts.js';
import { createToolRuntimeDomain } from './js/tool-runtime.js';
import { createWorkspacePreferencesDomain } from './js/workspace-preferences.js';
import { createChatRenderPrimitives } from './js/chat-render-primitives.js';
import { createAttachmentTray, createPictureUrls, prepareProtectedImages } from './js/attachment-tray.js'; // 附件托盘:渲染 / 上传(上传中占位)/ 预览 URL 释放(F13)
// Agent CLI 登记表（ENGINEERING-SPEC §11.1）：两个零 import 工厂（渲染原语／流运行时）经 deps.agentCliMeta 拿它。
import { agentCliMeta } from './js/agent-cli-registry.js'; import { bindClaudeCodeUse } from './js/claude-code-use.js';
import { providerBaseIsLocalOrLan } from './js/provider-api-styles.js';   // 电量表最后兜底:本机端点按表原值猜窗口
import { renderMermaidBlocks, bindMermaidDocument } from './js/mermaid-runtime.js';
import { createChatStaticRenderer } from './js/chat-static-renderer.js';
import { createChatStreamRuntime, rememberMessagesStamp } from './js/chat-stream-runtime.js';
import { createTurnActivity, describeTurnActivity } from './js/turn-activity.js'; import { createFolderWait } from './js/folder-wait.js'; import { createOwnCopy } from './js/own-copy.js'; import { motionTitle } from './js/motion-card.js';
async function moved({ sessionId, cwd }, from) {   // a thread that waited for its folder (`from`) works in another one now: this very thread, or a new one that goes on for it
  if (state.currentSession?.id !== from) return; if (sessionId !== from) return state.openingThread || threadOnItsWay() || threadBeingCreated() ? undefined : openSession(sessionId);   // the person may look at another thread by now, or have chosen one
  state.currentSession.cwd = cwd; paintSessionMeta($('sessionMeta'), state.currentSession); renderWorkspacePicker(); }
import { createShellModeController } from './js/shell-mode.js'; // 121-K1
import { createAppFrame } from './js/app-frame.js'; import { bindLook, isNextLook } from './js/look.js'; import { stewardInSight, threadBeside } from './js/beside.js'; import { NEW_TASK, bindNewTask, choicesSaved, createNewTask, draftId } from './js/new-task.js'; import { openerOf } from './js/look-fresh.js'; import { bindPageMarks } from './js/page-marks.js'; import { USAGE_EVENT } from './js/look-places.js'; import { bindTalk, stopsApart } from './js/look-talk.js'; // 121-K4
import { createBootData, createBootFailure } from './js/boot-failure.js'; import { createPageStart } from './js/page-start.js'; import { createEscStop } from './js/esc-stop.js'; import { bindDesktopHands } from './js/desktop-hands.js';
import { createEventStream } from './js/event-stream.js'; // 121-K2b
import { createBackgroundTray } from './js/background-tray.js'; import { createComposerDrafts } from './js/composer-drafts.js'; import { createLongConnections } from './js/long-connections.js'; import { createThreadFollow, createTailFollow } from './js/thread-follow.js'; // 135c:线程内后台任务条；每条线程自己的草稿
import { confirmDanger } from './js/confirm-panel.js'; import { createMemoryFolderLine } from './js/memory-folder-line.js'; import { createSecondFolder } from './js/second-folder.js'; import { createThreadMemory } from './js/thread-memory.js';
import { STEWARD_NEW_THREAD_EVENT } from './js/steward-board.js'; // 121-K4：左栏「＋ 新任务」派的那一条
import { isProtectedImage } from './js/protected-image-state.js';
import { createStewardShellDomain } from './js/steward-shell.js'; // 117a
import { bindNotifySettings } from './js/notify-policy.js'; // 121-K1
import { bindRailPocket } from './js/rail-pocket.js'; // 121-K7：左栏栏底的口袋（§2.3 末段）
import { createComposerVoice, syncComposerVoices, COMPOSER_VOICE_SETUP_EVENT } from './js/composer-voice.js'; // 127-⑦ 输入框麦克风；128f-⑭ 没配语音识别时是待开启的灰钮
import { mountTalk } from './js/talk-page.js'; let liveTalk = null; // 4.0: live talk, off until it is switched on
import { bindMigrationCenter } from './js/migration-center.js'; // W2：迁移中心（集成页签末尾的区块 ＋ 两视角的首启卡）
// 117a/121-K1: the shell-mode controller and the steward domain are each other's injected dependency
// (the controller owns the single applyShellMode; the steward owns admission + fail-closed recovery).
// One late-bound handle opens that cycle. Null = never composed: admission stays false, applyShellMode falls back to the workbench view.
let stewardShellGuard = null;
const visibleThreadId = () => (stewardShellGuard ? stewardShellGuard.visibleThreadId() : String(state.currentSession?.id || ''));   // 155 F20：屏幕上是哪条线程（steward-shell.js 一处答）
// 121-K5（34 号文 §2.5）：工作台线程头的重画口。线程头住管家域（它要左栏那批行与同一份 chips
// 工厂），而经典壳这一侧有三个调用点（开机 bootData、全局配置写完、引擎依赖 UI 刷新）—— 走迟绑定
// 闭包，与 markSharedThread 同一条解环手法：管家域在下面才建，调用时它早已就位；缺席时空操作。
function renderThreadHead() {
  return stewardShellGuard ? stewardShellGuard.threadHead.render() : '';
}
const chatScrollController = createChatScrollController({
  getMessages: () => $('messages'),
  getJumpLatest: () => $('jumpLatest'),
  isStreaming: () => Boolean(state.streaming),
});
const {
  maybeScrollToBottom, isStickyScroll, keepPinnedAcross, keepPlace,
  resetStickyScroll,
  scrollMessagesToBottom,
  syncStickToBottom,
  updateJumpLatest,
} = chatScrollController;
// 丝滑滚轮：rAF 插值替代原生每格 ~100px 阶跃；上滑显式解除粘性（含宽限窗），
// 不再被流式跟随拉回底部（“弹回去滑不动”）。
const messagesSmoothWheel = enableSmoothWheelScroll(() => $('messages'), chatScrollController);
const apiErrText = createApiErrorPresenter({ t, apiErrorInfo, rawApiErrText, privacyFailure });
const maintenanceGate = createMaintenanceGate({ api, apiErrorInfo, t });
const {
  bindSettingsOperations,
  refreshMcpOps,
  refreshOverlayStatus,
} = createSettingsOperationsDomain({
  apiErrText,
  importMcpFromFolder: button => importMcpFromFolder(button),
  openOnboarding: () => openOnboardingWizard(), // 118a
});

const {
  bindFileBrowser,
  loadFileTree,
  renderFilePreviewInto, renewFilePreview,
} = createFileBrowserDomain({
  apiErrText,
  attachReference: attachReferenceFrame,
  currentWorkspace: () => currentWorkspace(),
  renderMarkdown: text => renderMarkdown(text),
  highlightIn: container => highlightIn(container),
  runTool: (name, body) => runTool(name, body),
});

const {
  bindArtifactChanges,
  loadChanges,
  renderChanges,
  openChangeDiff,
  refreshLocalizedArtifactChanges,
  renderArtifactsGallery,
  artifactsView, changesView,
} = createArtifactChangesDomain({
  apiErrText,
  renderFilePreviewInto: (...args) => renderFilePreviewInto(...args), renewFilePreview: box => renewFilePreview(box),
  runTool: (name, body) => runTool(name, body),
  rollbackTurn: (...args) => rollbackTurn(...args),
  onRollback: (...args) => onRollback(...args),
  buildModal: (title, body, foot, onCancel) => buildModal(title, body, foot, onCancel),
});

const {
  bindOperationsObservability,
  openAuditTab,
  openStorageTab,
  refreshLocalizedObservability,
} = createOperationsObservabilityDomain({ apiErrText, openSession: id => openSession(id), humanizeToolName: name => humanizeToolName(name) });

const {
  bindUsageDashboard,
  loadUsage,
  openUsageDashboard,
  refreshLocalizedUsage,
} = createUsageDashboardDomain({
  apiErrText,
  openSession: sessionId => openSession(sessionId),
});

const {
  bindAgentRoles,
  loadAgentRoles,
  populateSubagentPreferenceSelects,
} = createAgentRolesDomain({
  apiErrText,
  currentWorkspace: () => currentWorkspace(),
});

const {
  bindSkillsMemory,
  openMemoryPanel,
  openMemoryToolbox,
  openSkillPanel,
  playbookDisplayDescription,
  playbookDisplayName,
  playbookDisplayUnavailableReason,
  playbookInputLabel,
  playbookStatusText,
  renderSkillList,
  saveAsMemory,
  settingsSkillsApi, refreshMemoryViews, restoreMemoryProposalCard, renderMemoryProposalResult,
  updateSkillBadge,
  waitForSkillSelection,
} = createSkillsMemoryDomain({
  apiErrText,
  currentWorkspace: () => currentWorkspace(),
  closeModal: id => closeModal(id),
  openModal: id => openModal(id),
  buildModal: (...args) => buildModal(...args),
  isProviderMode: () => isProviderMode(), currentAgentCliType: () => currentAgentCliType(),
  openPlaybookModal: playbook => openPlaybookModal(playbook),
  renderMarkdown: text => renderMarkdown(text),
  saveConfigPartial: patch => saveConfigPartial(patch),
  iconTextBtn: (...args) => iconTextBtn(...args), folderPanel: options => memoryFolderLine.panel(options),
});

const {
  activeProviderObj,
  addProviderFromPreset,
  addTemplateFromPrompt,
  applyClaudeEndpointPreset, currentAgentCliType,
  currentEngineMeta,
  currentModelId,
  engineLabel,
  engineVisual,
  exportSession,
  fillSettings,
  getTemplates,
  importMcpFromFolder,
  importSession,
  insertTemplate,
  isProviderMode,
  openPermPopover,
  refreshModels,
  refreshStatus,
  renderProviders, firstProviderFields,
  focusProviderKey,
  renderStatusLine, renderStartNotice,
  saveConfigPartial, settingsRead,
  saveSettings, saveTemplates,
  updateEngineDependentUI,
  updateSearchBackendVisibility,
  focusAsrSettings,
} = createProviderSettingsDomain({
  apiErrText, visibleThreadId,
  onEngineConfigChanged: () => { renderThreadHead(); syncComposerVoices(); void liveTalk?.follow(); },   // 121-K5：全局配置变了 -> 线程头那组 chip 重画；127-⑦：两枚麦克风按 ASR 配置重判建／拆
  refreshMcpOps: probe => refreshMcpOps(probe),   // 128f-⑫（审计 D）
  updateAgentTeamButton: () => updateAgentTeamButton(),
  applyTheme: theme => applyTheme(theme),
  applyUiMode: mode => applyUiMode(mode),
  renderWorkspacePicker: () => renderWorkspacePicker(),
  fetchCapabilities: force => fetchCapabilities(force),
  updateSkillBadge: () => updateSkillBadge(),
  buildEmptyState: () => buildEmptyState(),
  popover: (...args) => popover(...args),
  populateSubagentPreferenceSelects: (...args) => populateSubagentPreferenceSelects(...args),
  buildModal: (...args) => buildModal(...args),
  refreshSessions: () => refreshSessions(),
  openSession: id => openSession(id),
  switchTab: tab => switchTab(tab),
  switchSettingsTab: (name, force) => switchSettingsTab(name, force), // 118b: 体检行「怎么办」直达目标设置页签
  openToolPane: () => openToolPane(),
  runTool: (...args) => runTool(...args),
  updateContextMeter: () => updateContextMeter(),
  // 117a: every config refresh re-decides whether the steward shell may be entered (switch + skeleton).
  syncStewardShellAvailability: () => stewardShellGuard?.syncStewardShellAvailability(),
  fillStewardSettings: () => stewardShellGuard?.fillStewardSettings(), // 117e：设置页「管家」页签随 config 回填
});

function attachReferenceFrame(file, sessionId) {
  if (sessionId && sessionId !== state.currentSession?.id) return;
  return uploadFiles([file]);
}
const lines = createLongConnections(); lines.hold(); /* 这一扇窗的事件流 */ const drafts = createComposerDrafts({ input: $('promptInput'), filesOf: id => filesOf(id), filesGone: (...args) => filesGone(...args), filesBack: (...args) => filesBack(...args), tooLong: () => toast(t('composer.draftTooLong')), currentId: draftId, boxHeld: true, cameBack: (id, files, partial) => { const here = state.currentSession?.id === id, row = (state.sessions || []).find(s => s.id === id); if (here && !state.streaming) renderCurrentSession(); toast(partial ? t('chat.filesBroughtBack') : here || !row ? t('chat.broughtBack') : t('chat.notSentElsewhere', { title: row.displayTitle || row.title || '', reason: '' })); }, lookAgain: id => api('/api/sessions/' + id + '?view=transcript').then(r => drafts.seen(id, r)).catch(() => {}) }); /* 草稿跟着线程走，两个视角一份 */ const { trayAt, trayGoesTo, filesOf, filesWaiting, filesGone, filesBack, renderAttachments, revokeAttachmentPreview, uploadFiles, captureUploads, captureAttachmentCleanup } = createAttachmentTray({ apiErrText, onChange: () => updateSendBtn() });
const {
  buildStaticToolGroup,
  ctxTokensOf,
  ctxWindow,
  ctxWindowManual,
  ctxWindowSourceLabel,
  highlightIn,
  iconTextBtn,
  latestUsage,
  messageShell,
  metaFromMessage,
  msgActions,
  renderContextMeter,
  renderGitDiffInto,
  renderMarkdown,
  renderMarkdownInto,
  renderToolImageInto,
  renderToolResultInto,
  renderStaleBadgeInto,
  safeStringify,
  setCtxWindowManual,
  syncContextWindowManual,
  settleLiveThinking,
  thinkingPanel,
  toolCard,
  toolGroupSummaryText,
  updateContextMeter,
  usageLine,
  wrapPreWithCopy,
} = createChatRenderPrimitives({ settingsRead: () => settingsRead(),
  openThreadBatch: (...args) => openThreadBatchModal(...args), openHyperLinkProject, warmHyperLink, worksThread: id => stewardShellGuard?.worksThread(id),
  bindDisclosureSource, copyDisclosure: (node, options) => copyDisclosureSource(node, { ...options, renderMarkdownInto }),
  $,
  api,
  mountReference: (host, path, sessionId, lazy, motion) => mountReference(host, path, sessionId, { lazy, attach: attachReferenceFrame, motion }),
  fetchAttachmentImage: att => attachmentImageUrl(att), // N11: 落盘截图走既有 /api/upload/content(带鉴权头 fetch → objectURL)
  apiErrText,
  agentCliMeta,
  providerBaseIsLocalOrLan,
  buildModal: (...args) => buildModal(...args),
  currentEngineMeta: () => currentEngineMeta(),
  currentModelId: () => currentModelId(),
  el,
  engineVisual: meta => engineVisual(meta),
  escapeHtml,
  fmtTime,
  fmtTokens,
  hljs: globalThis.hljs,
  humanizeToolName: name => humanizeToolName(name),
  icon,
  isProviderMode: () => isProviderMode(),
  marked: globalThis.marked,
  // 109b: image-toobig 时「在侧栏预览」跳转,复用既有 renderFilePreviewInto/openToolPane/switchTab,零新增端点。
  openFilePreview: fullPath => { openToolPane(); switchTab('files'); return renderFilePreviewInto($('filePreview'), fullPath); },
  refreshPlaybooks: (...args) => refreshPlaybooks(...args),
  refreshSessions: (...args) => refreshSessions(...args),
  refreshToolPane: () => refreshToolPane(),   // 128f-⑫（审计 D）：回溯之后右栏页签重读
  renderCurrentSession: (...args) => renderCurrentSession(...args),
  handBack: drafts.handBack,
  // 109a: mermaid 图表渲染(懒加载 vendor,缺文件时原样降级);每张图换上去时经 keepPinnedAcross 保持贴底。
  privacyFailure, privacyFailureCard: value => errorCard('', value, false),
  renderMermaidBlocks: (container, opts) => renderMermaidBlocks(container, { ...opts, withLayoutChange: keepPinnedAcross, privacyMode: () => state.config?.privacyModeV1 || 'off', exportSnapshot: () => ({ sessionId: state.currentSession?.id, privacy: { mode: state.config?.privacyModeV1 || 'off', technical: state.config?.privacyTechnicalV1 === true, rules: state.config?.privacyRulesV1 || [] } }) }),
  renderResumeBanner: (...args) => renderResumeBanner(...args),
  saveAsMemory: (...args) => saveAsMemory(...args),
  sendPrompt: (...args) => sendPrompt(...args),
  state,
  t,
  tCount,
  toast, toastKeptCopies,
});

const {
  activeTurns,
  compactContext,
  mountActiveTurn,
  scheduleRender,
  sealLiveTextSegment,
  sendPrompt,
  setStreaming,
  syncStreamingUi,
  steerPendingList,
  steeredSeen,
  stopTurn,
  toggleAgentTeamTurn,
  updateAgentTeamButton,
  updateSendBtn, followed,
} = createChatStreamRuntime({
  showBackgroundShell: (sid, id) => backgroundTray.showShell(sid, id),
  sendTyped: () => pageStart.sendTyped(), choicesSaved, waitForSkillSelection: async () => await choicesSaved() && waitForSkillSelection(), threadCommands: () => (stewardShellGuard ? stewardShellGuard.threadCommands() : null),
  openThreadBatch: (...args) => openThreadBatchModal(...args), stopsApart,
  $,
  api,
  apiErrText,
  agentCliMeta,
  activeTurnUserIsPersisted,
  appendToolOutput: (...args) => appendToolOutput(...args),
  sayToThread, readNdjsonStream, holdLine: lines.hold, words: { ...drafts, sending: (...args) => { memoryFolderLine.sent(); stewardShellGuard?.threadHead.modelSent(); drafts.sending(...args); } },
  autoGrow,
  cliMissingCard: (...args) => cliMissingCard(...args),
  compactNarrativeProcessRuns: (...args) => compactNarrativeProcessRuns(...args),
  createTurnActivity, // 112c: 回合活动状态机(chat-stream-runtime 全篇零 import,按既有纪律由这里注入)
  describeTurnActivity: (snapshot, words, options) => describeTurnActivity(snapshot, words, { ...options, jobLabel: kind => motionTitle(kind, words) }),   // 动作任务说它的名字，不说工具名
  folderWait: createFolderWait({ api, apiErrText, apiErrorInfo, el, t, toast, openSession: id => openSession(id), waitingId: () => state.currentSession?.id || '', moved }),
  currentEngineMeta: () => currentEngineMeta(), currentWorkspace: () => currentWorkspace(), el,
  engineLabel: () => engineLabel(),
  errorCard: (...args) => errorCard(...args),
  privacyFailure,
  fmtTokens,
  handlePermissionRequest: (...args) => handlePermissionRequest(...args),
  handlePlanEvent: (...args) => handlePlanEvent(...args),
  expirePendingPlanCards: (...args) => expirePendingPlanCards(...args), turnCut: (id, turn) => turnCut(id, turn),   // 停止/失败收尾:本回合未决的计划卡标成已失效;流断了的回合,存好以后换上线程里那份
  resolvePlanIntervention: (...args) => resolveClassicPlanIntervention(...args),   // plan_decision 事件:卡还亮着就收起成已决
  humanizeToolName: name => humanizeToolName(name),
  highlightIn,
  iconTextBtn,
  isProviderMode: () => isProviderMode(),
  noteDisplayTitle: (...args) => noteDisplayTitle(...args),
  latestUsage,
  loadAutonomyGrants: () => loadAutonomyGrants(),
  syncContextWindowManual,
  maybeScrollToBottom, keepPlace,
  messageShell,
  buildNarrativeSteerSegment: (...args) => buildNarrativeSteerSegment(...args), narrativeQuestionCard: (...args) => narrativeQuestionCard(...args),
  narrativeSemanticCard: (...args) => narrativeSemanticCard(...args),
  newSession: (...args) => newSession(...args),
  sessionSelectionSeq: () => sessionSelectionSeq(), threadBeingCreated: () => threadBeingCreated(), threadBeingOpened: () => threadBeingOpened(), threadBeingCopied: () => ownCopy.waiting(),
  openModal: (...args) => openModal(...args),
  pushRawEvent: (...args) => pushRawEvent(...args),
  refreshSessions: (...args) => refreshSessions(...args),
  renderAttachments,
  revokeAttachmentPreview, trayGoesTo,   // F13:发送出去后释放托盘缩略图的 blob URL
  renderAutonomyBar: (...args) => renderAutonomyBar(...args),
  renderContextMeter,
  renderCurrentSession: (...args) => renderCurrentSession(...args),
  renderGitDiffInto,
  renderMarkdown: text => renderMarkdown(text, { conversation: true }),
  renderMissionBar: (...args) => renderMissionBar(...args),
  refreshToolPane: quiet => refreshToolPane(quiet),
  renderResumeBanner: (...args) => renderResumeBanner(...args),
  renderToolImageInto, // 109b: 工具产出图内联缩略图,tool_result 到达后补渲染。
  renderToolResultInto, // N11: 结果框富渲染(多行文本块/截图缩略图)
  attachMemoryBadge: createMemoryBadgeAttacher({ t }), noteMaintenanceFailure: (error, message) => { const box = $('promptInput'); if (maintenanceGate.noteFailure(error) && message && box && !box.value.trim()) { box.value = message; autoGrow(box); updateSendBtn(); } },
  renderStaleBadgeInto, // 125-P2:缓存徽标,同一趟补渲染(判据只看结构化字段 fromCache/ts)。
  renderSessions: (...args) => renderSessions(...args),
  renderStaticMessage: (...args) => renderStaticMessage(...args),
  renderStepBar: (...args) => renderStepBar(...args),
  safeStringify,
  scrollMessagesToBottom,
  settleLiveThinking,
  showAskUserModal: (...args) => showAskUserModal(...args),
  settlePrompt: (...args) => settlePrompt(...args),
  state,
  switchSettingsTab: (...args) => switchSettingsTab(...args),
  t,
  thinkingPanel,
  toast,
  toolCard,
  toolGroupSummaryText,
  turnSummaryCard: (...args) => turnSummaryCard(...args),
  turnToolIndexCard: (...args) => turnToolIndexCard(...args),
  stoppedNote: by => stoppedNote(by),
  updateContextMeter,
  updateJumpLatest,
  usageLine,
  wbNativeClaudeFinalize: (...args) => wbNativeClaudeFinalize(...args),
  wbNativeClaudeOnSubagent: (...args) => wbNativeClaudeOnSubagent(...args),
  wrapPreWithCopy,
});

const {
  bindWorkbench,
  launchAgentWorkflowFromQuickSelect,
  loadAgentRuns,
  loadAgentWorkflows,
  openWorkflowEditor,
  restoreMainView,
  setAgentRunsEventStream,
  updateAgentRunsPolling,
  wbNativeClaudeFinalize,
  wbNativeClaudeOnSubagent,
} = createAgentWorkflowsDomain({
  apiErrText,
  currentWorkspace: () => currentWorkspace(),
  switchTab: tab => switchTab(tab),
  buildModal: (...args) => buildModal(...args),
  activeProviderObj: () => activeProviderObj(),
  activeTurns: {
    get: sessionId => activeTurns.get(sessionId),
    has: sessionId => activeTurns.has(sessionId),
  },
  newSession: () => newSession(),
  openToolPane: () => openToolPane(),
  openExistingThread: id => openSession(id),
  scheduleRender: live => scheduleRender(live),
  renderCurrentSession: () => renderCurrentSession(),
  renderSessions: () => renderSessions(), scrollIsSticky: () => isStickyScroll(),
});

const settingsSkillsDomain = createSettingsSkillsDomain({ t, api, toast, apiErrText, confirmDanger, skills: settingsSkillsApi, getTemplates, saveTemplates, refreshPlaybooks: () => refreshPlaybooks(), openSkillPanel: () => openSkillPanel() }); // 设置页「技能与模板」(技能段取技能域同一份实现,模板读写走 provider-settings)
const {
  closeModal,
  closeToolDrawer,
  exitRightFullscreen,
  fetchCapabilities,
  initHelpEntries, // 118d: 侧栏「帮助」菜单 + 设置页「?」的接线
  initRightResize,
  normalizeTabsForUiMode,
  noteToolTabOpened,
  refreshToolPane,
  openCapPopover,
  openComposerMorePopover,
  openContextPopover,
  openModal,
  openPalette,
  openRenamePopover,
  openToolPane,
  popover,
  renderCapBadge,
  modelMenuExtras,   // 121-K5：chips 模型菜单尾部那三件全局事
  renderPalette,
  restoreRightWidth,
  restoreToolsCollapsed,
  switchSettingsTab,
  switchTab,
  syncMoreMenuLabels,
  toggleToolPane,
} = createNavigationControlsDomain({
  apiErrText,
  fillSettings: () => fillSettings(), onSettingsWritten: follow => eventStream.on('config.written', follow),
  buildModal: (...args) => buildModal(...args), // 118d: 帮助菜单的应用内日志面板
  newSession: startFromRail, refreshSessions: () => refreshSessions(),
  runTool: (...args) => runTool(...args),
  stopTurn: () => stopTurn(),
  exportSession: (...args) => exportSession(...args), visibleThreadId,
  importSession: () => importSession(),
  addTemplateFromPrompt: () => addTemplateFromPrompt(),
  openMemoryPanel: () => openMemoryPanel(),
  openMemoryToolbox: () => openMemoryToolbox(),
  getTemplates: () => getTemplates(),
  insertTemplate: text => insertTemplate(text),
  openSession: id => openSession(id),
  currentEngineMeta: () => currentEngineMeta(),
  updateEngineDependentUI: () => updateEngineDependentUI(),
  latestUsage: session => latestUsage(session),
  ctxTokensOf: usage => ctxTokensOf(usage),
  ctxWindow: () => ctxWindow(),
  ctxWindowManual: model => ctxWindowManual(model),
  ctxWindowSourceLabel: () => ctxWindowSourceLabel(),
  setCtxWindowManual: (value, model) => setCtxWindowManual(value, model),
  currentModelId: () => currentModelId(),
  isProviderMode: () => isProviderMode(),
  engineLabel: () => engineLabel(),
  saveConfigPartial: patch => saveConfigPartial(patch),
  refreshModels: (announce, context) => refreshModels(announce, context),
  engineVisual: meta => engineVisual(meta),
  updateContextMeter: () => updateContextMeter(),
  toggleTheme: () => toggleTheme(),
  compactContext: () => compactContext(), composerExtras: close => [secondFolder.menuItem(close)],
  refreshStatus,
  openSkillPanel: () => openSkillPanel(), openSettingsSkills: () => settingsSkillsDomain.open(),
  patchSession: (id, patch) => patchSession(id, patch),
  toggleUiMode: () => toggleUiMode(),
  focusFirstInteractive: container => focusFirstInteractive(container),
  loadAgentRoles: () => loadAgentRoles(),
  refreshOverlayStatus: () => refreshOverlayStatus(),
  refreshMcpOps: probe => refreshMcpOps(probe),
  loadFileTree: quiet => loadFileTree(quiet),
  renderArtifactsGallery: quiet => renderArtifactsGallery(quiet),
  loadChanges: quiet => loadChanges(quiet),
  openAuditTab: force => openAuditTab(force),
  openUsageDashboard: () => openUsageDashboard(),
  openStorageTab: () => openStorageTab(),
  loadAgentWorkflows: () => loadAgentWorkflows(),
  loadUsage: force => loadUsage(force),
  loadAgentRuns: force => loadAgentRuns(force),
  renderRawEventSnapshot: () => renderRawEventSnapshot(),
  updateAgentRunsPolling: tab => updateAgentRunsPolling(tab),
});

const {
  buildModal,
  decidePermission, permissionView, openPrompt,
  decidePlan,
  focusFirstInteractive,
  handlePermissionRequest,
  humanizeToolName,
  installFocusTrap,
  bindPromptQueueEvents,
  setComposerHint,
  settlePrompt, escapePrompt, promptWaiting,
  showAskUserModal,
} = createInteractionPromptsDomain({
  apiErrText,
  engineLabel: () => engineLabel(),
  activeTurns: {
    get: sessionId => activeTurns.get(sessionId),
    has: sessionId => activeTurns.has(sessionId),
  },
  saveConfigPartial: patch => saveConfigPartial(patch), openThread: id => openInWorkbench(id),
});

const {
  appendToolOutput,
  expirePendingPlanCards,
  handlePlanEvent,
  pushRawEvent,
  renderRawEventSnapshot,
  resolveClassicPlanIntervention,
  runTool,
} = createToolRuntimeDomain({
  apiErrText,
  decidePlan: (...args) => decidePlan(...args),
  setComposerHint: text => setComposerHint(text),
  renderMarkdown: text => renderMarkdown(text, { conversation: true }),
  highlightIn: container => highlightIn(container),
  sealLiveTextSegment: (...args) => sealLiveTextSegment(...args),
  maybeScrollToBottom: () => maybeScrollToBottom(), keepPlace,
});

const {
  applyTheme,
  applyUiMode,
  currentWorkspace,
  pickWorkspace,
  pickWorkspaceNative,
  renderWorkspacePicker,
  setWorkspace,
  toggleTheme,
  toggleUiMode,
} = createWorkspacePreferencesDomain({
  apiErrText,
  saveConfigPartial: patch => saveConfigPartial(patch), settingsRead: () => settingsRead(),
  iconTextBtn: (...args) => iconTextBtn(...args),
  syncMoreMenuLabels: () => syncMoreMenuLabels(),
  normalizeTabsForUiMode: mode => normalizeTabsForUiMode(mode),
  newSession: () => newSession(),
  patchSession: (id, patch) => patchSession(id, patch),
  loadFileTree: () => loadFileTree(),
  popover: (...args) => popover(...args), folderShown: () => { secondFolder.soon(); void threadMemory.refresh(); return memoryFolderLine.refresh(); }, oneMoreFolder: close => secondFolder.choice(close),
}); const memoryFolderLine = createMemoryFolderLine({ host: $('memoryFolderLine'), lasting: $('memoryFolderPanel'), currentWorkspace: () => currentWorkspace(), apiErrText, changed: () => refreshMemoryViews() }), secondFolder = createSecondFolder({ host: $('secondFolderLine'), apiErrText,
  newSession: () => newSession({ focus: false }), removeSession: id => removeSession(id), pickWorkspace: anchor => pickWorkspace(anchor),
  moved: () => { renderCurrentSession(); void refreshSessions(); if (document.querySelector('.tool-tabs button.active')?.dataset.tab === 'files') void loadFileTree(); },
  report: messages => {
    if (messages.length === 1) return toast(messages[0], 'err');
    const list = el('ul', 'folder-feedback');
    for (const message of messages) list.append(el('li', '', message));
    const close = el('button', 'mini', t('common.gotIt'));
    const modal = buildModal(t('secondFolder.group'), list, close);
    close.onclick = () => modal.close();
  },
  isClaude: () => { const { engine, agentCliType } = currentEngineMeta(); return engine === 'claude' && !agentCliMeta(agentCliType).retired; } });

const {
  compactNarrativeProcessRuns,
  narrativeQuestionCard,
  narrativeSemanticCard,
  renderStaticMessage, renderRunningTurn, turnFailureCard,
  turnToolIndexCard,
  buildNarrativeSteerSegment, stoppedNote,
} = createChatStaticRenderer({
  privacyFailure, errorCard: (...args) => errorCard(...args), cliMissingCard: name => cliMissingCard(name), resumeTurn: () => sendPrompt(t('chat.resume.prompt'), { attachments: [] }),
  bindDisclosureSource,
  bindMermaidDocument,
  attachmentImageUrl,
  buildStaticToolGroup,
  el,
  highlightIn,
  icon,
  messageShell,
  metaFromMessage,
  msgActions,
  renderMarkdown: text => renderMarkdown(text, { conversation: true }),
  t,
  tCount,
  thinkingPanel, settleLiveThinking, safeStringify,
  toolCard,
  turnSummaryCard: (...args) => turnSummaryCard(...args),
  usageLine,
  wrapPreWithCopy,
  humanizeToolName: name => humanizeToolName(name),
  permissionView: id => permissionView(id), openPrompt: id => openPrompt(id), decidePermission: (requestId, behavior) => decidePermission(requestId, behavior),   // 走查 #5：卡上就地决定;返回成败,失败不出队、卡上按钮恢复
});

window.addEventListener('i18n:change', event => {   // detail.changed:语言真的换了(开机第二发同语言不重画会话正文)
  const sendButton = $('sendBtn');
  // The first locale application runs before hydrateIcons(). Defer icon-bearing controls until then so
  // hydrateIcons remains the only initializer and does not prepend a duplicate SVG.
  if (sendButton?.dataset.iconized === '1') setStreaming(Boolean(state.streaming));
  updateAgentTeamButton();
  const prompt = $('promptInput');
  if (prompt) prompt.placeholder = t('chat.placeholder');
  renderSessions();
  renderWorkspacePicker();
  renderResumeBanner();
  applyUiMode(document.documentElement.getAttribute('data-ui-mode') || 'pro');
  renderProviders();
  renderThreadHead();   // 121-K5：线程头那一组 chip（权限／模型／引擎）与管家条
  renderCapBadge();
  if (state.status) { renderStatusLine(); renderStartNotice(); }
  updateSkillBadge();
  updateAgentTeamButton();
  void loadAutonomyGrants();
  refreshLocalizedUsage();
  refreshLocalizedObservability();
  if (document.querySelector('.tool-tabs button.active')?.dataset.tab === 'files') void loadFileTree();
  refreshLocalizedArtifactChanges();
  if (!$('skillModal')?.classList.contains('hidden')) renderSkillList();
  if (!$('paletteModal')?.classList.contains('hidden')) renderPalette();
  if (!state.streaming) {
    if (state.currentSession && event?.detail?.changed !== false) {
      const messages = $('messages');
      const scrollTop = messages?.scrollTop || 0;
      const wasAtBottom = !messages || (messages.scrollHeight - messages.clientHeight - scrollTop <= 4);
      renderCurrentSession();
      if (messages && !wasAtBottom) messages.scrollTop = Math.min(scrollTop, Math.max(0, messages.scrollHeight - messages.clientHeight));
    }
    else if ($('messages')?.querySelector('.empty-state')) {
      $('messages').innerHTML = '';
      $('messages').appendChild(buildEmptyState());
    }
  }
});

// UI v3 (§2.15): icon+文字按钮统一重建器 —— 清空后 append [SVG 图标] + [文字]。文案会变的按钮
// (发送⇄停止 / 技能徽标)复用它:直接赋 textContent 会吞掉已插入的 SVG,故走 append。
/* ---------------- attachments ---------------- */
// Token auth is header-only, so images are fetched through JS and shown via objectURL — never as a
// raw <img src> that would need a query-string token. One objectURL per attachment, cached.
const pictureUrls = createPictureUrls();
function attachmentImageUrl(att) {
  const id = String((att && att.id) || '');
  const name = String((att && att.name) || '');
  if (!id || !name) return Promise.resolve('');
  return pictureUrls(`${id}/${name}`, () => fetch(`/api/upload/content?id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`, { headers: authHeaders() })
    .then(res => { if (!res.ok) throw new Error(String(res.status)); return res.blob(); }));
}
/* ---------------- v0.9-S3 (C3): folder-drag → set workspace ---------------- */
// The browser never gives a dropped folder's absolute path (webkitGetAsEntry → name + child names only).
// So we read the folder's name + first-level child names (≤50) as a FINGERPRINT and POST it to the server,
// which searches its candidate roots for the real directory. handleDrop below splits dropped items: files
// go to the existing attachment flow; directories go here.
const DROP_CHILDREN_CAP = 50;
// Read up to DROP_CHILDREN_CAP first-level child names of a FileSystemDirectoryEntry (readEntries yields in
// batches, so loop until it returns [] — but stop at the cap). Names only; XSS-safe by construction.
function readDirEntryChildren(dirEntry) {
  return new Promise(resolve => {
    const reader = dirEntry.createReader();
    const names = [];
    const readBatch = () => {
      reader.readEntries(entries => {
        if (!entries.length || names.length >= DROP_CHILDREN_CAP) { resolve(names.slice(0, DROP_CHILDREN_CAP)); return; }
        for (const e of entries) names.push(e.name);
        readBatch();
      }, () => resolve(names.slice(0, DROP_CHILDREN_CAP)));
    };
    readBatch();
  });
}
// Resolve a folder fingerprint → server search → drive the UI: unique hit (1 match, or only one with score ≥0.95) →
// confirm bar; multiple → chooser; zero → toast + highlight the top-bar picker.
async function resolveDroppedFolder(name, children) {
  let r;
  try { r = await api('/api/workspace/resolve', { method: 'POST', body: JSON.stringify({ name, children }) }); }
  catch (e) { toast(t("toast.locateFolderFail", { p1: apiErrText(e) }), 'err'); return; }
  const matches = (r && Array.isArray(r.matches)) ? r.matches : [];
  if (!matches.length) {
    // v1.0.2 返修二:浏览器安全模型拿不到拖入文件夹的完整路径,指纹搜索对深层目录(如 Videos\…\子目录)
    // 天然无解 —— 失败时别只闪图标,直接把选择弹层(含粘贴路径输入)送到手边,兜底一步可达。
    toast(t("toast.dragPathLost", { p1: name }), 'err');
    flashWorkspacePicker();
    pickWorkspace();
    return;
  }
  // Unique when there is exactly one match, or only one is a near-certain fingerprint (score ≥0.95). Of a folder and its copy the user says which.
  if (matches.length === 1 || (matches[0].score >= 0.95 && matches[1].score < 0.95)) {
    confirmWorkspaceSwitch(name, matches[0].path);
    return;
  }
  chooseWorkspaceMatch(name, matches);
}
// Briefly ring the top-bar picker so a zero-hit user knows where the fallback lives.
function flashWorkspacePicker() {
  const btn = $('workspacePicker'); if (!btn) return;
  btn.classList.add('wp-flash');
  setTimeout(() => btn.classList.remove('wp-flash'), 2400);
}
// Confirm bar「将工作目录切换到 <名>?」[切换][取消] + a secondary「设为默认工作区」. Uses buildModal (the
// dynamic-modal helper) — a lightweight, dismissible sheet. Default action = switch the current session cwd.
function confirmWorkspaceSwitch(name, dir) {
  const body = el('div', 'ws-confirm');
  body.appendChild(el('p', 'ws-confirm-q', t('workspace.switchConfirmQuestion', { name: String(name) })));
  body.appendChild(el('code', 'ws-confirm-path', dir)); // textContent via el → XSS-safe
  const defWrap = el('label', 'ws-confirm-def');
  const defChk = el('input'); defChk.type = 'checkbox';
  defWrap.append(defChk, document.createTextNode(t('workspace.setDefault')));
  body.appendChild(defWrap);
  const foot = el('div'); foot.style.cssText = 'display:flex;gap:8px';
  const cancel = el('button', '', t('common.cancel'));
  const go = el('button', 'primary', t('workspace.switchBtn'));
  foot.append(cancel, go);
  const modal = buildModal(t('workspace.switchTitle'), body, foot);
  cancel.onclick = () => modal.close();
  go.onclick = async () => { modal.close(); await setWorkspace(dir, { alsoDefault: defChk.checked }); };
}
// Multiple candidates → a chooser list (score-ranked, server already sorted DESC). Click one to switch.
function chooseWorkspaceMatch(name, matches) {
  const body = el('div', 'ws-confirm');
  body.appendChild(el('p', 'ws-confirm-q', t('workspace.multipleMatches', { name: String(name) })));
  const list = el('div', 'ws-match-list');
  for (const m of matches) {
    const item = el('button', 'ws-match-item');
    item.append(el('code', 'ws-match-path', m.path), el('span', 'ws-match-score', t('common.relevance') + Math.round(m.score * 100) + '%'));
    item.onclick = async () => { modal.close(); await setWorkspace(m.path); };
    list.appendChild(item);
  }
  body.appendChild(list);
  const foot = el('div'); foot.style.cssText = 'display:flex;gap:8px';
  const cancel = el('button', '', t('common.cancel'));
  foot.append(cancel);
  const modal = buildModal(t('workspace.chooseTitle'), body, foot);
  cancel.onclick = () => modal.close();
}
// The unified drop handler. Splits dropped items via webkitGetAsEntry: files → attachment flow (existing),
// directories → fingerprint → resolve. Mixed drops handle both, independently. Falls back to the plain
// file list when the entry API is unavailable (older/edge browsers).
async function handleDrop(e) {
  // 在异步读取文件条目之前确定托盘，切换视角不能把文件转投到另一个输入框。
  const attach = document.documentElement.getAttribute('data-shell-mode') !== 'steward' || e.target?.closest?.('.app-shell') ? uploadFiles
    : e.target?.closest?.('#stewardDrawer') ? stewardShellDomain.drawer.addFiles : stewardShellDomain.composer.addFiles;
  const items = e.dataTransfer && e.dataTransfer.items ? [...e.dataTransfer.items] : [];
  const entries = items.map(item => ({ item, entry: item.webkitGetAsEntry?.() })).filter(pair => pair.entry);
  if (!entries.length) {
    // No entry API → treat everything as files (legacy behavior).
    if (e.dataTransfer?.files?.length) void attach([...e.dataTransfer.files]);
    return;
  }
  const fileEntries = entries.filter(({ entry }) => entry.isFile);
  const dirEntries = entries.map(({ entry }) => entry).filter(en => en.isDirectory);
  // 先同步取 File，让托盘在用户下一次按发送前标记上传中；老宿主保留条目回退。
  if (fileEntries.length) {
    const files = fileEntries.map(({ item }) => item.getAsFile?.());
    if (files.every(Boolean)) void attach(files);
    else {
      const loaded = await Promise.all(fileEntries.map(({ entry }, i) => files[i] || new Promise(res => entry.file(res, () => res(null)))));
      void attach(loaded.filter(Boolean));
    }
  }
  if (dirEntries.length > 1) return secondFolder.add(true);
  for (const dir of dirEntries) {
    const children = await readDirEntryChildren(dir);
    await resolveDroppedFolder(dir.name, children);
  }
}

// 121-K2b（34 号文 §6.2）：事件流。组合根持【一条】连接，注入管家壳（左栏／焦点／对话流）与
// 工作台（2.0 的「它正在跑」卡）—— 两视角共用同一条，绝不各开一条（在场信号按连接计，多开一条
// 服务端就以为你同时坐在两个地方，§4.3 的打扰纪律会跟着错）。
// 在场信号的两个读口：视角读 data-shell-mode（全仓唯一的视角状态源），会话读 state.currentSession。
const threadMemory = createThreadMemory({ chip: $('threadMemoryChip'), host: $('threadMemory'), open: () => { openToolPane(); switchTab('memory'); }, apiErrText, changed: () => refreshMemoryViews() });
const eventStream = createEventStream({
  lensProvider: () => (document.documentElement.getAttribute('data-shell-mode') === 'steward' ? 'steward' : 'classic'),
  sessionIdProvider: () => String((state.currentSession && state.currentSession.id) || ''),
});
setAgentRunsEventStream(eventStream);
bindDesktopHands(eventStream); secondFolder.follow(eventStream); threadMemory.follow(eventStream); bindPromptQueueEvents(eventStream); // 135:有线程在等你的推送一到,「等你处理」队列立刻对账
// 135c:当前线程的后台任务条(输入框上沿)＋别的线程在左栏的「⟳N」标记。「去班组看」切到班组画布。
const backgroundTray = createBackgroundTray({
  api, t, el, toast, confirmDanger, keepPlace, toolLabel: name => humanizeToolName(name),
  currentSessionId: () => String((state.currentSession && state.currentSession.id) || ''),
  openCrew: () => { const tab = document.getElementById('mainViewTabCanvas'); if (tab) tab.click(); },
});
backgroundTray.bindEventStream(eventStream);
const ownCopy = createOwnCopy({ apiErrText, apiErrorInfo, moved, busy: id => activeTurns.has(id), drafts, filesBack, captureUploads }); ownCopy.start(eventStream);
setTimeout(() => backgroundTray.start(), 1500);

const {
  autonomyFormSync,
  bindRailSessionActions, // 121-K4：左栏行上三枚会话级动作（置顶/重命名/删除）的委托
  buildEmptyState,
  cliMissingCard,
  errorCard,
  noteDisplayTitle,
  loadAutonomyGrants,
  newSession, blankTask,
  sessionSelectionSeq, threadOnItsWay, threadBeingCreated, threadBeingOpened,
  openBulkCleanupModal,
  openThreadBatchModal,
  openOnboardingWizard,
  openPlaybookModal,
  openSession,
  patchSession, removeSession, afterRemoval, pushLiveTurn, turnCut, sideSnapshot,
  previewGrant,
  refreshPlaybooks,
  refreshSessions,
  renderAutonomyBar,
  renderCurrentSession,
  revealArtifact,
  renderMissionBar,
  renderResumeBanner,
  renderSessions,
  scheduleSessionSearch,
  sessionSearchSnapshot, // 121-K4：左栏搜索读 113b 的结果快照
  setRailRenderer, // 121-K4：左栏由管家域那一份 renderRail 画（迟绑定）
  renderStepBar,
  revokeAllAutonomyGrants,
  rollbackTurn, onRollback,
  stopMission,
  submitGrant,
  toggleStepBar,
  turnSummaryCard,
} = createSessionExperienceDomain({
  openChangeDiff, rememberMessagesStamp, wordsSeen: drafts.seen, headSeen: () => renderThreadHead(), follow: { look: (id, live) => threadFollow.look(id, live), leave: () => threadFollow.leave(), pending: id => threadFollow.pending(id) },
  resetThreadChanges: () => renderChanges([]),
  privacyFailure,
  openPrivacySettings: () => { openModal('settingsModal'); switchSettingsTab('security', true); window.dispatchEvent(new Event('privacy:open')); },
  openProviderKey: id => openProviderKey(id),
  openSessionModel: purpose => stewardShellGuard?.threadHead.chips.open('model', purpose), openSessionEngine: () => { const chip = document.querySelector('#threadChips [data-chip="engine"]'); if (chip && !chip.disabled) { chip.focus(); chip.click(); } else { openModal('settingsModal'); switchSettingsTab('providers'); } },
  applyShellMode: mode => applyShellMode(mode), // 121-K7（§8.4）：向导完成页落在管家视角（迟绑定：控制器在下面才建）
  eventStream, // 121-K2b：2.0「它正在跑」卡吃 thread.live；换会话时由 openSession 报新的在场信号
  apiErrText,
  renderMarkdownInto: (...args) => renderMarkdownInto(...args), highlightIn: (...args) => highlightIn(...args), // 118a-fix: 手册阅读器复用同一条已消毒 markdown 管线
  openModal: id => openModal(id),
  switchSettingsTab: (name, force) => switchSettingsTab(name, force),
  activeTurns,
  openCapPopover: (...args) => openCapPopover(...args),
  openPermPopover: (...args) => openPermPopover(...args),
  sendPrompt: (text, options) => sendPrompt(text, options),
  syncStreamingUi: () => syncStreamingUi(),
  updateSendBtn: () => updateSendBtn(),
  messageShell: (...args) => messageShell(...args),
  buildModal: (...args) => buildModal(...args),
  renderContextMeter: usage => renderContextMeter(usage),
  isProviderMode: () => isProviderMode(),
  activeProviderObj: () => activeProviderObj(),
  currentEngineMeta: () => currentEngineMeta(),
  engineVisual: meta => engineVisual(meta),
  engineLabel: () => engineLabel(),
  currentModelId: () => currentModelId(),
  openRenamePopover: (...args) => openRenamePopover(...args),
  steerPendingList,
  steeredSeen,
  resetStickyScroll: () => resetStickyScroll(),
  releaseSticky: () => chatScrollController.releaseSticky(),
  scrollMessagesToBottom: () => scrollMessagesToBottom(),
  mountActiveTurn: sessionId => mountActiveTurn(sessionId),
  renderWorkspacePicker: () => renderWorkspacePicker(),
  updateSkillBadge: () => updateSkillBadge(), updateEngineDependentUI: () => updateEngineDependentUI(),
  renderStaticMessage: (...args) => renderStaticMessage(...args), renderRunningTurn: (...args) => renderRunningTurn(...args), keepPlace, followsEnd: () => chatScrollController.isStickyScroll(),
  latestUsage: session => latestUsage(session),
  pickWorkspaceNative: opts => pickWorkspaceNative(opts), setWorkspace: (dir, opts) => setWorkspace(dir, opts),   // 向导：选不了就手填（走查 #8）
  playbookDisplayName,
  playbookDisplayDescription,
  playbookDisplayUnavailableReason,
  playbookInputLabel,
  playbookStatusText,
  refreshToolPane: quiet => refreshToolPane(quiet),   // 128f-⑫（审计 D／E）：撤销之后、切回工作台重读之后右栏页签跟上
  restoreMemoryProposalCard: (...args) => restoreMemoryProposalCard(...args),   // 打开线程后把服务端仍待确认的记忆候选卡画回来
}); const openFollow = (id, signal) => fetch(`/api/chat/follow?sessionId=${encodeURIComponent(id)}`, { headers: authHeaders(), signal }), threadFollow = createThreadFollow({ state, activeTurns, draw: followed, mount: id => mountActiveTurn(id), render: () => renderCurrentSession(), sync: () => syncStreamingUi(), refresh: id => pushLiveTurn(id), userRow: (message, sessionId) => renderStaticMessage(message, '', '', { sessionId }), read: id => api(`/api/sessions/${encodeURIComponent(id)}?view=transcript`), open: openFollow, lines, remember: rememberMessagesStamp, place: () => chatScrollController.holdPlace(), note: main => main.prepend(Object.assign(document.createElement('div'), { className: 'live-turn-truncated', textContent: t('chat.liveTurn.truncated') })) });   // 看着别处起的回合，逐字

// 121-K1（34 号文 §8.2）：视角模式控制器。applyShellMode 是全仓写 data-shell-mode 的唯一常规入口，
// 它与管家壳互为注入依赖（控制器问「进得去吗」，管家壳答并在进不去时 fail-closed 回工作台视角）。
const shellModeController = createShellModeController({
  // 121-K4（§2.9）：切视角走 View Transitions，共享元素的名字在拍旧帧之前由外框那一层挂上。
  // 迟绑定闭包（appFrame 在下面才建）：与 stewardShellGuard 同一条解环手法。
  preferInstantSwitch: () => state.sessions.length >= MSG_WINDOW_THRESHOLD
    || (state.currentSession?.messages?.length || 0) >= MSG_WINDOW_THRESHOLD,
  markSharedThread: () => (appFrame ? appFrame.markSharedThread() : () => {}),
  canEnterSteward: () => Boolean(stewardShellGuard && stewardShellGuard.canEnterSteward()), configPending: () => !state.status,
  recoverStewardShell: options => (stewardShellGuard ? stewardShellGuard.recoverStewardShell(options) : ''),
  closeSettings: later => closeModal('settingsModal', later),
  // 121-K5（§2.7）：「在工作台打开」的第二步（openSession）。第一步是 applyShellMode 自己。
  openSession,
});
const { applyShellMode, openInWorkbench, bindShellModeControl } = shellModeController;

// 117a：管家壳（第三种壳模式，默认关）。只组合模式与容器骨架；avatar/对话/递话/抽屉/看板归 117b–h。
// 失败卡上的「改密钥」（工作台、管家的右栏与对话同一条）：设置开在不认密钥的那一家，光标在它的密钥框里。
function openProviderKey(id) { openModal('settingsModal'); switchSettingsTab('providers', true); focusProviderKey(id); }
const firstService = automatic => offerFirstService({ state, firstProviderFields, saveConfigPartial, updated: updateEngineDependentUI,
  settings: () => { openModal('settingsModal'); switchSettingsTab('providers', true); }, guide: () => openOnboardingWizard() }, automatic);
const stewardShellDomain = createStewardShellDomain({
  humanizeToolName,
  isProtectedImage,
  api,
  state,
  t, tCount,
  eventStream, // 121-K2b：壳层／左栏／焦点栏的推送口（同一条连接，壳层再转给看板与抽屉）
  applyShellMode,
  closeSettings: later => closeModal('settingsModal', later),
  now: () => new Date(),
  openSession, // 117d：左栏行点击＝把中栏换成那条线程
  openInWorkbench, // 121-K5：焦点栏／对话流交付卡／左栏行的「在工作台打开」（切视角＋openSession，一处实现）
  modelMenuExtras, // 121-K5（§3.1）：2.0 模型弹层独有的三件全局事，挂线程头那组 chip 的模型菜单尾部
  // 121 走查1-⑤（用户 2026-09-13 走查第 5 条）：线程头那组 chip 改完【这条线程】的引擎／模型／权限
  // 之后要刷的经典壳读面。退役前 2.0 的 setEngineModel 末尾跑的就是这三样（navigation-controls.js
  // 的 onEngineConfigChanged / updateEngineDependentUI / updateContextMeter），K5 换控件时漏掉了 ——
  // 于是空态那行「当前引擎：…」、#statusLine 的 title 与上下文电量都停在旧值上，看着就像「没生效」。
  // 线程头那组 chip 自己已经在 thread-head.js 的 onChanged 里重画过，这里【不】再调 renderThreadHead。
  onSessionMetaChanged: () => {
    updateEngineDependentUI();
    updateContextMeter();
    if (state.status) renderStatusLine();
  },
  removeThreads: async threads => { const gone = [], stays = []; for (const { id, turnSeq } of threads) { const got = await removeSession(id, { many: true, resting: true, turnSeq }); if (got === true) gone.push(id); else stays.push({ id, reason: got }); } await afterRemoval().catch(() => {}); return { gone, stays }; },   // several at once (js/rail-pick.js)
  searchState: () => sessionSearchSnapshot(), // 121-K4：左栏搜索（Ctrl+K）读 113b 的结果快照
  saveConfigPartial, openSettingsTab: (tab, providerId = '') => (tab === 'providers' ? openProviderKey(providerId) : (openModal('settingsModal'), switchSettingsTab(tab || 'steward', true))), // 117e
  // 117s-C（走查⑦「输出要支持 markdown、制图」）：全仓唯一的 markdown＋XSS 净化路径（trusted innerHTML
  // 只住在 chat-render-primitives 的 renderMarkdownInto 里）每个消费者都在【这里】注入拿到；管家壳接上
  renderMarkdownInto, highlightIn,   // 同一根线（shell 转注入 conversation），不另起第二个 markdown 通道
  renderFilePreviewInto, tailFollow: options => createTailFollow({ ...options, open: openFollow, lines }), resultViews: { artifactsView, changesView, failureCard: (segment, msg) => turnFailureCard(segment, msg, ['fixKey', 'providers']) }, transcript: createThreadTranscript({ renderStaticMessage, highlightIn }),
  openOnboardingWizard: options => options?.startStep === 'engine' && firstService(false) || openOnboardingWizard(options),
});
bindConversationFileLinks({ revealArtifact, currentSessionId: () => state.currentSession?.id, t });
stewardShellGuard = stewardShellDomain;
const { bindStewardShell } = stewardShellDomain;
// 121-K4（§2.3）：左栏是两视角共用的那一份 DOM，画它的只有管家域里那一处 renderRail。
// 工作台这一侧（开／建／改名／删会话）调的仍是 renderSessions —— 那个名字现在只是这条转接口。
setRailRenderer(opts => (opts && opts.refresh === false ? stewardShellDomain.board.renderRail() : stewardShellDomain.board.syncRail()));
// 121-K4：外框（顶栏的视角分段钮与齿轮菜单、左栏的密度与 Ctrl+K、≤1180 的右栏抽屉、
// §2.7 的滚动位置保持、§2.9 的共享元素命名）。它只调 applyShellMode，不写 data-shell-mode ——
// 唯一写者仍是 shell-mode.js。
// sharedThreadId：两个视角此刻指的是不是【同一条线程】—— 管家侧问焦点栏（board.focusThreadId），
// 工作台侧问组合根手里的当前会话。相同才给那两个标题起同一个 view-transition-name（§2.9 表第五行）。
// 「在工作台打开」那一拍：openSession 还没落，currentSession 不是焦点线程，但【将要打开的】就是
// 焦点线程 —— 这一半由控制器在切视角那一拍里提供（pendingOpenThreadId，拍旧帧前同步问、问完即清），
// 否则管家→工作台的主路径上标题共享元素永远挂不上名（用户 2026-09-14 走查）。
const appFrame = createAppFrame({
  applyShellMode,
  intendedMode: () => (shellModeController.intendedShellMode ? shellModeController.intendedShellMode() : ''),
  sharedThreadId: () => {
    const focus = stewardShellGuard ? String(stewardShellGuard.board.focusThreadId() || '') : '';
    if (!focus) return '';
    const current = String((state.currentSession && state.currentSession.id) || '');
    const pending = shellModeController.pendingOpenThreadId ? shellModeController.pendingOpenThreadId() : '';
    return focus === current || (pending && focus === pending) ? focus : '';
  },
});
const { bindAppFrame } = appFrame; const newTask = createNewTask({ blank: () => { hushComposer(); return blankTask(); }, open: id => openSession(id), focus: () => $('promptInput')?.focus(), waits: () => Boolean(drafts.snapshot(NEW_TASK, []).text || filesWaiting(NEW_TASK)), openedBy: openerOf }); bindNewTask(() => threadBeingCreated() || newSession({ focus: false }).catch(error => { toast(apiErrText(error), 'err'); return null; }));

// ── 121-K4（34 号文 §2.3）：左栏那枚「＋」的两义 ──────────────────────────────────
// 同一枚按钮（#newSessionBtn），两视角两种含义：
//   管家视角「＋ 新任务」= 让如意【另起一件】—— 只把输入框的递送目标切成「→ 如意 · 另起一件」
//     并聚焦，**不建会话**；回车之后由管家开任务与首条线程（走 13k 的 steward_thread_new）。
//     它派的是 steward:new-thread（missionId 空串＝没有事项可挂，composer 的 markNewInMission
//     把它落到「另起一件」那一档），与抽屉／左栏行上的「＋ 线程」同一条通道，不新起第二条。
//   工作台视角「＋ 新线程」= 立即开一条线程（2.0 那条 createSession），**并且清空中栏现场**。
let composerEditSequence = 0;
function startFromRail() {
  if (document.documentElement.getAttribute('data-shell-mode') === 'steward') {
    try { document.dispatchEvent(new CustomEvent(STEWARD_NEW_THREAD_EVENT, { detail: { missionId: '', fromSessionId: '' } })); }
    catch { /* 无 CustomEvent 的宿主 */ }
    return null;
  }
  if (isNextLook()) return newTask(); const input = $('promptInput');
  const draft = drafts.forNew() ? undefined : input?.value;   // 没等建好又按一次：框里已经是写给新线程的字，不清
  const editSequence = composerEditSequence;
  const clearOldAttachments = state.currentSession && captureAttachmentCleanup();
  return newSession({ onSelected: state.currentSession ? () => clearThreadStage(input, draft, editSequence, clearOldAttachments) : null })   // 没有线程时写的话归第一条打开的线程，没有旧现场要清
    .catch(error => { toast(apiErrText(error), 'err'); return null; });
}
function clearThreadStage(input, draft, editSequence, clearOldAttachments) {
  if (input && input.value === draft && composerEditSequence === editSequence) {
    input.value = '';
    autoGrow(input);
    try { localStorage.removeItem('wcw.draft'); } catch { /* 本机偏好不可用 */ }
  }
  clearOldAttachments();
  hushComposer();
}
function hushComposer() { const hint = $('composerHint'); if (hint) { hint.innerHTML = ''; hint.style.display = 'none'; } }

function bindEvents() {
  bindClaudeCodeUse({ state }); bindShellModeControl(); // 121-K1：视角切换控件与首屏视角判定（data-shell-mode 的唯一常规写者）
  bindAppFrame();
  bindTalk({ state, results: collectSessionArtifacts, api, rename: openRenamePopover, patch: patchSession, remove: removeSession,
    save: exportSession, sorry: e => toast(apiErrText(e), 'err'), switchTab, activeTurns, sideSnapshot, stopMission, humanizeToolName, toolCard,
    revealArtifact, renderFilePreviewInto, renewFilePreview, openChangeDiff, rollbackTurn, artifactGroupsOf, isTextishPath });
  bindPageMarks(); bindLook({ state, t });
  bindStewardShell(); // 117a：管家壳骨架与「回到工作台视角」
  bindNotifySettings({ t }); // 121-K1：「提醒」设置块（本机偏好与系统通知授权；投递归 K6 的安静卡）
  const showUsage = () => { openToolPane(); switchTab('usage'); }; document.addEventListener(USAGE_EVENT, () => { showUsage(); applyShellMode('classic', { focus: matchMedia('(max-width: 760px)').matches, focusAnchors: { classic: 'lookShutBtn' } }); });   // as narrow as a phone the page covers the word that was pressed
  bindRailPocket({ api, state, t, eventStream, openStewardPanel: section => stewardShellDomain.openStewardPanel(section), openUsage: showUsage, openDoctor: () => { openModal('settingsModal'); switchSettingsTab('doctor', true); }, isStewardMode: () => document.documentElement.getAttribute('data-shell-mode') === 'steward' }); // 121-K7：口袋四项（§2.3／§7.2；「体检 · 用量」两视角两条路）
  bindMigrationCenter({ openIntegrations: () => { openModal('settingsModal'); switchSettingsTab('migration', true); } }); // W2：迁移中心（2026-10 起有自己的页签 #stab-migration）；首启卡两视角都出
  // sidebar
  $('newSessionBtn').onclick = () => { void startFromRail(); };
  bindRailSessionActions(); // 121-K4：左栏行上「置顶／重命名／删除」的委托（会话怎么改仍在 session-experience 一处）
  // 113b: 侧栏搜索改走去抖的内容搜索（q ≥ 2 字符）；它内部会再调 renderSessions，
  // 失败/关闭/还没回来时自动回退到旧的子串过滤。
  $('sessionSearch').oninput = scheduleSessionSearch;
  $('bulkCleanupBtn').onclick = () => openBulkCleanupModal();
  $('threadBatchBtn').onclick = () => openThreadBatchModal();
  $('openSettingsBtn').onclick = () => openModal('settingsModal');
  $('helpBtn').onclick = () => openModal('helpModal');
  initHelpEntries(); // 118d: 齿轮菜单里的「帮助」(手册/管理员手册/重开引导/看日志/打开数据目录)与设置页「?」
  // 121-K4：手动折叠左栏这件事整条退役 —— 左栏进了外框、两视角共用，宽度由 §7.3 的容器查询决定
  // （≤980 折成 56px 图标栏）。两枚按钮、两个函数与那个本机偏好都已删（见 navigation-controls.js）。

  // topbar
  // 121-K5（34 号文 §3.1）：#modelChip／#permChip／隐藏的 #permSelect 三处接线随控件一起退役。
  // 线程的权限／模型／引擎只剩线程头那一组 chip（js/thread-head.js 用同一个 chips 工厂挂的，
  // 唯一写口 PATCH /api/sessions/:id）；新任务的两个默认值分别在外框顶栏的盾牌与模型菜单里改。
  // 122-L1b · U05 走查抓到的那一条（36 号文 §2.14）：跳转链接把焦点直送【当前视角】的输入框。
  // 两个视角各有自己的输入框，判据只读 data-shell-mode（属性是唯一状态源，本处不写它）。
  { const skip = $('skipToComposer'); if (skip) skip.onclick = () => {
    const steward = stewardInSight();
    const box = $(steward ? 'stewardComposerInput' : 'promptInput');
    if (box) { try { box.scrollIntoView({ block: 'nearest' }); } catch { /* 老宿主没有它 */ } box.focus(); }
  }; }
  { const cm = $('contextMeter'); if (cm) { cm.onclick = openContextPopover; bindKeyboardClick(cm); } }   // role=button 的 div:补 Enter/空格
  // v0.8-S6 capability matrix。122-L1b：**不能直接把函数当 handler** —— onclick 会把 MouseEvent
  // 当第一个实参（openCapPopover 的 anchorOverride）递进去，popover 拿它调 getBoundingClientRect
  // 当场抛。原先 #capBadge 是 display:none 的状态载体、点不到，这条才一直没发作；现在它是齿轮
  // 菜单里真能点的第七项，必须包一层。
  { const cb = $('capBadge'); if (cb) cb.onclick = () => openCapPopover(); }
  // 122-L1b（36 号文 §2.12）：这两枚现在是齿轮菜单里【看得见】的两项，切完要把自己的文案对上
  // （applyTheme／applyUiMode 的 iconTextBtn 会清空按钮内容，syncMoreMenuLabels 负责补回来）。
  // 「更多」#moreMenuBtn 与 openMoreMenu 已整枚退役。
  $('themeToggle').onclick = () => { toggleTheme(); syncMoreMenuLabels(); };
  { const um = $('uiModeToggle'); if (um) um.onclick = () => { toggleUiMode(); syncMoreMenuLabels(); }; } // v0.9-S1 (C1)
  { const wp = $('workspacePicker'); if (wp) wp.onclick = pickWorkspace; } // v0.9-S3 (C3)
  $('toggleToolsBtn').onclick = toggleToolPane;
  // v0.8-S3 step-bar: click the head to expand/collapse the full task list.
  { const sbt = $('stepBarToggle'); if (sbt) sbt.onclick = () => toggleStepBar(); }
  { const msb = $('missionStopBtn'); if (msb) msb.onclick = stopMission; } // 第26波b
  // 第27波:授权书抽屉事件绑定。
  { const t = $('autonomyIssueToggle'); if (t) t.onclick = () => { const f = $('autonomyIssueForm'); if (f) { f.classList.toggle('hidden'); if (!f.classList.contains('hidden')) { autonomyFormSync(); $('autonomyBar').classList.remove('hidden'); } else loadAutonomyGrants(); } }; }
  { const ra = $('autonomyRevokeAll'); if (ra) ra.onclick = revokeAllAutonomyGrants; }
  { const tl = $('agTool'); if (tl) tl.onchange = autonomyFormSync; }
  { const pv = $('agPreview'); if (pv) pv.onclick = previewGrant; }
  { const cx = $('agCancel'); if (cx) cx.onclick = () => { $('autonomyIssueForm').classList.add('hidden'); loadAutonomyGrants(); }; }
  { const fm = $('autonomyIssueForm'); if (fm) fm.onsubmit = submitGrant; }
  // ↓ 回到最新: click snaps to bottom 并恢复跟随;the messages scroll listener toggles its visibility + 粘性状态。
  // 先打断在途的平滑滚轮动画，避免旧目标把跳转拉回半途。
  { const jl = $('jumpLatest'); if (jl) jl.onclick = () => { messagesSmoothWheel.stop(); scrollMessagesToBottom(); }; }
  { const mb = $('messages'); if (mb) mb.addEventListener('scroll', syncStickToBottom, { passive: true }); keepEndInView(mb, () => { if (!mb.querySelector('.empty-state')) scrollMessagesToBottom(); }); }   // 起始页从头看起，没有「末尾」
  // A5: clicking the dimmed backdrop closes the narrow-screen drawer.
  { const bd = $('drawerBackdrop'); if (bd) bd.onclick = closeToolDrawer; }

  // composer
  const ta = $('promptInput');
  ta.addEventListener('input', () => { composerEditSequence++; growTyped(ta); updateSendBtn(true); }); stewardShellDomain.connectThread({ drawMemory: renderMemoryProposalResult, drafts, trayAt, filesGone, errText: apiErrText, prepareImages: prepareProtectedImages }); // 50-fix:输入变化即时切「插话/停止」；草稿跟着线程走
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); pageStart.sendTyped(); }
  });
  $('sendBtn').onclick = () => pageStart.sendTyped();
  createComposerVoice({ state, t, privacyFailure, privacyVoiceFailure, id: 'composerVoiceBtn', input: () => $('promptInput'), anchor: () => $('sendBtn') }); // 127-⑦：只回填不发送
  liveTalk = mountTalk({ state, api, t, apiErrText, sendPrompt, sayToThread, saveConfig: saveConfigPartial, steward: (text, opts) => stewardShellDomain.conversation.sendToSteward(text, { ...opts, spoken: true }), openThread: id => (id ? openInWorkbench(id) : applyShellMode('steward')) });
  // 128f-⑭：两个视角的待开启麦克风都派这一帧。定位排在 openModal 自己那一拍「聚焦第一个可交互件」（setTimeout 0）之后，否则被它抢走。
  document.addEventListener(COMPOSER_VOICE_SETUP_EVENT, event => { openModal('settingsModal'); if (event.detail?.tab) { switchSettingsTab(event.detail.tab, true); return; } switchSettingsTab('voice', true); setTimeout(() => { focusAsrSettings(); }, 0); });
  $('agentTeamBtn').onclick = toggleAgentTeamTurn;
  bindSkillsMemory(); // EC-D：技能按钮与搜索键盘交互由技能/记忆领域自持
  // v3 (§B2): 「AI 工作」面板顶部的用量/审计 mini 链接 —— 简易模式经此切到隐藏页签(switchTab 不拦这两个 tab)。
  { const u = $('usageMiniLink'); if (u) u.onclick = () => { switchTab('usage'); }; }
  { const a = $('auditMiniLink'); if (a) a.onclick = () => { switchTab('audit'); }; }
  { const cb = $('compactBtn'); if (cb) cb.onclick = compactContext; }
  // ≤560px composer fold: composerMoreBtn opens the popover with 添加文件/技能/压缩 (§4.3 tail).
  { const mb = $('composerMoreBtn'); if (mb) mb.onclick = openComposerMorePopover; }
  // "/" at the very start of an empty composer opens the skill panel (「技能库」). v1 技能体系: 面板现承载
  // 技能开关(两个引擎通用),故不再限 Claude 模式——两个引擎都用 "/" 唤出。
  ta.addEventListener('keydown', e => {
    if (e.key === '/' && ta.value === '') { e.preventDefault(); openSkillPanel(); }
  });
  $('fileInput').addEventListener('change', e => { uploadFiles([...e.target.files]); e.target.value = ''; });
  function pasteImages(e, attach) {
    const imgs = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/'));
    // 从 Excel / PPT / 网页复制时剪贴板里【同时】有文字和一张渲染出来的图:用户要的是文字。修前只要有图就整个拦下当附件、
    // 文字丢了。有 text/plain 就不拦截(浏览器照常粘文字);只有没文字时才把图片当附件。
    let hasText = false;
    try { hasText = String(e.clipboardData?.getData('text/plain') || '').trim() !== ''; } catch { hasText = false; }
    if (imgs.length && !hasText) { e.preventDefault(); void attach(imgs.map(i => i.getAsFile()).filter(Boolean)); }
  }
  ta.addEventListener('paste', e => pasteImages(e, uploadFiles));
  $('stewardComposerInput')?.addEventListener('paste', e => pasteImages(e, stewardShellDomain.composer.addFiles));
  $('stewardDrawerInput')?.addEventListener('paste', e => pasteImages(e, stewardShellDomain.drawer.addFiles));

  // full-window dropzone
  const shell = document.body;
  let dragDepth = 0;
  // 只认「拖文件」:修前四个处理器一律 preventDefault 并弹「拖文件到这里」遮罩,往输入框里拖一段文字(选中文本、别的窗口的文字)
  // 被拦掉、还盖上一层遮罩。dataTransfer.types 含 'Files' 才接管,否则原样放行给浏览器(textarea 自己收文字)。
  const dragHasFiles = e => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
  shell.addEventListener('dragenter', e => { if (!dragHasFiles(e)) return; e.preventDefault(); dragDepth++; $('dropHint').classList.remove('hidden'); });
  shell.addEventListener('dragover', e => { if (!dragHasFiles(e)) return; e.preventDefault(); });
  shell.addEventListener('dragleave', e => { if (!dragHasFiles(e)) return; e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; $('dropHint').classList.add('hidden'); } });
  // v0.9-S3 (C3): drop splits into files (attachments) + folders (workspace fingerprint) — see handleDrop.
  shell.addEventListener('drop', e => { if (!dragHasFiles(e)) return; e.preventDefault(); dragDepth = 0; $('dropHint').classList.add('hidden'); handleDrop(e); });

  // tool pane
  document.querySelectorAll('.tool-pane .tool-tabs button').forEach(b => { b.onclick = () => { noteToolTabOpened(b.dataset.tab); switchTab(b.dataset.tab); }; });
  { const closePane = $('closeToolPaneBtn'); if (closePane) closePane.onclick = () => { if (appFrame.isSideOpen()) appFrame.setSideOpen(false); closeToolDrawer(); }; }
  bindWorkbench(); // 第60波:主视图 Tab 与窄屏右板 backdrop 由 Workbench 域自持
  bindFileBrowser(); // 第59波:文件树刷新按钮由领域模块自持
  bindArtifactChanges(); // 第59波:产物与变更中心按钮接线由领域模块自持
  $('hyperlinkProjectBtn').onclick = () => openHyperLinkProject(); warmHyperLink($('hyperlinkProjectBtn'));
  // 29a 对抗轮 P2(#14): 手动刷新必须【强制全量】。旧写法 `ar.onclick = loadAgentRuns` 把 MouseEvent 当首参传入,
  // loadAgentRuns(force) 的 `force !== true` 判定 MouseEvent≠true → 走增量路径,退化成又一次普通 tick;用户面对缓存
  // 陈旧(如冷路径 apply_isolation 后)点"刷新"得到同一份 digest 对比结论,无法恢复。显式传 true = 设计承诺的手动 force。
  { const ar = $('agentRunsRefreshBtn'); if (ar) ar.onclick = () => loadAgentRuns(true); }
  bindUsageDashboard(); // 第61波：刷新与范围段控由用量领域自持
  { const we = $('workflowEditorBtn'); if (we) we.onclick = () => openWorkflowEditor(); }
  { const wr = $('workflowQuickRunBtn'); if (wr) wr.onclick = launchAgentWorkflowFromQuickSelect; }
  bindOperationsObservability(); // 第59波:审计、存储与性能面板按钮接线由领域模块自持
  $('refreshDoctorBtn').onclick = () => refreshStatus();
  $('debugClearBtn').onclick = () => { state.rawEvents = []; $('rawEvents').innerHTML = ''; };
  $('debugDownloadBtn').onclick = downloadRawEvents;
  $('debugDownloadPlainBtn').onclick = () => downloadRawEvents(true);

  // settings modal
  $('saveConfigBtn').onclick = saveSettings;
  { const ap = $('addProviderBtn'); if (ap) ap.onclick = addProviderFromPreset; }
  { const cp0 = $('applyClaudeEndpointPresetBtn'); if (cp0) cp0.onclick = applyClaudeEndpointPreset; }
  bindSettingsOperations(); // 第58波:更新中心 + MCP 运维的按钮接线由领域模块自持
  bindAgentRoles(); // 第61波：角色编辑与子代理偏好按钮由角色领域自持
  document.querySelectorAll('#settingsTabs button[data-stab]').forEach(b => { b.onclick = () => switchSettingsTab(b.dataset.stab); }); // 118d: 同排还有一个「?」按钮,只给真页签接线
  { const st = $('cfgSearchType'); if (st) st.onchange = updateSearchBackendVisibility; } // v1.0-S3 (B1)
  // 118g: 「打开数据目录」的接线搬进 initHelpEntries(),改走 /api/open-path 枚举通道(前端不再经手路径串)。
  // Route static-modal closes through closeModal(id) so focus returns to the trigger (§4.9). Dynamic
  // buildModal backdrops have no id / no [data-close-modal] and manage their own focus restore.
  document.querySelectorAll('[data-close-modal]').forEach(b => { b.onclick = () => { const bd = b.closest('.modal-backdrop'); if (bd && bd.id) closeModal(bd.id); else if (bd) bd.classList.add('hidden'); }; });
  document.querySelectorAll('.modal-backdrop').forEach(m => { m.addEventListener('mousedown', e => { if (e.target === m) { if (m.id) closeModal(m.id); else m.classList.add('hidden'); } }); installFocusTrap(m); }); // 第50波 a11y P0:静态模态也装焦点陷阱

  // palette
  $('paletteInput').addEventListener('input', () => { state.paletteIndex = 0; renderPalette(); });
  $('paletteInput').addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return; // 输入法选字中:回车/方向键归输入法,不执行命令
    const acts = state._paletteActs || [];
    if (e.key === 'ArrowDown') { e.preventDefault(); state.paletteIndex = Math.min(acts.length - 1, state.paletteIndex + 1); renderPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); state.paletteIndex = Math.max(0, state.paletteIndex - 1); renderPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); const a = acts[state.paletteIndex]; if (a) { closeModal('paletteModal'); a.run(); } }
  });

  const escStop = createEscStop({ thread: visibleThreadId, waits: id => promptWaiting(id), stop: () => stopTurn(), never: isNextLook, say: key => toast(t(key)) }); // global shortcuts
  const escBelongsToOtherField = target => {
    if (!target || target === $('promptInput')) return false;
    return /^(INPUT|TEXTAREA|SELECT)$/.test(String(target.tagName || '')) || Boolean(target.isContentEditable);
  };
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('#paletteModal ~ .modal-backdrop:not(.hidden), .attachment-viewer-backdrop, .mermaid-lightbox')) openPalette(); }   // 上面盖着别的弹窗:面板会开在它底下,还把键盘拿走
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); if (!document.querySelector('.modal-backdrop:not(.hidden), .attachment-viewer-backdrop, .mermaid-lightbox')) void startFromRail(); }   // 开着的窗口底下不换线程
    // 输入法组合中的 Esc 是「取消选字」,不是关模态/停回合;别处已经用掉的那一下(defaultPrevented)也不再算一次。
    else if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229) {
      const open = [...document.querySelectorAll('.modal-backdrop:not(.hidden)')];
      // Dynamic modals resolve their held request via __cancel; static ones go through closeModal so
      // focus returns to the trigger (§4.9).
      // 一次 Esc 只关【最上面一层】:动态弹窗追加在 body 末尾,DOM 顺序即叠放顺序(help-viewer 为自己打过同类补丁)。
      // 修前对每一个打开的 backdrop 都 cancel —— 设置页上叠一张「确认」,按一下 Esc 两层全关,设置页也没了。
      if (open.length) { const top = open[open.length - 1]; if (top.__cancel) top.__cancel(); else if (top.id) closeModal(top.id); else top.classList.add('hidden'); }
      // 展开着的「等你处理」小窗先收起；提问／权限窗口刚被 Esc 收走的那一秒里再来一下，也不是「停止」。
      else if (escapePrompt()) { /* 用掉了 */ }
      else if (isNextLook() && $('lookWorkBack')?.getClientRects().length) $('lookWorkBack').click();
      else if (exitRightFullscreen()) { /* 已退出全屏 */ }
      else if (isNextLook() && $('lookShutBtn')?.getClientRects().length && (!threadBeside() || document.querySelector('.app-shell.tools-open'))) $('lookShutBtn').click();   // the thread itself: js/thread-beside.js
      else if (document.querySelector('.app-shell').classList.contains('tools-open')) closeToolDrawer();   // A5: narrow-screen tool drawer
      // 焦点在别的输入框(左栏搜索、设置里的文本框……)里按 Esc 是「退出这个框」,不该顺手把正在跑的回合停掉;
      // 只有焦点不在任何输入类控件、或就在对话输入框 #promptInput 上时才轮到停止（js/esc-stop.js：说一句，再按一次才停）。
      else if (state.streaming && !e.repeat && !escBelongsToOtherField(e.target)) escStop();   // 按住不放的那一串不算
    }
    else if (e.key === '?' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { openModal('helpModal'); }
  });
}
function downloadRawEvents(plaintext = false) {
  return downloadPrivacyExport({ kind: 'raw-events', events: state.rawEvents.map(item => ({ ...item })), plaintext: plaintext === true });
}

/* ---------------- v1.5 (§1.3): 首次连接失败故障卡 ---------------- */
// 128f-① 用户首启走查改造后整块搬进 js/boot-failure.js（头注在那边）；这里只剩接线。
const { bootFailureKind, tagBootStep, bootStep, bootStepSync, renderBootFailure } = createBootFailure({
  apiErrText: error => apiErrText(error), closedWhy: (error, again) => maintenanceGate.noteStartFailure(error, again),
  bootData: () => pageStart.run(bootData),
  // 首跑时配置没读到，界面语言只是按浏览器猜的；重试拉起来之后按用户设的来（只应用、不写回）。
  afterRecover: () => setLocale(state.config?.locale || 'auto'),
});

// What was clicked, typed and sent before the page was ready.
const pageStart = createPageStart({ box: () => $('promptInput'), sendButton: () => $('sendBtn'), hasFiles: () => state.attachments.length > 0, sendPrompt: () => sendPrompt(), openThread: () => state.currentSession?.id || '',
  selection: () => sessionSelectionSeq(), threadOnItsWay: () => threadOnItsWay(), threadBeingCreated: () => threadBeingCreated(), keepers: text => drafts.keepers(text), takeBox: () => drafts.takeBox(), resize: autoGrow, notSent: () => { toast(t('composer.notSentYet'), 'err'); $('promptInput').focus(); } });

async function boot() {
  await initToken(); // 47c(S1):bootstrap 握手取 token 进 sessionStorage(HTML 不再明文下发);须在任何 api() 前
  await drafts.restore(api); await initI18n('auto'); setNetworkErrorMessage(() => t('net.disconnected')); // 2026-10：网络层失败（Failed to fetch）报人话（组合根 D45 护栏：同一行）
  hydrateIcons(); // UI v3 (§2.15): 把 index.html 静态 chrome 按钮/徽标的 [data-icon] 填充为内联 SVG
  setStreaming(false);
  bindEvents();
  applyTheme((() => { try { return localStorage.getItem('wcw.theme') || 'dark'; } catch { return 'dark'; } })());
  applyUiMode((() => { try { return localStorage.getItem('wcw.uiMode') || 'simple'; } catch { return 'simple'; } })()); // v0.9-S1 (C1) / v1.0.2 (F5): 默认 simple 对齐 server
  restoreToolsCollapsed(); // 桌面外壳首启默认收起工具面板；用户偏好优先
  restoreRightWidth(); initRightResize(); // v3 (§2.7 P2): 恢复右栏三档宽 + 绑定拖拽手柄
  restoreMainView(); // v3 P3a: 恢复中栏主视图(对话/工作台)记忆
  pageStart.takeOver();   // the draft of last time, and what was done before the page listened
  try { await pageStart.run(bootData); }
  catch (err) {
    // 用户首启走查：连不上（传输层）才整段中止、交给 boot().catch 画卡；服务应答了、只是某一步没走通 —— 卡照画，
    // boot 照走完（语言、推送连接）。修前一抛就整段中止，推送连接根本没起，界面能用却不再自己更新。
    if (bootFailureKind(err) === 'unreachable') throw err;
    renderBootFailure(err);
  }
  // 语言这一步同理：抛了只画卡（带步骤名），不拦后面的推送连接。
  // 但【只有真读到了配置】才许把自动判出的语言写回去：修前 bootData 一抛就整段中止、走不到这里；现在会走到，
  // 而 /api/status 没到时 state.config 还是初值 {}，locale 读成 'auto' —— 写回去就把用户设的 en-US 覆盖掉
  // （「写回没读到的状态」那个模具，见 provider-settings 头注）。boot-failure-kind.browser B5b 钉。
  const configLoaded = Boolean(state.status && state.status.config);
  try {
    const configuredLocale = state.config?.locale || 'auto';
    const resolvedLocale = await setLocale(configuredLocale);
    if (configuredLocale === 'auto' && configLoaded) {
      await saveConfigPartial({ locale: resolvedLocale });
      fillSettings();
    }
  } catch (err) { renderBootFailure(tagBootStep(err, 'setLocale · POST /api/config')); }
  // 121-K2b（§6.2）：推送连接排在 boot 的【最后】—— 不是为了省事，而是因为连接参数就是在场信号
  // （§4.3），而它得等两件事落定才算真：① 哪个视角 —— config 到达前 bindShellModeControl 会先 fail-closed
  // 到工作台视角（见 34 号文 §13.1 记的那条时序），这一拍报上去就是假的；② 哪条会话 —— bootData
  // 才把上次那条打开。抢在前面起的话，收件箱的在场门（K3 §4.3）会拿到一两百毫秒的错信号，
  // 而且百害无一利地多建两条连接（每次在场变就重连，那是唯一的写口）。
  eventStream.start();
}
// v1.5 (§1.3): boot 的「连本地服务 + 拉数据」段拆出成独立函数,供故障卡「重试连接」在不重跑 bindEvents
// (会重复绑 addEventListener)的前提下重试。任何一步抛错都冒泡给调用方(boot().catch / 重试处理)渲染故障卡。
const bootData = createBootData({ bootStep, bootStepSync,
  // 先换语言再画别的：修前左栏、右栏先按浏览器语言画一遍，有几处之后不再换
  readSettings: async () => { await refreshStatus(); if (state.config?.locale && state.config.locale !== 'auto') await setLocale(state.config.locale); },
  readThreads: () => refreshSessions(),
  alongside: () => { loadAgentWorkflows(); refreshPlaybooks(); }, // v0.9-S2: load playbook cards for the empty state (best-effort, non-blocking)
  threadToOpen: () => { let last = null; try { last = localStorage.getItem('wcw.lastSession'); } catch { /* ignore */ } return last === NEW_TASK && isNextLook() ? { id: last } : state.sessions.find(s => s.id === last) || state.sessions[0]; },
  // 128f：restore —— 这是缺省不是选择；用户在它发出之前已经点过一条，它就让路（见 session-experience.js openSession 头注）。
  openThread: thread => (thread.id === NEW_TASK ? blankTask({ restore: true }) : openSession(thread.id, { restore: true })),
  // v1.0-S3 (A): no session to open (fresh install): render the empty state now, so that the first-run 引导 appears
  // deterministically (isFirstRun() reads the now-loaded sessions + config, not just the best-effort playbook re-render).
  drawEmpty: () => { renderCurrentSession(); firstService(true); },
  drawAgain: () => { renderSessions(); if (!state.streaming) renderCurrentSession(); },
});
// v1.5 (§1.3): 首次连接本地服务失败 —— 不再只把英文错误塞进状态行 + toast,而是在对话区渲染显式故障卡
// (大标题 +「无法连接本地服务」+ 三条可能原因 +「重试连接」+「查看日志/诊断」)。主画像第一次翻车最狠的点。
boot().catch(err => { globalThis.ruyiEarly?.release(false); renderBootFailure(err); });
