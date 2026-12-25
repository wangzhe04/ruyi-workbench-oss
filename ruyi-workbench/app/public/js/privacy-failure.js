// Pure presentation metadata. Only exact stable codes and structured receipts
// are recognized; arbitrary prose containing a code remains ordinary text.
const FAILURES = Object.freeze({
  'privacy.engine_not_supported': ['engine', 'engine'],
  'privacy.media_not_supported': ['media'],
  'privacy.recognizer_not_ready': ['recognizer'],
  'privacy.policy_unavailable': ['unavailable', 'privacy'],
  'privacy.policy_changed': ['changed', 'privacy'],
  'privacy.disclosure_not_supported': ['adapter'],
  'privacy.disclosure_requires_planning': ['adapter'],
  'privacy.recipient_denied': ['reference'],
  'privacy.recipient_changed': ['reference'],
  'privacy.reference_unknown': ['reference'],
  'privacy.reference_expired': ['reference'],
  'privacy.reference_revoked': ['reference'],
  'privacy.reference_malformed': ['reference'],
  'privacy.reference_unavailable_history': ['reference'],
  'privacy.credential_context': ['reference'],
  'privacy.scope_changed': ['reference'],
  'privacy.disclosure_dirty': ['reference'],
  'privacy.disclosure_changed': ['reference'],
  'privacy.tool_result_withheld': ['withheld'],
  'privacy.typed_sensitive': ['content'],
  'privacy.numeric_sensitive': ['content'],
  'privacy.json_sensitive_structure': ['content'],
  'privacy.control_field_sensitive': ['content'],
  'privacy.reserved_literal': ['content'],
  'privacy.opaque_content_not_supported': ['content'],
  'privacy.learned_scan_limit': ['scanLimit'],
  'privacy.structure_limit': ['scanLimit'],
  'privacy.text_limit': ['scanLimit'],
  'privacy.matches_limit': ['scanLimit'],
  'privacy.mapping_limit': ['mappingLimit'],
  'privacy.aggregate_limit': ['scanLimit'],
  'privacy.regex_input_limit': ['scanLimit'],
  'privacy.regex_matches_limit': ['scanLimit'],
  'privacy.source_proof_invalid': ['reference'],
  'privacy.source_view_changed': ['reference'],
  'privacy.source_view_stale': ['reference'],
  'privacy.source_range_invalid': ['reference'],
  'privacy.source_structure_invalid': ['reference'],
  'privacy.mapping_invalid': ['unavailable', 'privacy'],
  'privacy.adapter_changed': ['changed'],
  'privacy.execution_cancelled': ['cancelled'],
  'privacy.mcp_arguments_changed': ['mcpChanged'],
  'privacy.mcp_cancelled': ['cancelled'],
  'privacy.mcp_dispatch_changed': ['mcpChanged'],
  'privacy.mcp_recipient_changed': ['mcpChanged'],
  'privacy.mcp_resource_binary_unsupported': ['mcpBinary'],
  'privacy.mcp_resource_changed': ['mcpChanged'],
  'privacy.mcp_resource_invalid': ['mcpInvalid'],
  'privacy.mcp_resource_limit': ['mcpLimit'],
  'privacy.mcp_resource_unavailable': ['mcpUnavailable'],
  'privacy.mcp_resource_unknown': ['mcpUnavailable'],
  'privacy.mcp_resource_unsupported': ['mcpUnsupported'],
  'privacy.mcp_result_unavailable': ['withheld'],
  'privacy.mcp_turn_changed': ['mcpChanged'],
  'privacy.server_tools_not_supported': ['serverTools'],
  'privacy.tool_channel_not_supported': ['toolChannel'],
  'mcp_consumer.unauthorized': ['consumerGrant'],
  'mcp_consumer.revoked': ['consumerGrant'],
  'mcp_consumer.not_found': ['consumerGrant'],
  'mcp_consumer.grant_invalid': ['consumerGrant'],
  'mcp_consumer.workspace_invalid': ['consumerWorkspace'],
  'mcp_consumer.workspace_changed': ['consumerWorkspace'],
  'mcp_consumer.workspace_denied': ['consumerWorkspace'],
  'mcp_consumer.connection_invalid': ['consumerConnection'],
  'mcp_consumer.configuration_changed': ['consumerConnection'],
  'mcp_consumer.cursor_invalid': ['consumerCursor'],
  'mcp_consumer.capacity': ['consumerLimit'],
  'mcp_consumer.audit_changed': ['consumerAudit'],
  'mcp_consumer.audit_busy': ['consumerAudit'],
  'mcp_consumer.audit_missing': ['consumerAudit'],
  'mcp_consumer.cancelled': ['cancelled'],
  'mcp_consumer.message_invalid': ['consumerRequest'],
  'mcp_consumer.result_limit': ['consumerLimit'],
  'mcp_consumer.body_limit': ['consumerLimit'],
  'mcp_consumer.resource_denied': ['consumerGrant'],
  'mcp_consumer.method_not_supported': ['consumerRequest'],
  'mcp_consumer.tool_denied': ['consumerGrant'],
  'mcp_consumer.permission_required': ['consumerGrant'],
  'mcp_consumer.private_arguments_denied': ['reference'],
  'mcp_consumer.media_not_supported': ['mcpBinary'],
  'mcp_consumer.operation_failed': ['consumerFailed'],
  'mcp_consumer.lease_exists': ['consumerConnection'],
  'mcp_consumer.lease_required': ['consumerConnection'],
  'mcp_consumer.setup_required': ['consumerConnection'],
  'mcp_consumer.unavailable': ['consumerConnection'],
  'mcp_consumer.subscription_pending': ['consumerSubscription'],
  // 151 阶段 1 · P10：网关、正则 worker 与凭据库里用户真能撞上的码。修前这些码落进 privacy.failed 兜底
  // （「请检查规则格式、密码或恢复包」）或原样显示码；每条都有「发生了什么 + 怎么做」的专属文案。
  'privacy.arguments_invalid': ['argumentsInvalid'],
  'privacy.body_limit': ['bodyLimit'],
  'privacy.connection_busy': ['connectionBusy'],
  'privacy.connection_closed': ['connectionClosed'],
  'privacy.dedicated_settings_required': ['dedicatedSettings', 'privacy'],
  'privacy.disclosure_invalid': ['disclosureInvalid'],
  'privacy.export_busy': ['exportBusy'],
  'privacy.export_expired': ['exportExpired'],
  'privacy.export_invalid': ['exportInvalid'],
  'privacy.export_source_limit': ['exportSourceLimit'],
  'privacy.history_projection_invalid': ['historyInvalid'],
  'privacy.image_cleanup_failed': ['imageCleanup'],
  'privacy.image_expired': ['imageExpired'],
  'privacy.image_processor_close_unknown': ['imageProcessor'],
  'privacy.image_source_cleanup_unknown': ['imageProcessor'],
  'privacy.image_recognition_invalid': ['imageRecognition'],
  'privacy.image_render_invalid': ['imageRender'],
  'privacy.image_request_failed': ['imageRequest'],
  'privacy.key_collision': ['keyCollision'],
  'privacy.learning_not_stable': ['learningUnstable', 'privacy'],
  'privacy.mcp_native_turn_required': ['mcpNativeTurn', 'engine'],
  'privacy.media_route_unavailable': ['mediaRoute', 'privacy'],
  'privacy.provider_invalid': ['providerInvalid'],
  'privacy.reference_structure': ['reference'],
  'privacy.regex_scan_required': ['regexScan', 'privacy'],
  'privacy.request_failed': ['requestFailed', 'privacy'],
  'privacy.rule_tests_required': ['ruleTests', 'privacy'],
  'privacy.scope_capacity': ['scopeCapacity'],
  'privacy.scope_invalid': ['scopeInvalid'],
  'privacy.settings_invalid': ['settingsInvalid', 'privacy'],
  'privacy.source_access_denied': ['sourceDenied'],
  'privacy.source_changed': ['sourceChanged'],
  'privacy.source_limit': ['scanLimit'],
  'privacy.source_scan_failed': ['sourceScan'],
  'privacy.source_snapshot_missing': ['sourceSnapshot'],
  'privacy.turn_required': ['turnRequired'],
  'privacy.update_pending': ['updatePending'],
  'privacy.whitespace_sensitive': ['whitespace', 'privacy'],
  'privacy.regex_timeout': ['regexTimeout', 'privacy'],
  'privacy.regex_startup_timeout': ['regexTimeout', 'privacy'],
  'privacy.regex_invalid': ['regexInvalid', 'privacy'],
  'privacy.regex_empty_match': ['regexEmpty', 'privacy'],
  'privacy.regex_busy': ['regexBusy'],
  'privacy.regex_rules_limit': ['scanLimit'],
  'privacy.regex_aborted': ['regexAborted'],
  'privacy.regex_worker_failed': ['regexWorker'],
  'privacy.regex_result_invalid': ['regexWorker'],
  'privacy.rule_duplicate': ['ruleDuplicate', 'privacy'],
  'privacy.rule_empty': ['ruleEmpty', 'privacy'],
  'privacy.rules_limit': ['rulesLimit', 'privacy'],
  'privacy.unicode_invalid': ['unicodeInvalid'],
  'privacy.decrypt_failed': ['decryptFailed', 'privacy'],
  'privacy.restore_denied': ['reference'],
  'credential_vault.backup_authentication': ['vaultBackupAuth', 'privacy'],
  'credential_vault.backup_withheld': ['vaultBackupWithheld', 'privacy'],
  'credential_vault.backup_capacity': ['vaultBackupCapacity', 'privacy'],
  'credential_vault.backup_integrity': ['vaultBackupIntegrity', 'privacy'],
  'credential_vault.backup_invalid': ['vaultBackupInvalid', 'privacy'],
  'credential_vault.backup_no_credentials': ['vaultBackupEmpty', 'privacy'],
  'credential_vault.backup_password': ['vaultBackupPassword', 'privacy'],
  'credential_vault.backup_unavailable': ['vaultBackupUnavailable', 'privacy'],
  'credential_vault.binding_mismatch': ['vaultBinding', 'privacy'],
  'credential_vault.capacity': ['vaultCapacity', 'privacy'],
  'credential_vault.config_changed': ['vaultRecoveryChanged', 'privacy'],
  'credential_vault.recovery_provider_limit': ['vaultCapacity', 'privacy'],
  'credential_vault.config_invalid': ['vaultConfigInvalid', 'privacy'],
  'credential_vault.decrypt_failed': ['vaultDecrypt', 'privacy'],
  'credential_vault.disable_requires_migration': ['vaultDisableMigration', 'privacy'],
  'credential_vault.integrity_failed': ['vaultIntegrity', 'privacy'],
  'credential_vault.key_missing': ['vaultKeyMissing', 'privacy'],
  'credential_vault.recovery_changed': ['vaultRecoveryChanged', 'privacy'],
  'credential_vault.recovery_key_invalid': ['vaultRecoveryKey', 'privacy'],
  'credential_vault.recovery_record_invalid': ['vaultRecoveryRecord', 'privacy'],
  'credential_vault.recovery_roundtrip_failed': ['vaultRoundtrip', 'privacy'],
  'credential_vault.recovery_state_invalid': ['vaultRecoveryState', 'privacy'],
  'credential_vault.reference_collision': ['vaultReferenceCollision', 'privacy'],
  'credential_vault.reference_invalid': ['vaultReferenceInvalid', 'privacy'],
  'credential_vault.reference_missing': ['vaultReferenceMissing', 'privacy'],
  'credential_vault.slots_limit': ['vaultSlotsLimit', 'privacy'],
  'credential_vault.storage_unavailable': ['vaultStorage', 'privacy'],
  'credential_vault.unlock_failed': ['vaultUnlock', 'privacy'],
  'credential_vault.unlock_timeout': ['vaultUnlockTimeout', 'privacy'],
  'credential_vault.helper_unavailable': ['vaultHelper', 'privacy'],
  'privacy.turns_running': ['turnsRunning', 'privacy'],
  'credential_vault.value_limit': ['vaultValueLimit', 'privacy'],
});
// The failure of a turn under a code of the protection that has no sentence of its own (the picture processor has dozens): one general
// sentence, and the code among the details. privacyFailure stays exact, because others go on from its null in their own ways.
export function unnamedPrivacyFailure(value) {
  const code = [value?.code, value?.error, value?.text, value].find(one => typeof one === 'string' && /^privacy\.[a-z0-9_]{1,80}$/.test(one));
  return code && !Object.hasOwn(FAILURES, code) ? { code, titleKey: 'privacy.failure.title', key: 'privacy.failure.other', action: 'privacy', mayHaveExecuted: false, resultUnavailable: false, detail: code } : null;
}
export function privacyFailure(value) {
  const seen = new Set(); let mayHaveExecuted = false, resultUnavailable = false, code = '';
  function inspect(item, depth, errorContext = false) {
    if (depth > 5 || item == null) return;
    if (typeof item === 'string') {
      if (Object.hasOwn(FAILURES, item)) { code ||= item; return; }
      // HTTP Error.message can contain an entire JSON response. No substring
      // matching, stack parsing or params interpolation into privacy copy.
      if (item.length <= 65536 && item.startsWith('{')) { try { inspect(JSON.parse(item), depth + 1, errorContext); } catch { /* ordinary prose */ } }
      return;
    }
    if (typeof item !== 'object' || seen.has(item)) return;
    seen.add(item);
    if (item.ok === true || item.isError === false) return; // Successful business data is not an error envelope.
    mayHaveExecuted ||= item.operationMayHaveExecuted === true;
    resultUnavailable ||= item.resultUnavailable === true;
    if (typeof item.code === 'string' && Object.hasOwn(FAILURES, item.code)) code ||= item.code;
    // Plain file/tool business text is not an error serialization boundary.
    const isError = errorContext || item instanceof Error || item.ok === false || item.isError === true || item.type === 'error';
    for (const key of ['errorInfo', 'error', 'receipt']) inspect(item[key], depth + 1, true);
    if (isError) for (const key of ['message', 'text']) inspect(item[key], depth + 1, true);
    // Only a complete JSON-RPC error envelope grants meaning to error.data.
    // Ordinary business data, including nested code fields, remains opaque.
    const rpcError = item.error;
    if (item.jsonrpc === '2.0' && Object.hasOwn(item, 'id') && !Object.hasOwn(item, 'result')
      && (item.id === null || typeof item.id === 'string' || typeof item.id === 'number' && Number.isFinite(item.id))
      && rpcError && typeof rpcError === 'object' && !Array.isArray(rpcError)
      && Number.isInteger(rpcError.code) && typeof rpcError.message === 'string'
      && rpcError.ok !== true && rpcError.isError !== false) inspect(rpcError.data, depth + 1, true);
    // MCP text envelopes are inspected only when explicitly marked as errors.
    if (item.isError === true && Array.isArray(item.content)) for (const part of item.content.slice(0, 32)) if (part?.type === 'text') inspect(part.text, depth + 1, true);
  }
  inspect(value, 0);
  if (!code && mayHaveExecuted && resultUnavailable) code = 'privacy.tool_result_withheld';
  if (!code) return null;
  const [name, action] = FAILURES[code];
  return { code, titleKey: 'privacy.failure.title', key: 'privacy.failure.' + name, action: action || '',
    mayHaveExecuted: mayHaveExecuted || code === 'privacy.tool_result_withheld', resultUnavailable };
}
// Before the microphone opens. With protection on, speech goes only to a component on this computer that states that nothing
// leaves it (155 §4.3). The server decides again for every piece of sound; this only spares people a recording that would be
// refused. `status` is /api/status: what the registered components say about themselves. Unknown = not allowed.
// A component that waits for an update hears nothing either, with or without protection, and says so before the recording too.
// If only the live one waits, whole recordings go to the other recognizer (the page falls back by itself), so that one counts.
export function privacyVoiceFailure(config, status) {
  if (config?.privacyPolicyRecoveryRequiredV1 === true) return privacyFailure('privacy.policy_unavailable');
  if (!config) return null;
  const chosen = (id, model) => String(model || '').trim() && String(id || '').trim(), waits = id => (status?.toolbox?.components || []).some(c => 'toolbox-' + c.id === id && c.withheld === 'version');
  const live = chosen(config.asrStreamProviderId, config.asrStreamModel), whole = chosen(config.asrProviderId, config.asrModel);
  const id = live && !(waits(live) && whole && !waits(whole)) ? live : whole;
  if (waits(id)) return { code: 'asr.component_waiting', key: 'composer.voice.error.componentWaiting' };
  if ((config.privacyModeV1 || 'off') === 'off') return null;
  const stays = (status?.toolbox?.components || []).some(c => 'toolbox-' + c.id === id && c.enabled !== false && !c.withheld && c.rules?.sendsOut === false);
  return stays ? null : { ...privacyFailure('privacy.media_not_supported'), key: 'privacy.failure.voice' };
}
