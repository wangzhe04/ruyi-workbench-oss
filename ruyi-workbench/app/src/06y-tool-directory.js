// Tool directory. A provider turn starts with a short list of every enabled tool name (built-in, MCP and
// HyperLink alike) in the stable prompt, so nothing has to be searched for by name. Two tools stay in the
// request: tool_open shows how to use a tool, tool_call runs it. Neither changes the schemas of the request, which
// sit in front of the conversation: changing them makes the provider read all of it again at full price.
// Schemas are therefore only added while the conversation is short, or after a compaction rewrote it anyway.
// Filled by 12, so that this module stays outside the ring of modules that need each other.
const ToolDirectoryHooks = {};
const TOOL_CALL_NAME = 'tool_call';
const TOOL_OPEN_NAME = 'tool_open';
// Tokens of conversation behind the schemas. Below this, reading them again costs less than the detour through tool_call.
const TOOL_LOAD_CHEAP_TOKENS = 4000;
const TOOL_OPEN_MAX = 8;
const TOOL_OPEN_SCHEMA_CHARS = 6000;
const TOOL_DIRECTORY_SERVER_NAMES = 200;
const TOOL_DIRECTORY_CHARS = 9000;
// What a pack brings when the words of the user suggest it. The other members stay in the directory.
// A pack that is not listed here comes whole.
const TOOL_PACK_FRONT = Object.freeze({
  files_read: ['file_read', 'file_list', 'file_search', 'glob'],
  files_write: ['file_write', 'file_edit'],
  code: [],
  shell: ['powershell_run', 'script_run', 'shell_start', 'shell_poll'],
  web: ['web_search', 'web_fetch'],
  integrations: ['mcp_list'],
  memory: ['threads_search', 'thread_read'],
});

// Words that name the operation itself bring its tools at once. That saves the step of opening them.
const TOOL_WORDS = Object.freeze([
  [/移动|移到|移进|挪|改名|重命名|复制|拷贝|备份|删|清理|整理|归类|\b(?:move|rename|copy|delete|remove|tidy)\b/i, ['file_move', 'file_copy', 'file_delete']],
  [/\bgit\b|提交|仓库|\b(?:commits?|diff|branch|repo)\b/i, ['git_status', 'git_diff', 'git_log']],
  [/撤销|回滚|检查点|\b(?:undo|roll ?back|checkpoint)\b/i, ['checkpoint_list']],
  [/数据质量|空值|离群|异常值|\b(?:data quality|outliers?)\b/i, ['data_profile']],
]);
function toolsNamedByWords(message) {
  return TOOL_WORDS.filter(([words]) => words.test(String(message || ''))).flatMap(([, names]) => names);
}

function toolDirectoryMetaSchemas() {
  return [
    {
      name: TOOL_OPEN_NAME,
      description: 'Show how to use tools from the tool directory: description and parameters. Give names when you know them (several at once), otherwise need. One call is enough, do not search again.',
      inputSchema: { type: 'object', properties: {
        names: { type: 'array', items: { type: 'string' }, description: 'Tool names from the directory, up to 8. The server prefix may be left out.' },
        need: { type: 'string', description: 'What you want to do, in a few words, when no name fits.' },
        server: { type: 'string', description: 'List all tools of one MCP server with a short description.' },
      } },
    },
    {
      name: TOOL_CALL_NAME,
      description: 'Run a tool from the tool directory that is not among your own tools. A wrong name or wrong arguments return the right ones.',
      inputSchema: { type: 'object', properties: {
        name: { type: 'string', description: 'Tool name from the directory.' },
        arguments: { type: 'object', description: 'The parameters of that tool.' },
      }, required: ['name'] },
    },
  ];
}

// file-read, file.read and File_Read are one name to resolveToolName.
const flatToolName = v => String(v).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function toolShortName(item, bridgedRoute) {
  const bridge = item && item.bridged ? ToolDirectoryHooks.resolveBridge(bridgedRoute || {}, item.name) : null;
  // A built-in tool of the same name, in any spelling, would answer to the short one.
  const flat = bridge && bridge.toolName ? flatToolName(bridge.toolName) : '';
  return flat && item.name.endsWith(bridge.toolName) && flat !== TOOL_CALL_NAME && flat !== TOOL_OPEN_NAME
    && !ToolDirectoryHooks.isNativeToolName(flat) ? bridge.toolName : String(item && item.name || '');
}

