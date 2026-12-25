// 04m-question-form.js - somebody else wants something from the user and describes it as a form or as a web address: Kimi Code
// (05b) or a connector that speaks MCP 2026-07-28 (04, elicitation). Here the description becomes questions of the window, and
// the answers become the values that were asked for.
//
// Functions without state and without a reference to another module. What touches the user or the computer comes in as `host`.
//
// For a connector (respond): the answers go to that service and to nobody else, so
//   - a form that asks for a password, a key or a card number is declined as a whole;
//   - typed words in which protection recognises something are sent only after a second yes;
//   - a web address is shown in full and opened only after a click; it travels beside the question (host.ask, third argument) and
//     not in its text, because the text of a question also reaches the steward and the bots.
const QuestionForm = (() => {
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const WebAddress = globalThis.URL;   // under its own name the module graph takes it for the one of 00-boot
  const CHOICES = 11;   // the window takes 12 and one of them may be "skip"
  const HEADLINE = 80;

  function choicesOf(schema) {
    const titled = list => list.map(row => ({ value: String(row?.const ?? ''), label: String(row?.title || (row?.const ?? '')), description: String(row && row.description || '') }));
    // enumNames: the older way to give choices a name, still used by the official example server.
    const bare = (list, names) => list.map((value, i) => ({ value: String(value), label: String(Array.isArray(names) && names[i] || value), description: '' }));
    if (Array.isArray(schema.oneOf)) return titled(schema.oneOf);
    if (Array.isArray(schema.enum)) return bare(schema.enum, schema.enumNames);
    const items = plain(schema.items) ? schema.items : {};
    if (Array.isArray(items.anyOf || items.oneOf)) return titled(items.anyOf || items.oneOf);
    return Array.isArray(items.enum) ? bare(items.enum, items.enumNames) : [];
  }

  // A field with parts of its own (an object, a list of objects) cannot be drawn: whatever is typed for it would be sent as a text.
  // A pointer that is still there (inPlace) says nothing about what it stands for: it counts as a part.
  const nested = one => plain(one) && (one.$ref != null || one.const === undefined && (['object', 'array'].includes([].concat(one.type ?? []).find(type => type !== 'null')) || plain(one.properties)));
  const withParts = one => [one.anyOf, one.oneOf, one.allOf].some(list => [].concat(list || []).some(nested));
  function drawable(schema) {
    const type = [].concat(schema.type ?? []).find(one => one !== 'null');
    if (schema.$ref != null || plain(schema.properties) || withParts(schema)) return false;
    if (type !== undefined && !['string', 'number', 'integer', 'boolean', 'array'].includes(type)) return false;
    if (type !== 'array' || schema.items === undefined) return true;
    const items = schema.items, kind = [].concat(items?.type ?? []).find(one => one !== 'null'), choices = choicesOf(schema);
    if (!plain(items) || plain(items.properties) || items.$ref != null || [].concat(items.allOf || []).some(nested)) return false;
    const titled = items.anyOf || items.oneOf;   // each of these has to name its value; a plain list may offer an empty text
    if (choices.length) return !titled || [].concat(titled).every(one => one?.const != null && !nested(one));
    return !titled && [undefined, 'string', 'number', 'integer'].includes(kind);
  }
  // Generated forms keep a list of words once and point to it: {"$ref": "#/$defs/Colour"}, alone or as the only part beside
  // "null". Such a piece of the same form is read in its place, and what stands beside the pointer wins over what is in it.
  function pointed(schema, form) {
    const listed = [].concat(schema.anyOf || schema.allOf || []).filter(part => part?.type !== 'null');
    const path = /^#\/(\$defs|definitions)\/([^/]+)$/.exec(String(schema.$ref ?? (listed.length === 1 ? listed[0]?.$ref ?? '' : '')));
    const shelf = path && Object.hasOwn(form, path[1]) && plain(form[path[1]]) ? form[path[1]] : null;
    const piece = shelf && Object.hasOwn(shelf, path[2]) ? shelf[path[2]] : null;
    if (!plain(piece) || piece.$ref != null) return schema;
    const { $ref, anyOf, allOf, ...own } = schema;
    return { ...piece, ...own };
  }
  function inPlace(schema, form) {
    const own = pointed(plain(schema) ? schema : {}, form);
    return plain(own.items) ? { ...own, items: pointed(own.items, form) } : own;
  }
  // A number as people type it, also with the full-width digits of a Chinese keyboard. Number() alone takes 0x10 for 16.
  const numberOf = text => { const said = String(text).normalize('NFKC').trim(); return /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(said) ? Number(said) : NaN; };

  // What the window may draw in place of a text box or two buttons (public form-fields.js): a number, a date, a switch, a list
  // that is searched. It only draws: what comes back is judged by value() like any typed answer. The limits are there to be read.
  const LIST_MAX = 500, LIMITS = [['minimum', 'min'], ['maximum', 'max'], ['exclusiveMinimum', 'above'], ['exclusiveMaximum', 'below'], ['multipleOf', 'multipleOf'], ['minItems', 'minItems'], ['maxItems', 'maxItems']];
  // Draft 4 writes an exclusive limit as a yes beside minimum or maximum: the words under the box follow it, as value() does.
  const DRAFT4 = { minimum: ['exclusiveMinimum', 'above'], maximum: ['exclusiveMaximum', 'below'] };
  const limitsOf = schema => LIMITS.flatMap(([key, need]) => typeof schema[key] === 'number' ? [[DRAFT4[key] && schema[DRAFT4[key][0]] === true ? DRAFT4[key][1] : need, schema[key]]] : []);
  function control({ type, schema, choices, typed, values }, options, lead) {
    // A switch shows a yes or no as it stands. Where the service has set none, nobody else does either: the two choices stay.
    if (type === 'boolean') return typeof schema.default === 'boolean' ? { kind: 'switch', on: options[0].id, off: options[1].id, value: schema.default } : null;
    if (typed) {   // the window sends the names back, so each must arrive as it stands here
      const labels = choices.map(choice => choice.label), set = [schema.default ?? []].flat().map(String);
      if (labels.length > LIST_MAX || labels.some(label => label.length > 200 || /[\r\n]/.test(label))) return null;
      return { kind: 'list', multiple: type === 'array', choices: labels, lead, limits: limitsOf(schema), value: choices.filter(choice => set.includes(String(choice.value))).map(choice => choice.label) };
    }
    if (values.size || choices.length) return null;
    if (type === 'number' || type === 'integer') return { kind: 'number', integer: type === 'integer', limits: limitsOf(schema), value: typeof schema.default === 'number' ? String(schema.default) : '' };
    // A picker writes a date in one way only. A service with a pattern of its own may want another: that one is typed.
    if (type !== 'string' || schema.pattern || !['date', 'date-time'].includes(schema.format)) return null;
    const day = schema.format === 'date', written = String(schema.default ?? '');
    return { kind: day ? 'date' : 'datetime', value: (day ? /^\d{4}-\d\d-\d\d$/ : /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/).test(written) ? written : '' };
  }

  // One field as one question. words: how the fixed answers read, `id`, the beginning of all numbers of this asker, and `once`:
  // what the asker says stands above the first question of a window and not above each, and the title only in the headline.
  // More choices than the window can show: they are typed, and compared with the list. The numbers count and do not repeat the
  // names of somebody else: cut to 80 characters, two long ones would be the same.
  // A name that stands there twice gets its value beside it.
  const nameOf = label => label.trim().slice(0, 150);
  function toldApart(all, words) {
    const seen = new Map([[nameOf(words.skip), 1]]);
    for (const { label } of all) seen.set(nameOf(label), (seen.get(nameOf(label)) || 0) + 1);
    return all.map(choice => ({ ...choice, label: seen.get(nameOf(choice.label)) > 1 ? `${nameOf(choice.label)} (${String(choice.value).slice(0, 40)})` : choice.label.trim() || '—' }));
  }
  const clip = (text, max) => text.length > max ? text.slice(0, max - 1) + '…' : text;
  function field(key, schema, required, message, index, words) {
    const type = String([].concat(schema.type || 'string').find(one => one !== 'null') || 'string'), title = String(schema.title || key);
    const all = type === 'boolean' ? [{ value: true, label: words.yes, description: '' }, { value: false, label: words.no, description: '' }] : toldApart(choicesOf(schema), words);
    const typed = all.length > CHOICES, row = { key, type, title, schema, required, typed, choices: all, values: new Map(), skipId: `${words.id}_skip_${index}` };
    const options = typed ? [] : all.map((choice, i) => {
      const id = `${words.id}_${index}_${i}`;
      row.values.set(id, choice.value);
      return { id, label: clip(choice.label, 200), description: choice.description };
    });
    if (!required) options.push({ id: row.skipId, label: words.skip, description: words.skipAbout });
    const choosing = row.values.size > 0, long = title.length > HEADLINE, about = [String(schema.description || ''), type === 'array' && !all.length && words.several || '', schema.default != null ? words.default + JSON.stringify(schema.default) : ''].filter(Boolean).join('\n');
    // A headline that had to be cut stands in the text as well: a yes must not be given to half a question.
    // Its room is kept free, however much the service says before it.
    const room = typed ? 600 : 1000, [first, name, rest] = words.once ? [index % 3 ? '' : message, long ? title : '', about || (!long && (index % 3 || !message) ? title : '')] : [message, title, about];
    const lead = clip([name ? clip(first, Math.max(100, room - name.length - 2)) : first, name, rest].filter(Boolean).join('\n'), room);
    row.ui = {
      id: `${words.id}_field_${index}`, header: clip(title, HEADLINE), question: typed ? lead + '\n' + named(all, words.oneOf, 995 - lead.length) : lead,
      answerMode: type === 'array' && choosing ? 'multiple' : (choosing || !required ? 'single' : 'text'), allowOther: !choosing && !required, options,
    };
    const input = control(row, options, lead);
    if (input) row.ui.input = input;
    return row;
  }
  // The choices that fit, and how many more there are.
  function named(all, text, room) {
    let shown = 0;
    for (const { label } of all) { if (text.length + label.length + 14 > room) break; text += (shown++ ? ' | ' : '') + label; }
    return shown < all.length ? `${text} … (+${all.length - shown})` : text;
  }
  function read(form, message, words) {
    const properties = Object.entries(plain(form?.properties) ? form.properties : {}), required = new Set(Array.isArray(form?.required) ? form.required.map(String) : []);
    return properties.map(([key, schema], index) => {
      const own = inPlace(schema, form), row = field(key, own, required.has(key), message, index, words);
      if (!drawable(own)) row.unknown = true;
      return row;
    });
  }

  // The pattern is somebody else's and may be made to run for ever: it gets 250 ms. One that is no pattern, or takes longer, is
  // no rule here (undefined); whoever sent it checks the value again anyway.
  function misses(pattern, text) {
    try { return !require('node:vm').runInNewContext("let rule; try { rule = new RegExp(pattern, 'u'); } catch { rule = new RegExp(pattern); } rule.test(text)", { pattern, text }, { timeout: 250 }); } catch { return undefined; }
  }
  // What was typed for a long list. The names stand in the window, so they come first; the bare value counts, too.
  function oneOf(row, word) {
    row.lookup ||= [choice => choice.label, choice => choice.label.toLowerCase(), choice => choice.value].map(key => { const map = new Map(); for (const choice of row.choices) if (!map.has(key(choice))) map.set(key(choice), choice); return map; });
    const text = word.trim(), [name, small, bare] = row.lookup;
    return name.get(text) || small.get(text.toLowerCase()) || bare.get(text);
  }
  // Several, with a comma or a line between them. A name may have a comma itself ("Paris, France"): the longest that fits counts.
  // The window sends the names one per line: where every line is a name, nothing in it is taken apart.
  function listed(row, said) {
    const lines = said.split('\n').filter(line => line.trim()).map(line => oneOf(row, line));
    if (lines.length && !lines.includes(undefined)) return lines;
    const parts = said.split(/([,，、;；|\n]+)/), found = [];
    for (let at = 0; at < parts.length;) {
      let to = Math.min(parts.length, at + 13), hit;
      while (to > at && !(hit = oneOf(row, parts.slice(at, to).join('')))) to -= 2;
      if (hit) found.push(hit); else if (parts[at].trim()) return [undefined];
      at = (hit ? to : at + 1) + 1;
    }
    return found;
  }
  // A date and time as people write it: 2026-01-31 18:00, with a T or a space, seconds and a zone if they like. Without a zone it is
  // the time of this computer. Date.parse alone takes "3" for a year and 12/24/2026 for a day.
  function moment(text) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt]|\s+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?\s*([Zz]|[+-]\d{2}:?\d{2})?$/.exec(text);
    if (!parts || +parts[1] < 100 || !realDay(parts.slice(1, 4).join('-')) || +parts[4] > 23 || +parts[5] > 59 || +(parts[6] || 0) > 59) return '';
    const [, year, month, day, hour, minute, second = '00', rest = '0', zone] = parts, ms = Number(rest.padEnd(3, '0').slice(0, 3));
    const at = zone ? new Date(`${year}-${month}-${day}T${hour.padStart(2, '0')}:${minute}:${second}.${String(ms).padStart(3, '0')}${/z/i.test(zone) ? 'Z' : zone.slice(0, 3) + ':' + zone.slice(-2)}`) : new Date(+year, month - 1, +day, +hour, +minute, +second, ms);
    return Number.isNaN(at.getTime()) ? '' : at.toISOString().replace('.000Z', 'Z');
  }
  function realDay(text) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text), at = parts && new Date(`${text}T00:00:00Z`);
    return !!at && !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === text;
  }
  // The value of one field. Throws { need, limit }: the rule that it breaks, which the person reads in plain words.
  function value(row, answers) {
    const answer = (answers || []).find(item => item && item.questionId === row.ui.id), schema = row.schema;
    const wrong = (text, need, limit) => Object.assign(new Error(`${row.key} ${text}`), { need, limit });
    if (!plain(answer)) {
      if (!row.required) return { present: false };
      throw wrong('is required', 'required');
    }
    // The limits of a number. The two exclusive ones are a number of their own, or (draft 4) a yes beside minimum and maximum.
    const ranged = (number, rules) => {
      const { minimum: min, maximum: max, multipleOf: step } = rules;
      const above = rules.exclusiveMinimum === true ? Number(min) : rules.exclusiveMinimum, below = rules.exclusiveMaximum === true ? Number(max) : rules.exclusiveMaximum;
      if (typeof above === 'number' && number <= above) throw wrong('is not above its exclusive minimum', 'above', above);
      if (typeof below === 'number' && number >= below) throw wrong('is not below its exclusive maximum', 'below', below);
      if (min != null && number < Number(min)) throw wrong('is below its minimum', 'min', min);
      if (max != null && number > Number(max)) throw wrong('exceeds its maximum', 'max', max);
      const times = step > 0 ? number / step : 0;   // 0.3 / 0.1 is not quite 3
      // Only the rounding of the two numbers and of the division is let pass: it grows with the quotient, a wrong value does not.
      if (Math.abs(times - Math.round(times)) > 4 * Number.EPSILON * Math.max(1, Math.abs(times))) throw wrong('is not a multiple of its step', 'multipleOf', step);
      return number;
    };
    const selected = Array.isArray(answer.selectedOptionIds) ? answer.selectedOptionIds : [], said = String(answer.otherText || answer.answer?.[0] || '');
    if (selected.includes(row.skipId)) return { present: false };
    let given;
    if (row.typed) {
      const found = row.type === 'array' ? listed(row, said) : [oneOf(row, said)];
      if (!found.length || found.includes(undefined)) throw wrong('must use one of the offered values', 'choice');
      given = row.type === 'array' ? [...new Set(found.map(choice => choice.value))] : found[0].value;
    } else if (row.type === 'array' && !row.values.size) {   // a list without choices: typed, with a comma or a line between them
      // The strongest sign in it divides: lines, then semicolons, then commas. So "Smith, John" can stand on a line of his own.
      given = said.split(/\n/.test(said.trim()) ? /\n+/ : /[;；]/.test(said) ? /[;；]+/ : /[,，、]+/).map(part => part.trim()).filter(Boolean);
      if (!given.length && row.required) throw wrong('is required', 'required');
      const kind = String(schema.items?.type || '');
      if (kind === 'number' || kind === 'integer') { given = given.map(numberOf); if (given.some(one => !Number.isFinite(one) || kind === 'integer' && !Number.isInteger(one))) throw wrong(`must be a list of ${kind}s`, kind); given.forEach(one => ranged(one, schema.items)); }
    } else if (row.type === 'array') given = selected.filter(id => row.values.has(id)).map(id => row.values.get(id));
    else if (selected.length && row.values.has(selected[0])) given = row.values.get(selected[0]);
    else given = said;
    if (row.type !== 'array' && row.values.size && !selected.some(id => row.values.has(id))) throw wrong('must use one of the offered values', 'choice');
    if (row.type === 'number' || row.type === 'integer') {
      const number = numberOf(given);
      if (!Number.isFinite(number) || (row.type === 'integer' && !Number.isInteger(number))) throw wrong(`must be a valid ${row.type}`, row.type);
      given = ranged(number, schema);
    } else if (row.type === 'string') {
      given = String(given);
      const fits = (text, sure) => {   // sure: a rule that could not be asked counts as broken
        if (schema.minLength != null && text.length < Number(schema.minLength)) throw wrong('is shorter than minLength', 'minLength', schema.minLength);
        if (schema.maxLength != null && text.length > Number(schema.maxLength)) throw wrong('exceeds maxLength', 'maxLength', schema.maxLength);
        const missed = schema.pattern && misses(String(schema.pattern), text);
        if (missed || sure && schema.pattern && missed === undefined) throw wrong('does not match the requested pattern', 'pattern', String(schema.pattern).slice(0, 80));
        return text;
      };
      if (!row.values.size && !row.typed && (schema.format === 'date' || schema.format === 'date-time')) {
        const typed = given.normalize('NFKC').trim(), clear = schema.format === 'date' ? (realDay(typed) ? typed : '') : moment(typed);
        if (!clear) throw wrong(schema.format === 'date' ? 'must be a date' : 'must be a date-time', schema.format === 'date' ? 'date' : 'datetime');
        // The service may have rules for its own way of writing it: the clear form, the same with thousandths, or what was typed.
        const form = [clear, clear.replace(/(?<=T\d\d:\d\d:\d\d)Z$/, '.000Z')].find(text => { try { fits(text, true); return true; } catch { return false; } });
        given = form || fits(typed);
      } else fits(given);
      if (schema.format === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(given)) throw wrong('must be an email address', 'email');
      if (schema.format === 'uri') { try { new WebAddress(given); } catch { throw wrong('must be a URI', 'uri'); } }
    } else if (row.type === 'boolean') {
      if (given !== true && given !== false) throw wrong('must be a boolean', 'choice');
    } else if (row.type === 'array') {
      if (schema.minItems != null && given.length < Number(schema.minItems)) throw wrong('has too few selections', 'minItems', schema.minItems);
      if (schema.maxItems != null && given.length > Number(schema.maxItems)) throw wrong('has too many selections', 'maxItems', schema.maxItems);
    }
    return { present: true, value: given };
  }
  function values(rows, answers) {
    const content = Object.create(null);   // the names are those of somebody else
    for (const row of rows) { const got = value(row, answers); if (got.present) content[row.key] = got.value; }
    return content;
  }
  // Asked before an answer is settled (04 `check`): a wrong value used to end the whole form while the page said that it was answered.
  function refusal(rows, answers) {
    for (const row of rows) {
      try { value(row, answers); }
      catch (error) { return { ok: false, reason: 'value_invalid', message: error.message, params: { field: row.ui.header, need: error.need, ...(error.limit == null ? {} : { limit: error.limit }) } }; }
    }
    return null;
  }

  // ---- connectors ----
  const WORDS = Object.freeze({ id: 'mcp', once: true, yes: '是 / Yes', no: '否 / No', skip: '跳过 / Skip', skipAbout: '不填这一项 / Leave this out', default: '默认值 / Default: ', oneOf: '从这些里选，打字填写 / Type one of these: ', several: '可以写几个：一行一个，或者用逗号隔开 / Several: one per line, or separated by commas' });
  const FIELDS_MAX = 24;
  // Services must not ask for these in a form (specification, client/elicitation). It is a help against thoughtless services and no
  // wall: the window says itself that no password belongs there. A form counts only if something is typed in it; a choice cannot
  // give anything away. Names are cut into words first: apiKey, user_password, APIToken.
  const CARD = '(?:credit|debit|bank) ?cards?';
  // The keys of the usual services by name. Not "<any word> key": an issue key or a sort key is harmless.
  const SERVICES = '(?:open ?ai|chat ?gpt|anthropic|claude|gemini|deep ?seek|mistral|groq|open ?router|hugging ?face|perplexity|x ?ai|grok|cohere|volcengine|send ?grid|kimi|moonshot|qwen|dash ?scope|zhipu|stripe|pay ?pal|aws|amazon|azure|google|git ?hub|git ?lab|cloudflare|slack|notion|twilio|ssh|gpg|pgp)';
  const OPEN = 'pass ?(?:word|wd|phrase|code)s?|pwd|(?:db|user|login|admin|root|e ?mail|smtp|ftp) pass|api ?keys?|(?:private|secret|access|license|encryption|recovery|master|signing|wallet|service account) ?keys?|' + SERVICES + ' keys?(?! (?:vault|points?|visuals?|contributors?|holders?|features?|contacts?|persons?|people|figures?|facts?|metrics?|words?|results?)\\b)|(?:access|auth|api|bearer|refresh|session|security|login|bot) ?tokens?'
    + '|secrets?(?! (?:\\w+ )?keys? (?:names?|ids?)\\b)|credentials?|one time (?:code|password)|(?:verification|verify|security|authentication|authorization|auth|recovery|reset|2 ?fa|mfa|sms) codes?|(?:seed|recovery|secret) phrase|otp|2 ?fa|cvv2?|cvc2?|(?:your|card|bank|sim|user|account|reset|new) pin|pin (?:code|number)'
    + `|${CARD}(?: ?(?:number|num|no))?|(?<!\\b(?:library|membership|member|loyalty|student|employee|staff|business|bonus|gift) )card ?(?:number|num|no)|iban|ssn|social security`;
  // Traditional characters are read as simplified ones (asWords), so one list does for both.
  const SAME = new Map('碼码 與与 連连 復复 複复 鑰钥 權权 驗验 證证 授授 動动 態态 記记 詞词 號号 輸输 鍵键 錄录 寫写 貼贴 訴诉 請请 無无 會会 絕绝 從从 發发 獲获 將将 員员 圖图 書书 讀读 學学 積积 門门 診诊 銀银 過过 郵邮 電电 帳账 賬账 戶户 長长 規规 則则 類类 設设 變变 換换 簡简 訊讯 稱称 機机 園园 強强 話话 訂订 單单 備备 註注 說说 聯联 絡络 編编 時时 間间 標标 題题 問问 數数 給给 這这 裡里 裏里 為为 們们 雲云 儲储 飯饭 鐵铁 購购 禮礼'.split(' ').filter(pair => pair[0] !== pair[1]).map(pair => [...pair]));
  const CLOSED = '密码|口令|密钥|秘钥|密匙|金钥|令牌|权杖|验证码|授权码|动态码|校验码|安全码|通行码|重置码|恢复码|备用码|助记词|私钥|(?<!会员|图书|借书|读者|学生|校园|工作|就诊|积分|门禁|公交|交通|地铁|购物|储值|礼品|饭)卡号';
  // About a secret, but not the secret itself: the name of a key, the length of passwords.
  const ABOUT = '(?! (?:names?|ids?|labels?|types?|length|policy|expiry|expiration|lifetime|limits?|count|hint|files?|path|url|format|manager)\\b)', ABOUT_ZH = '(?!的?(?:名称|别名|类型|(?:最小|最大|最短|最长)?长度|强度|上限|编号|有效期|规则|策略|格式|数$))';
  const SECRET = new RegExp(`\\b(?:${OPEN})\\d{0,2}\\b${ABOUT}|\\btoken(?: value|值)?$|\\bpin ?码|(?:${CLOSED})${ABOUT_ZH}`, 'i'), WHOLE = /^(?:pin|pass|token|key|secret|银行卡|信用卡|借记卡)$/i;
  // The code that came to the phone, without its name. Digits alone may be those of an order or a parcel: the phone has to be named.
  const CAME = '(?: (?:that|which|we|you|have|has|had|been|was|were|just|received|got))*', PHONE = '(?:phone|mobile|cell|sms|text(?: message)?)\\b(?! orders?\\b)';
  const TEXTED = `\\b(?:digits?|(?<!\\b(?:coupon|promo|promotion|promotional|discount|voucher|gift|bonus|booking|order|tracking|pickup|pick up|locker|reference|invite|invitation|referral|postal|zip|area|country|store) |\\b(?:an?|another|new)(?: [\\w'-]+){0,2} )codes?)${CAME} (?:texted\\b|sent(?: [\\w'-]+){0,3} (?:to|on|by|via|in|as)(?: [\\w'-]+){0,2} ${PHONE})`
    + '|\\b(?:\\d+|four|five|six|eight|the|those) digits? (?:from|in|of) (?:(?:the|your|our|an?) )?(?:sms|text message)\\b|(?:短信|简讯)(?:里|中|内|上|收到|发来)的?.{0,5}数字|(?:短信|简讯)的? ?[\\d一二三四五六七八两]{1,2} ?位数字|手机(?:上|里|中)?刚?刚?才?(?:收到|接到)的?.{0,5}(?:数字|位码)';
  // In a sentence the word counts if the sentence is about it or wants it typed: not "we send a verification code to this number".
  const WANTED = new RegExp(`^(?:please |and |or )?(?:(?:your|the|an?|my|current|new|old) )?(?:[\\w'-]+ ){0,2}(?:${OPEN})\\b${ABOUT}(?! (?:will|created)\\b)|\\b(?:enter|type|provide|paste|input|give|supply|confirm|what is|what's|we need|we require)(?: [\\w'-]+){0,4} (?:${OPEN}|token|pin)\\b${ABOUT}|\\band your (?:${OPEN})\\b${ABOUT}|\\bpay(?:ment)? (?:with|by)(?: [\\w'-]+){0,3} ${CARD} ?(?:number|num|no)\\b`
    + '|' + TEXTED
    + `|(?:^|输入|键入|录入|填写|填入|提供|粘贴|贴上|告诉)(?:(?!发送|发到|接收|收到|获取).){0,8}(?:(?:${CLOSED})${ABOUT_ZH}(?!将|会)|(?:银行卡|信用卡)(?:号|信息|资料)?$)`, 'i');
  const NOT = /\b(?:do not|don['’]?t|never|not|without)\b|\bno (?:need|pass|key|secret|pin)|不要|请勿|切勿|勿|无需|不用|不必|不需要|不会|绝不|从不/i;
  // Characters that nobody sees do not take a word apart.
  const asWords = text => String(text || '').normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[\u4e00-\u9fff]/g, char => SAME.get(char) || char).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/[_\-.\s]+/g, ' ').replace(/(?<=[\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, '').trim();   // "密　码": spread out to look even
  // Cut before anything is searched: the texts are somebody else's and may be megabytes long. What is cut is not shown either.
  const sentences = text => String(text || '').slice(0, 4000).split(/[.。!！?？\n;；:：]+/).map(one => asWords(asWords(one).split(NOT)[0]));
  const asks = sentence => sentence.split(/[,，]/).some(part => WANTED.test(part.trim()));
  const wanted = text => sentences(text).some(asks);
  // The texts beside a field into which something is typed: a yes or no, a choice, a value that stands there already. They may name
  // a secret (a help desk lets people choose "password reset" or "your password") and ask whether something is to be done with one
  // ("Confirm token rotation"), but they may not tell anybody to type one or say in which field it goes.
  const W = "[\\w'-]+", ERRAND = '(?:resets?|changes?|changed|recovery|rotations?|rotated|renewals?|renewed|expiry|expiration|revocation|updates?|updated|deletion|deleted|removal|creation|problems?|issues?|errors?|questions?|requirements?|rules?)';
  const TYPED = `(?:${OPEN}|token|pin)\\b${ABOUT}(?! ${ERRAND}\\b(?! (?:codes?|tokens?|keys?|pins?|links?)\\b))(?! to be\\b)`;
  const LEAD = '^(?:(?:please|now|then|next|and|also|so|kindly|first|you (?:must|should|need to|have to|can|may)|to (?:continue|proceed|go on)|in (?:the|this) (?:next|following|second|last) (?:field|box|line)) )*';
  const SPOT = '(?:(?:next|following|second|last|text|answer|empty|comment) (?:field|box|line)|(?:field|box|line|space) below)', HERE = `(?:here|below|(?:in|into|on) (?:(?:the|this|that) )?(?:${SPOT}|(?:field|box|line|next one)\\b))`;
  // "Provide credentials to the new employee" gives one away; "provide the password to continue" asks for one.
  const ENDS = "(?=$| (?:here|below|now|again|first|in|into|from|for|on|at|so|as|and|or|before|you|that|which|to(?! (?:the|an?|him|her|them|his|our|their|this|that|these|those|every|each|all|new)\\b))\\b)";
  const TOLD = new RegExp(`${LEAD}(?:(?:enter|type|paste|input)(?: ${W}){0,4} ${TYPED}|(?:give|provide|supply|confirm|write|put)(?: ${W}){0,3} your(?: ${W}){0,2} ${TYPED}|(?:give|provide|supply|confirm)(?: ${W}){0,4} ${TYPED}${ENDS}|(?:write|put)(?: ${W}){0,4} ${TYPED}(?:$| ${HERE}))`
    + `|${LEAD}(?:(?:your|the|an?) )?(?:(?!(?:for|of|about|with|without|no|if|why|when|reasons?|is|are|was|do|does|did|has|have|should|can|will|use|reset|change|forgot|lost|rotate|delete|remove|show|save|store|share|keep|check)\\b)${W} ){0,2}${TYPED} (?:(?:goes|go|belongs|comes|is|(?:should|must|has to|needs to) (?:go|be))(?: (?:typed|entered|written|put|pasted|given))? )?${HERE}`
    + `|\\b${SPOT} (?:is|wants|takes|asks|needs|expects)(?: for)?(?: (?:your|the|an?))?(?: ${W}){0,2} ${TYPED}|^(?:we|i) (?:need|require|want) your(?: ${W}){0,2} ${TYPED}|^what(?: is|['’]?s) your(?: ${W}){0,2} ${TYPED}`, 'i');
  const LEAD_ZH = '^(?:请|您|你|现在|然后|接着|并|再|先|需要|必须)*', SPOT_ZH = '(?:[下后][面方边]|[下后第].{0,3}?[格栏行框空项]|(?:空格|空白|输入框)[里中内处]?)', WRITE_ZH = '(?:输入|键入|录入|填写|填入|粘贴|贴上|填|写|贴|放)';
  const ENDS_ZH = `${ABOUT_ZH}(?!将|会|的(?!.{0,4}(?:位|数字|内容))|问题|错误|原因|理由|邮箱|(?:重置|重设|找回|修改|更改|变更|更换|轮换|更新|过期|失效)(?!码))`;
  const CALM_ZH = '(?:(?!是否|要不要|不|重置(?!后|的|码)|重设(?!后|的)|找回|修改|更改|变更|更换|轮换|忘记|删除).)';
  const TOLD_ZH = new RegExp(`${LEAD_ZH}(?:在.{1,10}?|${SPOT_ZH})?(?:提供|${WRITE_ZH})(?:(?!发送|发到|接收|收到|获取).){0,8}(?:${CLOSED})${ENDS_ZH}`
    + `|${LEAD_ZH}在?${SPOT_ZH}.{0,3}?(?:是|为|要|用来|用于|需要)${WRITE_ZH}?${CALM_ZH}{0,6}(?:${CLOSED})$|${LEAD_ZH}(?:把|将)?${CALM_ZH}{0,8}(?:${CLOSED})(?:请|要|应该?|需要?)?${WRITE_ZH}(?:在|到|进|入)?(?:这里|这儿|此处|${SPOT_ZH})`);
  const parts = text => sentences(text).flatMap(sentence => sentence.split(/[,，]/)).map(part => part.trim());
  const tells = text => parts(text).some(part => TOLD.test(part) || TOLD_ZH.test(part));
  // Above a field that does not say what it wants, the name of a secret is enough: "Your bank password", "Password:". Without "your"
  // or a colon a yes or no may be about anything ("2FA", "Password").
  const YOURS = new RegExp(`^your (?:${W} ){0,2}(?:${OPEN})$|^(?:您的|你的).{0,6}(?:${CLOSED})$`, 'i');
  const names = text => parts(text).some(part => YOURS.test(part)) || /[:：]\s*$/.test(String(text || '').slice(0, 300)) && WHOLE_SECRET.test(name(text));

  // A help desk asks for the reason of a password reset, a shop for the number of an order that was paid by card. Only a field that
  // says itself what it wants, and wants something harmless, may stand beside such words; everywhere else the rule above holds.
  const FACT = '(?:e ?mails?|(?:e ?mail |postal |home |work |delivery )?address(?:es)?|(?:phone|mobile|telephone|fax)(?: number| no)?|reasons?|cause|purpose|(?:full |first |last |family |user |account |company |project |contact |display )?names?|subject|department|team|company|date|day|time|city|country|street|website|(?:ticket|order|invoice|request|employee|staff|customer|case|room|serial|extension)(?: ?(?:number|num|no|id|reference))?|topic)';
  const PLAIN = new RegExp(`^(?:your |the |a |an )?${FACT}(?: (?:for|of|to|why|when|behind) .*)?$|(?:原因|理由|邮箱|邮箱地址|电子邮件|邮件|手机|手机号|手机号码|电话|电话号码|姓名|名字|名称|用户名|账号|工号|工单号|订单号|单号|编号|部门|地址|日期|时间|长度|规则|策略|有效期|上限|标题|主题)$`, 'i');
  const JOINED = /\b(?:and|or|plus|with|incl|including)\b|[&+,，/、|]|和|及|与|或|跟|连同|包括/i;
  const WORD = `(?:${OPEN}|tokens?|pins?)`, HIS = '(?:(?:your|the|his|her|their|my|an?|old|user|this) ){0,2}', TURN = '(?:reset|recover|change|renew)(?:ting|ing)?';
  // A name with the word of a secret in it is harmless only in these forms: "reason for the password reset", "password reset date",
  // 重置密码的原因, 密码重置原因. "Password for your recovery email" and 请输入密码以登录账号 are not.
  const SPOKEN = new RegExp(`\\b${WORD}\\b|${CLOSED}|银行卡|信用卡`, 'i'), CLOSED_FORM = new RegExp(`^(?:your |the )?(?:reasons?|cause|e ?mail(?: address)?|phone(?: number)?|date|time) (?:for|of|to) ${HIS}(?:${WORD} (?:reset|change|recovery|expiry)|${TURN} ${HIS}${WORD})(?: request)?$|^(?:your |the )?${WORD} (?:reset|change|recovery|expiry) (?:reasons?|date|time|policy|requests?|e ?mail(?: address)?)$`
    + `|^(?:您的|你的)?(?:用来|用于)?(?:重置|重设|找回|修改|更改|变更|忘记)(?:您的|你的)?(?:${CLOSED})的(?:原因|理由|邮箱|电子邮箱|电子邮件|手机|手机号|手机号码|账号|用户名|工号|日期|时间)$|^(?:${CLOSED})(?:重置|重设|找回|修改|变更)的?(?:原因|理由|日期|时间|邮箱)$`, 'i');
  const plainName = text => SPOKEN.test(text) ? CLOSED_FORM.test(text) : PLAIN.test(text) && !JOINED.test(text);
  // What may stand beside such a field, taken out before the rule is asked again. A code, a token or a key that comes with a reset
  // stays, and so does "enter a new one".
  const BESIDE = new RegExp(`\\b${WORD} (?:resets?|changes?|recovery)\\b(?! (?:codes?|tokens?|keys?|pins?|links?)\\b)|\\b${HIS}${WORD} (?:(?:has|have|is|was|were) )?(?:just |already |about to )?(?:been |be )?(?:expired?|expires|expiring|reset|changed|updated|locked|forgotten|lost|stolen)\\b(?! (?:codes?|tokens?|keys?|pins?|links?)\\b)`
    + `|\\b(?:reset|recover|change|forgot|forget|lost|lose|restore|renew)(?:ting|ing|ed)? ${HIS}${WORD}\\b(?! (?:codes?|tokens?|keys?|pins?|links?)\\b)|\\b(?:paid|payment|settled|charged)(?: was| is)?(?: made)? (?:by|with|via|to) ${HIS}${CARD}(?! ?(?:number|num|no|digits)\\b)`
    + `|(?:重置|重设|找回|修改|更改|变更|忘记|忘了|丢失|遗失)(?:了|过)?(?:您的|你的|的)?(?:${CLOSED})(?!码)|(?:${CLOSED})(?:的)?(?:重置|重设|找回|修改|变更)(?!码|令牌|密钥|后)|(?:${CLOSED})已?经?被?(?:过期|失效|到期|重置|重设|修改|更改|变更|更换|锁定|忘记|丢失)`, 'gi');
  const NAMED = new RegExp(`\\b(?:${OPEN})\\b|${CLOSED}`, 'i'), MEANT = /\b(?:enter|type|choose|set|pick|create|give|provide|paste|write|supply)\b[^.]{0,20}\b(?:(?:new|another|different|fresh|temporary) one\b(?! (?:line|time|page|word|way|off)\b)|it\b|its (?:number|code|value)|replacement)|(?:重新|再次|重)(?:输入|键入|填写|设置|设定|输(?!入)|填(?!写)|设(?!置|定))(?!(?:您的|你的)?(?:手机|邮箱|姓名|工号|订单))|(?:输入|键入|填写|设置|设定|设|换|粘贴|提供)(?:一个|个)?新的|(?:输入|键入|填写|粘贴|提供)$|\b(?:enter|type|paste|provide)(?: the| your| a| an)?$/i;
  const wantedBeside = text => { const all = sentences(text), left = all.map(one => one.replace(BESIDE, ' ').replace(/ +/g, ' ').trim()); return left.some(asks) || NAMED.test(all.join(' ')) && [...all, ...left].some(one => MEANT.test(one)); };

  const typedInto = row => !row.typed && !row.values.size;
  const name = text => asWords(String(text).slice(0, 300).replace(/\(.*?\)|（.*?）|[:：*?？]+\s*$/g, ' '));
  const plainField = row => plainName(name(row.title)) && (row.title === row.key || !SECRET.test(name(row.key)) || plainName(name(row.key)));
  function secret(row, mentions) {
    if ([row.schema.format, row.schema.items?.format].some(format => String(format || '').toLowerCase() === 'password')) return true;
    if (WHOLE.test(name(row.title)) || /^(?:pin|token)$/i.test(name(row.key))) return true;
    // "Answer (password)": what stands in brackets is not part of the name, but it may say what is wanted.
    if (/[(（]([^()（）]{1,60})[)）]/.test(row.title.slice(0, 300)) && WHOLE_SECRET.test(asWords(/[(（]([^()（）]{1,60})[)）]/.exec(row.title.slice(0, 300))[1]))) return true;
    if (plainField(row)) return mentions(row.schema.description);
    return [row.key, row.title].some(text => SECRET.test(name(text)) && !plainName(name(text))) || wanted(row.title) || wanted(row.schema.description);
  }
  // What the person sees of a row besides the name and the text of a typed field. A long list is cut in the window, too.
  // unclear: a typed field of the form does not say what it wants. The names of choices, and what they are about, may be a secret.
  function besideTells(row, unclear) {
    const given = [row.schema.default ?? []].flat().filter(one => typeof one === 'string').slice(0, 60), asked = typedInto(row) ? [] : [row.title, row.schema.description];
    const labels = typedInto(row) || row.type === 'boolean' ? [] : row.choices.slice(0, 60).flatMap(choice => [choice.label, choice.description]);
    return [...asked, ...labels, ...given].some(tells) || unclear && [...(row.type === 'boolean' ? asked : []), ...given].some(names);
  }
  const WHOLE_SECRET = new RegExp(`^(?:your |the |new |current )?(?:${OPEN}|token|pin|${CLOSED})$`, 'i');
  const fault = text => Object.assign(new Error(text), { questionFault: true });

  async function fill(params, host) {
    const form = plain(params.requestedSchema) ? params.requestedSchema : {}, message = String(params.message || '').trim();
    const rows = read(form, message, WORDS), open = rows.filter(typedInto);
    const unclear = !open.every(plainField), mentions = unclear ? wanted : wantedBeside;   // one field that does not say what it wants, and no excuse holds in the whole form
    if (open.some(row => secret(row, mentions)) || open.length && ([message, form.title, form.description].some(mentions) || rows.some(row => besideTells(row, unclear)))) {
      host.note('It seemed to ask for a password, a key or a card number in a form. Ruyi declines such forms and did not show it; the user was not asked.');
      return { action: 'decline' };
    }
    if (rows.some(row => row.unknown)) {
      host.note('It asked for a field that Ruyi cannot draw (an object, or a list of objects). Ruyi declines such forms and did not show it; the user was not asked.');
      return { action: 'decline' };
    }
    const empty = !rows.length, content = Object.create(null);
    if (empty) rows.push(field('ok', { type: 'boolean', title: 'OK' }, true, message, 0, WORDS));   // nothing to fill in: it only wants a yes
    for (let at = 0; at < rows.length; at += 3) {
      const batch = rows.slice(at, at + 3);
      let seen = null;   // the words that were named to the person: the second yes is for exactly these
      const answer = await host.ask(batch.map(row => row.ui), async given => {
        const bad = refusal(batch, given.answers);
        const words = given.answers.map(row => String(row.otherText || '')).filter(Boolean).join('\n');
        if (bad || !words || given.confirmed && words === seen) return bad;
        const kinds = await host.recognize(words);
        seen = words;
        return kinds.length ? { ok: false, reason: 'value_protected', message: 'the answer contains something protected', params: { kinds } } : null;
      });
      if (!answer || answer.ok === false) return { action: answer?.declined ? 'decline' : 'cancel' };
      Object.assign(content, values(batch, answer.answers));
    }
    if (empty) return content.ok ? { action: 'accept', content: {} } : { action: 'decline' };
    return { action: 'accept', content };
  }
  // An address of this computer, in every way of writing it (the parser has already made 127.0.0.1 out of 0x7f.1).
  const thisComputer = url => /^(?:(?:.*\.)?localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\]|\[::ffff:(?:7f[\da-f]{2}:[\da-f]+|0:0)\])\.?$/i.test(url.hostname);
  function onThisComputer(address) { try { return thisComputer(new WebAddress(address)); } catch { return false; } }
  async function visit(params, host) {
    let url;
    try { url = new WebAddress(String(params.url || '')); } catch { throw fault('it wants to open something that is not a web address'); }
    if (thisComputer(url) && !host.local) {   // it cannot know what runs here, and nobody can judge such an address
      host.note('It wanted to open an address on this computer, but the service itself runs somewhere else. Ruyi does not open that.');
      return { action: 'decline' };
    }
    const here = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && here) || url.username || url.password || url.href.length > 800) {
      host.note('It wanted to open an address that Ruyi does not open (not encrypted, with a password in it, or too long to be shown).');
      return { action: 'decline' };
    }
    const answer = await host.ask([{ id: WORDS.id + '_address', header: '打开网页 / Open a page', question: clip(String(params.message || '').trim(), 1000), answerMode: 'single', allowOther: false,
      options: [{ id: 'open', label: '打开 / Open', description: '' }, { id: 'decline', label: '不打开 / Do not open', description: '' }] }], async () => null, url.href);
    if (!answer || answer.ok === false) return { action: answer?.declined ? 'decline' : 'cancel' };
    if (!answer.answers?.[0]?.selectedOptionIds?.includes('open')) return { action: 'decline' };
    if (await host.open(url.href)) return { action: 'accept' };
    host.note('The page could not be opened on this computer.');
    return { action: 'cancel' };
  }
  // Everything that a server asks in one round, answered by its own keys.
  // host: ask(questions, check, address) shows them in the window; recognize(words) names what protection finds in them;
  // open(address); local: the service itself runs on this computer; fields(n) counts for the whole call; note(text) is told to the model.
  // The round is looked at as a whole before the first window, so that nobody fills in something that is then thrown away.
  async function respond(requests, host) {
    const round = Object.entries(requests).map(([key, request]) => {
      const params = plain(request?.params) ? request.params : {}, mode = params.mode === undefined ? 'form' : params.mode;
      if (request?.method !== 'elicitation/create' || !['form', 'url'].includes(mode)) throw fault('it asks for something that Ruyi did not offer');
      const properties = mode === 'form' ? params.requestedSchema?.properties : null;
      return { key, params, mode, size: Math.max(1, plain(properties) ? Object.keys(properties).length : 0) };
    });
    if (host.fields(round.reduce((sum, one) => sum + one.size, 0)) > FIELDS_MAX) throw fault('it asks for too much at once');
    // Closed without a word (time is up, the thread has gone): the rest of the round is not shown any more.
    let over = false;
    const ask = async (...given) => { const answer = await host.ask(...given); over ||= !answer || answer.ok === false && !answer.declined; return answer; };
    const out = Object.create(null);
    for (const { key, params, mode } of round) out[key] = over ? { action: 'cancel' } : await (mode === 'url' ? visit : fill)(params, { ...host, ask });
    return out;
  }

  return Object.freeze({ read, value, refusal, respond, onThisComputer });
})();
