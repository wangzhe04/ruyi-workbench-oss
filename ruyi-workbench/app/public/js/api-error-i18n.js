// Localized API error presentation. Pure factory; callers supply parsing and translation.
const API_ERROR_I18N = {
  'auth.token_invalid': 'error.api.authToken',
  'api.route_not_found': 'error.api.routeNotFound',
  'api.request_failed': 'error.api.requestFailed',
  'api.internal_error': 'error.api.internalError',
  'api.method_not_allowed': 'error.api.methodNotAllowed',
  'api.host_rejected': 'error.api.hostRejected',
  'request.action_unknown': 'error.api.actionUnknown',
  'storage.policy_changed': 'storage.policyChanged',
  'execution_changed': 'stewardShell.chat.errConflict',
  'session.rewind_notes_held': 'chat.rewindNotesHeld',
  'session.id_invalid': 'error.api.sessionInvalid',
  'session.id_required': 'error.api.sessionRequired',
  'session.invalid_effort': 'error.api.invalidEffort',
  'session.effort_with_rights': 'error.api.effortWithRights',
  'session.effort_unavailable': 'error.api.effortUnavailable',
  'session.not_found': 'error.api.sessionNotFound', 'agent_workflow.cycle': 'error.api.agentWorkflowCycle', 'agent_workflow.unknown_role': 'error.api.agentWorkflowUnknownRole',
  'memory.proposal_stale': 'error.api.memoryProposalStale', 'memory.proposal_gone': 'error.api.memoryProposalGone', 'memory.move_conflict': 'error.api.memoryMoveConflict',
  'memory.folder_damaged': 'error.api.memoryFolderDamaged', 'memory.project_gone': 'error.api.memoryProjectGone', 'memory.folder_has_notes': 'error.api.memoryFolderHasNotes', 'memory.folder_alone': 'error.api.memoryFolderAlone',
  'memory.project_changed': 'error.api.memoryProjectChanged', 'memory.project_partly_deleted': 'error.api.memoryProjectPartlyDeleted', 'memory.folder_not_open': 'error.api.memoryFolderNotOpen', 'memory.folder_slow': 'error.api.memoryFolderSlow', 'memory.folder_moved': 'error.api.memoryFolderMoved',
  'memory.thread_change_invalid': 'error.api.memoryThreadChange', 'memory.not_for_thread': 'error.api.memoryNotForThread', 'memory.note_changed': 'error.api.memoryNoteChanged', 'memory.thread_off': 'error.api.memoryThreadOff', 'memory.thread_off_full': 'error.api.memoryThreadOffFull', 'memory.thread_full': 'error.api.memoryThreadFull', 'memory.thread_changed': 'error.api.memoryThreadChanged', 'memory.thread_list_full': 'error.api.memoryThreadListFull',
  'checkpoint.not_found': 'error.api.checkpointNotFound',
  'checkpoint.nothing_left': 'error.api.checkpointNothingLeft',
  'checkpoint.reference_invalid': 'error.api.checkpointReferenceInvalid',
  'file.playback_format': 'media.decode',
  'file.playback_size': 'media.size',
  'file.path_required': 'error.api.pathRequired',
  'file.path_not_absolute': 'error.api.pathNotAbsolute',
  'request.field_required': 'error.api.fieldRequired',
  'agent_run.id_required': 'error.api.agentRunRequired',
  'question.not_pending': 'error.api.questionNotPending',
  'question.delivery_failed': 'error.api.questionDeliveryFailed',
  'question.value_invalid': 'error.api.valueInvalid', 'intervention.value_invalid': 'error.api.valueInvalid', 'question.value_protected': 'error.api.valueProtected',
  'permission.not_pending': 'permission.request.gone', 'intervention.persist_failed': 'stewardShell.chat.errNotSaved', 'intervention.value_protected': 'error.api.valueProtected',
  'steer.claude_requires_interactive': 'error.api.steerClaudeRequiresInteractive',
  // 128b:撤回与读改写冲突的三个稳定码(Brief §4.2 第 18 条:修前以原串 'rewind_superseded' 显示)。
  'session.rewind_superseded': 'error.api.rewindSuperseded',
  'session.rewound_during_write': 'error.api.rewoundDuringWrite',
  'mission.replaced': 'error.api.missionReplaced',
  'session.history_changed_during_compact': 'error.api.historyChangedDuringCompact',
};
// 151 阶段 1 · W10/U3/P10：后端在出错路径上发出的稳定码 → 「发生了什么 + 用户能做什么」文案。键名由码机械推出
// （error.code.<驼峰>，见 apiErrorCopyKey），所以这里只登记码；中英文案在两份 locale（与 docs/i18n 镜像）。
// 体验门 G-codes（dev-harness/lib/experience-gates-codes.js）运行本模块判「有没有专属文案」，单测
// unit/api-error-copy.test.js 钉住每枚码在两份 locale 都有非空译文、推出的键互不冲突。
// 隐私网关与凭据库的码不在这里：它们走 privacy-failure.js 的 FAILURES（同一张表也给聊天里的隐私卡片用）。
const CODE_COPY = new Set([
  'overlay.tool_missing', 'overlay.restricted', 'overlay.locked', 'overlay.zip_changed',
  'agent_roles.same_id',
  'model.engine_retired', 'model.thread_retired', 'model.not_chosen', 'model.service_gone', 'agent_run.service_gone', 'agent_run.service_unavailable',   // nobody to answer (13bw, 02e, 09, 08)
  'provider.connection_invalid',
  'data_backup.truncated', 'data_backup.damaged', 'data_backup.not_a_backup', 'data_backup.old_package', 'data_backup.format_newer', 'data_backup.names_collide',
  'data_backup.password_invalid', 'data_backup.password_wrong', 'data_backup.password_needed', 'data_backup.still_busy', 'data_backup.directory_invalid',
  'data_backup.directory_inside_data', 'data_backup.directory_unusable', 'data_backup.encrypted_first', 'data_backup.unreadable', 'data_backup.sealed_leftovers',
  'data_backup.disk_full', 'data_backup.disk_space', 'data_backup.target_invalid', 'data_backup.target_parent_missing', 'data_backup.target_in_use',
  'data_backup.target_not_empty', 'data_backup.target_busy', 'data_backup.written_differs', 'data_backup.file_invalid', 'data_backup.file_missing',
  'data_backup.nothing_chosen', 'data_backup.old_copy_not_removable', 'data_backup.folder_busy', 'data_backup.place_is_set', 'data_backup.restart_first',
  'data_backup.nothing_to_undo', 'data_backup.already_home', 'data_backup.move_lost', 'data_backup.move_unfinished',
  'data_backup.converter_missing', 'data_backup.request_invalid', 'data_backup.job_running', 'data_backup.too_late', 'data_backup.move_link', 'data_backup.move_links_inside', 'data_backup.move_volume', 'data_backup.move_legacy', 'data_backup.move_window', 'data_backup.move_in_use', 'data_backup.folder_in_use', 'data_backup.place_changed', 'data_backup.too_many_files', 'data_backup.target_encrypted', 'data_backup.old_copy_linked', 'data_backup.busy', 'data_backup.job_unknown', 'data_backup.cancelled',
  'data_backup.failed', 'converter.folder_missing', 'converter.folder_in_use', 'converter.lock_failed', 'converter.manifest_damaged', 'converter.generation_missing',
  'converter.key_locked', 'converter.key_file_damaged', 'converter.key_missing', 'converter.key_other', 'converter.key_helper', 'converter.windows_only',
  'converter.password_needed', 'converter.password_or_package', 'converter.package_damaged', 'converter.package_unknown', 'converter.package_newer',
  'converter.package_other_folder', 'converter.target_not_empty', 'converter.target_busy', 'converter.target_in_source', 'converter.disk_space', 'converter.disk_full',
  'converter.unreadable', 'converter.written_differs', 'converter.source_changed', 'converter.not_started', 'converter.failed',
  'rlink.brief', 'rlink.models',
  'rlink.manifest', 'rlink.binding', 'rlink.cycle',
  'rlink.action', 'rlink.changed', 'rlink.denied', 'rlink.home', 'rlink.limited', 'rlink.limit', 'rlink.unavailable',
  'rlink.stale', 'rlink.disabled', 'rlink.conflict', 'rlink.anchor',
  'rlink.dependency', 'rlink.timing', 'rlink.damaged', 'rlink.not_found', 'rlink.layers',
  'rlink.candidate', 'rlink.layer', 'rlink.precision', 'rlink.range', 'rlink.replacement',
  'rlink.scope', 'rlink.timeline', 'rlink.track', 'rlink.unpublished',
  'rlink.drag_none', 'rlink.drag_engine', 'rlink.drag_person', 'rlink.drag_robot', 'rlink.drag_rate', 'rlink.drag_long', 'rlink.drag_list',
  'rlink.drag_gone', 'rlink.drag_look', 'rlink.drag_failed', 'rlink.drag_unkept', 'rlink.drag_half',
  'component_entry.unchanged', 'component_entry.lost',
  'checkpoint.review_invalid', 'thread_batch.invalid_request', 'thread_batch.source_unavailable', 'workspace_group.invalid',
  'api.bad_json', 'api.body_invalid', 'api.body_too_large', 'asr.content_type', 'asr.empty', 'asr.fix_audio_too_large', 'asr.fix_bad_request',
  'asr.fix_disabled', 'asr.fix_failed', 'asr.fix_not_configured', 'asr.stream_bad_request', 'asr.stream_busy', 'asr.stream_chunk_too_large',
  'asr.stream_session_missing', 'asr.stream_unreachable', 'asr.stream_upstream', 'asr.warmup_failed', 'auth.remote_denied',
  'config.first_provider_intent_invalid', 'delivery.file_changed', 'delivery.invalid_source', 'editor.open_failed', 'editor.platform_unsupported',
  'events.too_many_clients', 'file.internal_data', 'file.not_in_workspace', 'help.doc_unknown', 'local_crypto.unsupported',
  'permission.confirm_required', 'project.cwd_not_directory', 'projection.invalid_cursor', 'projection.snapshot_changed', 'question.no_active_turn',
  'scheduler.busy', 'scheduler.capacity_exceeded', 'scheduler.disabled', 'scheduler.not_found', 'scheduler.unavailable', 'session_search.disabled', 'session_search.source_changed',
  'session.import_cwd_not_allowed', 'session.invalid_permission_mode', 'session.metadata_internal', 'session.scratchpad_unreadable',
  'session.turn_busy_elsewhere', 'steward.forbidden', 'steward.talk_not_found', 'steward.talk_unreadable', 'steward.agreement_not_found', 'tool.failed', 'upload.id_invalid', 'upload.name_invalid', 'upload.not_found',
  'voice.lexicon_bad_request', 'voice.lexicon_unreadable', 'voice.observe_bad_request', 'voice.observe_too_large',
  'work_data_journal.archive_mismatch', 'work_data_journal.downgrade_refused',
  'work_data_journal.source_changed',
  'work_data_store.binding', 'work_data_store.downgrade_refused',
  'work_data_store.storage_unavailable', 'work_data_store.switch_unavailable', 'work_data_store.validate',
  'work_data.encryption_requires_setup', 'work_data.maintenance_busy', 'credential_recovery.busy',
  'credential_recovery.capacity', 'credential_recovery.configuration_changed', 'credential_recovery.empty', 'credential_recovery.journal_invalid',
  'credential_recovery.journal_unreadable', 'credential_recovery.recovery_required', 'credential_recovery.ticket_expired', 'work_data_setup.busy',
  'work_data_setup.receipt_owner_unavailable',
  'work_data.maintenance_not_idle', 'work_data.maintenance_infrastructure_unavailable', 'work_data.maintenance_infrastructure_uncertain',

  // 151 阶段 1E：桌面关闭期间的拒收（13ag/13ax 的 apiCode）。
  'talk.off', 'talk.no_ear', 'talk.too_long', 'talk.no_line', 'talk.line_gone',   // live talk (13ce, 13cf)
  'desktop_lifetime.closing', 'desktop.resume_failed', 'desktop.nothing_asked', 'desktop.give_failed',   // the last three: the stop key, and what is handed to Ruyi (13by)
  // 3.1:节点卡片上「合进项目 / 打开文件夹 / 丢弃改动」(13d)。
  'agent_folder.running', 'agent_folder.merging', 'agent_folder.gone', 'agent_folder.open_failed', 'agent_folder.incomplete', 'agent_folder.redirected', 'agent_folder.unreachable',
  // 3.5:班组的「批准／驳回」没有被接受时的原因(13d /api/agent-runs/:id;管家那边仍先说它自己表里的那句)。
  'intervention.run_stopping', 'intervention.run_state_changed', 'intervention.pool_item_unavailable', 'intervention.already_terminal', 'intervention.not_pending',
  'intervention.pool_off', 'intervention.turn_budget_exhausted', 'intervention.turn_budget_unavailable', 'intervention.execution_failed',
  // 3.3:「读 → 改 → 写回」时读不了,或读得到但写错了(01 storageFailure)。这次没有保存。
  'storage.read_failed', 'storage.file_damaged', 'storage.delete_failed', 'skills.list_unreadable', 'skills.not_here',
  // 3.2:对线程说的话没有递进去(13br)。话留在输入框里,每一句都说清它在等什么、接下来能做什么。
  'thread.waits_permission', 'thread.queued', 'thread.answer_text_only', 'thread.not_started', 'thread.waits_answer', 'thread.choose_on_card', 'thread.answer_missed',
  'thread.copy_uncommitted', 'thread.copy_no_commit', 'thread.copy_failed', 'thread.folder_failed', 'thread.folder_limited', 'thread.folder_limited_inside', 'thread.cannot_move',   // 3.4: another folder for a thread that waits (13bt)
  'second_folder.missing', 'second_folder.changed', 'second_folder.expired', 'second_folder.limit', 'second_folder.network', 'second_folder.drive', 'second_folder.home', 'second_folder.protected', 'second_folder.gone', 'second_folder.own', 'second_folder.around', 'second_folder.read_off', 'second_folder.window_open', 'second_folder.window_failed',   // 3.4: a second folder for a thread (13ca)
  'thread.answer_too_long', 'thread.words_too_long', 'thread.files_unusable', 'thread.page_gone', 'steer.answer_pending', 'steer.queue_full', 'steer.engine_unsupported', 'steer.inject_failed', 'steer.no_live_turn',
  // 3.3:以前只有服务端那句中文的(00-boot LEGACY_API_ERROR_CODES 给的码,和几条路由直接给的)。
  'session.at_work', 'session.went_on', 'session.unread_now',   // 4.0: to be deleted only while it rests (13cg)
  'thread.turn_running', 'agent_run.still_running', 'agent_run.delete_running', 'agent_run.already_ended', 'agent_run.proposal_gone', 'agent_run.proposal_handled',
  'steer.not_in_queue', 'steer.cannot_take_back', 'workspace.not_allowed', 'file.missing', 'file.explorer_failed', 'file.link_folder_unknown', 'mcp.folder_invalid',
  'mcp.manifest_missing', 'mcp.manifest_invalid', 'mcp.id_reserved', 'mcp.named_twice', 'editor.file_deleted', 'editor.not_text', 'mcp.nothing_to_import', 'mcp.connector_off', 'overlay.zip_invalid',
  'overlay.unpack_failed', 'overlay.not_a_package', 'overlay.tool_failed', 'agent_workflow.invalid', 'agent_workflow.too_many_nodes', 'agent_workflow.text_too_long',
  // 3.3:以前只有服务端那句英文的(同一张表,和 13 的两条压缩路由)。
  'compact.nothing_yet', 'compact.no_model', 'compact.service_gone', 'compact.failed', 'session.turn_gone', 'agent_run.not_found', 'agent_run.not_running',
  'playbook.incomplete', 'skill.not_found', 'skill.not_yours', 'claude.compact_native', 'claude.compact_after_summary',
]);
// 服务端 message 里带着「这一次具体为什么」的码（不是固定英文句）：文案后面附上原话。
export const WITH_DETAIL = new Set(['intervention.execution_failed', 'tool.failed', 'editor.open_failed', 'thread.not_started', 'thread.copy_failed', 'overlay.tool_failed', 'overlay.unpack_failed', 'compact.failed']);
const STABLE_CODE = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/;
export function apiErrorCopyKey(code) {
  const value = typeof code === 'string' ? code : '';
  if (Object.hasOwn(API_ERROR_I18N, value)) return API_ERROR_I18N[value];
  return CODE_COPY.has(value) ? 'error.code.' + value.replace(/[._]([a-z0-9])/g, (_, c) => c.toUpperCase()) : '';
}
// 填的值不合那一格的规矩（连接器要人填的表也用这几条）：params.need 是哪一条，人话在这里。
const VALUE_NEEDS = Object.freeze({ required: 'error.need.required', choice: 'error.need.choice', number: 'error.need.number', integer: 'error.need.integer', min: 'error.need.min', max: 'error.need.max',
  minLength: 'error.need.minLength', maxLength: 'error.need.maxLength', pattern: 'error.need.pattern', email: 'error.need.email', uri: 'error.need.uri', date: 'error.need.date', datetime: 'error.need.datetime',
  minItems: 'error.need.minItems', maxItems: 'error.need.maxItems' });