// Exact name, the name without its server prefix, or the same name in another spelling.
// Never guesses between two tools: near lists them.
function resolveToolName(catalog, bridgedRoute, wanted) {
  const name = String(wanted || '').trim();
  if (!name) return { near: [] };
  const rows = catalog || [];
  const exact = rows.find(x => x.name === name);
  if (exact) return { item: exact };
  const flat = flatToolName, key = flat(name.replace(/^mcp__/, ''));
  if (key) {
    const same = rows.filter(x => flat(x.name) === key);
    if (same.length === 1) return { item: same[0] };
    const short = rows.filter(x => flat(toolShortName(x, bridgedRoute)) === key);
    const native = short.filter(x => !x.bridged);
    if (native.length === 1) return { item: native[0] };
    if (short.length === 1) return { item: short[0] };
    if (short.length > 1) return { near: short.slice(0, 5) };
    // A server prefix the model made up around a real name.
    const tail = rows.filter(x => { const s = flat(toolShortName(x, bridgedRoute)); return s.length > 5 && key.endsWith('_' + s); });
    const longest = tail.sort((a, b) => toolShortName(b, bridgedRoute).length - toolShortName(a, bridgedRoute).length)[0];
    if (longest && tail.filter(x => toolShortName(x, bridgedRoute).length === toolShortName(longest, bridgedRoute).length).length === 1) return { near: [longest] };
  }
  const names = new Map(rows.map(x => [toolShortName(x, bridgedRoute), x]));
  return { near: ToolDirectoryHooks.suggestToolNames(name, [...names.keys()]).map(n => names.get(n)).filter(Boolean).slice(0, 3) };
}

// order_get order_list order_update -> order_{get,list,update}. A large server fits without leaving names out.
function toolNameFamilies(names) {
  const families = new Map();
  for (const name of names) {
    const at = name.indexOf('_');
    const key = at > 1 && at < name.length - 1 ? name.slice(0, at + 1) : name;
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(name);
  }
  return [...families].flatMap(([key, group]) => group.length < 3 ? group : [key + '{' + group.map(n => n.slice(key.length)).join(',') + '}']);
}

// The text of the directory. The caller keeps it for the session: it stands in front of the conversation.
function toolDirectoryText(catalog, bridgedRoute, locale) {
  const hidden = new Set([TOOL_OPEN_NAME, TOOL_CALL_NAME]);
  const groups = new Map();
  for (const item of catalog || []) {
    if (hidden.has(item.name) || (!item.bridged && (item.pack === 'core' || item.pack === 'steward'))) continue;
    const bridge = item.bridged ? ToolDirectoryHooks.resolveBridge(bridgedRoute || {}, item.name) : null;
    const key = bridge ? 'mcp:' + bridge.serverId : item.pack;
    if (!groups.has(key)) groups.set(key, { server: bridge ? String(bridge.serverId).replace(/[^\w.-]+/g, '_').slice(0, 64) : '', names: [] });
    groups.get(key).names.push(toolShortName(item, bridgedRoute));
  }
  if (!groups.size) return '';
  const pack = ToolDirectoryHooks.getPromptPack(locale).toolProtocol;
  const rows = [...groups.entries()].sort((a, b) => (a[1].server ? 1 : 0) - (b[1].server ? 1 : 0) || a[0].localeCompare(b[0]));
  const lines = [];
  let used = 0;
  for (const [key, group] of rows) {
    const names = [...new Set(group.names)].sort();
    const room = group.server ? TOOL_DIRECTORY_SERVER_NAMES : names.length;
    let shown = names.slice(0, room);
    const list = () => (group.server ? toolNameFamilies(shown) : shown).join(' ');
    if (used + list().length > TOOL_DIRECTORY_CHARS) shown = shown.slice(0, 8);
    const more = names.length - shown.length;
    const line = '- ' + (group.server ? 'MCP ' + group.server : key) + ': ' + list()
      + (more ? ' ' + pack.directoryMore(more, group.server) : '');
    used += line.length;
    lines.push(line);
  }
  return pack.directory + '\n' + lines.join('\n');
}

