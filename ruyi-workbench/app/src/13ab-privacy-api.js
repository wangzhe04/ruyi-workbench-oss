PrivacyRecipientHooks.isPrivateExecution = () => PrivacyGateway.isExecutingOriginal();
PrivacyRecipientHooks.configState = () => ({ generation: configReadGeneration, config: configReadCache?.snapshot });
PrivacyRecipientHooks.queryDrives = (roots, signal) => PrivacyLocalDriveProbe.query(roots, signal);
PrivacyFileIoHooks.beforeIo = (targets, write, kind) => PrivacyGateway.beforeExecutionIo(targets, write, kind);
PrivacyFileIoHooks.assertIo = () => PrivacyGateway.assertIo();
// 81: This administration surface requires the workbench token, including loopback clients.
PrivacyGateway.setHost({ data: paths.data, planDisclosure: planPrivacyToolDisclosure, isRegisteredTool: name => Object.prototype.hasOwnProperty.call(TOOL_HANDLERS, name) || Boolean(nativeToolSchema(name)), normalizeToolInvokeArgs: args => normalizeToolInvokeArgs(args), makeStore: (file, key) => DurableJsonStore.create({
  id: 'privacy-mapping-' + key, file, schemaKey: 'version', schemaVersion: 1, cache: false, strictRead: true, quarantine: false,
  defaultValue: () => ({}), validate: value => value.version === 1 && typeof value.instanceId === 'string' && !!value.envelope,
}) });
PrivacyCore.configHooks.isBusy = () => activeChildren.size > 0 || turnSettlers.size > 0;
// 150 P16: a settings change from the settings page waits (bounded, cancelled with its request) for running
// turns to end instead of failing at once; a running turn still never sees its policy change underneath it.
// Only privacy.busy is retried, and only before anything was written. After the wait the caller learns how
// many turns were still running (privacy.turns_running). Without waitMs the result is unchanged.
const PRIVACY_IDLE_WAIT_MS = 20000;
async function privacyWhenIdle(work, { waitMs = 0, signal } = {}) {
  const deadline = Date.now() + waitMs;
  const running = () => Object.assign(new Error('privacy.turns_running'), { code: 'privacy.turns_running', turns: Math.max(1, turnSettlers.size) });
  for (;;) {
    if (!PrivacyCore.configHooks.isBusy()) {
      try { return await work(); }
      catch (error) { if (error?.code !== 'privacy.busy' || !waitMs) throw error; if (Date.now() >= deadline || signal?.aborted) throw running(); }
    } else if (!waitMs) return work();
    else if (Date.now() >= deadline || signal?.aborted) throw running();
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
// One validator/transaction for the settings page and the steward. Pending drafts are
// process-local and owned by one turn; they never change that turn's privacy policy.
const PrivacySettings = (() => {
  const pending = new Map();
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const draft = body => {
    if (!['off', 'basic', 'enhanced', 'strict'].includes(body.mode) || typeof body.technical !== 'boolean' || !Array.isArray(body.rules) || body.rules.length > 100) fail('privacy.settings_invalid');
    PrivacyRegex.validateSchema(body.rules);
    // 150 P17: built-in rule switches are optional; a body without them keeps the saved ones.
    if (Object.hasOwn(body, 'ruleOverrides')) {
      const value = body.ruleOverrides;
      if (!value || typeof value !== 'object' || Array.isArray(value)) fail('privacy.settings_invalid');
      try { PrivacyCore.createDetector({ ruleOverrides: value }); } catch { fail('privacy.settings_invalid'); }
    }
    return { privacyModeV1: body.mode, privacyTechnicalV1: body.technical, privacyRulesV1: structuredClone(body.rules),
      ...(Object.hasOwn(body, 'ruleOverrides') ? { privacyRuleOverridesV1: { ...body.ruleOverrides } } : {}) };
  };
  async function apply(body, by = 'you') {
    if (PrivacyCore.configHooks.isBusy()) fail('privacy.busy');
    const policy = draft(body);
    const conditional = Object.hasOwn(body, 'expectedRuleVersion') || Object.hasOwn(body, 'expectedEncryption');
    if (conditional && (!/^[a-f0-9]{16}$/.test(body.expectedRuleVersion || '') || typeof body.expectedEncryption !== 'boolean')) fail('privacy.settings_invalid');
    await PrivacyRegex.validate(body.rules);
    let savedVersion = PrivacyGateway.ruleVersion(policy);
    await mutateConfig(current => {
      if (PrivacyCore.configHooks.isBusy()) fail('privacy.busy');
      if (conditional && (body.expectedRuleVersion !== PrivacyGateway.ruleVersion(current) || body.expectedEncryption !== (current.credentialEncryptionV1 === true))) fail('privacy.settings_changed');
      if (Object.hasOwn(body, 'encryption')) {
        if (typeof body.encryption !== 'boolean') fail('privacy.settings_invalid');
        if (body.encryption && process.platform !== 'win32') fail('credential_vault.unsupported');
        if (!body.encryption && body.mode !== 'off') fail('privacy.encryption_required');
        if (!body.encryption && current.credentialEncryptionV1 === true && body.confirmPlaintext !== true) fail('privacy.plaintext_confirmation_required');
        current.credentialEncryptionV1 = body.encryption;
      }
      if (body.mode !== 'off' && current.credentialEncryptionV1 !== true) fail('privacy.encryption_required');
      Object.assign(current, policy);
      current.privacyPolicyRecoveryRequiredV1 = false;
      // The saved version includes switches this body kept (150 P17), exactly as GET reports it.
      savedVersion = PrivacyGateway.ruleVersion(current);
      return {};
    }, { by, credentialEncryptionDisable: body.encryption === false && body.confirmPlaintext === true });
    // A component that keeps plain text is not offered while protection is on. Its process ends with this change, too.
    void ToolboxHooks.reconcile?.().catch(() => {});
    return { ok: true, ruleVersion: savedVersion };
  }
  const inspect = config => ({ mode: config.privacyModeV1, technical: config.privacyTechnicalV1 === true,
    encryption: config.credentialEncryptionV1 === true, rules: (config.privacyRulesV1 || []).map(rule => rule.kind === 'literal'
      ? { id: rule.id, kind: rule.kind, category: rule.category, valueConfigured: true } : structuredClone(rule)), ruleVersion: PrivacyGateway.ruleVersion(config) });
  async function administer(args, owner) {
    const config = await readConfig();
    if (args.op === 'inspect') return { ok: true, privacy: inspect(config), pending: pending.has(owner?.sessionId) };
    if (!['preview', 'update'].includes(args.op) || typeof args.expectedRuleVersion !== 'string' || args.expectedRuleVersion !== PrivacyGateway.ruleVersion(config)) fail('privacy.settings_changed');
    if (args.mode !== undefined && !['off', 'basic', 'enhanced', 'strict'].includes(args.mode)) fail('privacy.settings_invalid');
    if (args.technical !== undefined && typeof args.technical !== 'boolean') fail('privacy.settings_invalid');
    if ((args.upsert !== undefined && !Array.isArray(args.upsert)) || (args.remove !== undefined && (!Array.isArray(args.remove) || args.remove.some(id => typeof id !== 'string')))) fail('privacy.settings_invalid');
    const upsert = args.upsert || [], remove = args.remove || [];
    if (upsert.length > 20 || remove.length > 100 || upsert.some(rule => !rule || Object.keys(rule).some(key => !['id', 'kind', 'value', 'category', 'flags'].includes(key)))) fail('privacy.settings_invalid');
    if (args.mode === undefined && args.technical === undefined && !upsert.length && !remove.length) fail('privacy.settings_invalid');
    PrivacyRegex.validateSchema(upsert);
    if (new Set(remove).size !== remove.length || remove.some(id => !config.privacyRulesV1.some(rule => rule.id === id)) || upsert.some(rule => remove.includes(rule.id))) fail('privacy.settings_invalid');
    const rules = new Map((config.privacyRulesV1 || []).map(rule => [rule.id, rule]));
    for (const id of remove) rules.delete(id);
    for (const rule of upsert) rules.set(rule.id, structuredClone(rule));
    const body = { mode: args.mode ?? config.privacyModeV1, technical: args.technical ?? config.privacyTechnicalV1,
      rules: [...rules.values()], expectedRuleVersion: args.expectedRuleVersion, expectedEncryption: config.credentialEncryptionV1 === true };
    const policy = draft(body);
    await PrivacyRegex.validate(body.rules);
    // Synthetic cases are local only. Every changed rule needs its own positive
    // and negative case, tested alone so an existing detector cannot hide a bad rule.
    const tests = args.tests || [];
    if (!Array.isArray(tests) || tests.length > 40) fail('privacy.settings_invalid');
    if (upsert.some(rule => !tests.some(row => row.ruleId === rule.id && row.match === true) || !tests.some(row => row.ruleId === rule.id && row.match === false))) fail('privacy.rule_tests_required');
    const checks = [];
    for (const row of tests) {
      const rule = upsert.find(item => item.id === row?.ruleId);
      if (!rule || Object.keys(row).some(key => !['ruleId', 'sample', 'match'].includes(key)) || typeof row.sample !== 'string' || Buffer.byteLength(row.sample) > 8192 || typeof row.match !== 'boolean') fail('privacy.settings_invalid');
      const tested = await PrivacyGateway.preview({ ...config, privacyModeV1: 'enhanced', privacyTechnicalV1: false, privacyRulesV1: [rule] }, row.sample);
      const matched = tested.matches.some(hit => hit.ruleIds?.includes(rule.id));
      checks.push({ ruleId: rule.id, expected: row.match, matched, passed: matched === row.match });
    }
    if (checks.some(row => !row.passed)) return { ok: false, error: 'privacy.rule_test_failed', checks, saved: false };
    const target = { ...config, ...policy };
    const preview = { ok: true, saved: false, checks, privacy: { mode: body.mode, technical: body.technical, ruleCount: body.rules.length, ruleVersion: PrivacyGateway.ruleVersion(target) } };
    if (args.op === 'preview') return preview;
    if (!owner?.sessionId || !Number.isSafeInteger(owner.turnSeq) || !turnSettlers.has(owner.sessionId)) fail('privacy.turn_required');
    if (pending.has(owner.sessionId)) fail('privacy.update_pending');
    if (body.mode !== 'off' && !body.expectedEncryption) body.encryption = true;
    if (body.encryption && process.platform !== 'win32') fail('credential_vault.unsupported');
    pending.set(owner.sessionId, { turnSeq: owner.turnSeq, body: structuredClone(body) });
    return { ...preview, status: 'pending', effective: 'after_successful_turn', note: '本轮正常结束且应用空闲时保存；冲突、停止或失败则不保存。关闭脱敏保留凭据加密。' };
  }
  async function settle(sessionId, turnSeq, successful) {
    const item = pending.get(sessionId);
    if (!item || item.turnSeq !== turnSeq) return null;
    pending.delete(sessionId);
    let result;
    try {
      if (!successful) result = { ok: false, saved: false, error: 'privacy.turn_cancelled' };
      else {
        if (typeof StewardHooks.preflightDecision !== 'function') throw Object.assign(new Error('work_data_store.not_initialised'), { code: 'work_data_store.not_initialised' });
        await StewardHooks.preflightDecision();
        result = { ...await apply(item.body, 'you:steward'), saved: true, status: 'applied', mode: item.body.mode, technical: item.body.technical, ruleCount: item.body.rules.length };
      }
    } catch (error) { result = { ok: false, saved: false, error: /^(?:privacy|credential_vault|work_data[a-z_]*)\.[a-z_]+$/.test(error.code || '') ? error.code : 'privacy.request_failed' }; }
    // Only metadata enters the decision log; no patterns, literal secrets or samples.
    stewardAppendDecision({ tool: 'steward_config_set', args: { privacy: true, turnSeq, result }, targetSessionId: sessionId,
      permissionMode: '', mayAct: 'user', undoRef: { kind: 'none' }, basis: {} });
    return result;
  }
  return { draft, apply, administer, settle };
})();
PrivacyCore.configHooks.stewardPrivacy = PrivacySettings.administer;
PrivacyCore.configHooks.settleStewardPrivacy = PrivacySettings.settle;
// Text copies have one host boundary. Proofs contain assertions, not private mappings.
const PrivacyTextExports = (() => {
  const proofs = new Map(), omitted = '[来源无法核验，内容未导出 / Unverified source: content withheld]';
  // 150 P11: the user's own copy names a value of the copied thread by its category, not as another thread's.
  const OWN_LABELS = Object.freeze({ ownLabels: true });
  const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function clipboardContainsMedia(value) {
    let nodes = 0;
    const visit = (item, depth = 0) => {
      if (++nodes > 50000 || depth > 32) fail('privacy.export_source_limit');
      if (typeof item === 'string') return /^data:[^,]+;base64,/i.test(item) || item.length >= 128 && /^[A-Za-z0-9+/=\r\n]+$/.test(item);
      if (!item || typeof item !== 'object') return false;
      if (['image', 'audio', 'video', 'document', 'image_url', 'input_image', 'input_audio', 'input_video_reference', 'video_url', 'input_file', 'base64'].includes(item.type)) return true;
      if (Array.isArray(item.imageAttachments) && item.imageAttachments.length) return true;
      if (typeof item.mimeType === 'string' && !/^(?:text\/|application\/(?:json|xml))/.test(item.mimeType)) return true;
      if (Object.entries(item).some(([key, value]) => /^(?:blob|image_base64|audio_base64|video_base64|base64|b64|screenshot_base64)$/i.test(key) && typeof value === 'string' && value.length > 0)) return true;
      return Object.values(item).some(child => visit(child, depth + 1));
    };
    return visit(value);
  }

  // 3.5 出1:Markdown 与网页是拿去给别人看的读本;JSON 是记录,仍是全部。页面藏起来或换了说法的:后台任务回执
  // (backgroundJobId,带最多 6000 字输出)、唤醒话(存成 user,页面只画一句短话)、委托书线程第一条里管家补的那一块
  // (页面收进折叠块,playbook 正文根本不画)。判据与页面同口径:turn-narrative.js visibleSessionMessageEntries、
  // chat-static-renderer.js 的 agent_wake、thread-transcript.js 的委托书。
  // 两处与页面不同:命令行程序的 stderr 页面是画的,这里仍不写(排错用的原始输出,不该跟着读本给别人);
  // 定时任务上管家的 note 页面连标签原样画,这里拆开另署名。
  const EXPORT_STEWARD_HEADING = Object.freeze({ 'zh-CN': '管家补充的交办要点（管家写的，不是用户的话）', 'en-US': 'What the steward added (written by the steward, not by the user)' });
  // A line that two worked on one file and something may be gone (06g): stored like a receipt, but meant for the person. As folder-wait.js says it.
  function exportFolderNote(note, say) {
    const files = (note.files || []).join(say('common.listSeparator')) + (note.more > 0 ? say('tool.folderNote.more', { count: note.more }) : '');
    return say('tool.folderNote.' + (!note.byThis ? 'byOther' : note.undo ? 'byThisUndo' : 'byThis'), { files });
  }
  // The name of a picture that was covered is withheld on purpose (13be), and its message says protected.png (chat-stream-runtime.js, 13b).
  const COVERED_NAME = 'protected.png';
  // The words of a row and what the page shows beside them: the names of the files it came with, or its plans, and that the turn was stopped
  // or brought nothing at all (`silent` in chat-static-renderer.js: a step or a thought is not nothing, but it is not in the file either).
  function exportWithNotes(m, words, say) {
    const list = value => (Array.isArray(value) ? value : []);
    if (m.role === 'user') {
      const names = list(m.attachments).map(file => (file?.protectedImage ? COVERED_NAME : path.win32.basename(String(file?.name || file?.path || '')))).filter(Boolean).join(', ');
      // A message of files alone is this line already, in the language of its day. In words of his own a name may stand by chance ("data.txt" holds "a.txt").
      const named = words.trim().replace(/^\[[^\]\n]*\]\s*/, '') === names;
      return [words, names && !named ? say('chat.attachmentOnly', { names }) : ''].filter(Boolean).join('\n\n');
    }
    if (m.role !== 'assistant') return words;
    // The last state of each plan; the words of a turn often are its plan.
    const plans = new Map(list(m.segments).filter(s => s?.type === 'plan' && typeof s.markdown === 'string' && s.markdown.trim()).map(s => [s.planId || s.id, s.markdown.trim()]));
    const silent = !words && !m.thinking && ![m.segments, m.toolCalls, m.nativeAgents].some(value => list(value).length);
    return [...[...plans.values()].filter(plan => !words.includes(plan)).map(plan => say('chat.planSegment') + '\n\n' + plan), words,
      m.source === 'aborted' ? say('chat.stoppedByYou') : silent ? say('chat.noTextOutput') : ''].filter(Boolean).join('\n\n');
  }
  // The protected copy of the record: of a covered picture neither the name, nor the folder, nor the text that was read in it.
  const withoutCovered = session => JSON.parse(JSON.stringify(session), (_key, value) => (value?.protectedImage && typeof value.name === 'string'
    ? { id: value.id, name: COVERED_NAME, kind: value.kind, protectedImage: value.protectedImage } : value));
  function readableExportSession(session, locale) {
    const lang = /^en/i.test(String(locale || '')) ? 'en-US' : 'zh-CN', page = doctorLocaleCatalog(lang), say = (key, params) => doctorFill(page[key], params);
    const heading = EXPORT_STEWARD_HEADING[lang];
    const userText = String(session.brief?.userText || '').trim();
    const messages = (session.messages || []).flatMap((m, index) => {
      if (m.folderNote) return [{ role: 'system', content: exportFolderNote(m.folderNote, say) }];
      if (m.backgroundJobId || (m.role === 'system' && m.source === 'stderr')) return [];
      const n = Math.max(1, m.meta?.runIds?.length || 0);
      if (m.role === 'user' && m.meta?.origin === 'agent_wake') return [{ role: 'system', content: say('chat.agentWake.' + (n === 1 ? 'one' : 'other'), { n }) }];
      const content = String(m.content || '');
      if (index === 0 && m.role === 'user' && userText && content.startsWith(userText) && content.includes(STEWARD_BRIEF_OPEN)) {
        return [{ role: 'user', content: exportWithNotes(m, userText, say) }, { role: 'steward', heading, content: String(session.brief.supplement || '') }];
      }
      // A scheduled task with a note of the steward: the note is the last block of the row (stewardComposeRelay).
      const at = m.role === 'user' && m.meta?.stewardNote === true ? content.lastIndexOf('\n\n' + STEWARD_BRIEF_OPEN + '\n') : -1;
      if (at >= 0 && content.endsWith('\n' + STEWARD_BRIEF_CLOSE)) {
        const note = content.slice(at + STEWARD_BRIEF_OPEN.length + 3, -(STEWARD_BRIEF_CLOSE.length + 1));
        return [{ role: 'user', content: exportWithNotes(m, content.slice(0, at), say) }, { role: 'steward', heading, content: note }];
      }
      return [{ role: m.role, content: exportWithNotes(m, content, say) }];
    });
    return { title: session.title, messages };
  }
  async function memorySource() {
    const store = await stewardReadMemoryStore();
    return { ok: true, schema: STEWARD_MEMORY_SCHEMA, entries: store.entries.filter(e => e.state === 'active') };
  }
  async function prepare(body, retainProof = true, operationGuard = PrivacyGateway.disclosurePolicyGuard()) {
    for (let attempt = 0; attempt < 4; attempt++) {
      operationGuard();
      try { return await prepareOnce(body, retainProof, operationGuard); }
      catch (error) { if (error.code !== 'privacy.disclosure_dirty' || attempt === 3) throw error; }
    }
  }
  async function prepareOnce(body, retainProof, guard) {
    const configGeneration = configReadGeneration;
    const config = await readConfig(); guard();
    // Review 4B-S3: built-in rule switches belong to the policy a preview was made under (only when set).
    const overrides = config.privacyRuleOverridesV1 && typeof config.privacyRuleOverridesV1 === 'object' && Object.keys(config.privacyRuleOverridesV1).length ? config.privacyRuleOverridesV1 : null;
    const privacySnapshot = { mode: config.privacyModeV1 || 'off', technical: config.privacyTechnicalV1 === true, rules: config.privacyRulesV1 || [], ...(overrides ? { ruleOverrides: overrides } : {}) };
    if ((Object.hasOwn(body, 'expectedPrivacy') || body.kind === 'mermaid-document') && JSON.stringify(body.expectedPrivacy) !== JSON.stringify(privacySnapshot)) fail('privacy.export_source_changed');
    if (body.kind === 'memory' && configGeneration !== configReadGeneration) fail('privacy.disclosure_dirty');
    const enabled = PrivacyGateway.enabled(config), plaintext = body.plaintext === true;
    const sourceGuards = []; let mappingGuardCount = 0;
    let value, scopes = [], source, check, format = body.format, missing = false;
    const degraded = { degrade: true, onWithheld: () => { missing = true; } };
    if (body.kind === 'session') {
      const id = safeSessionId(body.sessionId);
      if (!id || !(source = await loadSession(id))) fail('privacy.export_source_missing');
      const sourceHash = hash(source), seq = sessionDiskWriteSeqOf(id);
      sourceGuards.push(() => { if (sessionDiskWriteSeqOf(id) !== seq) fail('privacy.export_source_changed'); });
      check = async () => { if (hash(await loadSession(id)) !== sourceHash || sessionDiskWriteSeqOf(id) !== seq) fail('privacy.export_source_changed'); };
      scopes = [id];
      let session = source;
      if (plaintext || !enabled) {
        // 150 P7: a cut or malformed reference no longer fails the whole plaintext copy; only that fragment
        // becomes a marker and the artifact says content was withheld.
        const local = await PrivacyGateway.prepareLocalDisclosure(id, () => plaintext ? PrivacyGateway.restoreHistory(id, source, false, degraded)
          : PrivacyGateway.displayEnvelope(id, { session: source }));
        session = plaintext ? local.value : local.value.session; sourceGuards.push(local.assert);
      }
      format = ['json', 'html', 'md'].includes(format) ? format : 'md';
      value = { session: format !== 'json' ? readableExportSession(session, body.locale || config.locale) : enabled && !plaintext ? withoutCovered(session) : session, filename: `${session.title || 'session'}.${format}` };
    } else if (body.kind === 'mermaid-document') {
      if (!['copy', 'svg', 'png'].includes(format) || typeof body.expectedDocumentHash !== 'string' || !/^[a-f0-9]{64}$/.test(body.expectedDocumentHash)) fail('privacy.export_invalid');
      const id = safeSessionId(body.sessionId);
      let document;
      if (!id) {
        // OFF-only local views have no session/restoration authority. A later
        // opt-in cannot reuse this caller-supplied source as a canonical proof.
        if ((config.privacyModeV1 || 'off') !== 'off' || plaintext || body.sessionId !== undefined || typeof body.localDocument !== 'string') fail('privacy.export_source_missing');
        document = body.localDocument; source = { localDocument: document };
        check = async () => {};
      } else {
        const session = await loadSession(id), index = body.messageIndex, identity = body.messageIdentity;
        const message = session?.messages?.[index];
        if (!session || !Number.isSafeInteger(index) || index < 0 || !message || !identity || typeof identity !== 'object' || Array.isArray(identity)
          || identity.role !== message.role || identity.role !== 'assistant' || identity.createdAt !== (message.createdAt || '')
          || identity.turnSeq !== (message.turnSeq ?? null) || identity.id !== (message.id || '')) fail('privacy.export_source_changed');
        if (body.slot === 'content') document = message.content;
        else {
          const segment = Number.isSafeInteger(body.segmentIndex) && body.segmentIndex >= 0 ? message.segments?.[body.segmentIndex] : null;
          if (body.slot === 'segment-text' && segment?.type === 'text') document = segment.text;
          else if (body.slot === 'segment-markdown' && segment?.type === 'plan') document = segment.markdown;
        }
        if (typeof document !== 'string') fail('privacy.export_source_missing');
        const sourceHash = hash(session), seq = sessionDiskWriteSeqOf(id);
        sourceGuards.push(() => { if (sessionDiskWriteSeqOf(id) !== seq) fail('privacy.export_source_changed'); });
        check = async () => { if (hash(await loadSession(id)) !== sourceHash || sessionDiskWriteSeqOf(id) !== seq) fail('privacy.export_source_changed'); };
        source = { sessionId: id, messageIndex: index, messageIdentity: identity, slot: body.slot, segmentIndex: body.segmentIndex, document };
        scopes = [id];
        const selectDocument = row => body.slot === 'content' ? row.content : row.segments?.[body.segmentIndex]?.[body.slot === 'segment-text' ? 'text' : 'markdown'];
        // Match GET's exact content/segment display contract, including escaped
        // JSON aliases and plan snapshots that intentionally remain literal.
        const local = await PrivacyGateway.prepareLocalDisclosure(id, () => PrivacyGateway.displayMessages(id, [message]));
        sourceGuards.push(local.assert);
        const displayedDocument = selectDocument(local.value[0]);
        if (hash(displayedDocument) !== body.expectedDocumentHash) fail('privacy.export_source_changed');
        if (plaintext) {
          const plain = await PrivacyGateway.prepareLocalDisclosure(id, () => PrivacyGateway.restoreHistory(id, { document }, false, degraded));
          document = plain.value.document; sourceGuards.push(plain.assert);
        } else if (!enabled) document = displayedDocument;
      }
      if (Buffer.byteLength(document) > 1048576 || (!id && hash(document) !== body.expectedDocumentHash)) fail('privacy.export_source_limit');
      value = { document, filename: 'mermaid-' + Date.now() + (format === 'copy' ? '.txt' : '.' + format) };
    } else if (body.kind === 'clipboard-local') {
      // An unknown local DOM source grants no scope or restoration authority.
      // Literal copying is allowed only while the authoritative host remains OFF.
      if (enabled || typeof body.text !== 'string' || hash(body.text) !== body.expectedTextHash) fail('privacy.export_source_missing');
      source = { kind: body.kind, hash: hash(body.text) }; check = async () => {};
      value = { localText: body.text, filename: 'clipboard.txt' }; format = 'copy';
    } else if (body.kind === 'clipboard-source') {
      const id = safeSessionId(body.sessionId), index = body.messageIndex, identity = body.messageIdentity;
      if (!id || !Number.isSafeInteger(index) || index < 0 || typeof body.expectedDocumentHash !== 'string') fail('privacy.export_source_missing');
      const session = await loadSession(id), message = session?.messages?.[index];
      // 「系统」行（引擎的错误输出、修复与压缩的说明）也有「复制」钮，只有正文可复制。
      if (!message || !(['user', 'assistant'].includes(message.role) || message.role === 'system' && body.slot === 'content') || !identity || identity.role !== message.role
        || identity.id !== (message.id || '') || identity.createdAt !== (message.createdAt || '') || identity.turnSeq !== (message.turnSeq ?? null)) fail('privacy.export_source_changed');
      const select = row => {
        if (body.slot === 'content') return row.content;
        if (body.slot === 'segment-text' && row.segments?.[body.segmentIndex]?.type === 'text') return row.segments[body.segmentIndex].text;
        if (body.slot === 'segment-markdown' && row.segments?.[body.segmentIndex]?.type === 'plan') return row.segments[body.segmentIndex].markdown;
        if (['tool-input', 'tool-result'].includes(body.slot)) {
          const tool = Number.isSafeInteger(body.toolIndex) && body.toolIndex >= 0 ? row.toolCalls?.[body.toolIndex] : null;
          if (!tool || !body.toolId || tool.id !== body.toolId || tool.name !== body.toolName
            || row.toolCalls.filter(item => item?.id === body.toolId).length !== 1) fail('privacy.export_source_changed');
          return tool[body.slot === 'tool-input' ? 'input' : 'result'];
        }
        fail('privacy.export_source_missing');
      };
      const stringify = value => value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      const raw = select(message);
      if (raw === undefined) fail('privacy.export_source_missing');
      if (enabled && !plaintext && ['tool-input', 'tool-result'].includes(body.slot) && clipboardContainsMedia(raw)) fail('privacy.export_media_unsupported');
      const sourceHash = hash(message), seq = sessionDiskWriteSeqOf(id);
      const assertSource = () => { if (sessionDiskWriteSeqOf(id) !== seq) fail('privacy.export_source_changed'); };
      sourceGuards.push(assertSource);
      check = async () => { const current = await loadSession(id); if (!current || hash(current.messages?.[index]) !== sourceHash) fail('privacy.export_source_changed'); assertSource(); };
      const displayed = await PrivacyGateway.prepareLocalDisclosure(id, () => PrivacyGateway.displayMessages(id, [message]));
      sourceGuards.push(displayed.assert);
      const view = select(displayed.value[0]);
      if (typeof body.expectedMessageHash !== 'string' || hash(displayed.value[0]) !== body.expectedMessageHash) fail('privacy.export_source_changed');
      if (hash(stringify(view)) !== body.expectedDocumentHash) fail('privacy.export_source_changed');
      let logical = { source: raw, metadata: { slot: body.slot, ...(body.toolId ? { id: body.toolId, name: body.toolName } : {}) } };
      if (plaintext) {
        const plain = await PrivacyGateway.prepareLocalDisclosure(id, () => PrivacyGateway.restoreHistory(id, logical, false, degraded));
        logical = plain.value; sourceGuards.push(plain.assert);
      } else if (!enabled) logical.source = view;
      else {
        // Native tool field rules retain their original logical root (for example
        // /secret), rather than acquiring a /logical/source wrapper prefix.
        // Markdown/code documents likewise project in full before fence extraction.
        const copy = await PrivacyGateway.prepareMultiSourceDisclosure(raw, [id], { recipient: 'user-clipboard', purpose: 'clipboard:' + body.slot, sourceHash: hash(raw) }, OWN_LABELS);
        logical.source = copy.value; sourceGuards.push(copy.assert); mappingGuardCount++;
      }
      if (Buffer.byteLength(JSON.stringify(logical)) > 8 * 1024 * 1024) fail('privacy.export_source_limit');
      source = { sessionId: id, messageIndex: index, messageHash: sourceHash, slot: body.slot, toolId: body.toolId };
      scopes = [id]; value = { logical, filename: 'clipboard.txt' }; format = 'copy';
    } else if (body.kind === 'log-tail-copy') {
      const snapshot = await readLogTailSnapshot(body.lines, { stable: true });
      const assertLog = snapshot.assert;
      sourceGuards.push(assertLog); check = async () => { await snapshot.check(); assertLog(); };
      source = { file: snapshot.file, hash: hash(snapshot.lines), requested: snapshot.requested };
      let lines = snapshot.lines;
      if (enabled && !plaintext) {
        missing = lines.length > 0;
        lines = lines.map((line, ordinal) => {
          // A claimed session id in a log payload is not proof of content provenance.
          // Keep only independently safe, bounded operational facts; never restore references.
          let row; try { row = JSON.parse(line); } catch {}
          const ts = typeof row?.ts === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(row.ts) ? row.ts : undefined;
          const status = Number.isInteger(row?.status) && row.status >= 100 && row.status <= 599 ? row.status : undefined;
          return JSON.stringify({ ordinal: ordinal + 1, ...(ts ? { ts } : {}), ...(status ? { status } : {}), contentWithheld: true, message: omitted });
        });
      }
      value = { lines, filename: 'workbench-log-copy.txt' }; format = 'copy';
    } else if (body.kind === 'memory') {
      if (config.stewardEnabledV1 !== true) fail('privacy.export_source_changed');
      await stewardMemoryChain;
      const epoch = stewardMemoryWriteEpoch;
      const memoryGuard = () => {
        if (stewardMemoryWriteEpoch !== epoch || epoch % 2) fail('privacy.export_source_changed');
        if (configReadGeneration !== configGeneration) fail('privacy.disclosure_dirty');
      };
      memoryGuard(); sourceGuards.push(memoryGuard);
      source = await memorySource(); const originalHash = hash(source);
      check = async () => {
        if ((await readConfig()).stewardEnabledV1 !== true || hash(await memorySource()) !== originalHash) fail('privacy.export_source_changed');
      };
      scopes = [STEWARD_SESSION_ID];
      const entries = [];
      for (const entry of source.entries) {
        const ids = [entry.sourceSessionId, ...(entry.mergedFrom || []).map(ref => ref.sessionId)].filter(Boolean);
        const valid = [];
        for (const id of [...new Set(ids)]) if (safeSessionId(id)) valid.push(id);
        if (enabled && (!ids.length || valid.length !== new Set(ids).size)) {
          missing = true; entries.push({ id: entry.id, state: entry.state, contentWithheld: true, text: omitted });
        } else if (enabled && !plaintext) {
          const copy = await PrivacyGateway.prepareMultiSourceDisclosure(entry, [...new Set([STEWARD_SESSION_ID, ...valid])], { recipient: 'user-file-copy', purpose: 'text-export:memory-entry', sourceHash: hash(entry) }, OWN_LABELS);
          mappingGuardCount += new Set([STEWARD_SESSION_ID, ...valid]).size;
          entries.push(copy.value); sourceGuards.push(copy.assert);
        } else { entries.push(entry); scopes.push(...valid); }
      }
      // Memory may contain aliases from merged sources. Explicit plaintext copies
      // retain local raw text but never guess which scope owns such an alias.
      value = { payload: { ...source, exportedAt: nowIso(), entries }, filename: 'steward-memory.json' };
      if (plaintext && enabled) {
        const before = JSON.stringify(value); value = PrivacyGateway.foreignView(value);
        missing ||= before !== JSON.stringify(value);
      }
      if (enabled && !plaintext) scopes = [STEWARD_SESSION_ID];
      format = 'json';
    } else if (body.kind === 'raw-events') {
      if (!Array.isArray(body.events) || body.events.length > 2000 || Buffer.byteLength(JSON.stringify(body.events)) > 1024 * 1024) fail('privacy.body_limit');
      source = structuredClone(body.events); check = async () => {};
      const events = [], groups = new Map();
      const sourceSessions = new Map();
      for (const event of source) {
        if (!event || typeof event.line !== 'string' || !Number.isSafeInteger(event.seq)) fail('privacy.export_invalid');
        const id = typeof event.sourceSessionId === 'string' && safeSessionId(event.sourceSessionId);
        if (id && !sourceSessions.has(id)) sourceSessions.set(id, await loadSession(id));
        const valid = id && sourceSessions.get(id);
        if (enabled && !plaintext && !valid) { missing = true; events.push(JSON.stringify({ seq: event.seq, contentWithheld: true, message: omitted })); }
        else {
          const index = events.push(event.line) - 1;
          if (valid && enabled && !plaintext) {
            if (!groups.has(id)) groups.set(id, []);
            groups.get(id).push({ index, line: event.line });
          }
        }
      }
      for (const [id, group] of groups) {
        const copy = await PrivacyGateway.prepareMultiSourceDisclosure(group.map(row => row.line), [id], { recipient: 'user-file-copy', purpose: 'text-export:raw-group', sourceHash: hash(group) }, OWN_LABELS);
        mappingGuardCount++;
        group.forEach((row, index) => { events[row.index] = copy.value[index]; }); sourceGuards.push(copy.assert);
      }
      // Submitted debug lines are requested local content, never restoration proof.
      value = { events, filename: `claude-events-${Date.now()}.ndjson` }; format = 'ndjson';
    } else fail('privacy.export_invalid');
    scopes = [...new Set(scopes)];
    if (!scopes.length) scopes = [STEWARD_SESSION_ID];
    if (enabled && !plaintext && Buffer.byteLength(JSON.stringify(value)) > 8 * 1024 * 1024) fail('privacy.export_source_limit');
    const binding = { recipient: 'user-file-copy', purpose: 'text-export:' + body.kind, sourceHash: hash(source) };
    const sourceGuard = plaintext && enabled ? await PrivacyGateway.prepareMultiSourceDisclosure(null, scopes, binding) : null;
    const prepared = plaintext || !enabled ? { value, assert: () => { guard(); sourceGuard?.assert(); } } : await PrivacyGateway.prepareMultiSourceDisclosure(value, scopes, binding, OWN_LABELS);
    mappingGuardCount += scopes.length;
    value = prepared.value;
    let content, mime;
    if (body.kind === 'session') {
      const s = value.session;
      if (format === 'json') { content = JSON.stringify(s, null, 2); mime = 'application/json'; }
      else if (format === 'html') {
        const rows = (s.messages || []).map(m => `<div class="m ${escape(m.role)}"><b>${escape(m.heading || m.role)}</b><pre>${escape(m.content || '')}</pre></div>`).join('\n');
        content = `<!doctype html><meta charset="utf-8"><title>${escape(s.title || '')}</title><style>body{font-family:sans-serif;max-width:820px;margin:2rem auto}pre{white-space:pre-wrap;background:#f4f4f4;padding:8px;border-radius:6px}.m{margin:1rem 0}</style><h1>${escape(s.title || '')}</h1>${rows}`; mime = 'text/html';
      } else { content = `# ${s.title || 'Session'}\n\n` + (s.messages || []).map(m => `## ${m.heading || m.role}\n\n${m.content || ''}`).join('\n\n'); mime = 'text/markdown'; }
    } else if (body.kind === 'mermaid-document') { content = value.document; mime = 'text/markdown'; }
    else if (body.kind === 'clipboard-local') { content = value.localText; mime = 'text/plain'; }
    else if (body.kind === 'clipboard-source') { content = value.logical.source == null ? '' : typeof value.logical.source === 'string' ? value.logical.source : JSON.stringify(value.logical.source, null, 2); mime = 'text/plain'; }
    else if (body.kind === 'log-tail-copy') { content = value.lines.join('\n'); mime = 'text/plain'; }
    else if (body.kind === 'memory') { content = JSON.stringify(value.payload, null, 2); mime = 'application/json'; }
    else { content = value.events.join('\n'); mime = 'application/x-ndjson'; }
    const assert = () => { guard(); prepared.assert(); for (const sourceGuard of sourceGuards) sourceGuard(); };
    await check(); assert();
    const filename = body.kind === 'session' ? `${(value.session.title || 'session').replace(/[^\w一-龥-]+/g, '_').slice(0, 40)}.${format}` : value.filename;
    const artifact = { ok: true, filename, mime, content, protected: enabled && !plaintext, contentWithheld: missing };
    if (!retainProof) return { artifact, assert, payload: value.payload };
    const proof = crypto.randomBytes(24).toString('hex'), artifactHash = hash(artifact);
    for (const [id, item] of proofs) if (item.expires < Date.now()) proofs.delete(id);
    const bytes = 3 * (Buffer.byteLength(JSON.stringify(body)) + Buffer.byteLength(JSON.stringify(value)) + Buffer.byteLength(content)) + mappingGuardCount * 2048;
    if (proofs.size >= 4 || bytes + [...proofs.values()].reduce((sum, item) => sum + item.bytes, 0) > 64 * 1024 * 1024) fail('privacy.export_busy');
    proofs.set(proof, { expires: Date.now() + 60000, bytes, hash: artifactHash, check, assert, reprepare: () => prepare(body, true, guard) });
    return { artifact: { ...artifact, proof, hash: artifactHash }, assert, payload: value.payload };
  }
  async function validate(body) {
    const item = proofs.get(body.proof);
    if (!item || item.expires < Date.now() || item.hash !== body.hash) fail('privacy.export_expired');
    proofs.delete(body.proof);
    await item.check();
    try { item.assert(); return { assert: item.assert }; }
    catch (error) { if (error.code !== 'privacy.disclosure_dirty') throw error; return item.reprepare(); }
  }
  return { prepare, validate };
})();
// The domain route loads earlier. Bind only its protected, proof-free memory
// copy capability after this policy owner initializes; no raw fallback exists.
StewardHooks.prepareMemoryExportCopy = () => PrivacyTextExports.prepare({ kind: 'memory' }, false);
PrivacyCore.configHooks.handleApiRoutes = async (req, res, pathname) => {
  const routes = new Set(['/api/privacy/export', '/api/privacy/status', '/api/privacy/settings', '/api/privacy/encryption', '/api/privacy/rules/test', '/api/privacy/use-native', '/api/privacy/backup/export', '/api/privacy/backup/preview', '/api/privacy/backup/import']);
  if (!routes.has(pathname)) return false;
  const reply = value => send(res, json(value, 200, { 'cache-control': 'no-store' }));
  const nativeProviders = config => (config.providers || []).filter(provider => provider.type === 'openai-compat' && provider.model && !String(provider.id).startsWith('toolbox-')).map(provider => ({ id: provider.id, label: provider.label || provider.id, model: provider.model }));
  const draft = PrivacySettings.draft;
  const encryption = (current, enabled, confirmPlaintext, mode = current.privacyModeV1) => {
    if (typeof enabled !== 'boolean') throw Object.assign(new Error(), { code: 'privacy.settings_invalid' });
    if (enabled && process.platform !== 'win32') throw Object.assign(new Error(), { code: 'credential_vault.unsupported' });
    if (!enabled && mode !== 'off') throw Object.assign(new Error(), { code: 'privacy.encryption_required' });
    if (!enabled && current.credentialEncryptionV1 === true && confirmPlaintext !== true) throw Object.assign(new Error(), { code: 'privacy.plaintext_confirmation_required' });
    current.credentialEncryptionV1 = enabled;
  };
  try {
    if (req.method === 'GET') {
      const config = await readConfig();
      if (req.method === 'GET' && pathname === '/api/privacy/status') reply({ ok: true, encryption: config.credentialEncryptionV1 === true, supported: process.platform === 'win32', recoveryRequired: PrivacyGateway.recoveryRequired(), credentialWithheld: PrivacyCore.configHooks.credentialWithheld?.() || [], mode: config.privacyModeV1, coverage: 'native-text', activeProvider: config.activeProvider, nativeProviders: nativeProviders(config), channels: [
        { id: 'nativeText', supported: true }, { id: 'managedMcpText', supported: true },
        { id: 'cli', supported: false }, { id: 'standaloneMcp', supported: false }, { id: 'authenticatedMcpText', supported: true }, { id: 'media', supported: false }, { id: 'serverTools', supported: false },
      ] });
      else if (req.method === 'GET' && pathname === '/api/privacy/settings') reply({ ok: true, encryption: config.credentialEncryptionV1 === true, recoveryRequired: PrivacyGateway.recoveryRequired(), mode: config.privacyModeV1, technical: config.privacyTechnicalV1, rules: config.privacyRulesV1, ruleOverrides: config.privacyRuleOverridesV1 || {}, ruleVersion: PrivacyGateway.ruleVersion(config), regexLimits: PrivacyRegex.LIMITS, catalog: PrivacyRuleCatalog.list() });
      else return false;
      return true;
    }
    if (req.method !== 'POST') return false;
    const gone = new AbortController(), requestGone = gone.signal;
    if (typeof res.once === 'function') res.once('close', () => gone.abort());
    const cap = 2 * 1024 * 1024;
    if (Number(req.headers['content-length'] || 0) > cap) throw Object.assign(new Error(), { code: 'privacy.body_limit' });
    const chunks = []; let bytes = 0;
    for await (const chunk of req) { bytes += chunk.length; if (bytes > cap) throw Object.assign(new Error(), { code: 'privacy.body_limit' }); chunks.push(chunk); }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error(), { code: 'privacy.settings_invalid' });
    if (pathname === '/api/privacy/export') {
      if (body.kind === 'memory' && body.op !== 'validate') {
        const gate = await stewardPanelGate(req); if (gate) { send(res, gate); return true; }
      }
      const prepared = body.op === 'validate' ? await PrivacyTextExports.validate(body) : await PrivacyTextExports.prepare(body);
      const response = json(prepared.artifact || { ok: true }, 200, { 'cache-control': 'no-store' });
      prepared.assert(); send(res, response);
    } else if (req.method === 'POST' && pathname === '/api/privacy/settings') {
      reply(await privacyWhenIdle(() => PrivacySettings.apply(body), { waitMs: PRIVACY_IDLE_WAIT_MS, signal: requestGone }));
    } else if (req.method === 'POST' && pathname === '/api/privacy/encryption') {
      await privacyWhenIdle(() => mutateConfig(current => {
        if (PrivacyCore.configHooks.isBusy()) throw Object.assign(new Error(), { code: 'privacy.busy' });
        encryption(current, body.enabled, body.confirmPlaintext);
        return {};
      }, { by: 'you', credentialEncryptionDisable: body.enabled === false && body.confirmPlaintext === true }), { waitMs: PRIVACY_IDLE_WAIT_MS, signal: requestGone });
      reply({ ok: true, encryption: body.enabled });
    } else if (req.method === 'POST' && pathname === '/api/privacy/rules/test') {
      const policy = draft(body);
      reply({ ok: true, ...await PrivacyGateway.preview({ ...await readConfig(), ...policy }, body.sample) });
    } else if (req.method === 'POST' && pathname === '/api/privacy/use-native') {
      await privacyWhenIdle(() => mutateConfig(current => {
        if (PrivacyCore.configHooks.isBusy()) throw Object.assign(new Error(), { code: 'privacy.busy' });
        if (typeof body.providerId !== 'string' || !nativeProviders(current).some(provider => provider.id === body.providerId)) throw Object.assign(new Error(), { code: 'privacy.provider_invalid' });
        current.activeProvider = body.providerId;
        current.lastUsedEngineRoute = sessionEngineRouteFromConfig(current);
        if (current.newThreadEngine === 'fixed') current.newThreadRoute = current.lastUsedEngineRoute;
        return {};
      }), { waitMs: PRIVACY_IDLE_WAIT_MS, signal: requestGone }); reply({ ok: true });
    } else if (req.method === 'POST' && pathname === '/api/privacy/backup/export') {
      if ((await readConfig()).credentialEncryptionV1 !== true) throw Object.assign(new Error(), { code: 'privacy.encryption_required' });
      reply({ ok: true, backup: await PrivacyCore.configHooks.exportBackup(body.password) });
    }
    else if (req.method === 'POST' && pathname === '/api/privacy/backup/preview') reply({ ok: true, ...await PrivacyCore.configHooks.preview(body.backup, body.password) });
    else if (req.method === 'POST' && pathname === '/api/privacy/backup/import') reply(await PrivacyCore.configHooks.commit(body.ticket));
    else return false;
  } catch (error) {
    if (String(error && error.code || '').startsWith('work_data')) { res.setHeader('cache-control', 'no-store'); sendError(res, error); return true; }
    const code = /^(?:privacy|credential_vault|credential_recovery)\.[a-z_]+$/.test(error.code || '') ? error.code : 'privacy.request_failed';
    const params = typeof error.ruleId === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(error.ruleId) ? { ruleId: error.ruleId } : {};
    if (code === 'privacy.turns_running' && Number.isSafeInteger(error.turns)) params.turns = error.turns;
    const response = apiFailure(code, params, code, code === 'privacy.body_limit' ? 413 : 409);
    response.headers['cache-control'] = 'no-store'; send(res, response);
  }
  return true;
};