// 一个码的那句人话；没有专属文案的回空串。
export function apiErrorSentence({ code, params } = {}, t) {
  const key = apiErrorCopyKey(code), need = params && VALUE_NEEDS[params.need];
  return key ? t(key, need ? { ...params, need: t(need, params) } : params) : '';
}
// 响应体原文（JSON / HTML）不是给人看的：U3 走查里维护期发消息，气泡与 toast 直出了整段 JSON。
export function looksLikeRawPayload(text) {
  const value = String(text == null ? '' : text).trim();
  // 只认「整段就是载荷」：以 { / [ 开头，或以 HTML 文档标签开头。不锚定的 `"error":` 判据会把
  // 「HTTP 401: {"error":{"message":"Incorrect API key"}}」这类服务商人话也当原文吞掉（1D 审查）。
  return /^[{[]/.test(value) || /^<(?:!doctype|html|head|body)\b/i.test(value);
}
// 「人话前缀 + 内嵌 JSON」（06 providerRawCompletion、05 providerFixCompletion、07 fetchOpenAiModels 的
// `HTTP 401: {...}`）：从 JSON 里取 error.message / message 拼回前缀；取不到就保留截断后的原话。
export function humanizeEmbeddedPayload(text, max = 300) {
  const value = String(text == null ? '' : text).trim();
  const at = value.search(/[{[]/);
  if (at > 0) {
    try {
      const body = JSON.parse(value.slice(at));
      const pick = body && typeof body === 'object' ? (typeof body.error === 'string' ? body.error
        : body.error && typeof body.error.message === 'string' ? body.error.message
          : typeof body.message === 'string' ? body.message : '') : '';
      if (pick && !looksLikeRawPayload(pick)) {
        const prefix = value.slice(0, at).replace(/[\s:：-]+$/, '');
        const joined = prefix ? prefix + ': ' + pick : pick;
        return joined.length > max ? joined.slice(0, max) + '…' : joined;
      }
    } catch { /* 不是完整 JSON：保留原话 */ }
  }
  return value.length > max ? value.slice(0, max) + '…' : value;
}
// 124 真机 bug（用户 2026-09-15）：**api.request_failed 是「没有稳定码」的兜底码，按它翻译等于把
// 服务端刚说清楚的原因抹掉。** 00-boot 的 normalizeApiErrorPayload 对任何不在 LEGACY_API_ERROR_CODES
// 表里的遗留字符串错误一律派这个码，真话全留在 message 里；这里若先查表，屏幕上就只剩一句
// 「请求失败。」。用户那次看到的正是它 —— 服务端说的是「回合正在收尾，请作为下一条
// 消息发送」，该怎么做都写在里面了，却被吞掉。
// 所以这个码【单独】走 message 优先。其余码都是真码（服务端明确选的），仍然按表翻译，
// 因为那才是能本地化的那一半。
// provider-settings.js 的 mcpErrText 早就为同一个坑就地打过一块（它的注释写的是同一个诊断）。
// 上游收口之后那一块已经是冗余的，但删它是另一处回归面，本刀不顺手动：登记在号文里。
// 服务端有些原因至今只有一句中文。页面不是中文时不把它当成自己的话端出来：说清楚这是一句中文的附注，原话留着（可以拿去翻译、发给支持人员）。
// 只看句子本身：引号里的话、路径、网址、文件名不算；剩下的里汉字比外文词多，才是一句中文（「Kimi 压缩等待超时」是，「File not found: 报告.docx」不是）。
const HAN = /[\u4e00-\u9fff]/;
export function isForeignChinese(text, t) {
  const own = String(t('error.api.requestFailed') || ''), whole = String(text == null ? '' : text);
  if (!HAN.test(whole) || HAN.test(own) || /^\[?error\.api\./.test(own)) return false;
  const words = value => (value.match(/[A-Za-z]{2,}/g) || []).length;
  const bare = whole.replace(/["'“‘「`][^"'”’」`]*["'”’」`]|(?:[A-Za-z]:[\\/]|\\\\|https?:\/\/)[^\s"'“”‘’「」<>|]*/g, ' '), sentence = /[A-Za-z\u4e00-\u9fff]/.test(bare) ? bare : whole;
  const unnamed = sentence.replace(/\S*\.[A-Za-z0-9]{1,5}(?![A-Za-z0-9])/g, ' '), rest = words(unnamed) > 1 ? unnamed : sentence;
  return (rest.match(/[\u4e00-\u9fff]/g) || []).length > words(rest);
}
// The other direction: an English sentence on the Chinese page. A single word, a name or a path is no sentence.
export function isForeignEnglish(text, t) {
  const whole = String(text == null ? '' : text);
  if (HAN.test(whole) || !HAN.test(String(t('error.api.requestFailed') || ''))) return false;
  return (whole.replace(/["'“‘`][^"'”’`]*["'”’`]|[A-Za-z]:[\\/][^"'“”<>|\n]*\.[A-Za-z0-9]{1,5}\b|(?:[A-Za-z]:[\\/]|\\\\|https?:\/\/)[^\s"'“”‘’<>|]*/g, ' ').match(/[A-Za-z]{2,}/g) || []).length > 1;
}
const inPageWords = (text, t) => (isForeignChinese(text, t) ? t('error.api.chineseNote', { detail: humanizeEmbeddedPayload(text) }) : text);
export function createApiErrorPresenter({ t, apiErrorInfo, rawApiErrText, privacyFailure }) {
  function apiErrText(error) {
    const privacy = privacyFailure(error);
    if (privacy) return t(privacy.key);
    const info = apiErrorInfo(error);
    if (info.code === 'api.request_failed' && info.message) return looksLikeRawPayload(info.message) ? t('error.api.unreadableResponse') : inPageWords(humanizeEmbeddedPayload(info.message, Infinity), t);
    // 128f-①（同一个模具，用户首启走查「显示不出具体原因」）：api.internal_error 是服务端 sendError 的兜底码，
    // 真原因在 message 里（那一刻抛出来的 err.message）。只按码翻译，屏幕上就剩「服务发生内部错误。」——
    // 现在译文后面带上原话（过长截断；message 只是码本身时不带）。
    // 151 阶段 1：抛错方只带了 code 没带 apiCode 时（如 13ag 的 work_data.maintenance_busy），sendError 落成
    // internal_error、message 就是那枚码 —— 有专属文案就按它翻，不再显示「内部错误：work_data.…」。
    if (info.code === 'api.internal_error' && info.message && info.message !== info.code) {
      const inner = STABLE_CODE.test(info.message) ? apiErrorCopyKey(info.message) : '';
      if (inner) return t(inner);
      if (looksLikeRawPayload(info.message)) return t('error.api.unreadableResponse');
      const detail = humanizeEmbeddedPayload(info.message);
      if (isForeignChinese(detail, t)) return t('error.api.chineseNote', { detail });
      return t('error.api.internalErrorDetail', { detail });
    }
    const text = apiErrorSentence(info, t);
    if (text) {
      const message = String(info.message || '');
      const detail = WITH_DETAIL.has(info.code) && message && message !== info.code && !looksLikeRawPayload(message) ? humanizeEmbeddedPayload(message) : '';
      return detail ? t('error.code.withDetail', { text, detail: isForeignChinese(detail, t) ? t('error.api.chineseDetail', { detail }) : detail }) : text;
    }
    const raw = rawApiErrText(error);
    if (typeof raw !== 'string' || !raw) return raw;
    // 没有专属文案的码：绝不把响应体原文端给用户；message 只是码本身时说一句带码的通用话。
    if (looksLikeRawPayload(raw)) return STABLE_CODE.test(info.code || '') ? t('error.api.codeOnly', { code: info.code }) : t('error.api.unreadableResponse');
    const bare = raw.trim();
    if (STABLE_CODE.test(bare) && (bare === info.code || apiErrorCopyKey(bare))) {
      const inner = apiErrorCopyKey(bare);
      return inner ? t(inner) : t('error.api.codeOnly', { code: bare });
    }
    return inPageWords(humanizeEmbeddedPayload(raw, Infinity), t);
  }
  return apiErrText;
}