function toolOpenEntry(item, bridgedRoute, mode) {
  const fn = item.tool && item.tool.function || {};
  const out = { name: item.name };
  const description = String(fn.description || '').replace(/\s+/g, ' ').trim();
  if (mode === 'full') {
    const schema = fn.parameters || {};
    out.description = description.slice(0, 1200);
    if (JSON.stringify(schema).length <= TOOL_OPEN_SCHEMA_CHARS) out.parameters = schema;
    else { const args = ToolDirectoryHooks.toolArgsSkeleton(schema, 'full'); if (args) out.args = args; else out.parameters = schema; }
    return out;
  }
  out.description = description.slice(0, mode === 'line' ? 90 : 220);
  if (mode !== 'line') { const args = ToolDirectoryHooks.toolArgsSkeleton(fn.parameters, 'full'); if (args) out.args = args; }
  return out;
}

// Turns tool_call, and a directory tool the model called by its own name, into the call that will run.
// Everything after this (permission, leases, ledger, display) sees the real tool. The wire field keeps what the
// model wrote, for the history: a provider may refuse a history that names a tool missing from the request.
function routeToolCall(tc, state) {
  const routed = resolveRoutedCall(tc, state);
  return routed && !routed.problem ? fitNativeArgs(routed, state) : routed;
}

// A built-in tool used to drop a parameter it does not know without a word: file_search {path} searched the whole
// workspace and script_run {lang:'python'} ran PowerShell, and both looked like real answers. Clear aliases are
// renamed before the permission check sees them, the rest is taken out and named in the result.
const NATIVE_ARG_PACKS = new Set(['files_read', 'files_write', 'code', 'shell', 'web', 'archive', 'desktop', 'office']);
const NATIVE_ARG_ALIASES = Object.freeze({ path: 'root', directory: 'root', cwd: 'root', lang: 'language', file_path: 'path', cmd: 'command', query: 'q' });
const NATIVE_ARGS_UNLISTED = Object.freeze({ script_run: ['force'] });   // named by its own refusal, not by the schema
function fitNativeArgs(tc, state) {
  const item = state && Array.isArray(state.catalog) ? state.catalog.find(x => x && x.name === tc.name) : null;
  const renameOnly = ['memory', 'steward'].includes(item && item.pack);   // 这两包自己会拒不认识的参数,这里只改明显的别名(query → q)
  if (!item || item.bridged || !(renameOnly || NATIVE_ARG_PACKS.has(item.pack))) return tc;
  const schema = item.tool && item.tool.function && item.tool.function.parameters || {}, known = schema.properties;
  if (!known || schema.additionalProperties === false && !renameOnly) return tc;   // these refuse on their own
  let args;
  try { args = PrivacyGateway.executionArgs(tc); } catch { return tc; }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return tc;
  const keep = k => Object.hasOwn(known, k) || (NATIVE_ARGS_UNLISTED[tc.name] || []).includes(k);
  if (Object.keys(args).every(keep)) return tc;
  const next = Object.fromEntries(Object.entries(args).filter(([k]) => keep(k))), ignored = [];
  for (const key of Object.keys(args).filter(k => !keep(k))) {
    const to = Object.hasOwn(NATIVE_ARG_ALIASES, key) ? NATIVE_ARG_ALIASES[key] : '';
    if (to && Object.hasOwn(known, to) && next[to] === undefined) next[to] = args[key];
    else if (renameOnly) next[key] = args[key];
    else ignored.push(key.slice(0, 40));
  }
  return { ...tc, rawArgs: JSON.stringify(next), ...(ignored.length ? { ignoredArguments: ignored.slice(0, 8) } : {}) };
}
function withIgnoredArguments(tc, result) {
  return tc.ignoredArguments && result && typeof result === 'object' && !Array.isArray(result) ? { ...result, ignoredArguments: tc.ignoredArguments } : result;
}

