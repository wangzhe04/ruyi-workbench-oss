// 81-P2: Async-local model boundary. Execution copies are restored before permission checks.
const PrivacyGateway = ((cryptoApi, fileApi, pathApi, AsyncLocalStorage, core, UrlApi) => {
  const host = {};
  const local = new AsyncLocalStorage(), policyLocal = new AsyncLocalStorage(), operationLocal = new AsyncLocalStorage(), loaded = new Map();
  const sourceViews = new WeakMap(), sourceProofs = new WeakMap();
  const PREFIX = '[[RUYI_PVT:', pattern = () => /\[\[RUYI_PVT:[A-Z]+:[a-f0-9]{32}\]\]/g;
  let currentPolicy = { mode: 'off', signature: '' }, unavailable = false;
  let policyEpoch = 0;
  // 150 P5: a reference the model wrote badly (a bracket short, or cut) is one fragment: the prefix,
  // category letters, one colon, hex digits and at most two closing brackets. Nothing after that belongs
  // to it, so local display and history replace only the fragment and keep the following text. A
  // fragment with its complete 32-digit id that only lacks brackets is that reference (repaired); a
  // longer hex run is not a reference with a missing bracket.
  // Real categories are short; a longer letter run (up to 64) is still one fragment, never a visible tail.
  const FRAGMENT = /\[\[RUYI_PVT:([A-Z]{0,64})(:?)([a-f0-9]{0,32})(\]{0,2})/y;
  function referenceFragment(text, at) {
    FRAGMENT.lastIndex = at;
    const match = FRAGMENT.exec(text), end = at + match[0].length;
    const exact = match[1].length > 0 && match[2] === ':' && match[3].length === 32 && match[4] === ']]';
    const complete = match[1].length > 0 && match[2] === ':' && match[3].length === 32 && !/[a-f0-9]/.test(text[at + 11 + match[1].length + 1 + 32] || '');
    const token = exact ? match[0] : complete ? PREFIX + match[1] + ':' + match[3] + ']]' : null;
    return { end, exact, token, open: !exact && end === text.length };
  }
  // 150 P17: a reference the model lower-cased, markdown-escaped or wrote with full-width brackets or
  // colons is still that reference for local display; the id stays the only authority.
  const VARIANT = /(?:\\\[|\[|［){2}ruyi_pvt[:：]([a-z]{1,16})[:：]([a-f0-9]{32})(?:\\\]|\]|］){2}/gi;
  const displayVariants = value => /ruyi_pvt/i.test(value) ? value.replace(VARIANT, (whole, category, id) => {
    const token = PREFIX + category.toUpperCase() + ':' + id.toLowerCase() + ']]';
    return whole === token ? whole : token;
  }) : value;
  // 150 P14: process-memory cache of unchanged history slots (request messages/input items and
  // host-history verdicts). Never persisted or logged; keys hold digests and policy signatures,
  // never originals. A slot is reused only under the same scope object and revision, policy
  // signature and epoch, detector options and rule catalog version, before the scope's next
  // reference expiry, and only if its first projection changed no scope state, used no host
  // media capability and its input did not change during the walk. Hits replay the exact
  // node/byte/match-budget work (learned-index builds are charged where they still occur), so
  // limits stay identical. Entries of a scope are released when it moves to a newer revision,
  // is cleared, closed or evicted, or when the policy changes.
  const projectionCache = (() => {
    const MAX_ENTRIES = 8192, MAX_BYTES = 64 * 1024 * 1024, MAX_ENTRY_BYTES = 8 * 1024 * 1024;
    const entries = new Map(), scopeIds = new WeakMap(), owners = new Map();
    const counters = { hits: 0, misses: 0, stores: 0, evictions: 0, clears: 0, purges: 0, oversize: 0 };
    let bytes = 0, nextScopeId = 0;
    const drop = key => { const entry = entries.get(key); if (!entry) return; entries.delete(key); bytes -= entry.size; owners.get(entry.owner)?.keys.delete(key); };
    const purge = id => {
      const owned = owners.get(id); if (!owned) return;
      owners.delete(id); counters.purges++;
      for (const key of owned.keys) { const entry = entries.get(key); if (entry) { entries.delete(key); bytes -= entry.size; } }
    };
    // Object identity, not scopeId: a recreated scope (policy/options change, eviction) never hits.
    const scopeId = scope => { let id = scopeIds.get(scope); if (id === undefined) { id = ++nextScopeId; scopeIds.set(scope, id); } return id; };
    return Object.freeze({
      MAX_ENTRY_BYTES, scopeId, noteOversize: () => { counters.oversize++; },
      get(key, scope) {
        const entry = entries.get(key);
        if (!entry || scope.reachedHorizon(entry.horizon)) { if (entry) drop(key); counters.misses++; return null; }
        entries.delete(key); entries.set(key, entry); counters.hits++; return entry;
      },
      set(key, entry, size, scope, revision) {
        if (!Number.isSafeInteger(size) || size < 0 || size > MAX_ENTRY_BYTES) return;
        const id = scopeId(scope); let owned = owners.get(id);
        // Revisions only grow: entries of an older revision can never hit again.
        if (owned && owned.revision !== revision) { purge(id); owned = null; }
        if (!owned) owners.set(id, owned = { revision, keys: new Set() });
        drop(key); entry.size = size; entry.owner = id;
        while (entries.size && (entries.size >= MAX_ENTRIES || bytes + size > MAX_BYTES)) { drop(entries.keys().next().value); counters.evictions++; }
        entries.set(key, entry); owned.keys.add(key); bytes += size; counters.stores++;
      },
      purgeScope(scope) { const id = scopeIds.get(scope); if (id !== undefined) purge(id); },
      clear() { if (entries.size) counters.clears++; entries.clear(); owners.clear(); bytes = 0; },
      stats: () => ({ ...counters, entries: entries.size, bytes, maxEntries: MAX_ENTRIES, maxBytes: MAX_BYTES }),
    });
  })();
  // Injective, type-tagged digest input (UTF-16 code units, so lone surrogates stay distinct).
  // Anything that is not plain data (class instances, functions, symbols, bigint) is not cached,
  // and neither is a slot whose text alone exceeds the per-entry cap (checked before any join).
  function projectionFingerprint(value) {
    const parts = []; let nodes = 0, chars = 0;
    // Stored size counts 2 B per input char plus 2 B per output char, so a slot over a quarter of the entry cap can never be stored.
    const charLimit = projectionCache.MAX_ENTRY_BYTES / 4;
    const plain = item => { const proto = Object.getPrototypeOf(item); return proto === null || Object.getPrototypeOf(proto) === null && typeof proto.hasOwnProperty === 'function' && Object.prototype.toString.call(item) === '[object Object]'; };
    const visit = (item, depth) => {
      if (++nodes > 50000 || depth > 34) return false;
      if (typeof item === 'string') { if ((chars += item.length) > charLimit) return false; parts.push('s' + item.length + ':', item); return true; }
      if (typeof item === 'number') { parts.push(Object.is(item, -0) ? 'n-0;' : 'n' + item + ';'); return true; }
      if (typeof item === 'boolean') { parts.push(item ? 't' : 'f'); return true; }
      if (item === undefined) { parts.push('u'); return true; }
      if (item === null) { parts.push('z'); return true; }
      if (typeof item !== 'object') return false;
      if (Array.isArray(item)) {
        parts.push('[' + item.length + ';');
        for (let i = 0; i < item.length; i++) { if (!(i in item)) parts.push('h'); else if (!visit(item[i], depth + 1)) return false; }
        parts.push(']'); return true;
      }
      if (!plain(item)) return false;
      const rows = Object.entries(item);
      parts.push((Object.getPrototypeOf(item) === null ? 'O' : 'o') + rows.length + ';');
      for (const [key, row] of rows) { if ((chars += key.length) > charLimit) return false; parts.push(key.length + ':', key); if (!visit(row, depth + 1)) return false; }
      parts.push('}'); return true;
    };
    if (!visit(value, 0)) { if (chars > charLimit) projectionCache.noteOversize(); return null; }
    const text = parts.join('');
    return { digest: cryptoApi.createHash('sha256').update(text, 'utf16le').digest('hex'), chars };
  }
  // Upper bound of the heap a stored entry retains: the projection (strings at two bytes per code
  // unit plus header, dictionary-mode objects, arrays), the input text its strings may still
  // reference as slices/cons parts, and the entry record with its key.
  function projectionSize(value, inputChars, keyLength) {
    let size = 1024 + 2 * keyLength + 2 * inputChars, nodes = 0;
    const visit = item => {
      if (++nodes > 50000 || size > projectionCache.MAX_ENTRY_BYTES) return;
      if (typeof item === 'string') { size += 40 + 2 * item.length; return; }
      if (!item || typeof item !== 'object') { size += 16; return; }
      if (Array.isArray(item)) { size += 64 + 16 * item.length; for (let i = 0; i < item.length; i++) if (i in item) visit(item[i]); return; }
      size += 160;
      for (const [key, row] of Object.entries(item)) { size += 104 + 2 * key.length; visit(row); }
    };
    visit(value);
    return nodes > 50000 ? Infinity : size;
  }
  // Projection outputs are arrays, null-prototype objects and primitives; holes are preserved.
  function cloneProjection(value) {
    if (Array.isArray(value)) { const rows = new Array(value.length); for (let i = 0; i < value.length; i++) if (i in value) rows[i] = cloneProjection(value[i]); return rows; }
    if (!value || typeof value !== 'object') return value;
    const bare = Object.getPrototypeOf(value) === null, next = bare ? Object.create(null) : {};
    // A null-prototype object has no __proto__ setter; ordinary objects define that key explicitly.
    for (const [key, row] of Object.entries(value)) {
      if (bare || key !== '__proto__') next[key] = cloneProjection(row);
      else Object.defineProperty(next, key, { value: cloneProjection(row), writable: true, enumerable: true, configurable: true });
    }
    return next;
  }
  const projectionDigest = parts => cryptoApi.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  function setUnavailable(value) { if (unavailable !== value) { policyEpoch++; projectionCache.clear(); host.invalidateMedia?.(); } unavailable = value; }
  const fail = suffix => { throw Object.assign(new Error('privacy.' + suffix), { code: 'privacy.' + suffix, statusCode: 409 }); };
  const enabled = config => ['basic', 'enhanced', 'strict'].includes(config?.privacyModeV1);
  function assertPolicyAvailable(config) {
    if (unavailable || config?.privacyPolicyRecoveryRequiredV1 === true) fail('policy_unavailable');
    const boundPolicy = policyLocal.getStore();
    if (boundPolicy !== undefined && boundPolicy !== currentPolicy.signature) fail('policy_changed');
    const context = local.getStore();
    if (context && context.policy !== currentPolicy.signature) fail('policy_changed');
  }
  function secrets(config) {
    const result = new Set();
    const add = value => { if (typeof value === 'string' && value.length > 0) result.add(value); };
    const secretName = key => /(?:key|token|secret|credential|signature|^sig$|password|passwd|authorization)/i.test(key);
    const secretFieldName = key => secretName(key) || /(?:^|[_-])(?:auth|bearer|cookie|pat|pwd|pass|pin|ak|sk)(?:$|[_-])/i.test(key);
    const urlSecrets = value => {
      if (typeof value !== 'string') return;
      let parsed; try { parsed = new UrlApi(value); } catch { return; }
      for (const item of [parsed.username, parsed.password]) { add(item); try { add(decodeURIComponent(item)); } catch { /* encoded spelling remains protected */ } }
      for (const [key, item] of parsed.searchParams) if (secretName(key)) { add(item); add(encodeURIComponent(item)); }
    };
    const headerSecret = value => { add(value); if (/^(?:Bearer|Basic)\s+/i.test(value)) add(value.replace(/^\S+\s+/, '')); };
    const configuredField = (name, value) => {
      urlSecrets(value);
      if (secretFieldName(name) || typeof value === 'string' && /^(?:Bearer|Basic)\s+\S/i.test(value)) headerSecret(value);
    };
    add(config.modelsApiKey); add(config.searchBackend?.apiKey);
    urlSecrets(config.modelsApiBase); urlSecrets(config.searchBackend?.baseUrl);
    const proxy = String(config.networkProxyUrl || '');   // may be typed without a scheme
    if (proxy) urlSecrets(proxy.includes('://') ? proxy : 'http://' + proxy);
    for (const provider of config.providers || []) {
      // The key and every header and parameter value that is not marked as no secret: one rule for all (01w).
      ProviderConnection.secretValues(provider).forEach(add);
      for (const value of [provider.baseUrl, provider.audioBaseUrl, ...(provider.extraBaseUrls || []), ...Object.values(provider.extraHeaders || {})]) urlSecrets(value);
    }
    for (const server of config.externalMcpServers || []) {
      urlSecrets(server.url);
      // Vault storage encrypts the complete env object, but discovery must distinguish
      // actual credentials from ordinary runtime flags such as PYTHONUTF8=1 or PATH.
      for (const [name, value] of Object.entries(server.env || {})) configuredField(name, value);
      for (const [name, value] of Object.entries(server.headers || {})) configuredField(name, value);
      const args = server.args || [];
      for (let i = 0; i < args.length; i++) {
        urlSecrets(args[i]);
        const flag = /^--?([A-Za-z0-9_-]+)(?:=(.*))?$/.exec(args[i]);
        if (flag && secretName(flag[1])) add(flag[2] === undefined ? args[i + 1] : flag[2]);
      }
    }
    return [...result];
  }
  // 150 P17: built-in rule switches from the configuration. Only a non-empty set joins the detector options,
  // so policy signatures, scope signatures and cache digests of configurations without switches are unchanged.
  function ruleOverridesOf(config) {
    const value = config?.privacyRuleOverridesV1;
    return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length ? { ruleOverrides: { ...value } } : {};
  }
  function options(config) {
    return { personal: ['enhanced', 'strict'].includes(config.privacyModeV1), confidential: config.privacyModeV1 === 'strict', technical: config.privacyTechnicalV1 === true,
      knownSecrets: secrets(config), rules: config.privacyRulesV1 || [], ...ruleOverridesOf(config) };
  }
  function configure(config) {
    try {
    setUnavailable(config.privacyPolicyRecoveryRequiredV1 === true);
    const mode = config.privacyModeV1 || 'off';
    // The disabled path must not enumerate secrets, build detectors or start workers.
    // A mode change still invalidates any already-running protected context.
    if (mode === 'off') { if (currentPolicy.signature !== 'off') { policyEpoch++; projectionCache.clear(); host.invalidateMedia?.(); } currentPolicy = { mode, signature: 'off', config }; return; }
    const signature = cryptoApi.createHash('sha256').update(JSON.stringify([mode, options(config)])).digest('hex');
    const policy = { mode, signature, config: structuredClone(config) };
    if (currentPolicy.signature !== signature) { policyEpoch++; projectionCache.clear(); host.invalidateMedia?.(); }
    currentPolicy = policy;
    } catch (error) { setUnavailable(true); throw error; }
  }
  function active() { return local.getStore(); }
  function assertOperation(operation = operationLocal.getStore()) {
    if (!operation) return;
    if (operation.signal?.aborted) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
    assertPolicyAvailable();
    if (active() !== operation.activeContext) fail('scope_changed');
    if (operation.policy !== currentPolicy.signature || operation.epoch !== policyEpoch) fail('policy_changed');
  }
  function operationFor(context, signal) {
    return { context, activeContext: active(), signal: signal || operationLocal.getStore()?.signal,
      policy: currentPolicy.signature, epoch: policyEpoch, regexMatches: null };
  }
  async function consumeSteps(iterator) {
    const operation = operationLocal.getStore();
    let workNodes = 0, workBytes = 0;
    for (;;) {
      assertOperation(operation);
      const step = iterator.next();
      if (step.done) { assertOperation(operation); return step.value; }
      workNodes++; workBytes += Number(step.value?.bytes) || 0;
      if (workNodes >= 128 || workBytes >= 64 * 1024) {
        await new Promise(resolve => setImmediate(resolve));
        workNodes = 0; workBytes = 0;
        assertOperation(operation);
      }
    }
  }
  const keyOf = scopeId => cryptoApi.createHash('sha256').update(scopeId).digest('hex');
  async function scopeFor(scopeId, config) {
    if (typeof scopeId !== 'string' || !scopeId || scopeId.length > 160) fail('scope_invalid');
    const key = keyOf(scopeId), signature = cryptoApi.createHash('sha256').update(JSON.stringify(options(config))).digest('hex');
    let entry = loaded.get(key);
    if (!entry || entry.signature !== signature) {
      if (entry?.busy) fail('policy_changed');
      if (!entry && loaded.size >= 128) {
        // Dirty mappings cannot disappear behind an unchanged disk identity.
        const victim = [...loaded].find(([, value]) => !value.busy && value.value?.isPersisted()); if (!victim) fail('scope_capacity');
        const evicted = await victim[1].promise;
        if (loaded.get(victim[0]) !== victim[1] || victim[1].busy || !evicted.isPersisted()) fail('scope_capacity');
        projectionCache.purgeScope(evicted.scope); evicted.scope.clear(); loaded.delete(victim[0]);
      }
      const previous = entry;
      entry = { signature, busy: 0, token: Object.freeze({}), value: null };
      entry.promise = (async () => {
        const detector = makeDetector(config);
        const scope = core.createScope({ scopeId, detector, ttlMs: 365 * 86400000 });
        const file = pathApi.join(host.data, 'privacy-scopes', key + '.json');
        const store = host.makeStore(file, key);
        let persistedRevision = -1;
        if (previous) { const superseded = (await previous.promise).scope; scope.importState(superseded.exportState()); projectionCache.purgeScope(superseded); }
        else {
          try {
            const stat = await fileApi.lstat(file); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) fail('mapping_invalid');
            const encrypted = await store.read();
            scope.importState(JSON.parse(await core.configHooks.openLocal(encrypted, 'privacy-mapping', key)));
            persistedRevision = scope.revision();
          } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
        let writes = Promise.resolve(), pendingRevision = -1;
        const persist = () => {
          const revision = scope.revision();
          // Reusing a reference needs no new ciphertext or disk write. A fresh scope
          // with no sensitive matches does not create a master key or mapping file.
          if (revision === persistedRevision || revision === pendingRevision) return writes;
          if (revision === 0 && scope.size() === 0) return Promise.resolve();
          const serialized = JSON.stringify(scope.exportState());
          pendingRevision = revision;
          const next = writes.catch(() => {}).then(async () => {
            const encrypted = await core.configHooks.sealLocal(serialized, 'privacy-mapping', key);
            await fileApi.mkdir(pathApi.dirname(file), { recursive: true });
            await store.write(encrypted);
            persistedRevision = revision;
          }).finally(() => {
            if (pendingRevision === revision) pendingRevision = -1;
          }); writes = next; return next;
        };
        return { scope, detector, persist, key, isPersisted: () => pendingRevision === -1 && (scope.revision() === persistedRevision || (scope.revision() === 0 && scope.size() === 0)) };
      })().then(value => { entry.value = value; return value; });
      loaded.set(key, entry);
      entry.promise.catch(() => { if (loaded.get(key) === entry) loaded.delete(key); });
    }
    return { entry, value: await entry.promise };
  }
  function makeDetector(config) {
    return core.createDetector({ ...options(config), regexMatches: input => {
      const matches = operationLocal.getStore()?.regexMatches;
      if (!matches || !matches.has(input)) fail('regex_scan_required');
      return matches.get(input);
    } });
  }
  function regexInputs(value) {
    const iterator = regexInputSteps(value);
    for (;;) { const step = iterator.next(); if (step.done) return step.value; }
  }
  function* regexInputSteps(value) {
    const result = new Set(); let bytes = 0, nodes = 0;
    function* add(input) {
      yield { bytes: Buffer.byteLength(input) };
      if (result.has(input)) return;
      if (Buffer.byteLength(input) > core.LIMITS.bytes || (bytes += Buffer.byteLength(input)) > 8 * 1024 * 1024 || result.size >= 50000) fail('regex_input_limit');
      result.add(input);
      // Protected history is scanned by raw segments, never by rewriting its registered references.
      if (input.includes(PREFIX)) { let from = 0; for (const match of input.matchAll(pattern())) { yield* add(input.slice(from, match.index)); from = match.index + match[0].length; } yield* add(input.slice(from)); }
    }
    function* visit(item, depth) {
      yield;
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof item === 'string') {
        yield* add(item);
        if (/^\s*[\[{]/.test(item) && !item.startsWith(PREFIX)) {
          let parsed; try { parsed = JSON.parse(item); } catch { return; }
          if (!parsed || typeof parsed !== 'object') return;
          // Lexical tokens preserve long numeric spelling and duplicate object keys.
          for (const token of item.matchAll(/"(?:[^"\\]|\\[\s\S])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g)) {
            if (token[0][0] === '"') yield* visit(JSON.parse(token[0]), depth + 1); else yield* add(token[0]);
          }
        }
      } else if (Array.isArray(item)) for (const row of item) yield* visit(row, depth + 1);
      else if (item && typeof item === 'object') for (const [key, row] of Object.entries(item)) { yield* add(key); yield* visit(row, depth + 1); }
      else if (item === null || typeof item === 'number' || typeof item === 'boolean') yield* add(String(item));
    }
    yield* visit(value, 0); return [...result];
  }

  const DATA_WITHHELD = '[RUYI_LOCAL_DATA_WITHHELD]';
  const contentRecoveryError = error => ['privacy.typed_sensitive', 'privacy.numeric_sensitive', 'privacy.json_sensitive_structure'].includes(error?.code);
  const toolResultLimitCodes = new Set([
    'privacy.text_limit', 'privacy.structure_limit', 'privacy.aggregate_limit',
    'privacy.learned_scan_limit', 'privacy.matches_limit', 'privacy.regex_input_limit', 'privacy.regex_matches_limit',
  ]);
  // Only protocol data slots may be replaced. Routing, IDs, schemas, policy and vault
  // failures remain strict. A replacement never authorizes or re-executes a tool.
  function* contentRecoverySteps(value) {
    const recoverySlots = new Map(); let nodes = 0;
    function* put(pointer, replacement) { yield; if (++nodes > 50000) fail('structure_limit'); recoverySlots.set(pointer, replacement); }
    function* content(item, pointer) {
      if (typeof item === 'string') { yield* put(pointer, DATA_WITHHELD); return; }
      if (!Array.isArray(item)) return;
      for (const [index, part] of item.entries()) {
        if (!(index in item)) continue;
        yield;
        if (++nodes > 50000) fail('structure_limit');
        if (!part || typeof part !== 'object') continue;
        const at = pointer + '/' + index;
        if (['text', 'input_text', 'output_text', 'reasoning_text'].includes(part.type) && typeof part.text === 'string') yield* put(at + '/text', DATA_WITHHELD);
        if (part.type === 'thinking' && typeof part.thinking === 'string') yield* put(at + '/thinking', DATA_WITHHELD);
        if (part.type === 'tool_use' && part.input && typeof part.input === 'object') yield* put(at + '/input', {});
        if (part.type === 'tool_result') yield* put(at + '/content', DATA_WITHHELD);
      }
    }
    function* messages(rows, prefix) { for (const [index, message] of (rows || []).entries()) {
      if (!(index in rows)) continue;
      yield;
      if (++nodes > 50000) fail('structure_limit');
      if (!message || !['user', 'assistant', 'tool'].includes(message.role)) continue;
      const at = prefix + '/' + index; yield* content(message.content, at + '/content');
      if (message.role === 'assistant') {
        for (const key of ['reasoning_content', 'thinking']) if (typeof message[key] === 'string') yield* put(at + '/' + key, DATA_WITHHELD);
        for (const [i, call] of (message.tool_calls || []).entries()) { if (typeof call?.function?.arguments === 'string') yield* put(at + '/tool_calls/' + i + '/function/arguments', '{}'); }
      }
    } }
    if (Array.isArray(value)) yield* messages(value, '');
    else if (value && typeof value === 'object') {
      if (Array.isArray(value.messages)) yield* messages(value.messages, '/messages');
      if (Array.isArray(value.input)) for (const [index, item] of value.input.entries()) {
        if (!(index in value.input)) continue;
        yield;
        if (++nodes > 50000) fail('structure_limit');
        if (!item || typeof item !== 'object') continue;
        const at = '/input/' + index;
        if (item.type === 'function_call') yield* put(at + '/arguments', '{}');
        else if (item.type === 'function_call_output') yield* put(at + '/output', DATA_WITHHELD);
        else if (item.type === 'reasoning') { yield* content(item.content, at + '/content'); yield* content(item.summary, at + '/summary'); }
        else if (['user', 'assistant'].includes(item.role)) yield* content(item.content, at + '/content');
      }
    }
    return recoverySlots;
  }

  async function protectedTransform(value, context, flags) {
    const operation = operationFor(context, flags?.signal);
    return operationLocal.run(operation, async () => {
    assertOperation(operation);
    const rules = context.config.privacyRulesV1 || [];
    const stable = async () => {
      const budget = flags?.budget || core.createMatchBudget(), traceStart = context.trace?.length || 0;
      for (let pass = 0; pass < 4; pass++) {
        if (context.trace) context.trace.length = traceStart;
        if (flags?.proof) { flags.proof.edits.length = 0; flags.proof.covered.length = 0; flags.proof.references = false; }
        const revision = context.scope.revision();
        // Rescan the original input, never a raw-protected copy. Later fields can teach an
        // earlier prose/metadata leaf, and classification can tighten an existing alias.
        const trustedLeaves = flags?.sourceProof ? sourceLeaves(value, context) : flags?.trustedLeaves;
        const result = await consumeSteps(transformSteps(value, context, { ...flags, budget, trustedLeaves }));
        if (context.scope.revision() === revision) return flags?.snapshot ? { value: result, revision } : result;
      }
      fail('learning_not_stable');
    };
    if (!rules.some(rule => rule.kind === 'regex')) return stable();
    const inputs = await consumeSteps(regexInputSteps(flags?.recoveryPaths ? [value, ...flags.recoveryPaths.values()] : value));
    try { operation.regexMatches = await PrivacyRegex.scan(rules, inputs, { signal: operation.signal }); }
    catch (error) {
      if (error?.code === 'privacy.regex_aborted' && operation.signal?.aborted) assertOperation(operation);
      throw error;
    }
    assertOperation(operation);
    return stable();
    });
  }
  async function run(scopeId, config, work) {
    assertPolicyAvailable(config);
    // Rules and signature are taken together, and before the wait. The caller may hold a config from before a change (a long thread was
    // being read, a workflow was started an hour ago): what protects is the policy in force. A change from here on is refused at each step.
    const policy = currentPolicy.mode === 'off' ? { config, signature: currentPolicy.signature } : currentPolicy;
    if (!enabled(policy.config) || active()?.scopeId === scopeId) return work();
    const { entry, value } = await scopeFor(scopeId, policy.config); entry.busy++;
    const context = { ...value, scopeId, config: policy.config, policy: policy.signature };
    try { return await local.run(context, work); } finally { entry.busy--; }
  }
  // Auxiliary work may outlive its originating turn/configuration. Bind the current policy
  // before any lossy preprocessing, including OFF: a later opt-in must reject the stale
  // excerpt rather than scanning an already truncated original. OFF creates no scope.
  function withPolicy(scopeId, work) {
    assertPolicyAvailable();
    const policy = currentPolicy;
    return policyLocal.run(policy.signature, () => policy.mode === 'off' ? work() : run(scopeId, policy.config, work));
  }
  // Host capabilities never travel in model data, JSON or HTTP parameters.
  const disclosures = new WeakMap();
  function disclosureBinding(binding) {
    if (!binding || typeof binding.recipient !== 'string' || !binding.recipient || typeof binding.purpose !== 'string' || !binding.purpose
      || typeof binding.sourceHash !== 'string' || !binding.sourceHash || binding.plaintext === true) fail('disclosure_invalid');
    return JSON.stringify([binding.recipient, binding.purpose, binding.sourceHash]);
  }
  function disclosureRecord(receipt, binding) {
    assertPolicyAvailable();
    const record = disclosures.get(receipt);
    if (!record || record.binding !== disclosureBinding(binding)) fail('recipient_changed');
    if (record.policy !== currentPolicy.signature || record.epoch !== policyEpoch) fail('policy_changed');
    const context = active();
    if (record.context ? record.context.scope !== context?.scope || record.context.scopeId !== context?.scopeId : context) fail('scope_changed');
    return record;
  }
  async function projectDisclosure(record) {
    const context = record.context;
    if (!context) return { value: record.source, revision: undefined };
    for (let pass = 0; pass < 4; pass++) {
      const { value, revision } = await protectedTransform(record.source, context, { data: true, snapshot: true });
      await context.persist();
      assertPolicyAvailable();
      if (revision === context.scope.revision()) return { value, revision };
    }
    fail('learning_not_stable');
  }
  async function prepareDisclosure(value, binding) {
    assertPolicyAvailable();
    const key = disclosureBinding(binding), context = active();
    if (currentPolicy.mode !== 'off' && !context) fail('scope_invalid');
    // Host-only credential slots augment discovery in the source scope. OFF does
    // not enumerate secrets, initialize detectors or create encryption state.
    if (context && binding.knownSecrets !== undefined) {
      if (!Array.isArray(binding.knownSecrets) || binding.knownSecrets.length > 32) fail('disclosure_invalid');
      for (const secret of binding.knownSecrets) {
        if (typeof secret !== 'string' || !secret || Buffer.byteLength(secret) > 4096) fail('disclosure_invalid');
        context.scope.protectValue(secret, 'CREDENTIAL');
      }
    }
    const record = { binding: key, policy: currentPolicy.signature, epoch: policyEpoch, context, source: structuredClone(value) };
    Object.assign(record, await projectDisclosure(record));
    const receipt = Object.freeze({}); disclosures.set(receipt, record);
    return { value: structuredClone(record.value), receipt };
  }
  async function refreshDisclosure(receipt, binding) {
    const record = disclosureRecord(receipt, binding);
    // Parallel learning does not invalidate unrelated replies. Always reproject
    // the complete original and let the host rebuild clipping/body if it changes.
    if (record.context && record.revision !== record.context.scope.revision()) {
      Object.assign(record, await projectDisclosure(record));
    }
    assertDisclosure(receipt, binding);
    return structuredClone(record.value);
  }
  function assertDisclosure(receipt, binding) {
    const record = disclosureRecord(receipt, binding);
    if (record.context) {
      if (record.revision !== record.context.scope.revision()) fail('disclosure_dirty');
      containsExecutionReferences(record.value, record.context);
    }
    if (Object.hasOwn(binding, 'value') && JSON.stringify(binding.value) !== JSON.stringify(record.value)) fail('disclosure_changed');
  }
  const disclosureFs = require('node:fs');
  function mappingIdentity(key) {
    try {
      const stat = disclosureFs.lstatSync(pathApi.join(host.data, 'privacy-scopes', key + '.json'), { bigint: true });
      if (!stat.isFile() || stat.isSymbolicLink()) fail('mapping_invalid');
      return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
    } catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; }
  }
  function mappingGuard(context) {
    const key = keyOf(context.scopeId), entry = loaded.get(key), revision = context.scope.revision();
    if (!entry?.value?.isPersisted()) fail('disclosure_dirty');
    const token = entry.token, identity = mappingIdentity(key);
    return guardMappingMetadata(key, token, revision, identity);
  }
  function guardMappingMetadata(key, token, revision, identity) {
    // Retain metadata only: no scope, entry, context or mapping originals survive.
    return () => {
      const current = loaded.get(key);
      if (current && (!current.value?.isPersisted() || (current.token === token && current.value.scope.revision() !== revision))) fail('disclosure_dirty');
      if (mappingIdentity(key) !== identity) fail('disclosure_dirty');
    };
  }
  // Export capabilities bind persisted mapping identities across LRU eviction.
  // Client scope declarations are never restoration authority.
  // 150 P11: options.ownLabels (copies for the user: exports and the clipboard) labels a value that belongs
  // to one of the listed source scopes with its category word (〔邮箱〕/[email]…), because it is that
  // thread's own private value, not another thread's. Every other reference keeps the foreign placeholder.
  // Ownership is a live check in each listed scope; the output still contains no reference and no value.
  const categoryOf = token => token.slice(PREFIX.length).split(':')[0];
  function collectReferenceTokens(value, tokens, depth = 0) {
    if (depth > 32 || tokens.size > 10000) return;
    if (typeof value === 'string') { if (value.includes(PREFIX)) for (const match of value.matchAll(pattern())) tokens.add(match[0]); return; }
    if (Array.isArray(value)) { for (const row of value) collectReferenceTokens(row, tokens, depth + 1); return; }
    if (value && typeof value === 'object') for (const [key, row] of Object.entries(value)) { collectReferenceTokens(key, tokens, depth + 1); collectReferenceTokens(row, tokens, depth + 1); }
  }
  async function prepareMultiSourceDisclosure(value, scopeIds, binding, options = {}) {
    if (!Array.isArray(scopeIds) || scopeIds.length > 2048 || scopeIds.some(id => typeof id !== 'string' || !id || id.length > 160)) fail('scope_invalid');
    const policyGuard = disclosurePolicyGuard();
    if (currentPolicy.mode === 'off') return { value: structuredClone(value), assert: policyGuard };
    if (!scopeIds.length) fail('scope_invalid');
    const policy = currentPolicy.signature, proofs = [], ids = [...new Set(scopeIds)], ownLabels = options.ownLabels === true;
    const owned = new Map();
    if (ownLabels) {
      const tokens = new Set(); collectReferenceTokens(value, tokens);
      for (const id of ids) {
        if (owned.size === tokens.size) break;
        await withPolicy(id, async () => {
          if (policy !== currentPolicy.signature) fail('policy_changed');
          const scope = active()?.scope; if (!scope) return;
          for (const token of tokens) {
            if (owned.has(token)) continue;
            try { scope.validateProtected(token); owned.set(token, categoryOf(token)); } catch (error) { if (!historyReferenceError(error)) throw error; }
          }
        });
      }
    }
    const sourceLabel = fragment => fragment.exact && owned.has(fragment.token) ? labelWord(owned.get(fragment.token)) : FOREIGN_PLACEHOLDER;
    // References a pass just issued belong to that pass's scope, the source being disclosed.
    const passLabel = fragment => fragment.exact ? labelWord(categoryOf(fragment.token)) : FOREIGN_PLACEHOLDER;
    let copy = ownLabels ? foreignView(structuredClone(value), sourceLabel) : foreignView(structuredClone(value));
    for (const id of ids) {
      await withPolicy(id, async () => {
        if (policy !== currentPolicy.signature) fail('policy_changed');
        const prepared = await prepareDisclosure(copy, binding);
        assertDisclosure(prepared.receipt, binding);
        proofs.push(mappingGuard(active()));
        copy = ownLabels ? foreignView(prepared.value, passLabel) : foreignView(prepared.value);
      });
    }
    if (policy !== currentPolicy.signature) fail('policy_changed');
    const assert = () => {
      if (policy !== currentPolicy.signature) fail('policy_changed');
      policyGuard();
      for (const proof of proofs) proof();
    };
    assert();
    return { value: copy, assert };
  }
  // An authenticated host connection owns this capability. It exposes neither
  // an identifier nor an original-value lookup. Mapping commits are memory-only;
  // disconnect destroys aliases and never creates a mapping file or master key.
  function createConnectionScope() {
    const scopeId = 'consumer-' + cryptoApi.randomBytes(24).toString('hex');
    let context = null, busy = 0, closed = false;
    const clear = () => { if (context) projectionCache.purgeScope(context.scope); context?.scope.clear(); context = null; };
    const close = () => { closed = true; if (!busy) clear(); };
    const run = async work => {
      if (closed) fail('connection_closed');
      const guard = disclosurePolicyGuard(), policy = currentPolicy;
      if (policy.mode !== 'off' && context?.policy !== policy.signature) {
        // A new policy must never clear a scope still used across an await.
        if (busy) fail('connection_busy');
        const state = context?.scope.exportState();
        const detector = makeDetector(policy.config);
        const scope = core.createScope({ scopeId, detector, ttlMs: 365 * 86400000 });
        if (state) scope.importState(state);
        clear();
        context = { scopeId, scope, detector, config: policy.config, policy: policy.signature,
          // Synchronous logical commit to this capability's existing core scope.
          // No file-store/LRU/vault adapter participates in a connection lifetime.
          persist: async () => { if (closed) fail('connection_closed'); } };
      }
      busy++;
      try {
        guard();
        const value = await policyLocal.run(policy.signature, () => local.run(policy.mode === 'off' ? undefined : context, work));
        if (closed) fail('connection_closed'); guard(); return value;
      } finally { busy--; if (closed && !busy) clear(); }
    };
    return Object.freeze({ run, close });
  }
  function disclosurePolicyGuard() {
    assertPolicyAvailable();
    const signature = currentPolicy.signature, epoch = policyEpoch;
    return () => { assertPolicyAvailable(); if (signature !== currentPolicy.signature || epoch !== policyEpoch) fail('policy_changed'); };
  }
  async function prepareLocalDisclosure(scopeId, work) {
    const policyGuard = disclosurePolicyGuard(), key = keyOf(scopeId);
    const pending = loaded.get(key);
    if (pending && !pending.value) await pending.promise;
    policyGuard();
    const current = loaded.get(key);
    const sourceGuard = guardMappingMetadata(key, current?.token, current?.value?.scope.revision(), mappingIdentity(key));
    const assert = () => { policyGuard(); sourceGuard(); };
    assert();
    const value = await work();
    assert();
    return { value, assert };
  }
  // Host-only cross-thread metadata projection. These aliases belong to the source
  // transcript, so never resolve or admit them into another conversation's scope.
  // Project before summary budgets; legacy summaries may already end mid-reference.
  const FOREIGN_PLACEHOLDER = '[其他线程的隐私内容已省略]';
  // 150 P5/P7: each reference fragment is replaced on its own; a malformed one no longer swallows the
  // rest of its line. replace(fragment) chooses the text (P11: own-scope references in a user copy).
  function replaceReferences(text, replace) {
    let out = '', from = 0;
    for (let at = text.indexOf(PREFIX); at >= 0; at = text.indexOf(PREFIX, from)) {
      out += text.slice(from, at);
      const fragment = referenceFragment(text, at);
      out += replace(fragment); from = fragment.end;
    }
    return out + text.slice(from);
  }
  function foreignView(value, replace = () => FOREIGN_PLACEHOLDER) {
    if (currentPolicy.mode === 'off') return value;
    let nodes = 0;
    const visit = (item, depth) => {
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof item === 'string') return item.includes(PREFIX) ? replaceReferences(item, replace) : item;
      if (Array.isArray(item)) { const next = item.map(row => visit(row, depth + 1)); return next.some((row, i) => row !== item[i]) ? next : item; }
      if (item && typeof item === 'object') {
        const next = Object.create(null); let changed = false;
        for (const [key, row] of Object.entries(item)) {
          const name = visit(key, depth + 1), projected = visit(row, depth + 1);
          if (Object.hasOwn(next, name)) fail('key_collision');
          next[name] = projected; changed ||= name !== key || projected !== row;
        }
        return changed ? next : item;
      }
      return item;
    };
    return visit(value, 0);
  }
  const credentialContext = (span, start, end) => span.category === 'CREDENTIAL' && span.start < end && span.end > start
    && (span.start < start || span.end > end || span.start === start && span.end === end);
  function protectString(input, context, pointer, raw = false, budget, proof, learned = true) {
    if (typeof input !== 'string') return input;
    const learnedMatching = learned ? undefined : false;
    let sourceCursor = 0;
    const protect = (value, offset = 0, sourceMatches) => {
      let result;
      if (sourceMatches) {
        // Reuse complete-source evidence. Rescanning a prefix such as "Authorization: "
        // after removing its reference makes a missing value look like a new whitespace secret.
        while (sourceCursor < sourceMatches.length && sourceMatches[sourceCursor].end <= offset) sourceCursor++;
        const matches = [];
        for (let i = sourceCursor; i < sourceMatches.length && sourceMatches[i].start < offset + value.length; i++) {
          const match = sourceMatches[i];
          matches.push({ ...match, start: Math.max(offset, match.start) - offset, end: Math.min(offset + value.length, match.end) - offset });
        }
        let protectedSegment = '', from = 0;
        for (const match of matches) {
          protectedSegment += value.slice(from, match.start) + context.scope.protectValue(value.slice(match.start, match.end), match.category, { budget });
          from = match.end;
        }
        result = { text: protectedSegment + value.slice(from), matches };
      } else result = context.scope.protectRaw(value, { pointer, budget, learnedMatching });
      for (const match of result.matches) {
        if (context.trace) context.trace.push({ pointer, ...match });
        if (proof) {
          const span = { start: offset + match.start, end: offset + match.end, category: match.category };
          proof.covered.push(span);
          proof.edits.push({ ...span, replacement: context.scope.protectValue(value.slice(match.start, match.end), match.category, { budget }) });
        }
      }
      return result.text;
    };
    if (raw || !input.includes(PREFIX)) return protect(input);
    let matches;
    try { matches = context.scope.detect(input, { pointer, budget, opaqueReferences: true, learnedMatching }); }
    catch (error) { if (error.code === 'privacy.reference_malformed') fail('reserved_literal'); throw error; }
    const credentials = matches.filter(match => match.category === 'CREDENTIAL');
    let output = '', from = 0, referenceCursor = 0;
    for (const match of input.matchAll(pattern())) {
      while (referenceCursor < matches.length && matches[referenceCursor].end <= match.index) referenceCursor++;
      for (let i = referenceCursor; i < matches.length && matches[i].start < match.index + match[0].length; i++) {
        const span = matches[i];
        if (!(span.start <= match.index && span.end >= match.index + match[0].length)) fail('reference_structure');
      }
      output += protect(input.slice(from, match.index), from, matches);
      context.scope.validateProtected(match[0], credentials.some(span => credentialContext(span, match.index, match.index + match[0].length)) ? { requiredCategory: 'CREDENTIAL' } : {});
      if (proof) { proof.references = true; proof.covered.push({ start: match.index, end: match.index + match[0].length, category: 'CREDENTIAL', reference: match[0] }); }
      output += match[0]; from = match.index + match[0].length;
    }
    output += protect(input.slice(from), from, matches);
    if (Buffer.byteLength(output) > core.LIMITS.bytes) fail('text_limit');
    return output;
  }
  function* transformSteps(value, context, { raw = false, data = false, trustedToolSchemas = false, budget, proof, trustedLeaves, recoveryPaths, historyCache = false } = {}) {
    let nodes = 0, bytes = 0;
    const detect = (input, pointer, allowReferences = false, lexicalJsonSource = false, automaticJsonSource = false) => {
      try { return context.scope.detect(input, { pointer, budget, opaqueReferences: (!raw || allowReferences) && input.includes(PREFIX), lexicalJsonSource, automaticJsonSource }); }
      catch (error) { if (error.code === 'privacy.reference_malformed') fail('reserved_literal'); throw error; }
    };
    // Typed values cannot be reversibly substituted by the text serializer. Apply field-based
    // classification for the selected mode; ordinary protocol objects keep their shape.
    const contextOptions = options(context.config);
    const typedDetector = core.createDetector({ personal: contextOptions.personal, rules: (context.config.privacyRulesV1 || []).filter(rule => rule.kind === 'field') });
    const typedPointers = new Map();
    const explicitFields = new Set((context.config.privacyRulesV1 || []).filter(rule => rule.kind === 'field').map(rule => rule.value));
    const declarations = new Set();
    const segment = key => key.replace(/~/g, '~0').replace(/\//g, '~1');
    function* schemaNodes(item, pointer, depth = 0) {
      yield;
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof item !== 'boolean' && (!item || typeof item !== 'object' || Array.isArray(item))) return;
      declarations.add(pointer);
      if (typeof item === 'boolean') return;
      for (const key of ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas', 'dependencies']) {
        const map = item[key]; if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
        for (const [name, schema] of Object.entries(map)) yield* schemaNodes(schema, pointer + '/' + key + '/' + segment(name), depth + 1);
      }
      for (const key of ['items', 'additionalItems', 'additionalProperties', 'unevaluatedProperties', 'unevaluatedItems', 'contains', 'propertyNames', 'not', 'if', 'then', 'else', 'contentSchema']) {
        if (Array.isArray(item[key]) && key === 'items') { for (const [i, schema] of item[key].entries()) if (i in item[key]) yield* schemaNodes(schema, pointer + '/' + key + '/' + i, depth + 1); }
        else if (Object.hasOwn(item, key)) yield* schemaNodes(item[key], pointer + '/' + key, depth + 1);
      }
      for (const key of ['allOf', 'anyOf', 'oneOf', 'prefixItems']) if (Array.isArray(item[key])) for (const [i, schema] of item[key].entries()) if (i in item[key]) yield* schemaNodes(schema, pointer + '/' + key + '/' + i, depth + 1);
    }
    if (trustedToolSchemas && !data && Array.isArray(value?.tools)) for (const [i, tool] of value.tools.entries()) {
      yield;
      if (!tool || typeof tool !== 'object') continue;
      if (tool.type === 'function' && tool.function && typeof tool.function === 'object') yield* schemaNodes(tool.function.parameters, '/tools/' + i + '/function/parameters');
      if (tool.type === 'function') yield* schemaNodes(tool.parameters, '/tools/' + i + '/parameters');
      if (!tool.type && typeof tool.name === 'string') yield* schemaNodes(tool.input_schema, '/tools/' + i + '/input_schema');
    }
    function* schemaHasValues(item, depth = 0) {
      yield;
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (!item || typeof item !== 'object') return false;
      // Schema references may hide values in another definition; conservatively refuse them
      // inside a sensitive declaration rather than claim to resolve arbitrary schema graphs.
      for (const [key, row] of Object.entries(item)) {
        if (['default', 'const', 'enum', 'examples', '$ref', '$dynamicRef'].includes(key) || (yield* schemaHasValues(row, depth + 1))) return true;
      }
      return false;
    }
    function* assertTypedField(pointer, item, protocolDeclaration = false) {
      if (!pointer) return;
      if (!typedPointers.has(pointer)) typedPointers.set(pointer, typedDetector.detect('ruyi-typed-field-value', { pointer }).length > 0);
      if (!typedPointers.get(pointer)) return;
      // Only host-supplied tool schema nodes get this exception. Business objects, JSON text,
      // tool results and explicit custom field rules retain the fail-closed typed-value gate.
      if (protocolDeclaration && declarations.has(pointer) && !explicitFields.has(pointer) && !(yield* schemaHasValues(item))) return;
      fail('typed_sensitive');
    }
    const mediaShape = item => ['image', 'audio', 'video', 'document', 'input_image', 'input_audio', 'input_video_reference', 'video_url', 'input_file'].includes(item.type) || (item.type === 'resource' && (item.resource?.blob || item.resource?.mimeType && !/^(?:text\/|application\/(?:json|xml))/.test(item.resource.mimeType))) || item.type === 'base64' && item.media_type || typeof item.mimeType === 'string' && /^(?:image|audio|video)\//.test(item.mimeType);
    // Validate JSON, then edit lexical spans only. Never round-trip source files through JS Number/JSON.stringify.
    function* protectJson(source, initialDepth, proof, allowReferences = false, parsedRoot) {
      yield { bytes: Buffer.byteLength(source) };
      let cursor = 0, hasReferences = false; const replacements = [], concealed = [], stringValues = [];
      const sourceMatches = detect(source, undefined, allowReferences, true);
      const automaticMatches = detect(source, undefined, allowReferences, false, true);
      function* space() { while (cursor < source.length && /\s/.test(source[cursor])) { cursor++; if ((cursor & 4095) === 0) yield { bytes: 16384 }; } }
      function* quoted() {
        const start = cursor++;
        while (cursor < source.length) {
          if ((cursor & 4095) === 0) yield { bytes: 16384 };
          const current = source[cursor++];
          if (current.charCodeAt(0) === 92) { cursor++; continue; }
          if (current === '"') break;
        }
        return { start, end: cursor, value: JSON.parse(source.slice(start, cursor)) };
      }
      function* protectQuoted(token, pointer, depth) {
        const child = { edits: [], covered: [], references: false };
        const protectedValue = yield* walk(token.value, pointer, depth, true, child, allowReferences);
        const original = source.slice(token.start, token.end);
        const spelling = original.slice(1, -1), offsets = [];
        // JSON escapes encode one UTF-16 code unit. Keep a positional proof so nested
        // trusted history can retain every untouched source escape and numeric spelling.
        for (let i = 0, measured = 0; i < spelling.length;) {
          offsets.push(i); i += spelling.charCodeAt(i) === 92 ? (spelling[i + 1] === 'u' ? 6 : 2) : 1;
          if (i - measured >= 4096) { yield { bytes: 4 * (i - measured) }; measured = i; }
        }
        offsets.push(spelling.length);
        if (offsets.length !== token.value.length + 1) fail('json_sensitive_structure');
        const mapped = child.covered.map(span => ({ start: token.start + 1 + offsets[span.start], end: token.start + 1 + offsets[span.end], category: span.category, ...(span.reference ? { reference: span.reference } : {}) }));
        hasReferences ||= child.references;
        if (protectedValue === token.value) { concealed.push(...mapped); return; }
        let replacement = JSON.stringify(protectedValue);
        if (spelling !== token.value && child.references && (!raw || allowReferences)) {
          // Never issue an alias containing a literal reference. References were validated
          // by the leaf walk; copy only its proven edits into the original lexical text.
          let encoded = '', from = 0;
          for (const edit of child.edits) {
            yield;
            const start = offsets[edit.start], end = offsets[edit.end];
            if (start === undefined || end === undefined || start < from || end < start) fail('json_sensitive_structure');
            encoded += spelling.slice(from, start) + JSON.stringify(edit.replacement).slice(1, -1); from = end;
          }
          replacement = '"' + encoded + spelling.slice(from) + '"';
          if (JSON.parse(replacement) !== protectedValue) fail('json_sensitive_structure');
          concealed.push(...mapped);
        } else if (spelling !== token.value) {
          // An escaped source value must restore its original spelling for exact file edits.
          const credential = detect(token.value, pointer).some(match => match.category === 'CREDENTIAL') || sourceMatches.some(match => match.category === 'CREDENTIAL' && match.start < token.end - 1 && match.end > token.start + 1);
          replacement = JSON.stringify(context.scope.protectAlias(original.slice(1, -1), token.value, credential ? 'CREDENTIAL' : 'INTERNAL', { budget }));
          concealed.push({ start: token.start + 1, end: token.end - 1, category: credential ? 'CREDENTIAL' : 'INTERNAL' });
        } else concealed.push(...mapped);
        replacements.push({ start: token.start, end: token.end, replacement });
      }
      function* value(pointer, depth, parsedValue) {
        yield;
        yield* space(); const current = source[cursor];
        // Decoded strings are counted by walk; counting them here as well, plus
        // an entire parsed-object prepass, made ordinary wide legacy tool JSON
        // exhaust the structure budget several times before its actual size.
        if (depth > 32 || current !== '"' && ++nodes > 50000) fail('structure_limit');
        if (current === '"') { const token = yield* quoted(); stringValues.push({ start: token.start + 1, end: token.end - 1 }); yield* protectQuoted(token, pointer, depth + 1); return; }
        if (parsedValue && typeof parsedValue === 'object' && mediaShape(parsedValue)) fail('media_not_supported');
        if (!/[-0-9]/.test(current)) yield* assertTypedField(pointer);
        if (current === '{') {
          cursor++; yield* space();
          if (source[cursor] === '}') { cursor++; return; }
          while (cursor < source.length) {
            yield* space(); const key = yield* quoted(); yield* protectQuoted(key, '', depth + 1); yield* space(); cursor++; // colon
            yield* value(pointer + '/' + key.value.replace(/~/g, '~0').replace(/\//g, '~1'), depth + 1, parsedValue?.[key.value]); yield* space();
            if (source[cursor++] === '}') return;
          }
        } else if (current === '[') {
          cursor++; yield* space(); let index = 0;
          if (source[cursor] === ']') { cursor++; return; }
          while (cursor < source.length) { const child = index++; yield* value(pointer + '/' + child, depth + 1, parsedValue?.[child]); yield* space(); if (source[cursor++] === ']') return; }
        } else {
          const start = cursor; while (cursor < source.length && !/[\s,\]}]/.test(source[cursor])) { cursor++; if ((cursor & 4095) === 0) yield { bytes: 16384 }; }
          const literal = source.slice(start, cursor);
          // Typed numeric secrets need a future typed serializer; do not leak them or coerce a long integer.
          if (detect(literal, pointer).length) fail(/^-?\d/.test(literal) ? 'numeric_sensitive' : 'typed_sensitive');
        }
      }
      yield* value('', initialDepth, parsedRoot);
      // A match spanning JSON syntax cannot be safely replaced inside one string leaf.
      // Reject it rather than silently discard the whole-source rule or corrupt typed JSON.
      const references = raw && !allowReferences ? [] : [...source.matchAll(pattern())];
      const withinStringValue = match => {
        let low = 0, high = stringValues.length - 1, candidate = -1;
        while (low <= high) { const mid = (low + high) >>> 1; if (stringValues[mid].start <= match.start) { candidate = mid; low = mid + 1; } else high = mid - 1; }
        return candidate >= 0 && match.end <= stringValues[candidate].end;
      };
      // Encoded \\n is syntax in this wrapper, but becomes a real newline in the fully
      // scanned leaf. Only automatic matches entirely inside one verified value defer
      // to that decoded evidence. Explicit rules and any match crossing JSON syntax
      // retain the original structural guard, including split PEM/XML secrets.
      for (const match of [...sourceMatches, ...automaticMatches.filter(match => !withinStringValue(match))]) {
        yield;
        if (match.category === 'CREDENTIAL') for (const ref of references) {
          yield;
          if (credentialContext(match, ref.index, ref.index + ref[0].length)) context.scope.validateProtected(ref[0], { requiredCategory: 'CREDENTIAL' });
        }
        let covered = false;
        for (const span of concealed) {
          yield;
          if (span.reference && credentialContext(match, span.start, span.end)) context.scope.validateProtected(span.reference, { requiredCategory: 'CREDENTIAL' });
          if (match.start >= span.start && match.end <= span.end && (match.category !== 'CREDENTIAL' || span.category === 'CREDENTIAL')) covered = true;
        }
        if (!covered) for (const ref of references) {
          yield;
          if (match.start >= ref.index && match.end <= ref.index + ref[0].length) { covered = true; break; }
        }
        if (!covered) fail('json_sensitive_structure');
      }
      let output = '', from = 0;
      for (const span of replacements.sort((a, b) => a.start - b.start)) { yield; output += source.slice(from, span.start) + span.replacement; from = span.end; }
      if (proof) { proof.edits.push(...replacements); proof.covered.push(...concealed); proof.references ||= hasReferences; }
      return output + source.slice(from);
    }
    // 150 P14: top-level history slots (chat/Anthropic messages, Responses input items) reuse a
    // cached projection. Raw/proof/trusted-leaf/trace transforms always take the direct walk.
    const cacheSlots = historyCache === true && !raw && !proof && !trustedLeaves && !context.trace && budget !== undefined;
    let mediaUses = 0, slotPrefix = null, slotHorizon = null;
    const slotKey = (revision, structuredData, pointer, digest) => {
      if (slotPrefix?.revision !== revision) {
        slotPrefix = { revision, value: projectionDigest(['request-slot', projectionCache.scopeId(context.scope), revision, context.policy, currentPolicy.signature, policyEpoch,
          projectionDigest([core.ruleCatalogVersion || 1, contextOptions]), core.ruleCatalogVersion || 1, raw, data, trustedToolSchemas, !!recoveryPaths]) };
      }
      return slotPrefix.value + '|' + structuredData + '|' + pointer + '|' + digest;
    };
    const horizonAt = revision => {
      if (slotHorizon?.revision !== revision) slotHorizon = { revision, value: context.scope.expiryHorizon() };
      return slotHorizon.value;
    };
    function* cachedSlot(item, pointer, structuredData) {
      const fingerprint = projectionFingerprint(item);
      if (!fingerprint) return yield* walkDirect(item, pointer, 2, structuredData);
      const revision = context.scope.revision(), key = slotKey(revision, structuredData, pointer, fingerprint.digest);
      const cached = projectionCache.get(key, context.scope);
      if (cached && nodes + cached.nodes <= 50000 && bytes + cached.bytes <= 8 * 1024 * 1024) {
        // Index lookups first (a missing learned index is built and charged as the scan would),
        // then the slot's own scan work; a refused replay falls back to the real walk.
        context.scope.warmLearnedIndexes(cached.indexBuckets, budget);
        if (core.replayBudget(budget, cached.budget)) {
          nodes += cached.nodes; bytes += cached.bytes;
          yield { bytes: cached.bytes };
          return cloneProjection(cached.value);
        }
      }
      // The horizon is read before the walk: every reference it touches is then unexpired after it.
      const horizon = horizonAt(revision), startNodes = nodes, startBytes = bytes, startMedia = mediaUses, before = core.budgetRemaining(budget);
      const result = yield* walkDirect(item, pointer, 2, structuredData);
      // A slot that taught or tightened the scope (revision moved), used host media, or whose input
      // object changed while the walk yielded (the digest no longer names what was projected) is never reused.
      if (context.scope.revision() === revision && mediaUses === startMedia && projectionFingerprint(item)?.digest === fingerprint.digest) {
        const after = core.budgetRemaining(budget), value = cloneProjection(result);
        projectionCache.set(key, { value, nodes: nodes - startNodes, bytes: bytes - startBytes, horizon,
          budget: { comparisons: before.comparisons - after.comparisons - (after.indexBuilt - before.indexBuilt), matches: before.matches - after.matches },
          indexBuckets: [0, 1].filter(bucket => after.touches[bucket] > before.touches[bucket]) },
        projectionSize(value, fingerprint.chars, key.length), context.scope, revision);
      }
      return result;
    }
    // direct: the cache's own miss path; every other node keeps a single generator frame.
    const walkDirect = (item, pointer, depth, structuredData) => walk(item, pointer, depth, structuredData, undefined, false, true);
    function* walk(item, pointer, depth, structuredData = data, proof, allowReferences = false, direct = false) {
      if (cacheSlots && !direct && depth === 2 && proof === undefined && !allowReferences && /^\/(?:messages|input)\/\d+$/.test(pointer)) return yield* cachedSlot(item, pointer, structuredData);
      try { return yield* visit(item, pointer, depth, structuredData, proof, allowReferences); }
      catch (error) {
        if (!recoveryPaths?.has(pointer) || !contentRecoveryError(error)) throw error;
        // Validate even the fixed host notice against current rules. No raw content,
        // exception text or credentials are carried into the replacement.
        return yield* transformSteps(recoveryPaths.get(pointer), context, { data: true, budget });
      }
    }
    function* visit(item, pointer, depth, structuredData = data, proof, allowReferences = false) {
      yield { bytes: typeof item === 'string' ? Buffer.byteLength(item) : 0 };
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof item === 'string') {
        allowReferences ||= trustedLeaves?.get(pointer) === item;
        bytes += Buffer.byteLength(item); if (bytes > 8 * 1024 * 1024) fail('aggregate_limit');
        // JSON tool outputs/arguments preserve escaping and detect sensitive structured fields.
        if (/^\s*[\[{]/.test(item) && !item.startsWith(PREFIX)) {
          let parsed; try { parsed = JSON.parse(item); } catch { /* ordinary prose */ }
          if (parsed && typeof parsed === 'object') return yield* protectJson(item, depth + 1, proof, allowReferences, parsed);
        }
        if (item.startsWith('data:') || /\/(?:image|audio|video)(?:_url)?(?:\/url)?$/.test(pointer)) fail('media_not_supported');
        // Protocol identifier controls (role/type enums, tool names) are workbench/protocol vocabulary, not user
        // content: a short learned value such as "read" must not refuse a request whose tools include file_read
        // (1B1 re-review). Built-in and explicit rules still fail closed on them; model/id stay fully strict.
        const identifierControl = !structuredData && /\/(?:role|type|name)$/.test(pointer);
        const result = protectString(item, context, pointer, raw && !allowReferences, budget, proof, !identifierControl);
        if (!structuredData && /\/(?:model|role|type|id|call_id|tool_call_id|name|signature)$/.test(pointer) && result !== item) fail('control_field_sensitive');
        if (!structuredData && /\/(?:thinking|signature|encrypted_content)$/.test(pointer) && item) fail('opaque_content_not_supported');
        return result;
      }
      if (item === null || typeof item === 'boolean' || typeof item === 'object') yield* assertTypedField(pointer, item, !structuredData);
      if ((item === null || typeof item === 'boolean') && detect(String(item)).length) fail('typed_sensitive');
      if (Array.isArray(item)) {
        const rows = new Array(item.length);
        for (let i = 0; i < item.length; i++) if (i in item) rows[i] = yield* walk(item[i], pointer + '/' + i, depth + 1, structuredData);
        return rows;
      }
      if (item && typeof item === 'object') {
        // Only a process-private, currently owned image reference is projectable.
        // Raw data URLs and caller-supplied "protected" metadata still enter the
        // original fail-closed media/string checks below.
        const media = typeof host.projectMediaPart === 'function' ? host.projectMediaPart(item, { scopeId: context.scopeId, pointer }) : null;
        if (media) {
          mediaUses++;
          // A field rule naming any payload/control descendant cannot disappear
          // behind the host capability. Pixels are not a textual field rewrite.
          function* inspectMediaFields(value, at) {
            yield* assertTypedField(at, value);
            if(value&&typeof value==='object')for(const [key,row]of Object.entries(value))yield* inspectMediaFields(row,at+'/'+key);
          }
          yield* inspectMediaFields(media,pointer);return media;
        }
        if (mediaShape(item)) fail('media_not_supported');
        if (!structuredData && (item.type === 'redacted_thinking' || (item.type === 'reasoning' && item.encrypted_content))) fail('opaque_content_not_supported');
        const result = Object.create(null);
        for (const [key, row] of Object.entries(item)) {
          yield { bytes: Buffer.byteLength(key) };
          // Protocol object keys (message/tool/schema spelling, incl. tool parameter names) skip learned
          // matching (150 号文 §4 P4); built-in and explicit rules still fail closed on them. Keys of
          // structured data (tool input, JSON text) keep learned matching and are rewritten, not refused.
          const protectedKey = protectString(key, context, '', raw, budget, undefined, structuredData);
          if (!structuredData && protectedKey !== key) fail('control_field_sensitive');
          const nextKey = structuredData ? protectedKey : key;
          if (Object.hasOwn(result, nextKey)) fail('key_collision');
          result[nextKey] = yield* walk(row, pointer + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'), depth + 1, structuredData || (item.type === 'tool_use' && key === 'input'));
        }
        return result;
      }
      if (typeof item === 'number' && detect(String(item), pointer).length) fail('numeric_sensitive');
      return item;
    }
    return yield* walk(value, '', 0, data, proof);
  }
  const historyBindings = new WeakMap();
  const HISTORY_REFUSED = '[Local privacy validation refused an unavailable reference in an earlier model message. No value was recovered; inspect the original local transcript and tool error before retrying.]';
  const HISTORY_USER_REFUSED = '[A historical input contains a local privacy reference that is no longer usable. Its content is unavailable in this model view. Do not retry its former operation; follow the current user instruction.]';
  // Replaces one unusable reference fragment inside earlier model narration (150 P5); carries no value.
  const HISTORY_REFERENCE_OMITTED = '[unavailable local privacy reference omitted]';
  const historyReferenceError = error => ['privacy.reference_unknown', 'privacy.reference_expired', 'privacy.reference_revoked', 'privacy.reference_malformed', 'privacy.credential_context'].includes(error?.code);
  function bindHostHistory(owner, history) {
    const context = active(); if (!context) return;
    if (!owner || typeof owner !== 'object' || !Array.isArray(history)) fail('history_projection_invalid');
    const rules = context.config.privacyRulesV1 || [];
    historyBindings.set(owner, { scope: context.scope,
      historicalRows: new WeakSet(history.filter(row => row && typeof row === 'object')),
      literalRuleCount: rules.some(rule => rule.kind === 'regex') ? 0 : rules.filter(rule => rule.kind === 'literal').length,
      strictUsers: new Set(), originals: new WeakMap() });
  }
  function projectHistoryCopy(history, scope, binding, referenceHints, cacheContext) {
    let nodes = 0, bytes = 0;
    const fieldDetector = core.createDetector();
    const inspect = (value, pointer = '', depth = 0, checkMatchLimit = false) => {
      if (referenceHints && !referenceHints(value)) return false;
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof value === 'string') {
        if (!referenceHints && value.length > core.LIMITS.bytes) fail('text_limit');
        const length = Buffer.byteLength(value);
        if ((bytes += length) > 8 * 1024 * 1024) fail('aggregate_limit');
        if (!referenceHints && length > core.LIMITS.bytes) fail('text_limit');
        if (/^\s*[\[{"]/.test(value)) {
          let valid = false; try { JSON.parse(value); valid = true; } catch { /* ordinary prose */ }
          if (valid) {
            let cursor = 0, bad = false;
            const space = () => { while (/\s/.test(value[cursor] || '') && cursor < value.length) cursor++; };
            const quoted = () => { const start = cursor++; while (cursor < value.length) { const char = value[cursor++]; if (char === '\\') cursor++; else if (char === '"') break; } return JSON.parse(value.slice(start, cursor)); };
            const walk = (at, level) => {
              space();
              if (level > 32 || !referenceHints && value[cursor] !== '"' && ++nodes > 50000) fail('structure_limit');
              if (value[cursor] === '"') { bad = inspect(quoted(), at, level + 1) || bad; return; }
              if (value[cursor] === '{') {
                cursor++; space(); if (value[cursor] === '}') { cursor++; return; }
                while (cursor < value.length) { space(); const key = quoted(); bad = inspect(key, '', level + 1) || bad; space(); cursor++; walk(at + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'), level + 1); space(); if (value[cursor++] === '}') return; }
              } else if (value[cursor] === '[') {
                cursor++; space(); let index = 0; if (value[cursor] === ']') { cursor++; return; }
                while (cursor < value.length) { walk(at + '/' + index++, level + 1); space(); if (value[cursor++] === ']') return; }
              } else while (cursor < value.length && !/[\s,\]}]/.test(value[cursor])) cursor++;
            };
            walk(pointer, depth + 1); return bad;
          }
        }
        if (!value.includes(PREFIX)) {
          // Canonical user text can still hold originals issued before revocation/expiry.
          // History removes that unavailable text; new inputs retain the strict refusal.
          try {
            // Preflight explicit literal rules when their matches could exceed
            // the per-string limit. The explicit-only scanner skips built-ins.
            if (scope && checkMatchLimit && value.length * binding.literalRuleCount > core.LIMITS.matches) {
              try { scope.detect(value, { pointer, lexicalJsonSource: true }); return false; }
              catch (error) {
                // Explicit and learned matches can use up their shared budget
                // before the full detector merges them. Keep the original
                // learned-only check if the preflight could not finish.
                if (error?.code !== 'privacy.learned_scan_limit') throw error;
              }
            }
            if (scope) scope.detectLearned(value);
            return false;
          }
          catch (error) { if (historyReferenceError(error)) return true; throw error; }
        }
        try {
          if (!scope) fail('reference_unknown');
          scope.validateProtected(value);
          const credentials = fieldDetector.detect(value, { pointer }).filter(span => span.category === 'CREDENTIAL');
          for (const ref of value.matchAll(pattern())) if (credentials.some(span => credentialContext(span, ref.index, ref.index + ref[0].length))) scope.validateProtected(ref[0], { requiredCategory: 'CREDENTIAL' });
          return false;
        } catch (error) { if (historyReferenceError(error)) return true; throw error; }
      }
      if (Array.isArray(value)) { let bad = false; for (let i = 0; i < value.length; i++) bad = inspect(value[i], pointer + '/' + i, depth + 1) || bad; return bad; }
      if (value && typeof value === 'object') { let bad = false; for (const [key, row] of Object.entries(value)) { bad = inspect(key, '', depth + 1) || bad; bad = inspect(row, pointer + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'), depth + 1) || bad; } return bad; }
      return false;
    };
    // replayClean: a cached clean row rebuilds its exact copy shape without rescanning.
    let replayClean = false, issues = 0;
    const contentIssue = (value, omitLimits, checkMatchLimit = omitLimits) => {
      if (replayClean) return '';
      try { const issue = inspect(value, '', 0, checkMatchLimit) ? 'reference' : ''; if (issue) issues++; return issue; }
      catch (error) {
        // Omit a locally unscannable data slot, keeping the full-history budget.
        // Current user input and tool dispatch still use strict validation.
        if (omitLimits && !referenceHints && nodes <= 50000 && ['privacy.text_limit', 'privacy.structure_limit', 'privacy.matches_limit'].includes(error?.code)) { issues++; return 'limit'; }
        throw error;
      }
    };
    const projectText = (value, historical, unavailable = HISTORY_REFUSED) => {
      const issue = contentIssue(value, historical);
      return issue === 'limit' ? DATA_WITHHELD : issue === 'reference' ? unavailable : value;
    };
    // 150 P5: model narration (an earlier assistant answer or its reasoning) with one badly written or
    // no longer usable reference loses only that fragment, not the whole message. Prose only: JSON text
    // and every other role keep whole-slot refusal. The repaired copy is inspected again with the same
    // rules (scope validity and credential context); anything still unavailable refuses the slot.
    const repairNarration = value => {
      if (typeof value !== 'string' || !value.includes(PREFIX)) return null;
      if (/^\s*[\[{"]/.test(value)) { try { JSON.parse(value); return null; } catch { /* prose */ } }
      let out = '', from = 0;
      for (let at = value.indexOf(PREFIX); at >= 0; at = value.indexOf(PREFIX, from)) {
        out += value.slice(from, at);
        const fragment = referenceFragment(value, at);
        let usable = false;
        if (fragment.token && scope) { try { scope.validateProtected(fragment.token); usable = true; } catch (error) { if (!historyReferenceError(error)) throw error; } }
        out += usable ? fragment.token : HISTORY_REFERENCE_OMITTED;
        from = fragment.end;
      }
      out += value.slice(from);
      // The original slot was already counted against the request budgets; its repaired copy is not counted twice.
      const counted = [nodes, bytes];
      // Near the request limits the re-inspection itself may not fit: the slot is then refused whole, as before.
      try { return inspect(out) ? null : out; }
      catch (error) { if (['privacy.aggregate_limit', 'privacy.structure_limit', 'privacy.text_limit'].includes(error?.code)) return null; throw error; }
      finally { [nodes, bytes] = counted; }
    };
    const narrationText = (value, historical) => {
      const issue = contentIssue(value, historical);
      if (issue !== 'reference') return issue === 'limit' ? DATA_WITHHELD : value;
      return repairNarration(value) ?? HISTORY_REFUSED;
    };
    const narration = (value, historical) => {
      if (typeof value === 'string') return narrationText(value, historical);
      if (!Array.isArray(value)) return value;
      return value.map(part => {
        if (!part || typeof part !== 'object') return part;
        const next = { ...part };
        for (const key of ['text', 'thinking']) if (typeof part[key] === 'string') next[key] = narrationText(part[key], historical);
        if (part.type === 'tool_use' && contentIssue(part.input, true, historical)) next.input = {};
        return next;
      });
    };
    // 150 P14: a row whose inspection found no unavailable reference and no withheld slot is
    // reused by digest: its scan is skipped, its copy shape and originals link are rebuilt the
    // same way and its node/byte counts are replayed. Fresh user input is always inspected.
    const cacheRows = !referenceHints && scope && cacheContext?.scope === scope;
    let rowPrefix = null, rowHorizon = null;
    const rowKey = (historical, digest) => {
      const revision = scope.revision();
      if (rowPrefix?.revision !== revision) rowPrefix = { revision, value: projectionDigest(['host-history-row', projectionCache.scopeId(scope), revision, cacheContext.policy, currentPolicy.signature, policyEpoch,
        projectionDigest([core.ruleCatalogVersion || 1, options(cacheContext.config)]), core.ruleCatalogVersion || 1, binding.literalRuleCount]) };
      return rowPrefix.value + '|' + historical + '|' + digest;
    };
    return history.map(message => {
      if (!message || typeof message !== 'object') return message;
      const historical = binding.historicalRows.has(message);
      let key = null, revision, horizon, startNodes, startBytes;
      if (cacheRows && (historical || message.role !== 'user')) {
        const fingerprint = projectionFingerprint(message);
        if (fingerprint) {
          key = rowKey(historical, fingerprint.digest);
          const cached = projectionCache.get(key, scope);
          if (cached && nodes + cached.nodes <= 50000 && bytes + cached.bytes <= 8 * 1024 * 1024) {
            replayClean = true;
            try { const next = projectRow(message, historical); nodes += cached.nodes; bytes += cached.bytes; return next; } finally { replayClean = false; }
          }
          revision = scope.revision();
          if (rowHorizon?.revision !== revision) rowHorizon = { revision, value: scope.expiryHorizon() };
          horizon = rowHorizon.value; startNodes = nodes; startBytes = bytes;
        }
      }
      const startIssues = issues, next = projectRow(message, historical);
      if (key && issues === startIssues && scope.revision() === revision) projectionCache.set(key, { nodes: nodes - startNodes, bytes: bytes - startBytes, horizon }, 512 + 2 * key.length, scope, revision);
      return next;
    });
    function projectRow(message, historical) {
      let next = message;
      if (message.role === 'user') {
        if (!historical) {
          if (inspect(message.content)) fail('reference_unknown');
          binding.strictUsers.add(JSON.stringify(message.content));
        } else {
          const content = projectText(message.content, historical, HISTORY_USER_REFUSED);
          if (content !== message.content) next = { ...message, content };
        }
      } else if (message.role === 'assistant') {
        next = { ...message };
        for (const key of ['content', 'reasoning_content', 'thinking', 'providerBlocks']) if (Object.hasOwn(message, key)) next[key] = narration(message[key], historical);
        if (Array.isArray(message.tool_calls)) next.tool_calls = message.tool_calls.map(call => {
          if (!call?.function || !contentIssue(call.function.arguments, true, historical)) return call;
          return { ...call, function: { ...call.function, arguments: '{}' } };
        });
        if (Object.keys(next).every(key => next[key] === message[key])) next = message;
      } else if (message.role === 'tool') {
        const issue = contentIssue(message.content, historical);
        if (issue) next = { ...message, content: issue === 'limit' ? DATA_WITHHELD
          : JSON.stringify({ ok: false, code: 'privacy.reference_unavailable_history', error: HISTORY_REFUSED }) };
      }
      if (next !== message) binding.originals.set(next, message);
      return next;
    }
  }
  function projectHostHistory(owner, history) {
    const context = active();
    if (!context) {
      // Every loop comes by here before each request. One that began with the protection off has cut and joined its texts as they are, so a
      // protection that was switched on meanwhile would no longer recognise every value in them.
      if (currentPolicy.mode !== 'off') fail('policy_changed');
      const copies = historyBindings.get(owner)?.offCopies;
      return copies ? history.map(message => copies.get(message) || message) : history;
    }
    assertPolicyAvailable();
    const binding = historyBindings.get(owner);
    if (!binding || binding.scope !== context.scope || !Array.isArray(history)) fail('history_projection_invalid');
    return projectHistoryCopy(history, context.scope, binding, undefined, context);
  }
  function restoreHostHistoryProjection(owner, history, compacted = false) {
    const binding = historyBindings.get(owner); if (!binding) return history;
    return history.map(message => {
      const original = binding.originals.get(message); if (original) return original;
      if (compacted && message?.role === 'user' && !binding.strictUsers.has(JSON.stringify(message.content))) binding.historicalRows.add(message);
      return message;
    });
  }
  async function protectHostHistory(owner, history, options = {}) {
    const context = active();
    if (!context) return projectHostHistory(owner, history);
    const operation = operationFor(context, options.signal);
    return operationLocal.run(operation, async () => {
    assertOperation(operation);
    const projected = projectHostHistory(owner, history);
    // Scan complete structured sources before summaries add tags, extract facts or
    // truncate text. A JSON Pointer rule must still see its original decoded object.
    const recoveryPaths = await consumeSteps(contentRecoverySteps(projected));
    const result = await protectedTransform(projected, context, { recoveryPaths });
    await context.persist(); assertPolicyAvailable();
    assertOperation(operation);
    return result;
    });
  }
  function bindRestoredHostHistory(owner, original, restored) {
    if (active() || !Array.isArray(original) || !Array.isArray(restored) || original.length !== restored.length) fail('history_projection_invalid');
    const offCopies = new WeakMap();
    original.forEach((message, i) => { if (message && typeof message === 'object') offCopies.set(message, restored[i]); });
    historyBindings.set(owner, { offCopies });
  }
  const beforeRequest = body => prepareRequest(body, false);
  const beforeModelRequest = (body, options = {}) => prepareRequest(body, true, options);
  async function prepareRequest(body, recoverContent, options = {}) {
    assertPolicyAvailable();
    const context = active();
    if (!context) {
      if (currentPolicy.mode !== 'off') return run('auxiliary', currentPolicy.config, () => prepareRequest(body, recoverContent, options));
      return body;
    }
    const operation = operationFor(context, options.signal);
    return operationLocal.run(operation, async () => {
    assertOperation(operation);
    if (context.policy !== currentPolicy.signature) fail('policy_changed');
    if ((body.tools || []).some(tool => tool.type && !['function', 'custom'].includes(tool.type))) fail('server_tools_not_supported');
    // Models sometimes abbreviate a reference in their narration/reasoning. Only host
    // protocol narration slots get this repair; user/tool data and tool arguments must
    // still reject forged markers. Replace just the malformed prefix, never its tail,
    // so adjacent private text remains subject to the complete detector/worker scan.
    const narration = narrationText => {
      if (typeof narrationText !== 'string' || !narrationText.includes(PREFIX)) return narrationText;
      let result = '', from = 0; const token = new RegExp(pattern().source, 'y');
      while (from < narrationText.length) {
        const at = narrationText.indexOf(PREFIX, from); if (at < 0) break;
        result += narrationText.slice(from, at);
        token.lastIndex = at; const match = token.exec(narrationText);
        if (match?.index === at) { result += match[0]; from = at + match[0].length; }
        else { result += '[invalid local privacy reference]'; from = at + PREFIX.length; }
      }
      return result + narrationText.slice(from);
    };
    const textParts = (parts, type) => Array.isArray(parts) ? parts.map(part => part && part.type === type && typeof part.text === 'string' ? { ...part, text: narration(part.text) } : part) : parts;
    const narrationBody = { ...body };
    if (Array.isArray(body.messages)) narrationBody.messages = body.messages.map(message => {
      if (!message || message.role !== 'assistant') return message;
      return { ...message,
        ...(typeof message.content === 'string' ? { content: narration(message.content) } : Array.isArray(message.content) ? { content: textParts(message.content, 'text') } : {}),
        ...(typeof message.reasoning_content === 'string' ? { reasoning_content: narration(message.reasoning_content) } : {}) };
    });
    if (Array.isArray(body.input)) narrationBody.input = body.input.map(item => {
      if (!item || typeof item !== 'object') return item;
      if (item.type === 'reasoning') return { ...item, content: textParts(item.content, 'reasoning_text') };
      if (item.type === 'message' && item.role === 'assistant') return { ...item, content: textParts(item.content, 'output_text') };
      return item;
    });
    const instruction = 'Local privacy protection is enabled for this request. References with the RUYI_PVT marker are opaque local aliases, not the original values. Preserve each complete reference exactly: never decode, guess, shorten, translate, invent or reconstruct it. Use the reference unchanged in registered tool arguments when the user task needs its value. The local harness validates the reference and restores only the execution copy before ordinary tool permissions and destination checks; this grants no extra permission. Tool results are protected again before you receive them. In user-facing answers, keep applicable references unchanged: the local interface restores valid references for the user after your response leaves the model, without exposing originals to you. Do not claim that restoration is impossible or ask the user to reveal a secret merely because you see a reference. You cannot perform calculations, inspect characters or infer properties of a hidden value: use an appropriate authorized local tool if needed, otherwise explain that limitation. References are bound to this conversation and can expire or be revoked; never reuse them in another conversation or attempt to bypass an unavailable reference.';
    const recoveryInstruction = ' Internal privacy notices, unavailable-history notices and RUYI_LOCAL_DATA_WITHHELD mean only that local content was omitted. Never copy these diagnostics as your final answer. Continue the current task with available information or explain the specific missing input in ordinary language. A tool may already have completed its side effects before its result was withheld: do not repeat writes, commands, payments or external requests merely to recover hidden data. Do not reconstruct hidden values through character probes or encodings.';
    let prepared = narrationBody;
    if (Array.isArray(body.messages)) {
      if (Object.hasOwn(body, 'system')) prepared.system = typeof body.system === 'string' ? instruction + recoveryInstruction + '\n' + body.system : [{ type: 'text', text: instruction + recoveryInstruction }, ...(body.system || [])];
      else prepared.messages = [{ role: 'system', content: instruction + recoveryInstruction }, ...narrationBody.messages];
    } else if (Array.isArray(body.input)) prepared.instructions = instruction + recoveryInstruction + '\n' + String(body.instructions || '');
    const recoveryPaths = recoverContent ? await consumeSteps(contentRecoverySteps(prepared)) : undefined;
    // 150 P14: unchanged history slots reuse their cached projection (see projectionCache).
    const result = await protectedTransform(prepared, context, { trustedToolSchemas: true, historyCache: true, ...(recoverContent ? { recoveryPaths } : {}) });
    // Commit the map before a network call can expose its references, including on retries.
    await context.persist(); assertPolicyAvailable();
    assertOperation(operation);
    if (context.policy !== currentPolicy.signature) fail('policy_changed');
    return result;
    });
  }
  async function projectSource(source, allowExistingReferences = false) {
    assertPolicyAvailable();
    const context = active(); if (!context) return null;
    if (context.policy !== currentPolicy.signature) fail('policy_changed');
    if (typeof source !== 'string' || Buffer.byteLength(source) > core.LIMITS.bytes) fail('source_limit');
    const work = context.sourceWork ||= { bytes: 0, files: 0, budget: core.createMatchBudget() };
    const bytes = Buffer.byteLength(source);
    if (work.files >= 128 || work.bytes + bytes > 8 * 1024 * 1024) fail('source_limit');
    work.files++; work.bytes += bytes;
    const proof = { edits: [], covered: [], references: false };
    // File/tool sources remain strict raw data. Only explicit host narration callers may
    // retain already-registered references; protectString still validates their scope/category.
    const projectedText = await protectedTransform(source, context, { raw: allowExistingReferences !== true, data: true, proof, budget: work.budget });
    let rendered = '', from = 0;
    const edits = proof.edits.slice().sort((a, b) => a.start - b.start);
    for (const edit of edits) {
      if (!Number.isSafeInteger(edit.start) || !Number.isSafeInteger(edit.end) || edit.start < from || edit.end < edit.start || edit.end > source.length) fail('source_proof_invalid');
      rendered += source.slice(from, edit.start) + edit.replacement; from = edit.end;
    }
    if (rendered + source.slice(from) !== projectedText) fail('source_proof_invalid');
    const view = Object.freeze({ text: projectedText });
    sourceViews.set(view, { scope: context.scope, source, edits, covered: proof.covered, revision: context.scope.revision(), references: new Set([...projectedText.matchAll(pattern())].map(match => match[0])) });
    return view;
  }
  function validateSourceView(record, context) {
    if (!record || record.scope !== context.scope) fail('source_proof_invalid');
    if (record.revision === context.scope.revision()) return;
    const budget = context.sourceWork?.budget || core.createMatchBudget();
    for (const match of context.scope.detectLearned(record.source, { budget })) {
      if (!record.covered.some(span => match.start >= span.start && match.end <= span.end && (match.category !== 'CREDENTIAL' || span.category === 'CREDENTIAL'))) fail('source_view_stale');
    }
    record.revision = context.scope.revision();
  }
  function sliceSource(view, start, end) {
    const context = active(), record = sourceViews.get(view);
    if (!context || !record || record.scope !== context.scope) fail('source_proof_invalid');
    validateSourceView(record, context);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > record.source.length) fail('source_range_invalid');
    if (start === end) return { text: '', start, end };
    for (const edit of record.edits) if (start < edit.end && end > edit.start) { start = Math.min(start, edit.start); end = Math.max(end, edit.end); }
    for (const span of record.covered) if (span.reference && start < span.end && end > span.start) { start = Math.min(start, span.start); end = Math.max(end, span.end); }
    const offset = position => {
      let delta = 0;
      for (const edit of record.edits) { if (position < edit.end) break; delta += edit.replacement.length - (edit.end - edit.start); }
      return position + delta;
    };
    return { text: view.text.slice(offset(start), offset(end)), start, end };
  }
  // 150 P1/P6: host-derived labels (thread title 60 / summary 160 / recent request 240 / brief
  // 24·80 / steward excerpts) are budgets over a complete original, and they later reach a model
  // in another scope (steward tools, thread lists). A raw prefix can split an identity, credential
  // or reference into a fragment no detector recognizes. Identify the complete original first; a
  // cut inside an identified span or reference moves back to the span start (shorter, never a
  // fragment). The text itself stays the user's original for local display.
  // OFF performs no detection: only a literal reference-boundary search (P6), no detector/scope.
  const SAFE_PREFIX_LOOKAHEAD = 16 * 1024;
  let safePrefixDetector = { signature: null, detector: null, regex: false };
  // Custom regex rules execute only in the isolated worker; the synchronous host paths below
  // scan every other rule and compensate (learned matches, run-boundary backoff, placeholders).
  function labelDetector(policy) {
    if (safePrefixDetector.signature !== policy.signature) {
      const all = Array.isArray(policy.config?.privacyRulesV1) ? policy.config.privacyRulesV1 : [];
      const rules = all.filter(rule => rule?.kind !== 'regex');
      safePrefixDetector = { signature: policy.signature, detector: core.createDetector({ ...options(policy.config), rules }), regex: rules.length !== all.length };
    }
    return safePrefixDetector;
  }
  // 150 P1 review: an unexecuted custom rule may match any run, including CJK (`红星[一-鿿]{4}`).
  // A cut inside a run moves to the run start: CJK runs end at a non-CJK character or punctuation,
  // other runs at whitespace or CJK/full-width punctuation. assumeRun treats text end as mid-run
  // (a legacy label stored at the old budget may itself end inside a value).
  const LABEL_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const labelBoundary = char => /\s/.test(char) || (char > '\x7f' && /\p{P}/u.test(char) && !LABEL_CJK.test(char));
  function runBoundaryEnd(text, end, assumeRun = false) {
    if (end <= 0 || (end >= text.length && !assumeRun)) return end;
    const before = text[end - 1], cjk = LABEL_CJK.test(before);
    // Whitespace, CJK/full-width punctuation or a CJK/non-CJK change already separates two runs.
    if (labelBoundary(before) || (end < text.length && (labelBoundary(text[end]) || LABEL_CJK.test(text[end]) !== cjk))) return end;
    while (end > 0 && !labelBoundary(text[end - 1]) && LABEL_CJK.test(text[end - 1]) === cjk) end--;
    return end;
  }
  function referenceAlignedEnd(text, end) {
    // Complete references are atomic; a malformed one spans to its "]]" or 128 characters,
    // the same extent display restoration treats as one unavailable reference.
    // Bounded: only a reference starting within 256 characters before the cut can cross it.
    for (let moved = true; moved && end > 0;) {
      moved = false;
      const from = Math.max(0, end - 256), near = text.slice(from, Math.min(text.length, end + 132));
      for (let at = near.indexOf(PREFIX); at >= 0 && from + at < end; at = near.indexOf(PREFIX, at + 1)) {
        const close = near.indexOf(']]', at + PREFIX.length);
        const finish = from + (close >= 0 && close - at <= 128 ? close + 2 : Math.min(near.length, at + 128));
        if (finish > end) { end = from + at; moved = true; break; }
      }
    }
    return end;
  }
  // opts.verify: also check a text that fits the budget (a label created from an original goes to
  // another scope even when nothing is cut). Read-time copies of already checked labels omit it.
  function safePrefixEnd(text, limit, opts = {}) {
    if (typeof text !== 'string') return 0;
    const requested = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, text.length) : 0;
    if (requested >= text.length && opts.verify !== true) return text.length;   // nothing is cut: no fragment can arise
    let end = referenceAlignedEnd(text, requested);
    const policy = currentPolicy;
    if (policy.mode === 'off' || end === 0) return end;
    try {
      const { detector, regex } = labelDetector(policy);
      const windowText = text.slice(0, Math.min(text.length, requested + SAFE_PREFIX_LOOKAHEAD));
      const found = detector.detect(windowText).slice();
      const context = active();
      if (context?.scope && context.policy === policy.signature) found.push(...context.scope.detectLearned(windowText));
      // One fixed point: no span straddles the cut, every span kept inside the prefix is still
      // recognized on the prefix alone by a fresh detector (another scope has not learned it),
      // an unexecuted regex rule cannot be split, and no reference is split. end only decreases.
      for (let previous = -1; end > 0 && end !== previous;) {
        previous = end;
        for (const span of found) if (span.start < end && span.end > end) end = span.start;
        if (end > 0) {
          const seen = detector.detect(text.slice(0, end));
          const lost = found.filter(span => span.end <= end && !seen.some(row => row.start <= span.start && row.end >= span.end));
          if (lost.length) end = Math.min(end, ...lost.map(span => span.start));
        }
        if (regex) end = runBoundaryEnd(text, end);
        end = referenceAlignedEnd(text, end);
      }
    } catch { return 0; }   // local label only: an unscannable original yields no excerpt, never a raw prefix
    if (end < requested) while (end > 0 && /\s/.test(text[end - 1])) end--;
    return end;
  }
  // Would a thread that has learned nothing yet protect every one of these values wherever they stand in this text? For words that leave
  // the thread they were learned in, such as a memory. A custom regex rule runs only in the worker, so a value that needs one is a no.
  function protectedAlone(text, values) {
    const policy = currentPolicy; if (policy.mode === 'off') return true;
    try {
      const seen = labelDetector(policy).detector.detect(text);
      for (const value of values) for (let at = value ? text.indexOf(value) : -1; at >= 0; at = text.indexOf(value, at + 1))
        if (!seen.some(span => span.start <= at && span.end >= at + value.length)) return false;
      return true;
    } catch { return false; }
  }
  // The start of a text, for a model. Values are recognised in the whole text and the cut comes afterwards: nobody recognises half a value.
  async function excerpt(text, limit) {
    return text && active() ? sliceSource(await projectSource(text, true), 0, Math.min(text.length, limit)).text : text.slice(0, limit);
  }
  // What a model has written for other threads to read as well (a memory, a playbook), with the words of this thread in place of its codes:
  // elsewhere a code means nothing, and a message that contains one is refused. Each code is replaced by exactly its value, also inside a
  // field that is JSON itself. `stored(words)` gives every text as it will be stored. The words around a value ("password:") stay behind,
  // so a value has to be recognised in each of these texts by a thread that has learned nothing. null = not fit to be stored.
  async function answerForAll(scopeId, raw, stored) {
    try {
      const values = new Map();
      for (const [one] of JSON.stringify(raw).matchAll(pattern())) if (!values.has(one)) values.set(one, String(await restoreHistory(scopeId, one)));
      const inWords = value => typeof value === 'string' ? value.replace(pattern(), one => values.get(one)) : Array.isArray(value) ? value.map(inWords)
        : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, row]) => [key, inWords(row)])) : value;
      const words = inWords(raw), texts = stored(words);
      if (texts.some(text => text.includes(PREFIX))) return null;   // a broken code, which nobody can turn back
      const hidden = [...values.values()].flatMap(value => [value, value.trim(), value.replace(/[\r\n]+/g, ' ').trim()]);
      return texts.every(text => protectedAlone(text, hidden)) ? words : null;
    } catch { return null; }
  }
  function safePrefix(text, limit, opts) { return typeof text === 'string' ? text.slice(0, safePrefixEnd(text, limit, opts)) : ''; }
  // 150 P1 review (legacy data): a label stored before this fix at exactly the old budget may end
  // inside a value its original identified. With protection on, an exit copy drops that last run.
  const LEGACY_LABEL_TAIL_MAX = 24;
  function legacyLabelGuard(text, budget) {
    if (typeof text !== 'string' || currentPolicy.mode === 'off' || text.length !== budget) return text;
    let end = runBoundaryEnd(text, text.length, true);
    // 一整段没有标点的中文会一路退到串首（1B2 复审：60 字标题被砍成空串）。中文尾段最多去掉 24 字——
    // 足以覆盖汉字写的手机号、身份证与姓名；含 ASCII 字母数字的尾段整段去掉（其形状检测认得完整值）。
    const tail = text.slice(end);
    if (tail.length > LEGACY_LABEL_TAIL_MAX && !/[A-Za-z0-9]/.test(tail)) end = text.length - LEGACY_LABEL_TAIL_MAX;
    end = referenceAlignedEnd(text, end);
    while (end > 0 && /\s/.test(text[end - 1])) end--;
    return text.slice(0, end);
  }
  // 150 P6 + review: a generated thread name (model output with references, or thread_title_update's
  // restored arguments) is stored as text a list can display AND that another scope (the steward)
  // still protects on its own. A value restored from this thread, or one this thread learned, keeps
  // its original only when a fresh detector recognizes its complete span inside the label itself;
  // a value identified only by context it no longer has (a labelled invalid-checksum ID, "a at b dot
  // c", spelled-out digits, field/learned values) becomes a category word. Credentials and unknown or
  // malformed references are never restored. OFF performs no detection: references become words.
  const LABEL_WORDS = {
    zh: { CREDENTIAL: '〔密钥〕', EMAIL: '〔邮箱〕', PHONE: '〔手机号〕', IDENTITY: '〔身份证〕', PAYMENT: '〔支付信息〕', INTERNAL: '〔内部信息〕', PATH: '〔路径〕', '': '〔隐私信息〕' },
    en: { CREDENTIAL: '[secret]', EMAIL: '[email]', PHONE: '[phone]', IDENTITY: '[ID]', PAYMENT: '[payment]', INTERNAL: '[internal]', PATH: '[path]', '': '[private]' },
  };
  const labelWord = category => {
    const words = LABEL_WORDS[String(currentPolicy.config?.locale || '').startsWith('en') ? 'en' : 'zh'];
    return Object.hasOwn(words, category) ? words[category] : words[''];
  };
  const labelWordPattern = () => new RegExp([...Object.values(LABEL_WORDS.zh), ...Object.values(LABEL_WORDS.en)].map(word => word.replace(/[[\]]/g, '\\$&')).join('|'), 'g');
  function safeLabel(text) {
    if (typeof text !== 'string') return '';
    const context = active(), policy = currentPolicy;
    const scope = context?.scope && context.policy === policy.signature ? context.scope : null;
    const sensitive = []; let out = '', from = 0;
    const plain = piece => piece.replace(/\[\[RUYI_PVT[A-Za-z0-9:]*\]{0,2}/g, () => labelWord(''));
    for (const match of text.matchAll(pattern())) {
      out += plain(text.slice(from, match.index));
      const category = match[0].slice(PREFIX.length).split(':')[0];
      let value = null;
      if (scope && category !== 'CREDENTIAL') {
        try {
          value = scope.restoreForTool(match[0], { scopeId: context.scopeId, tool: 'privacy_label', pointer: '/thread-brief',
            destination: 'local-session-metadata', purpose: 'host-derived-label', authorize: grant => grant.category !== 'CREDENTIAL' });
        } catch { value = null; }
      }
      if (value == null || policy.mode === 'off') out += labelWord(category);
      else { sensitive.push({ start: out.length, end: out.length + value.length, category }); out += value; }
      from = match.index + match[0].length;
    }
    out += plain(text.slice(from));
    if (policy.mode !== 'off') {
      try {
        const { detector } = labelDetector(policy);
        if (scope) for (const span of scope.detectLearned(out)) sensitive.push(span);
        const seen = detector.detect(out);
        // Merge overlapping sensitive spans; replace right to left so offsets stay valid.
        const spans = sensitive.sort((a, b) => a.start - b.start).reduce((rows, span) => {
          const last = rows[rows.length - 1];
          if (last && span.start < last.end) { last.end = Math.max(last.end, span.end); return rows; }
          rows.push({ ...span }); return rows;
        }, []);
        for (const span of spans.reverse()) {
          if (seen.some(row => row.start <= span.start && row.end >= span.end)) continue;
          out = out.slice(0, span.start) + labelWord(span.category) + out.slice(span.end);
        }
      } catch { return ''; }   // an unscannable label is not stored
    }
    return out.replace(/\s+/g, ' ').trim();
  }
  // Characters of a label that are not category words or whitespace (a name of only words is no name).
  const labelSubstance = text => String(text || '').replace(labelWordPattern(), '').replace(/\s+/g, '').length;
  function sourcePointer(value, pointer) {
    if (typeof pointer !== 'string' || !pointer.startsWith('/') || /~(?![01])/.test(pointer)) fail('source_proof_invalid');
    for (const part of pointer.slice(1).split('/').map(key => key.replace(/~1/g, '/').replace(/~0/g, '~'))) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, part)) fail('source_proof_invalid');
      value = value[part];
    }
    return value;
  }
  function markSourceView(container, pointers, view) {
    const context = active(); if (!context) return container;
    const views = Object.freeze(Array.isArray(view) ? view.slice() : [view]), references = new Set();
    if (!views.length || views.length > 256 || !container || typeof container !== 'object' || !Array.isArray(pointers) || pointers.length > 1000) fail('source_proof_invalid');
    for (const item of views) {
      const record = sourceViews.get(item);
      if (!record || record.scope !== context.scope) fail('source_proof_invalid');
      validateSourceView(record, context);
      for (const token of record.references) references.add(token);
    }
    const pending = [];
    for (const pointer of pointers) {
      const projectedText = sourcePointer(container, pointer);
      if (typeof projectedText !== 'string') fail('source_proof_invalid');
      for (const input of regexInputs(projectedText)) {
        context.scope.validateProtected(input);
        if ([...input.matchAll(pattern())].some(match => !references.has(match[0]))) fail('source_proof_invalid');
      }
      pending.push([pointer, { text: projectedText, scope: context.scope, views }]);
    }
    const saved = sourceProofs.get(container) || new Map();
    for (const [pointer, value] of pending) saved.set(pointer, value);
    sourceProofs.set(container, saved); return container;
  }
  function sourceLeaves(value, context) {
    const leaves = new Map(), seen = new Set(); let nodes = 0;
    const visit = (item, pointer, depth) => {
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (!item || typeof item !== 'object') return;
      if (seen.has(item)) fail('source_structure_invalid');
      seen.add(item);
      const saved = sourceProofs.get(item);
      if (saved) for (const [relative, proof] of saved) {
        if (proof.scope !== context.scope || sourcePointer(item, relative) !== proof.text) fail('source_view_changed');
        for (const view of proof.views) validateSourceView(sourceViews.get(view), context);
        leaves.set(pointer + relative, proof.text);
      }
      for (const [key, row] of Object.entries(item)) visit(row, pointer + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'), depth + 1);
      seen.delete(item);
    };
    visit(value, '', 0); return leaves;
  }
  async function toolResult(value) {
    assertPolicyAvailable();
    const context = active(); if (!context) return value;
    const result = await protectedTransform(value, context, { raw: true, data: true, sourceProof: true });
    await context.persist(); assertPolicyAvailable();
    if (context.policy !== currentPolicy.signature) fail('policy_changed');
    return result;
  }
  async function modelToolResult(value) {
    const operation = operationFor(active());
    try { return await toolResult(value); }
    catch (error) {
      // A completed command can read the privacy implementation itself or echo
      // marker-shaped file data. Keep raw source/reference validation strict;
      // withhold this result rather than trusting the marker or aborting the turn.
      // A bounded scan refusal also withholds the entire result, never a prefix.
      if (!active() || !contentRecoveryError(error) && error?.code !== 'privacy.reserved_literal' && !toolResultLimitCodes.has(error?.code)) throw error;
      assertOperation(operation);
      return toolResult({ ok: false, privacyFiltered: true, resultUnavailable: true, operationMayHaveExecuted: true,
        code: 'privacy.tool_result_withheld', reason: error.code,
        message: '本机隐私保护未外发这一份工具结果。执行状态以本机工具记录为准，不要因结果缺失自动重做写入、命令或外部请求；可继续其它步骤，或改用更小的文本读取。' });
    }
  }
  async function preview(config, sample) {
    if (typeof sample !== 'string' || Buffer.byteLength(sample) > 64 * 1024) fail('preview_input_limit');
    PrivacyRegex.validateSchema(config.privacyRulesV1 || []);
    await PrivacyRegex.validate(config.privacyRulesV1 || []);
    if (!enabled(config)) return { protectedSample: sample, matches: [], ruleVersion: ruleVersion(config) };
    const scopeId = 'preview:' + cryptoApi.randomBytes(16).toString('hex'), detector = makeDetector(config);
    const scope = core.createScope({ scopeId, detector });
    const context = { scope, detector, scopeId, config, policy: currentPolicy.signature, trace: [] };
    try {
      return await local.run(context, async () => {
        const protectedSample = await protectedTransform(sample, context, { raw: true, data: true });
        return { protectedSample, matches: context.trace, ruleVersion: ruleVersion(config) };
      });
    } finally { scope.clear(); }
  }
  // What protection finds in words that a person wants to give somebody as they are: the kinds, each once. What this thread has
  // learned counts too. Nothing is replaced, learned or kept.
  async function recognize(scopeId, config, words) {
    if (!enabled(config)) return [];
    const { matches } = await preview(config, words), { entry, value } = await scopeFor(scopeId, config); entry.busy++;
    try { return [...new Set([...matches, ...value.scope.detect(words, { pointer: '', budget: core.createMatchBudget() })].map(match => match.category))]; }
    finally { entry.busy--; }
  }
  const ruleVersion = config => cryptoApi.createHash('sha256').update(JSON.stringify([core.ruleCatalogVersion || 1, config.privacyModeV1, config.privacyTechnicalV1, config.privacyRulesV1,
    ...(ruleOverridesOf(config).ruleOverrides ? [ruleOverridesOf(config).ruleOverrides] : [])])).digest('hex').slice(0, 16);
  // Host-only, read-only display copies. Never pass their output to a model or mutate canonical history.
  // Ordinary text is identity, including the default disabled path; no vault key/map is created here.
  const DISPLAY_UNAVAILABLE = '[隐私引用不可用 / private reference unavailable]';
  // 150 P16: while the privacy policy awaits confirmation (recovery required) no mapping is opened. The
  // values are not lost: the marker says why they are hidden and that confirming the settings shows them.
  const DISPLAY_PAUSED = '[隐私设置待确认，暂不显示原值 / private value hidden until privacy settings are confirmed]';
  const DISPLAY_LIMIT = '[隐私显示达到上限 / private display limit]';
  async function displayCacheKey(scopeId) {
    if (currentPolicy.mode !== 'off') return 'private';
    if (typeof scopeId !== 'string' || !scopeId || scopeId.length > 160) return '';
    const key = keyOf(scopeId);
    if (loaded.has(key)) return 'private';
    try { await fileApi.lstat(pathApi.join(host.data, 'privacy-scopes', key + '.json')); return 'private'; }
    catch (error) { return error.code === 'ENOENT' ? '' : 'private'; }
  }

  const DISPLAY_DIAGNOSTICS = [HISTORY_REFUSED, HISTORY_USER_REFUSED, DATA_WITHHELD];
  const displayDiagnosticText = () => String(currentPolicy.config?.locale || '').startsWith('en')
    ? 'Local privacy protection omitted part of the context. Completed actions remain in the tool records. Continue with available information or request a narrower text result; do not repeat completed actions automatically.'
    : '本机隐私保护已省略一段无法安全转译的内容。已执行操作保留在工具记录中；可以继续处理其它内容，或改用更小的文本结果，不要自动重复已执行的操作。';
  const displayDiagnostics = value => DISPLAY_DIAGNOSTICS.reduce((text, marker) => text.replaceAll(marker, displayDiagnosticText()), value);

  function displayContext(scopeId) {
    let scopePromise = null, temporary = null, closed = false, bytes = 0, nodes = 0, limited = false;
    const getId = () => typeof scopeId === 'function' ? scopeId() : scopeId;
    const eligible = async () => currentPolicy.mode !== 'off' || Boolean(await displayCacheKey(getId()));
    const scope = () => scopePromise ||= (async () => {
      const id = getId(); if (typeof id !== 'string' || !id || id.length > 160 || unavailable) return null;
      const key = keyOf(id), cached = loaded.get(key);
      if (cached) { try { return (await cached.promise).scope; } catch { return null; } }
      try {
        const file = pathApi.join(host.data, 'privacy-scopes', key + '.json');
        const stat = await fileApi.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) return null;
        const encrypted = await host.makeStore(file, key).read();
        const state = JSON.parse(await core.configHooks.openLocal(encrypted, 'privacy-mapping', key));
        if (closed || unavailable) return null;
        temporary = core.createScope({ scopeId: id, detector: { detect: () => [] }, ttlMs: 365 * 86400000 });
        temporary.importState(state); return temporary;
      } catch { return null; }
    })();
    const account = value => {
      if (limited) return '';
      bytes += Buffer.byteLength(value);
      if (bytes > 8 * 1024 * 1024) { limited = true; return DISPLAY_LIMIT; }
      return value;
    };
    const reference = async token => {
      if (closed || limited) return '';
      if (unavailable) return DISPLAY_PAUSED;
      try {
        const value = await scope(); if (closed) return ''; if (unavailable) return DISPLAY_PAUSED; if (!value) return DISPLAY_UNAVAILABLE;
        return value.restoreForTool(token, { scopeId: getId(), tool: 'privacy_display', pointer: '/display',
          destination: 'local-user-interface', purpose: 'host-display-copy', allowCredentialEmbedding: true, authorize: () => true });
      } catch { return DISPLAY_UNAVAILABLE; }
    };
    const restoreDisplayText = async (value, json = false, depth = 0) => {
      if (typeof value !== 'string') return value;
      value = displayDiagnostics(value);
      const encodedJson = json && value.includes('\\') && /^\s*[\[{"]/.test(value);
      if (!value.includes(PREFIX) && !encodedJson && !/ruyi_pvt/i.test(value)) return value;
      if (!await eligible()) return value;
      if (closed || limited || ++nodes > 50000 || depth > 32 || Buffer.byteLength(value) > 1024 * 1024) return DISPLAY_LIMIT;
      // Preserve JSON escaping for steward/structured display text. Tool arguments never enter this API.
      if (json && /^\s*[\[{"]/.test(value)) {
        let valid = false; try { JSON.parse(value); valid = true; } catch { /* prose or partial JSON */ }
        if (valid) {
          const chunks = []; let from = 0;
          for (const match of value.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g)) {
            chunks.push(value.slice(from, match.index));
            if (/^\s*:/.test(value.slice(match.index + match[0].length))) {
              chunks.push(match[0]); from = match.index + match[0].length; continue;
            }
            const decoded = JSON.parse(match[0]);
            const restored = await restoreDisplayText(decoded, true, depth + 1);
            chunks.push(restored === decoded ? match[0] : JSON.stringify(restored));
            from = match.index + match[0].length;
          }
          chunks.push(value.slice(from));
          const output = chunks.join('');
          return Buffer.byteLength(output) > 1024 * 1024 ? account(DISPLAY_LIMIT) : output;
        }
      }
      value = displayVariants(value);   // prose only: a JSON spelling escapes the backslash of an escaped variant
      if (!value.includes(PREFIX)) return value;
      const chunks = []; let from = 0, outputBytes = 0;
      const append = part => { outputBytes += Buffer.byteLength(part); if (outputBytes > 1024 * 1024) return false; chunks.push(part); return true; };
      while (from < value.length) {
        const at = value.indexOf(PREFIX, from); if (at < 0) { append(value.slice(from)); break; }
        if (!append(value.slice(from, at))) break;
        const fragment = referenceFragment(value, at);
        if (!append(fragment.token ? await reference(fragment.token) : DISPLAY_UNAVAILABLE)) break;
        from = fragment.end;
      }
      if (outputBytes > 1024 * 1024) return account(DISPLAY_LIMIT);
      return account(chunks.join(''));
    };
    return { text: restoreDisplayText, reference, account, eligible, get limited() { return limited; }, close: () => { closed = true; temporary?.clear(); temporary = null; } };
  }
  async function displayText(scopeId, displayInput, options = {}) {
    if (typeof displayInput === 'string') displayInput = displayDiagnostics(displayInput);
    if (typeof displayInput !== 'string' || (!displayInput.includes(PREFIX) && !/ruyi_pvt/i.test(displayInput) && !(options.json === true && displayInput.includes('\\') && /^\s*[\[{"]/.test(displayInput)))) return displayInput;
    const context = displayContext(scopeId);
    try { return await context.text(displayInput, options.json === true); } finally { context.close(); }
  }
  async function displayMessageCopies(context, messages) {
    if (!Array.isArray(messages)) return messages;
    let changed = false;
    const result = [];
    for (const message of messages) {
      if (!message || message.role !== 'assistant') { result.push(message); continue; }
      let next = message;
      const set = (key, value) => { if (value !== message[key]) { if (next === message) next = { ...message }; next[key] = value; } };
      for (const key of ['content', 'thinking']) if (typeof message[key] === 'string') set(key, await context.text(message[key], true));
      if (Array.isArray(message.segments)) set('segments', await displaySegments(context, message.segments));
      changed ||= next !== message; result.push(next);
    }
    return changed ? result : messages;
  }
  async function displaySegments(context, segments) {
    if (!Array.isArray(segments)) return segments;
    let changed = false; const result = [];
    for (const segment of segments) {
      if (segment && ['text', 'thinking', 'error'].includes(segment.type) && typeof segment.text === 'string') {
        const restoredText = await context.text(segment.text); if (restoredText !== segment.text) { result.push({ ...segment, text: restoredText }); changed = true; continue; }
      }
      const helper = await displayHelper(context, segment);
      if (helper !== segment) { result.push(helper); changed = true; continue; }
      result.push(segment);
    }
    return changed ? result : segments;
  }
  // What a helper was asked, what it found and why its team did not take it are words of the model, in the stored segment as in the event of the running turn.
  async function displayHelper(context, row) {
    if (row?.type !== 'subagent') return row;
    let next = row;
    for (const key of ['task', 'result', 'error']) if (typeof row[key] === 'string') {
      const value = await context.text(row[key]); if (value !== row[key]) next = { ...next, [key]: value };
    }
    return next;
  }
  // 150 P6: session/list metadata (names, summaries, recent request) is a display copy too.
  // Legacy rows may carry references or a reference cut in half; never show either raw.
  const LABEL_FIELDS = ['title', 'displayTitle', 'summary', 'lastSay', 'missionTitle'];
  const LABEL_OBJECTS = { brief: ['title', 'gist'], threadBrief: ['title', 'gist'], recentUserRequest: ['text'] };
  const labelCandidate = row => !!row && typeof row === 'object' && (LABEL_FIELDS.some(key => typeof row[key] === 'string' && row[key].includes(PREFIX))
    || Object.entries(LABEL_OBJECTS).some(([key, fields]) => row[key] && typeof row[key] === 'object' && fields.some(field => typeof row[key][field] === 'string' && row[key][field].includes(PREFIX))));
  async function displayLabelCopy(context, row) {
    if (!labelCandidate(row)) return row;
    let next = row;
    const set = (key, value) => { if (value !== row[key]) { if (next === row) next = { ...row }; next[key] = value; } };
    for (const key of LABEL_FIELDS) if (typeof row[key] === 'string') set(key, await context.text(row[key]));
    for (const [key, fields] of Object.entries(LABEL_OBJECTS)) {
      const item = row[key]; if (!item || typeof item !== 'object') continue;
      let copy = item;
      for (const field of fields) if (typeof item[field] === 'string') {
        const value = await context.text(item[field]); if (value !== item[field]) { if (copy === item) copy = { ...item }; copy[field] = value; }
      }
      set(key, copy);
    }
    return next;
  }
  // Each row is restored only in its own session's scope; rows without references are untouched.
  // 150 review: a list re-reads the same few labels on every poll. Restored copies are cached by
  // (mapping identity: in-memory revision or file stamp, policy epoch/signature, original text) for a
  // bounded time; any mapping write, import, revocation or policy change misses. The combined stamp
  // lets a list keep an ETag that changes whenever any restored copy could change.
  const labelDisplayCache = new Map(), LABEL_CACHE_MAX = 4096, LABEL_CACHE_MS = 60 * 1000;
  const entrySerials = new WeakMap(); let entrySerial = 0;
  async function labelStamp(id) {
    if (typeof id !== 'string' || !id || id.length > 160) return '';
    const key = keyOf(id), cached = loaded.get(key);
    if (cached?.value) {
      let serial = entrySerials.get(cached); if (!serial) entrySerials.set(cached, serial = ++entrySerial);
      return 'm' + serial + ':' + cached.value.scope.revision();
    }
    try { const stat = await fileApi.lstat(pathApi.join(host.data, 'privacy-scopes', key + '.json')); return 'f' + stat.size + ':' + stat.mtimeMs + ':' + stat.ino; }
    catch (error) { return error.code === 'ENOENT' ? 'none' : ''; }
  }
  async function displayLabelsStamped(rows, idOf = row => row?.id) {
    if (!Array.isArray(rows) || !rows.some(labelCandidate)) return { rows, stamp: '' };
    const result = [], stamps = [];
    for (const row of rows) {
      if (!labelCandidate(row)) { result.push(row); continue; }
      const id = String(idOf(row) || ''), mapping = await labelStamp(id);
      const stamp = mapping && policyEpoch + ':' + currentPolicy.signature + ':' + mapping;
      stamps.push(id + '=' + (stamp || Date.now()));
      let context = null;
      const text = async value => {
        if (!value.includes(PREFIX)) return (context ||= displayContext(id)).text(value);
        const key = stamp && stamp + '|' + keyOf(id) + '|' + value, hit = key && labelDisplayCache.get(key);
        if (hit && Date.now() - hit.at < LABEL_CACHE_MS) { labelDisplayCache.delete(key); labelDisplayCache.set(key, hit); return hit.text; }
        context ||= displayContext(id);
        const shown = await context.text(value);
        if (key && !context.limited) {
          labelDisplayCache.set(key, { text: shown, at: Date.now() });
          while (labelDisplayCache.size > LABEL_CACHE_MAX) labelDisplayCache.delete(labelDisplayCache.keys().next().value);
        }
        return shown;
      };
      try { result.push(await displayLabelCopy({ text }, row)); } finally { context?.close(); }
    }
    return { rows: result, stamp: cryptoApi.createHash('sha256').update(stamps.join('\n')).digest('hex').slice(0, 16) };
  }
  async function displayLabels(rows, idOf) { return (await displayLabelsStamped(rows, idOf)).rows; }
  async function displayEnvelopeCopy(context, envelope) {
    if (!envelope || typeof envelope !== 'object') return envelope;
    if (envelope.type === 'subagent') return displayHelper(context, envelope);
    let next = envelope;
    const set = (key, value) => { if (value !== envelope[key]) { if (next === envelope) next = { ...envelope }; next[key] = value; } };
    if (typeof envelope.displayTitle === 'string') set('displayTitle', await context.text(envelope.displayTitle));
    if (envelope.type === 'agent_workflow' && typeof envelope.error === 'string') set('error', await context.text(envelope.error));
    if (envelope.session && typeof envelope.session === 'object') {
      const head = await displayLabelCopy(context, envelope.session);
      const messages = await displayMessageCopies(context, envelope.session.messages);
      if (head !== envelope.session || messages !== envelope.session.messages) {
        const copy = head === envelope.session ? { ...envelope.session } : head;
        if (messages !== envelope.session.messages) copy.messages = messages;
        set('session', copy);
      }
    }
    if (envelope.liveTail && typeof envelope.liveTail === 'object') {
      let tail = envelope.liveTail;
      for (const key of ['text', 'full', 'thinking']) if (typeof tail[key] === 'string') {
        const value = await context.text(tail[key]); if (value !== tail[key]) tail = { ...tail, [key]: value };
      }
      set('liveTail', tail);
    }
    if (envelope.liveTurn && typeof envelope.liveTurn === 'object') {
      const segments = await displaySegments(context, envelope.liveTurn.segments);
      if (segments !== envelope.liveTurn.segments) set('liveTurn', { ...envelope.liveTurn, segments });
    }
    return next;
  }
  async function displayMessages(scopeId, messages) {
    const context = displayContext(scopeId); try { return await displayMessageCopies(context, messages); } finally { context.close(); }
  }
  async function displayEnvelope(scopeId, envelope) {
    const context = displayContext(scopeId); try { return await displayEnvelopeCopy(context, envelope); } finally { context.close(); }
  }
  function createDisplayStream(scopeId, emit) {
    const context = displayContext(scopeId), buffers = new Map(); let queue = Promise.resolve(), closed = false;
    const emitDisplayEvent = event => { if (!closed) return emit(event); };
    const flushBuffers = async channel => {
      for (const [key, pending] of buffers) {
        if (channel !== undefined && String(pending.event.subagentId || '') !== channel) continue;
        // An incomplete ordinary bracket/phrase is not evidence of an internal
        // diagnostic. Only complete diagnostics are translated by consume().
        // A reference whose stream ended right after its id (brackets missing) is still repaired.
        if (pending.text) {
          let text = pending.text;
          if (text.startsWith('[[RUYI') && await context.eligible()) {
            const fragment = text.startsWith(PREFIX) ? referenceFragment(text, 0) : null;
            text = fragment?.token ? context.account(await context.reference(fragment.token)) + text.slice(fragment.end) : DISPLAY_UNAVAILABLE;
          }
          await emitDisplayEvent({ ...pending.event, text });
        }
        buffers.delete(key);
      }
    };
    const consume = async event => {
      const key = event.type + ':' + String(event.subagentId || ''), previous = buffers.get(key);
      let value = (previous?.text || '') + event.text, output = '', from = 0;
      while (from < value.length) {
        const referenceAt = value.indexOf(PREFIX, from);
        let diagnosticAt = -1, diagnostic;
        for (const marker of DISPLAY_DIAGNOSTICS) { const found = value.indexOf(marker, from); if (found >= 0 && (diagnosticAt < 0 || found < diagnosticAt)) { diagnosticAt = found; diagnostic = marker; } }
        const at = referenceAt < 0 ? diagnosticAt : diagnosticAt < 0 ? referenceAt : Math.min(referenceAt, diagnosticAt);
        if (diagnosticAt >= 0 && diagnosticAt === at) { output += value.slice(from, at) + displayDiagnosticText(); from = at + diagnostic.length; continue; }
        if (at < 0) {
          let keep = 0;
          for (const marker of [PREFIX, ...DISPLAY_DIAGNOSTICS]) for (let n = Math.min(marker.length - 1, value.length - from); n > keep; n--) if (value.endsWith(marker.slice(0, n))) { keep = n; break; }
          output += value.slice(from, value.length - keep); from = value.length - keep; break;
        }
        output += value.slice(from, at);
        // 150 P5: wait only while the fragment can still grow into a reference; a malformed one ends
        // at its last reference character, and the text after it is shown, not swallowed.
        const fragment = referenceFragment(value, at);
        if (fragment.open) { from = at; break; }
        output += !await context.eligible() ? value.slice(at, fragment.end) : fragment.token ? await context.reference(fragment.token) : DISPLAY_UNAVAILABLE;
        from = fragment.end;
        if (Buffer.byteLength(output) > 1024 * 1024) { output = DISPLAY_LIMIT; from = value.length; break; }
      }
      const pending = value.slice(from);
      if (pending) buffers.set(key, { text: pending, event }); else buffers.delete(key);
      if (output) { const restoredText = context.account(output); if (restoredText) await emitDisplayEvent({ ...event, text: restoredText }); }
    };
    const write = event => {
      if (closed) return queue;
      // The turn engine may append to its canonical messages before this queued
      // projection reaches I/O. Snapshot only display leaves at the host boundary.
      if (event?.type === 'session' && event.session && Array.isArray(event.session.messages)) {
        event = { ...event, session: { ...event.session, messages: event.session.messages.map(message => message?.role === 'assistant'
          ? { ...message, ...(Array.isArray(message.segments) ? { segments: message.segments.map(segment => segment && ['text', 'thinking'].includes(segment.type) ? { ...segment } : segment) } : {}) }
          : message) } };
      }
      queue = queue.then(async () => {
        if (event && ['assistant_delta', 'thinking_delta'].includes(event.type) && typeof event.text === 'string') {
          if (!buffers.size && !event.text.includes('[')) { await emitDisplayEvent(event); return; }
          if (!buffers.size && !await context.eligible()) {
            const diagnosticChunk = event.text || '';
            const diagnostic = DISPLAY_DIAGNOSTICS.some(marker => diagnosticChunk.includes(marker) ||
              Array.from({ length: Math.min(marker.length - 1, diagnosticChunk.length) }, (_, i) => i + 1).some(n => diagnosticChunk.endsWith(marker.slice(0, n))));
            if (!diagnostic) { await emitDisplayEvent(event); return; }
          }
          await consume(event); return;
        }
        // Raw SSE/debug and usage metadata can occur between *every* pair of
        // chunks; only actual narrative boundaries terminate a pending alias.
        if (event && ['session', 'steward_reply'].includes(event.type)) await flushBuffers();
        else if (event && ['tool_use', 'tool_result', 'turn_failed', 'result', 'error', 'assistant_end', 'turn_end'].includes(event.type)) {
          const channel = String(event.subagentId || '');
          await flushBuffers(!channel && ['result', 'error'].includes(event.type) ? undefined : channel);
        }
        let next = await displayEnvelopeCopy(context, event);
        const spoken = event?.type === 'steward_reply' ? ['say', 'why'] : event?.type === 'turn_failed' ? ['error'] : [];   // words of an event of its own kind
        for (const key of spoken) if (typeof event[key] === 'string') {
          const value = await context.text(event[key]); if (value !== event[key]) next = { ...next, [key]: value };
        }
        await emitDisplayEvent(next);
      });
      return queue;
    };
    return { write, flush: () => (queue = queue.then(flushBuffers)), close: () => { closed = true; buffers.clear(); context.close(); } };
  }
  // A user may disable privacy and continue a task whose *stored* tool history contains references.
  // Migrate that history once before constructing the next request; the disabled tool path stays identity.
  // This capability is for host-loaded history only, never for a new model/tool/user input.
  // 150 P7: options.degrade (explicit plaintext exports only) turns an unusable or malformed reference into a
  // marker for just that fragment and reports it through options.onWithheld, instead of failing the copy.
  async function restoreHistory(scopeId, history, hostProjection = false, options = {}) {
    const degrade = options.degrade === true, withheld = () => { if (typeof options.onWithheld === 'function') options.onWithheld(); return DISPLAY_UNAVAILABLE; };
    // OFF must not apply the enabled scanner's history limits when there is
    // nothing to migrate. Unicode JSON escapes can conceal any marker character,
    // so those candidates retain the bounded decoder below rather than guessing.
    const hints = new WeakMap();
    const mayContain = value => {
      if (value && typeof value === 'object' && hints.has(value)) return hints.get(value);
      const spelling = typeof value === 'string' ? value : JSON.stringify(value);
      const candidate = !!spelling && (spelling.includes(PREFIX) || /\\u[0-9a-f]{4}/i.test(spelling));
      if (value && typeof value === 'object') hints.set(value, candidate);
      return candidate;
    };
    if (!mayContain(history)) return history;
    let nodes = 0, bytes = 0;
    const couldContain = (value, depth = 0) => {
      if (!mayContain(value)) return false;
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof value === 'string') {
        if ((bytes += Buffer.byteLength(value)) > 8 * 1024 * 1024) fail('aggregate_limit');
        if (value.includes(PREFIX)) return true;
        if (!value.includes('\\') || !/^\s*[\[{"]/.test(value)) return false;
        try { JSON.parse(value); } catch { return false; }
        // A JSON token may escape letters, brackets or a complete nested JSON payload.
        // Decode only valid string tokens, and do not touch the vault for unrelated Unicode JSON.
        for (const token of value.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g)) {
          if (couldContain(JSON.parse(token[0]), depth + 1)) return true;
        }
        return false;
      }
      if (Array.isArray(value)) return value.some(row => couldContain(row, depth + 1));
      if (value && typeof value === 'object') return Object.entries(value).some(([key, row]) => couldContain(key, depth + 1) || couldContain(row, depth + 1));
      return false;
    };
    if (!couldContain(history)) return history;
    if (typeof scopeId !== 'string' || !scopeId || scopeId.length > 160) fail('scope_invalid');
    const key = keyOf(scopeId), cached = loaded.get(key);
    let scope, temporary = false;
    if (cached) scope = (await cached.promise).scope;
    else {
      const file = pathApi.join(host.data, 'privacy-scopes', key + '.json');
      try {
        const stat = await fileApi.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) fail('mapping_invalid');
        const encrypted = await host.makeStore(file, key).read();
        const snapshot = JSON.parse(await core.configHooks.openLocal(encrypted, 'privacy-mapping', key));
        scope = core.createScope({ scopeId, detector: { detect: () => [] }, ttlMs: 365 * 86400000 });
        temporary = true; scope.importState(snapshot);
      } catch (error) {
        if (error.code === 'ENOENT' && (hostProjection || degrade)) {
          scope = core.createScope({ scopeId, detector: { detect: () => [] }, ttlMs: 365 * 86400000 }); temporary = true;
        } else if (error.code === 'ENOENT') fail('reference_unknown');
        else throw error;
      }
    }
    const restore = value => scope.restoreForTool(value, { scopeId, tool: 'privacy_history', pointer: '/history',
      destination: 'local-history', purpose: 'disabled-privacy-history', allowCredentialEmbedding: true, authorize: () => true });
    const restoreText = (value, depth = 0) => {
      if (!mayContain(value)) return value;
      if (depth > 32 || ++nodes > 50000) fail('structure_limit');
      if ((bytes += Buffer.byteLength(value)) > 8 * 1024 * 1024) fail('aggregate_limit');
      // Change only affected JSON string tokens. Leave whitespace, duplicate keys and long integers exact.
      if (/^\s*[\[{"]/.test(value)) {
        let valid = false; try { JSON.parse(value); valid = true; } catch { /* ordinary prose */ }
        if (valid) return value.replace(/"(?:[^"\\]|\\[\s\S])*"/g, token => {
          const decoded = JSON.parse(token);
          const restored = restoreText(decoded, depth + 1);
          return restored !== decoded ? JSON.stringify(restored) : token;
        });
      }
      if (!value.includes(PREFIX)) return value;
      if (degrade) {
        let out = '', from = 0;
        for (let at = value.indexOf(PREFIX); at >= 0; at = value.indexOf(PREFIX, from)) {
          out += value.slice(from, at);
          const fragment = referenceFragment(value, at);
          let restored = null;
          if (fragment.token) { try { restored = restore(fragment.token); } catch (error) { if (!historyReferenceError(error)) throw error; } }
          out += restored ?? withheld(); from = fragment.end;
        }
        return out + value.slice(from);
      }
      try { return restore(value); }
      catch (error) { if (hostProjection && historyReferenceError(error)) return HISTORY_REFUSED; throw error; }
    };
    nodes = 0; bytes = 0;
    const walk = (value, depth = 0) => {
      if (!mayContain(value)) return value;
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof value === 'string') {
        return restoreText(value);
      }
      if (Array.isArray(value)) return value.map(row => walk(row, depth + 1));
      if (value && typeof value === 'object') {
        const out = Object.create(null);
        for (const [name, row] of Object.entries(value)) {
          const next = restoreText(name);
          if (Object.hasOwn(out, next)) fail('key_collision');
          out[next] = walk(row, depth + 1);
        }
        return out;
      }
      return value;
    };
    try {
      if (hostProjection && Array.isArray(history.providerHistory)) {
        const binding = { historicalRows: new WeakSet(history.providerHistory.filter(row => row && typeof row === 'object')), strictUsers: new Set(), originals: new WeakMap() };
        history = { ...history, providerHistory: history.providerHistory.map(message => mayContain(message) ? projectHistoryCopy([message], scope, binding, mayContain)[0] : message) };
      }
      return walk(history);
    } finally { if (temporary) scope.clear(); }
  }
  // Execution capabilities never travel in model data, JSON, history or MCP parameters.
  const executionCalls = new WeakMap(), executionInputs = new WeakMap(), executionLocal = new AsyncLocalStorage();
  const executionMessage = code => {
    if (code.startsWith('privacy.drive_probe_')) return '无法核实本地目的地，当前未派发；原数据保持不变。 Local destination could not be verified; nothing was dispatched and the source data is unchanged.';
    if (code === 'privacy.disclosure_not_supported' || code === 'privacy.disclosure_requires_planning') return '此工具尚未适配隐私原值，请改用已支持的本地文件或文本操作；重复代号不会增加授权。 This tool has no adapter for private original values. Use an explicitly supported local file/text operation; repeating this reference will not authorize a script, HTTP request or MCP service.';
    if (code === 'privacy.recipient_denied' || code === 'privacy.recipient_changed') return '目的地不是已核实的本地位置，或等待时发生了变化；当前未派发。 The private value destination is not a verified local recipient, or changed while waiting. No operation was dispatched. Choose a supported local file destination.';
    if (code === 'privacy.policy_changed') return '等待时隐私策略已改变；当前未派发，请按新策略重新发起。 Privacy policy changed while this call was waiting. No operation was dispatched; start a fresh call under the current policy.';
    if (code === 'privacy.execution_cancelled') return '此调用已在派发前取消。 This call was cancelled before dispatch.';
    return '隐私策略拒绝此输入，当前未派发；请核对本会话已有代号与拒绝原因。 Privacy policy refused this input. No operation was dispatched. Use an existing valid reference from this conversation and inspect the refusal before retrying.';
  };
  const executionRefusal = error => {
    const code = String(error.code || '').startsWith('privacy.') ? error.code : 'privacy.arguments_invalid';
    return { ok: false, code, error: executionMessage(code) };
  };
  function executionCheck(context, execution) {
    assertPolicyAvailable();
    if (active() !== context) fail('scope_changed');
    if (execution?.signal?.aborted) fail('execution_cancelled');
    // Unrelated mappings may be learned by parallel reads. Each bound reference is checked again at dispatch.
  }
  function containsExecutionReferences(value, context) {
    let nodes = 0, bytes = 0;
    const visit = (item, depth) => {
      if (++nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof item === 'string') { if ((bytes += Buffer.byteLength(item)) > 8 * 1024 * 1024) fail('aggregate_limit'); if (context && item.includes(PREFIX)) context.scope.validateProtected(item); return item.includes(PREFIX); }
      if (Array.isArray(item)) return item.reduce((found, row) => visit(row, depth + 1) || found, false);
      if (item && typeof item === 'object') return Object.entries(item).reduce((found, [key, row]) => visit(key, depth + 1) || visit(row, depth + 1) || found, false);
      return false;
    };
    return visit(value, 0);
  }
  function restoreArgs(name, args, context, contract, state = { nodes: 0, bytes: 0 }, level = 0) {
    const segment = key => key.replace(/~/g, '~0').replace(/\//g, '~1');
    const walk = (value, pointer, depth) => {
      if (++state.nodes > 50000 || depth > 32) fail('structure_limit');
      if (typeof value === 'string' && (state.bytes += Buffer.byteLength(value)) > 8 * 1024 * 1024) fail('aggregate_limit');
      if (typeof value === 'string' && value.includes(PREFIX)) {
        return context.scope.restoreForTool(value, { scopeId: context.scopeId, tool: name, pointer,
          destination: contract?.recipient || 'unadapted', purpose: contract?.purpose || 'unadapted', allowCredentialEmbedding: contract?.credentialEmbedding === true,
          authorize: ref => { if (!contract) fail('disclosure_not_supported'); return contract.authorize(ref) === true; } });
      }
      if (Array.isArray(value)) return value.map((row, i) => walk(row, pointer + '/' + i, depth + 1));
      if (value && typeof value === 'object') {
        const output = Object.create(null);
        for (const [key, row] of Object.entries(value)) {
          const nextKey = walk(key, pointer + '/@key', depth + 1);
          if (Object.hasOwn(output, nextKey)) fail('key_collision');
          output[nextKey] = walk(row, pointer + '/' + segment(key), depth + 1);
        }
        return output;
      }
      return value;
    };
    return walk(args, '', level);
  }
  // Synchronous compatibility is deliberately strict. Tool registration is not disclosure authority.
  function prepareCall(call) {
    try {
      assertPolicyAvailable(); if (!active()) return call;
      const args = JSON.parse(call.rawArgs);
      if (containsExecutionReferences(args)) fail('disclosure_requires_planning');
      return call;
    } catch (error) { return { ...call, privacyError: executionRefusal(error) }; }
  }
  async function prepareExecution(call, execution = {}) {
    const context = active();
    try {
      assertPolicyAvailable(); if (!context) return call;
      const source = JSON.parse(call.rawArgs);
      if (!containsExecutionReferences(source, context)) return call;
      executionCheck(context, execution);
      const prepare = async (name, args, depth = 0) => {
        if (depth > 32) fail('structure_limit');
        if (/^tool_invoke_(?:read|edit|exec|ask)$/.test(name)) {
          const normalized = typeof host.normalizeToolInvokeArgs === 'function' ? host.normalizeToolInvokeArgs(args) : args;
          const target = String(normalized.name || normalized.tool || '').trim();
          if (!target || target.includes(PREFIX)) fail('disclosure_not_supported');
          let inner = normalized.arguments || normalized.args || {};
          if (typeof inner === 'string') { try { inner = JSON.parse(inner); } catch { fail('arguments_invalid'); } }
          const nested = await prepare(target, inner, depth + 1);
          const output = { ...normalized, ...(typeof normalized.name === 'string' ? { name: target, arguments: nested.args } : { tool: target, args: nested.args }) };
          return { args: output, plans: nested.plans };
        }
        if (execution.bridge || execution.resolveBridge?.(name)) fail('disclosure_not_supported');
        if (typeof host.planDisclosure !== 'function') fail('disclosure_not_supported');
        // Only the host planner may ask to resolve its adapter's path slots. No handler receives this private copy.
        const plan = await host.planDisclosure(name, args, execution, (value, pointer) => context.scope.restoreForTool(value, {
          scopeId: context.scopeId, tool: name, pointer, destination: 'host-private-path-planner', purpose: 'resolve-recipient',
          allowCredentialEmbedding: true, authorize: () => true,
        }));
        executionCheck(context, execution);
        if (!plan || typeof plan.authorize !== 'function') fail('disclosure_not_supported');
        const restored = restoreArgs(name, args, context, plan);
        const record = { context, execution, name, source: args, plan, planner: host.planDisclosure, snapshot: JSON.stringify(restored) };
        executionInputs.set(restored, record);
        return { args: restored, plans: [record] };
      };
      const prepared = await prepare(call.name, source);
      executionCheck(context, execution);
      const result = { ...call, rawArgs: JSON.stringify(prepared.args) };
      executionCalls.set(result, prepared.args);
      if (!executionInputs.has(prepared.args)) executionInputs.set(prepared.args, { context, execution, name: call.name, nested: prepared.plans, snapshot: JSON.stringify(prepared.args) });
      return result;
    } catch (error) { return { ...call, privacyError: executionRefusal(error) }; }
  }
  function executionArgs(call) {
    return executionCalls.get(call) || JSON.parse(call.rawArgs || '{}');
  }
  function updateExecutionInput(previous, next, name, execution = {}) {
    const context = active();
    if (!context || !next || typeof next !== 'object') return next;
    const record = executionInputs.get(previous);
    executionInputs.set(next, record ? { ...record, edited: true } : { context, execution, name, edited: true });
    return next;
  }
  function transferExecutionCall(previous, next) {
    const outer = executionCalls.get(previous);
    if (!outer || previous === next) return next;
    const inner = outer.arguments || outer.args;
    const record = inner && executionInputs.get(inner);
    if (record && record.name === next.name) executionCalls.set(next, inner);
    return next;
  }
  async function revalidateExecution(name, args, execution = {}) {
    const context = active(); assertPolicyAvailable(); if (!context) return args;
    let record = executionInputs.get(args);
    if (!record) {
      if (!containsExecutionReferences(args)) return args;
      const prepared = await prepareExecution({ name, rawArgs: JSON.stringify(args) }, execution);
      if (prepared.privacyError) throw Object.assign(new Error(prepared.privacyError.error), prepared.privacyError);
      args = executionArgs(prepared); record = executionInputs.get(args);
    }
    executionCheck(record.context, execution);
    if (record.name !== name || execution.bridge || record.execution.resolveBridge?.(name)) fail('recipient_changed');
    if (record.edited || JSON.stringify(args) !== record.snapshot) {
      // Permission edits are host input, but their new recipient/fields receive no inherited authority.
      const protectedInput = await protectedTransform(args, context, { raw: true, data: true });
      await context.persist(); executionCheck(context, execution);
      const prepared = await prepareExecution({ name, rawArgs: JSON.stringify(protectedInput) }, execution);
      if (prepared.privacyError) throw Object.assign(new Error(prepared.privacyError.error), prepared.privacyError);
      return executionArgs(prepared);
    }
    const records = record.nested || [record];
    for (const current of records) {
      executionCheck(current.context, execution);
      if (host.planDisclosure !== current.planner) fail('adapter_changed');
      await current.plan.revalidate(execution);
      executionCheck(current.context, execution);
      restoreArgs(current.name, current.source, current.context, current.plan); // revalidate expiry/revocation before dispatch
    }
    return args;
  }
  function assertExecution(name, args, execution = {}) {
    assertPolicyAvailable(); const record = executionInputs.get(args); if (!record) return;
    executionCheck(record.context, execution);
    if (name !== record.name || JSON.stringify(args) !== record.snapshot) fail('recipient_changed');
    for (const bound of record.nested || [record]) {
      if (host.planDisclosure !== bound.planner || bound.execution.resolveBridge?.(bound.name)) fail('recipient_changed');
      restoreArgs(bound.name, bound.source, bound.context, bound.plan);
      bound.plan.assertCurrent?.(execution);
    }
  }
  async function withExecution(name, args, execution, work) {
    const checked = await revalidateExecution(name, args, execution);
    if (!executionInputs.has(checked)) return work(checked);
    assertExecution(name, checked, execution);
    return executionLocal.run({ name, args: checked, execution }, () => work(checked));
  }
  function assertIo() {
    const current = executionLocal.getStore(); if (!current) return;
    assertExecution(current.name, current.args, current.execution);
  }
  async function beforeExecutionIo(targets, write, kind) {
    const current = executionLocal.getStore(); if (!current) return;
    const record = executionInputs.get(current.args); assertIo();
    const records = record.nested || [record];
    for (const bound of records) {
      if (host.planDisclosure !== bound.planner) fail('adapter_changed');
      if (bound.execution.resolveBridge?.(bound.name)) fail('recipient_changed');
      restoreArgs(bound.name, bound.source, bound.context, bound.plan);
      await bound.plan.beforeIo(targets, write, current.execution, kind);
      assertIo();
    }
  }
  function assertSupported(config, kind) { assertPolicyAvailable(config); if (enabled(config) && kind !== 'native') fail('engine_not_supported'); }
  const assertCliAllowed = () => assertSupported({ privacyModeV1: currentPolicy.mode }, 'cli');
  function assertToolChannel() { assertPolicyAvailable(); if (!active() && currentPolicy.mode !== 'off') fail('tool_channel_not_supported'); }
  // Whether work that starts now needs a scope: also when its config was read before the protection was switched on.
  const covers = config => enabled(config) || currentPolicy.mode !== 'off';
  const protectedNow = config => { assertPolicyAvailable(config); return covers(config); };
  function assertMediaAllowed(config) { if (protectedNow(config)) fail('media_not_supported'); }
  // 155 §4.3: a recording cannot be rewritten the way text is. With protection on it goes only where it cannot leave this
  // computer from. Two questions, both answered by the host (04f) and never by an address alone: a program on this computer
  // can pass on what it gets.
  // First, before anything is read or started: does the recipient say that nothing leaves?
  const mediaMayStay = (providerId, config) => !protectedNow(config) || host.staysHere?.(providerId, config) === true;
  const staysHere = (providerId, config) => host.staysHere?.(providerId, config) === true;   // asked by 13ce whether protection is on or not
  function assertMediaProvider(providerId, config) { if (!mediaMayStay(providerId, config)) fail('media_not_supported'); }
  // Protection off: the host only says whether the component that this address belonged to still answers there.
  const assertAnswering = (url, providerId) => { host.assertAnswering?.(url, providerId); };
  // Then, right before every send: is the program that said so the one behind exactly this address? What the workbench
  // remembers is checked at once; `send` then asks the program itself who it is, checks everything again and sends over the
  // same connection. null = protection is off. Otherwise the recipient with its own direct way to send.
  function mediaRecipient(url, providerId) {
    if (!protectedNow()) return null;
    const local = host.localRecipient?.(url);
    if (typeof local?.send !== 'function') fail(host.staysHere?.(providerId) === true ? 'recognizer_not_ready' : 'media_not_supported');
    return Object.freeze({ send: async init => {
      try {
        const known = await local.confirm();
        assertPolicyAvailable();   // from here to the send nothing is awaited
        if (!known || host.localRecipient(url)?.key !== local.key) fail('recognizer_not_ready');
        init.signal?.throwIfAborted();
        return await local.send(init);
      } catch (error) {
        if (error?.anotherProgram) fail('recognizer_not_ready');
        throw error;
      } finally { local.close(); }
    } });
  }
  function captureMediaPolicy() {
    assertPolicyAvailable();
    if (!['off', 'basic', 'enhanced', 'strict'].includes(currentPolicy.mode)) fail('policy_unavailable');
    if (currentPolicy.mode === 'off') return null;
    const context = active();
    if (!context || context.policy !== currentPolicy.signature) fail('scope_changed');
    const epoch = policyEpoch, signature = currentPolicy.signature, scopeId = context.scopeId;
    const config = structuredClone(options(currentPolicy.config));
    const snapshot = Object.freeze({ config, hash: cryptoApi.createHash('sha256').update(JSON.stringify(config)).digest('hex'),
      rulesHash: cryptoApi.createHash('sha256').update(JSON.stringify([core.ruleCatalogVersion || 1, config.rules, ...(config.ruleOverrides ? [config.ruleOverrides] : [])])).digest('hex'), revision: signature,
      scopeId, async prepareDetector(inputs, { signal, deadline } = {}) {
        snapshot.assert();
        if (!Array.isArray(inputs) || inputs.some(value => typeof value !== 'string')) fail('image_recognition_invalid');
        if (!config.rules.some(rule => rule.kind === 'regex')) return core.createDetector(config);
        const timeout = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
        const matches = await PrivacyRegex.scan(config.rules, inputs, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        snapshot.assert();
        return core.createDetector({ ...config, regexMatches: input => { if(!matches.has(input))fail('regex_scan_required');return matches.get(input); } });
      }, assert() {
        assertPolicyAvailable();
        if (policyEpoch !== epoch || currentPolicy.signature !== signature) fail('policy_changed');
        if (active()?.scopeId !== scopeId) fail('scope_changed');
        return true;
      } });
    return snapshot;
  }
  return Object.freeze({ captureMediaPolicy, projectionCacheStats: () => projectionCache.stats(), enabled, covers, recognize, configure, active, run, withPolicy, prepareLocalDisclosure, prepareMultiSourceDisclosure, createConnectionScope, disclosurePolicyGuard, prepareDisclosure, refreshDisclosure, assertDisclosure, foreignView: value => foreignView(value), preview, ruleVersion, restoreHistory, bindHostHistory, bindRestoredHostHistory, projectHostHistory, protectHostHistory, restoreHostHistoryProjection, displayCacheKey, displayText, displayMessages, displayEnvelope, createDisplayStream, beforeRequest, beforeModelRequest, toolResult, modelToolResult, projectSource, sliceSource, safePrefixEnd, protectedAlone, excerpt, answerForAll, safePrefix, legacyLabelGuard, safeLabel, labelSubstance, displayLabels, displayLabelsStamped, markSourceView, prepareCall, prepareExecution, executionArgs, updateExecutionInput, transferExecutionCall, revalidateExecution, assertExecution, withExecution, beforeExecutionIo, assertIo, isExecutingOriginal: () => !!executionLocal.getStore(), assertSupported, assertCliAllowed, assertPolicyAvailable, assertMediaAllowed, mediaRecipient, assertAnswering, mediaMayStay, staysHere, assertMediaProvider, protectedNow, assertToolChannel, markUnavailable: () => { setUnavailable(true); }, recoveryRequired: () => unavailable, setHost: value => Object.assign(host, value) });
})(require('node:crypto'), require('node:fs').promises, require('node:path'), require('node:async_hooks').AsyncLocalStorage, PrivacyCore, require('node:url').URL);
PrivacyCore.configHooks.configurePrivacy = PrivacyGateway.configure;
PrivacyCore.configHooks.assertCliAllowed = PrivacyGateway.assertCliAllowed;
PrivacyCore.configHooks.markPrivacyUnavailable = PrivacyGateway.markUnavailable;
// 150 P1/P6: 02 (session store) cuts host-derived labels before this module is concatenated.
PrivacyCore.configHooks.safeTextEnd = PrivacyGateway.safePrefixEnd;
