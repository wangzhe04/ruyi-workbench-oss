// ===== 04ic: which thinking levels does this model have? =====
// The only table of levels. What is sent (04i applyProviderReasoningEffort, 05 --effort), the menus and the settings all read it; the page gets the
// rules of each service with the settings (05 configForPage) and only looks them up (public/js/thread-effort.js, held against this file by
// unit/effort-levels.test.js).
//   a service that is recognised by its address   its own names, model by model, as its documentation has them (`on`: when that was read)
//   any other service (a gateway, this computer)  Low / High / Max. A level saved before stays as it is and is sent (`takes`): nobody knows that it is wrong.
//                                                 A Claude there, spoken to in the way of Anthropic, never has more than the model itself has
//   provider.effortChoices[model]                  what the person has set for one model: goes before both; an empty list means no levels
// config.modelEfforts[role] is the level of a role that has a model of its own (Settings, who uses which model): it goes before the one of the service.
const EffortLevels = (() => {
  const ORDER = THINKING_LEVELS;
  const FIVE = 'low medium high xhigh max', SIX = 'none ' + FIVE, FOUR = 'none low medium high xhigh', COMMON = 'low high max';
  // [name of the model, its levels, the one it uses when none is sent ('' = not documented)]. First match, on the lowercase name without a vendor in front.
  // `takes`: not sure about these; what was saved before is sent, too.
  const rows = (list, on, wires, takes) => list.map(([name, levels, standard = '']) => Object.freeze({ name, levels: Object.freeze(levels ? levels.split(' ') : []), standard, on, wires, takes }));
  const CLAUDE = rows([
    ['claude-(?:opus-5[.-][5-9]|sonnet-5[.-][6-9]|haiku-5)(?!\\d)', FIVE, 'medium'],
    ['claude-(?:(?:fable|mythos|opus|sonnet)-5|opus-4[.-][78])(?!\\d)', FIVE, 'high'],
    ['claude-(?:mythos-preview|(?:opus|sonnet)-4[.-]6(?!\\d))', 'low medium high max', 'high'],
    ['claude-opus-4[.-]5(?!\\d)', 'low medium high', 'high'],
    ['claude-(?:[0-9]|instant|(?:opus|sonnet|haiku)-[34](?!\\d))', ''],
  ], '2026-12-31');
  const SERVICES = [
    { host: 'api\\.anthropic\\.com', rows: [...CLAUDE, ...rows([['', FIVE]], '2026-12-31')] },
    { host: 'api\\.openai\\.com', rows: [
      ...rows([['gpt-6[.-]3-astra', 'low medium high xhigh', 'medium']], '2026-12-31', ['chat']),   // max only through Responses
      ...rows([
        ['gpt-6[.-](?:3-astra|1-sol)', FIVE, 'medium'],
        ['gpt-6(?:-astra|[.-]2-(?:astra|sol))', FIVE],
        ['gpt-5[.-]3-codex', 'low medium high xhigh'], ['gpt-5[.-]5-pro', 'medium high xhigh', 'high'], ['gpt-5-pro', 'high', 'high'],
        ['gpt-(?:6-(?:sol|luna)|6[.-]1-terra|5[.-]6)', SIX, 'medium'],
        ['gpt-5[.-]5(?!-pro)', FOUR, 'medium'],
        ['gpt-5[.-][24](?!-pro|-codex)', FOUR, 'none'],
        ['gpt-5[.-]1(?!-codex-max)', 'none low medium high', 'none'],
        ['gpt-5(?:$|-(?:mini|nano|\\d{4}))', 'minimal low medium high'],
        ['(?:chat)?gpt-(?:[34]|5.*chat)', ''],
      ], '2026-12-31'),
      ...rows([['', 'low medium high']], '2026-12-31', null, ORDER)] },            // what every reasoning model there takes; some take more
    { host: '(?:.+\\.)?deepseek\\.com', rows: [
      ...rows([['', 'none low high max', 'high']], '2026-12-31', ['responses', 'anthropic']),          // through Chat Completions thinking is turned off elsewhere
      ...rows([['', COMMON, 'high']], '2026-12-31')] },
    { host: '(?:.+\\.)?(?:moonshot\\.(?:cn|ai)|kimi\\.(?:ai|com))', rows: rows([
      ['(?:kimi-)?k3[.-]2-flash', FIVE, 'max'], ['(?:kimi-)?k3', COMMON, 'max'], ['kimi-(?:k2|latest)|moonshot-v1', ''],
    ], '2026-12-31') },
    { host: '(?:.+\\.)?(?:bigmodel\\.cn|z\\.ai)', rows: rows([
      ['glm-5[.-][34]', COMMON, 'max'], ['glm-5[.-]2', ORDER.join(' '), 'max'], ['glm-(?:[34]|5(?![.-][2-9]))', ''],
    ], '2026-12-31') },
    { host: '(?:.+\\.)?aliyuncs\\.com', rows: rows([['qwen|qwq|qvq', '']], '2026-12-29') },            // a switch for thinking, no levels documented
  ].map(one => ({ ...one, host: new RegExp('^' + one.host + '$', 'i') }));
  const UNKNOWN = Object.freeze({ name: '', levels: Object.freeze(COMMON.split(' ')), standard: '', native: false, takes: ORDER });
  const CLI = Object.freeze([...CLAUDE.map(row => view({ ...row, standard: '' })), Object.freeze({ name: '', levels: Object.freeze(FIVE.split(' ')), standard: '', native: true })]);   // --effort takes these five; without it the program goes by its own settings
  function view(row) { return Object.freeze({ name: row.name, levels: row.levels, standard: row.standard, native: true, ...(row.takes ? { takes: row.takes } : {}) }); }
  // Through a gateway: what 04i-provider-anthropic sends for a Claude, by the common names; for all others `none` turns thinking off and `minimal` does not exist.
  const RELAYED = [...CLAUDE.map(row => ({ name: row.name, levels: row.levels.filter(level => UNKNOWN.levels.includes(level)), standard: '', native: false, takes: row.levels })), { ...UNKNOWN, takes: ORDER.filter(level => level !== 'minimal') }];

  const plainName = model => String(model || '').trim().toLowerCase().split('/').at(-1).replace(/^ft:/, '');
  const hostOf = provider => { try { return new globalThis.URL(String(provider?.baseUrl || '')).hostname; } catch { return ''; } };
  // The rules of one service, the last one fits every name. A model of today that thinks by a budget (Claude before 4.6) has levels only while thinking is switched on.
  // `wire`: the protocol by its name in the table of 04i-provider-wire (which reads this file, so it says it itself).
  function rules(provider, wire = provider?.apiStyle || 'chat') {
    const host = hostOf(provider), service = host && SERVICES.find(one => one.host.test(host));
    const budget = normalizeAnthropicThinking(provider?.anthropicThinking) === 'adaptive' && (service ? service === SERVICES[0] : wire === 'anthropic'), thinks = row => (budget && row.name && !row.levels.length ? { ...row, levels: ['low', 'medium', 'high'], takes: null } : row);
    if (!service) return wire === 'anthropic' ? RELAYED.map(thinks) : [UNKNOWN];
    return [...service.rows.filter(row => !row.wires || row.wires.includes(wire)).map(row => view(thinks(row))), UNKNOWN];
  }
  const match = (list, model) => { const name = plainName(model); return list.find(row => !row.name || new RegExp('^(?:' + row.name + ')').test(name)) || UNKNOWN; };
  // → { levels, standard, native, own: true when the person has set them }
  function of(provider, model, wire) {
    const row = match(rules(provider, wire), model), own = Object(provider?.effortChoices)[String(model || '').trim()];
    return Array.isArray(own) ? { ...row, levels: own, standard: own.includes(row.standard) ? row.standard : '', own: true } : row;
  }
  // The level that is really used: the wanted one; where it does not exist the nearest, of two equally near the one closer to high. Thinking is never turned off by this.
  function settle(row, wanted) {
    if (!ORDER.includes(wanted) || !row.levels.length) return '';
    if (row.levels.includes(wanted) || !row.own && row.takes?.includes(wanted)) return wanted;
    const at = ORDER.indexOf(wanted), high = ORDER.indexOf('high'), far = level => Math.abs(ORDER.indexOf(level) - at) + Math.abs(ORDER.indexOf(level) - high) / 10;
    return row.levels.filter(level => level !== 'none').sort((a, b) => far(a) - far(b))[0] || '';
  }
  const ofRole = (config, role) => (config?.newLook && cleanModelEfforts(config.modelEfforts)[role]) || '';   // chosen in the new look, so it works only there
  const asRole = (provider, config, role) => (provider && ofRole(config, role) ? { ...provider, reasoningEffort: ofRole(config, role) } : provider);
  // What stands in config.json: only names of the table, in its order.
  function cleanChoices(raw) {
    const out = {};
    for (const [model, levels] of Object.entries(Object(raw)).slice(0, 1000)) {
      const id = model.trim().slice(0, 120);
      if (id && Array.isArray(levels) && !['__proto__', 'constructor', 'prototype'].includes(id)) out[id] = ORDER.filter(level => levels.includes(level));
    }
    return out;
  }
  return Object.freeze({ ORDER, CLI, UNKNOWN, rules, match, of, settle, cleanChoices, ofRole, asRole });
})();