function resolveRoutedCall(tc, state) {
  if (!tc || typeof tc.name !== 'string' || !state || typeof state.resolve !== 'function') return tc;
  const viaCall = tc.name === TOOL_CALL_NAME;
  if (!viaCall && (tc.name.startsWith('tool_invoke_') || state.has(tc.name) || state.isOldMeta(tc.name))) return tc;
  let parsed;
  try { parsed = PrivacyGateway.executionArgs(tc); } catch { return tc; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return tc;
  let name = tc.name, args = parsed;
  if (viaCall) {
    ({ name, args } = toolCallEnvelope(parsed));
    if (!name || args === null) return tc;
    if (state.isMeta(name)) return { ...tc, name, rawArgs: JSON.stringify(args), wire: JSON.stringify({ name, arguments: args }) };
  }
  const { item, refused } = state.resolve(name);
  const wire = JSON.stringify({ name: item ? item.name : name, arguments: args });
  if (!item) {
    if (!state.has(TOOL_CALL_NAME)) return tc;
    // A built-in tool that is switched off or above the tier of a helper: the gate of that tool gives the reason.
    if (!refused && ToolDirectoryHooks.isNativeToolName(name) && !state.isOldMeta(name)) return { ...tc, name, rawArgs: JSON.stringify(args), wire };
    if (!refused && state.policyOff && state.policyOff(name)) return { ...tc, name, rawArgs: JSON.stringify(args), wire };
    // Nobody should be asked to approve a tool that does not exist.
    return viaCall ? tc : { ...tc, name: TOOL_CALL_NAME, rawArgs: wire };
  }
  if (state.has(item.name)) return { ...tc, name: item.name, rawArgs: JSON.stringify(args) };
  const problem = item.bridged && !state.shown.has(item.name) ? guessedArgsProblem(item, args) : null;
  if (problem) state.shown.add(item.name);
  return { ...tc, name: item.name, rawArgs: JSON.stringify(args), wire, ...(problem ? { problem } : {}) };
}

// An MCP server may ignore a parameter it does not know and answer with an empty result, which reads like a fact.
// The model called without having seen the parameters, so the call does not run and the parameters come back.
function guessedArgsProblem(item, args) {
  const schema = item.tool && item.tool.function && item.tool.function.parameters || {};
  const known = schema.properties && typeof schema.properties === 'object' ? Object.keys(schema.properties) : [];
  const missing = ToolDirectoryHooks.toolArgsMissingRequired(schema, args);
  const extra = known.length && !schema.additionalProperties && !schema.patternProperties && !schema.anyOf && !schema.oneOf && !schema.allOf && !schema.$ref
    && !schema.if && !schema.dependentSchemas && schema.unevaluatedProperties === undefined
    ? Object.keys(args).filter(k => !known.includes(k)) : [];
  if (!missing.length && !extra.length) return null;
  return { ok: false, code: 'invalid-arguments', error: item.name + ' did not run.' + (missing.length ? ' Missing: ' + missing.slice(0, 8).join(', ') + '.' : '')
    + (extra.length ? ' Unknown: ' + extra.slice(0, 8).join(', ').slice(0, 200) + '.' : ''), tool: toolOpenEntry(item, {}, 'full') };
}

// A helper gets the usual front tools whatever its task says. Its few steps should not go into opening them.
const HELPER_PACKS = Object.freeze(['files_read', 'files_write', 'shell', 'web']);
const HELPER_ALL_TOOLS = 24;
function helperToolLoading(config, task, own, bridged, route, refused) {
  const directory = !!config && config.toolLoadingMode === 'auto' && own.length + bridged.length > HELPER_ALL_TOOLS;
  const meta = directory ? toolDirectoryMetaSchemas().map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })) : [];
  return ToolDirectoryHooks.createToolLoadingState(directory ? config : { ...config, toolLoadingMode: 'full' }, task, null, own.concat(meta, bridged), route, null,
    { refused, packs: HELPER_PACKS, always: ['propose_task', 'send_to_agent', 'skill_read', 'observation_recall'] });
}

// { name, arguments } as the model wrote it. Accepts arguments as a JSON string, the whole call wrapped once
// more, and parameters placed next to name. args is null when they cannot be read.
function toolCallEnvelope(input) {
  let out = input;
  for (let depth = 0; depth < 2; depth += 1) {
    const inner = toolInvokeInnerEnvelope(out.arguments);
    const outer = typeof out.name === 'string' ? out.name.trim() : '';
    if (!inner || (outer && outer !== TOOL_CALL_NAME && !outer.startsWith('tool_invoke_'))) break;
    out = inner;
  }
  const name = typeof out.name === 'string' ? out.name.trim() : '';
  let args = out.arguments;
  if (args === undefined || args === null) {
    args = Object.fromEntries(Object.entries(out).filter(([k]) => k !== 'name' && k !== 'arguments'));
  } else if (typeof args === 'string') {
    try { args = args.trim() ? JSON.parse(args) : {}; } catch { args = null; }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = null;
  return { name, args };
}

// The call as it belongs into the history.
function wireToolCall(tc) {
  return tc && typeof tc.wire === 'string' ? { ...tc, name: TOOL_CALL_NAME, rawArgs: tc.wire } : tc;
}

// After a directory tool ran: explain wrong arguments, and give a tool that keeps being used its own schema.
function finishToolCall(name, result, state, cheap) {
  const item = state.catalog.find(x => x && x.name === name);
  if (!item || !result || typeof result !== 'object' || Array.isArray(result)) return { result, loaded: [] };
  const guided = ToolDirectoryHooks.withToolArgsGuide(result, item.tool && item.tool.function && item.tool.function.parameters, item.bridged);
  const loaded = result.ok === false ? [] : state.used(name, { cheap });
  return { result: loaded.length ? { ...guided, direct: loaded } : guided, loaded };
}

// Name and arguments (JSON text) of the tool behind a call in the history.
function historyToolCall(fn) {
  const own = { name: String(fn && fn.name || ''), arguments: fn && fn.arguments };
  if (own.name !== TOOL_CALL_NAME) return own;
  try {
    const { name, args } = toolCallEnvelope(JSON.parse(own.arguments));
    return name ? { name, arguments: JSON.stringify(args || {}) } : own;
  } catch { return own; }
}
function historyToolName(fn) { return historyToolCall(fn).name; }
// Is it one of the memory tools, called by its own name or through another tool? Gives { name, args }, or null. What those gave back stands in no search and is
// not given a second time: whether the thread may still have the note is asked where something is sent (13k2).
function memoryToolOf(fn) {
  const call = historyToolCall(fn), parse = text => { try { return typeof text === 'string' ? JSON.parse(text) : text; } catch { return null; } };
  let name = String(call.name).replace(/^.+__/, ''), args = parse(call.arguments);
  if (name.startsWith('tool_invoke_')) { const inner = normalizeToolInvokeArgs(args); name = String(inner?.name || '').replace(/^.+__/, ''); args = parse(inner?.arguments); }
  return name.startsWith('workbench_memory_') ? { name, args: args && typeof args === 'object' ? args : {} } : null;
}
// The same for one row of a conversation that holds the answer of a tool.
function memoryToolBehind(rows, index) {
  const id = String(rows[index]?.tool_call_id || '');
  for (let i = index - 1; id && i >= 0; i--) { const call = rows[i]?.role === 'assistant' && (rows[i].tool_calls || []).find(row => String(row?.id || '') === id); if (call) return memoryToolOf(call.function); }
  return null;
}

// The answer to a tool_call that cannot run: what is wrong and how the likely tool is used.
function unresolvedToolCall(input, state, bridgedRoute) {
  const { name, args } = toolCallEnvelope(input && typeof input === 'object' && !Array.isArray(input) ? input : {});
  const shape = 'tool_call {"name":"file_copy","arguments":{"from":"a.txt","to":"b.txt"}}';
  if (!name) return { ok: false, code: 'invalid-arguments', error: 'tool_call needs the name of the tool.', example: shape };
  const { item, near = [], refused } = state.resolve(name);
  if (refused) return { ok: false, code: 'tool_not_given', error: refused };
  if (item) return { ok: false, code: 'invalid-arguments', error: 'arguments must be an object with the parameters of ' + item.name + '.', tool: toolOpenEntry(item, bridgedRoute, 'full') };
  return { ok: false, code: 'unknown-tool', error: 'There is no enabled tool named ' + name.slice(0, 80) + '.' + (args === null ? ' arguments must also be an object.' : ''),
    closest: near.map((x, i) => toolOpenEntry(x, bridgedRoute, i ? 'line' : 'brief')), hint: near.length ? 'Use the closest name if it does what you need.' : 'Use a name from the tool directory, or tool_open with need.' };
}

// One line for a helper about the MCP servers it cannot use, so that it reports this instead of trying.
function refusedServersText(refused, bridgedRoute, locale) {
  const servers = [...new Set(refused.filter(x => x.bridged).map(x => ToolDirectoryHooks.resolveBridge(bridgedRoute || {}, x.name)?.serverId).filter(Boolean))];
  return servers.length ? '\n' + ToolDirectoryHooks.getPromptPack(locale).toolProtocol.directoryRefused(servers.slice(0, 12).map(s => String(s).replace(/[^\w.-]+/g, '_')).join(', ')) : '';
}
