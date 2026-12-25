// How a service is connected, in one place (plan 167, slice 接1): the address as it is or completed, address parameters, where the
// key goes, which header and parameter values are no secret. Everything that builds an address or headers for a service, hides
// their values or stores them asks here.
//
//   provider.connection = {                 absent = connected as every service before 3.4
//     exact: true,                          the conversation request goes to baseUrl as it stands
//     exactBackups: [url],                  the same for these entries of extraBaseUrls
//     auth, authHeader,                     where the key goes (KEY_PLACES); the name belongs to auth 'header'
//     query: [{ name, value, plain }],      joined to every address of the service, last, with URL
//     plainHeaders: [name] }                headers whose values the user calls no secret; every other value is one
//
// config.json holds none of this inside providers[]: 3.3 and earlier drop fields they do not know there, but keep a top-level key
// they do not know. So one key, providerConnections, holds a row per service id (toDisk / fromDisk). The row also keeps the whole
// of a key or header value that those versions would cut (400 / 2048 characters). It belongs to the addresses it was written for:
// if one of them was changed by an older version, the row does not follow.
//
// No outgoing edges: URL comes from node:url, everything else is handed in.
const ProviderConnection = (({ URL: UrlApi, URLSearchParams: QueryApi }, cryptoApi) => {
  const LIMITS = Object.freeze({ value: 8192, name: 80, rows: 20, address: 400, bytes: 24576 });
  const KEY_PLACES = Object.freeze(['auto', 'bearer', 'x-api-key', 'api-key', 'header', 'none']);
  const MASK = '••••';
  const OLD_CUTS = Object.freeze({ key: 400, header: 2048 });   // where 3.3 and earlier cut
  const ENDPOINT = /\/(?:chat\/completions|responses|messages)$/i;
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const trimmed = value => String(value == null ? '' : value).trim();
  const lower = value => String(value).toLowerCase();
  const list = value => (Array.isArray(value) ? value : []);
  const rows = provider => list(provider?.connection?.query);

  // ── Shape ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Services saved before 3.4 have no marks. What those versions showed in clear stays in clear; everything else is a secret.
  const LOOKS_SECRET = /(?:auth|key|token|secret|credential|signature|cookie|password|passwd|session|bearer|^sig$)|(?:^|[_-])(?:pat|pwd|pass|pin|ak|sk)(?:$|[_-])/i;
  const oldMark = (name, value) => !LOOKS_SECRET.test(name) && !/^(?:Bearer|Basic|Token)\s+\S/i.test(String(value)) && !/:\/\/[^/@]*@|[?&][^=&]*(?:key|token|secret|sig)[^=&]*=/i.test(String(value));
  function headerIsPlain(provider, name) {
    const marks = provider?.connection?.plainHeaders;
    if (Array.isArray(marks)) return marks.some(mark => lower(mark) === lower(name));
    return oldMark(name, provider?.extraHeaders?.[name] ?? '');
  }
  // One canonical shape from what the page, the disk or memory hands in; undefined when nothing differs from an ordinary service.
  // headers and backups are the cleaned ones of the same service. realValue empties a mask that got this far.
  function clean(raw, { headers = {}, backups = [], baseUrl = '', realValue = value => value } = {}) {
    const given = object(raw) ? raw : {}, names = Object.keys(headers), out = {};
    if (given.exact === true && baseUrl) out.exact = true;
    const exactBackups = backups.filter(url => list(given.exactBackups).includes(url));
    if (exactBackups.length) out.exactBackups = exactBackups;
    if (KEY_PLACES.includes(given.auth) && given.auth !== 'auto') {
      out.auth = given.auth;
      if (given.auth === 'header') out.authHeader = trimmed(given.authHeader);
    }
    const query = list(given.query).filter(row => object(row) && typeof row.name === 'string' && row.name.trim())
      .map(row => ({ name: row.name.trim(), value: realValue(typeof row.value === 'string' ? row.value : ''), ...(row.plain === true ? { plain: true } : {}) }));
    if (query.length) out.query = query;
    if (names.length) {
      const marks = (object(raw) ? list(given.plainHeaders) : names.filter(name => oldMark(name, headers[name]))).map(lower);
      out.plainHeaders = names.filter(name => marks.includes(lower(name)));
    }
    return Object.keys(out).length ? out : undefined;
  }

  // ── Addresses ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 3.3 and earlier glue the path to the end of the text. Where that ends up after a '#', a bare '?' or inside an address in
  // the last parameter (a relay: ...?url=https://...), it works today and stays exactly as it is.
  const joinedAsBefore = text => text.includes('#') || text.endsWith('?') || /[?&][^=&]*=https?:\/\/[^&]*$/i.test(text);
  // What was written behind the '?' of an address becomes parameters. An address that already names the conversation endpoint is
  // complete. One that is taken as it is keeps the slash at its end.
  function takeOver(address, query = [], exact = false) {
    const text = trimmed(address), at = text.indexOf('?');
    if (at < 0 || joinedAsBefore(text) || text.includes(MASK)) return { address: text, query, exact };
    const own = [...new QueryApi(text.slice(at + 1))].filter(([name]) => name.trim()).map(([name, value]) => ({ name, value }));
    const path = exact ? text.slice(0, at) : text.slice(0, at).replace(/\/+$/, '');
    return { address: path, query: [...query.filter(row => !own.some(mine => mine.name === row.name)), ...own], exact: exact || ENDPOINT.test(path) };
  }
  function withQuery(url, query) {
    if (!url || !query.length) return url;
    let joined; try { joined = new UrlApi(url); } catch { return url; }
    for (const row of query) joined.searchParams.delete(row.name);
    for (const row of query) joined.searchParams.append(row.name, row.value);
    joined.hash = '';
    return joined.href;
  }
  // The address of one request. complete(text) is the rule of the protocol for an ordinary address. Only the conversation request
  // uses an exact address; the others are completed from it, without the conversation endpoint at its end.
  function address(service, complete, conversation = false) {
    const provider = typeof service === 'string' ? { baseUrl: service } : service || {}, connection = provider.connection;
    if (!connection) return complete(provider.baseUrl);
    const text = trimmed(provider.baseUrl);
    if (!connection.exact || !text) return withQuery(complete(provider.baseUrl), rows(provider));
    return withQuery(conversation ? text : complete(text.replace(/\/+$/, '').replace(ENDPOINT, '')), rows(provider));
  }
  const joinQuery = (provider, url) => withQuery(url, rows(provider));   // for an address that a caller made from the one above
  // The address without its parameters, for names, logs and keys of a cache.
  const withoutQuery = provider => (rows(provider).length ? { ...provider, connection: { ...provider.connection, query: [] } } : provider);
  // For people to read: the values that are secrets are not in it.
  const shownQuery = provider => rows(provider).map(row => encodeURIComponent(row.name) + '=' + (row.plain ? encodeURIComponent(row.value) : MASK)).join('&');
  // Every address the key of a service goes to: the conversation, speech (audioBaseUrl, else the same) and the backups.
  function addresses(provider) {
    const base = trimmed(provider?.baseUrl);
    return [...new Set([base, trimmed(provider?.audioBaseUrl) || base, ...list(provider?.extraBaseUrls).map(trimmed)].filter(Boolean))].sort();
  }
  // The same service at one of its backup addresses.
  const atBackup = (provider, url) => ({ ...provider, baseUrl: url,
    ...(provider.connection ? { connection: { ...provider.connection, exact: list(provider.connection.exactBackups).includes(url) } } : {}) });

  // ── Headers ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const sentBy = new WeakMap();   // headers object -> the service it was built for (redirects, cleaning of error replies)
  const headerOf = (headers, name) => (Object.hasOwn(headers, name) ? name : Object.keys(headers).find(key => lower(key) === lower(name)));
  function put(headers, name, value) {
    if (!name || name === '__proto__') return;
    const same = headerOf(headers, name);
    if (same !== undefined && same !== name) delete headers[same];
    headers[name] = value;
  }
  // [name, value] of the key; place 'auto' is what the caller's own rule says, null = no key is sent.
  function keyHeader(provider, auto) {
    const key = trimmed(provider?.apiKey), place = provider?.connection?.auth || 'auto';
    if (!key || place === 'none') return null;
    if (place === 'auto') return auto(key);
    return place === 'bearer' ? [['authorization', 'Bearer ' + key]] : [[place === 'header' ? provider.connection.authHeader : place, key]];
  }
  const bearer = key => [['authorization', 'Bearer ' + key]];
  // fixed first, then the key, then more, then what the user wrote: names are compared without regard to case, the user's own win.
  function headers(provider, { fixed = {}, auto = bearer, more = {} } = {}) {
    const out = { ...fixed };
    for (const [name, value] of keyHeader(provider, auto) || []) put(out, name, value);
    Object.assign(out, more);
    for (const [name, value] of Object.entries(provider?.extraHeaders || {})) put(out, name, value);
    sentBy.set(out, provider);
    return out;
  }
  // Speech, pictures and films send the user's headers first and the key behind them.
  function headersKeyLast(provider, auto = bearer) {
    const out = {};
    for (const [name, value] of Object.entries(provider?.extraHeaders || {})) put(out, name, value);
    for (const [name, value] of keyHeader(provider, auto) || []) if (name && headerOf(out, name) === undefined) out[name] = value;
    sentBy.set(out, provider);
    return out;
  }

  // ── Secrets ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // The one rule: the key, every header value and every parameter value that is not marked as no secret. Header and parameter
  // values below six characters ("1", "true") are left out: looked for in a text they would be found everywhere.
  function ownSecrets(provider) {
    const out = new Set(), add = (value, least) => { const text = trimmed(value); if (text.length >= least) out.add(text); };
    add(provider?.apiKey, 1);
    for (const [name, value] of Object.entries(provider?.extraHeaders || {})) {
      if (headerIsPlain(provider, name)) continue;
      add(value, 6);
      add((/^(?:Bearer|Basic|Token)\s+(.+)$/i.exec(trimmed(value)) || [])[1], 6);
    }
    for (const row of rows(provider)) if (!row.plain) add(row.value, 6);
    return [...out];
  }
  // A value as an address carries it: encodeURIComponent and URLSearchParams (what is really sent) differ for ~ ! ' ( ) and the space.
  const inAddress = value => [encodeURIComponent(value), new QueryApi([['x', value]]).toString().slice(2)];
  function secretValues(provider) {
    const out = new Set(ownSecrets(provider));
    for (const row of rows(provider)) if (!row.plain && out.has(trimmed(row.value))) inAddress(trimmed(row.value)).forEach(text => out.add(text));
    return [...out];
  }
  // Others write a value back in their own way: other characters as codes, codes in small letters or encoded once more, \/ and
  // \u0026 in JSON, &amp; in a page. So a text and a value are compared by the bytes that remain when all of this is undone; a '+'
  // counts as a space and a backslash does not count. start and end say where a byte stands in the text.
  const WRITTEN = /%(?:25)*([0-9a-fA-F]{2})|\\+u([0-9a-fA-F]{4})|&#(?:[xX]([0-9a-fA-F]{1,5})|([0-9]{1,6}));|&(amp|quot|apos|lt|gt);|\\+(["/])|\\+|[^%&\\\u0080-\u{10ffff}]+|[^]/gu;
  const PAGE = Object.freeze({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' });
  function bytesOf(text) {
    const bytes = [], start = [], end = [], add = (byte, from, to) => { bytes.push(byte === 43 ? 32 : byte); start.push(from); end.push(to); };
    for (const { 0: all, 1: percent, 2: unit, 3: hex, 4: decimal, 5: name, 6: escaped, index } of text.matchAll(WRITTEN)) {
      if (percent) { if (lower(percent) !== '5c') add(parseInt(percent, 16), index, index + all.length); continue; }
      if (all[0] === '\\' && !unit && !escaped) continue;
      const code = unit || hex ? parseInt(unit || hex, 16) : decimal ? Number(decimal) : -1, char = code >= 0 ? String.fromCodePoint(code) : PAGE[name] || escaped;
      if (char || all.codePointAt(0) > 127) for (const byte of Buffer.from(char || all)) add(byte, index, index + all.length);
      else for (let i = 0; i < all.length; i++) add(all.charCodeAt(i), index + i, index + i + 1);
    }
    return { bytes: Buffer.from(bytes), start, end };
  }
  // A text without the secrets of a service. The bytes first; what looks like a code inside of a value itself is found as it stands.
  function scrub(text, provider, mark) {
    let said = text, written = null;
    for (const value of ownSecrets(provider).filter(one => one.length >= 6).sort((a, b) => b.length - a.length)) {
      const { bytes: wanted } = bytesOf(value);
      if (wanted.length >= 4) {
        written ||= bytesOf(said);
        let left = '', from = 0;
        for (let at = written.bytes.indexOf(wanted); at >= 0; at = written.bytes.indexOf(wanted, at + wanted.length)) { left += said.slice(from, written.start[at]) + mark; from = written.end[at + wanted.length - 1]; }
        if (from) { said = left + said.slice(from); written = null; }
      }
      for (const form of [JSON.stringify(value).slice(1, -1), ...inAddress(value), value]) if (said.includes(form)) { said = said.split(form).join(mark); written = null; }
    }
    return said;
  }
  const maskValue = value => (!value ? '' : value.length > 8 ? MASK + value.slice(-4) : MASK);
  const masked = value => typeof value === 'string' && value.startsWith(MASK);
  // For the page: values that are secrets are masked; the mask of an address is the caller's rule.
  function mask(provider, shownUrl) {
    const out = {};
    if (provider.extraHeaders) out.extraHeaders = Object.fromEntries(Object.entries(provider.extraHeaders).map(([name, value]) => [name, headerIsPlain(provider, name) ? value : maskValue(String(value))]));
    if (provider.connection) {
      out.connection = { ...provider.connection };
      if (provider.connection.exactBackups) out.connection.exactBackups = provider.connection.exactBackups.map(shownUrl);
      if (provider.connection.query) out.connection.query = rows(provider).map(row => ({ ...row, value: row.plain ? row.value : maskValue(row.value) }));
    }
    return out;
  }
  // Masked parameter values get back what stands under the same name; what has no counterpart stays masked and is refused.
  function restoreQuery(provider, before) {
    const left = [...rows(before)];
    if (!rows(provider).some(row => masked(row.value))) return provider;
    const query = rows(provider).map(row => {
      if (!masked(row.value)) return row;
      const at = left.findIndex(old => old.name === row.name && maskValue(old.value) === row.value && !(row.plain === true && old.plain !== true));
      return at < 0 ? row : { ...row, value: left.splice(at, 1)[0].value };
    });
    return { ...provider, connection: { ...provider.connection, query } };
  }
  // Fields that still carry a mask. A masked header needs the same header in the saved service, and it cannot be called "no
  // secret" while its value is hidden: that would show it.
  function maskedFields(provider) {
    const hit = [];
    if (masked(provider?.apiKey)) hit.push('apiKey');
    for (const [name, value] of Object.entries(provider?.extraHeaders || {})) if (masked(value)) hit.push('extraHeaders.' + name);
    for (const row of rows(provider)) if (masked(row.value)) hit.push('query.' + row.name);
    return hit;
  }
  // The names of headers are compared without regard to case: X-Dept written as x-dept is the same header.
  const withoutCounterpart = (provider, before) => Object.entries(provider?.extraHeaders || {}).filter(([name, value]) => masked(value)
    && (headerOf(before?.extraHeaders || {}, name) === undefined || headerIsPlain(provider, name) && !headerIsPlain(before, name))).map(([name]) => 'extraHeaders.' + name);
  // Every masked field that has nothing to come back to, parameters included.
  const loose = (provider, before) => [...maskedFields(restoreQuery(provider, before)).filter(field => field.startsWith('query.')), ...withoutCounterpart(provider, before)];
  // The same for the card, by the number of the row.
  function valuesToTypeAgain(provider, before) {
    const names = { extraHeaders: Object.keys(provider?.extraHeaders || {}), query: rows(provider).map(row => row.name) };
    return loose(provider, before).map(field => { const at = field.indexOf('.'), kind = field.slice(0, at); return { field: kind, code: 'value_again', line: names[kind].indexOf(field.slice(at + 1)) + 1 }; });
  }
  const place = (provider, anthropic) => { const connection = provider?.connection || {}; return JSON.stringify([connection.auth || anthropic && provider.anthropicAuth || 'auto', lower(connection.authHeader || '')]); };
  // A saved key may only go where it went before: no new address, the same parameters, the same place (or none at all).
  function notWidened(next, before) {
    const known = new Set(addresses(before)), anthropic = next?.apiStyle === 'anthropic' && before?.apiStyle === 'anthropic';
    const query = provider => JSON.stringify(rows(provider).map(row => row.name + '=' + row.value).sort());
    return addresses(next).every(url => known.has(url)) && query(next) === query(before) && (next?.connection?.auth === 'none' || place(next, anthropic) === place(before, anthropic));
  }

  // ── config.json ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const spot = url => cryptoApi.createHash('sha256').update(trimmed(url).replace(/[?#].*$/, '').replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1').replace(/\/+$/, '')).digest('hex').slice(0, 16);
  function toDisk(provider) {
    const connection = provider.connection, keep = {}, row = { at: [...new Set(addresses(provider).map(spot))] };
    const long = Object.entries(provider.extraHeaders || {}).filter(([, value]) => value.length > OLD_CUTS.header);
    if (String(provider.apiKey || '').length > OLD_CUTS.key) keep.key = provider.apiKey;
    if (long.length) keep.headers = Object.fromEntries(long);
    if (!connection && !Object.keys(keep).length) return null;
    const exact = [...(connection?.exact ? [provider.baseUrl] : []), ...list(connection?.exactBackups)].map(spot);
    if (exact.length) row.exact = exact;
    for (const name of ['auth', 'authHeader', 'plainHeaders']) if (connection?.[name] !== undefined) row[name] = connection[name];
    if (rows(provider).length) {
      row.query = rows(provider).map(({ name, plain }) => ({ name, ...(plain ? { plain } : {}) }));
      keep.query = rows(provider).map(({ value }) => value);
    }
    if (Object.keys(keep).length) row.keep = keep;
    return row;
  }
  function fromDisk(provider, row) {
    if (!object(row) || !object(provider)) return provider;
    const marks = Array.isArray(row.plainHeaders) ? { plainHeaders: row.plainHeaders } : {};
    if (!addresses(provider).every(url => list(row.at).includes(spot(url)))) return { ...provider, connection: marks };
    const keep = object(row.keep) ? row.keep : {}, is = url => list(row.exact).includes(spot(url)), out = { ...provider };
    if (typeof keep.key === 'string' && provider.apiKey === keep.key.slice(0, OLD_CUTS.key)) out.apiKey = keep.key;
    if (object(keep.headers) && object(provider.extraHeaders)) out.extraHeaders = Object.fromEntries(Object.entries(provider.extraHeaders).map(([name, value]) => [name,
      typeof keep.headers[name] === 'string' && value === keep.headers[name].slice(0, OLD_CUTS.header) ? keep.headers[name] : value]));
    out.connection = { ...marks, exact: is(provider.baseUrl), exactBackups: list(provider.extraBaseUrls).filter(is), auth: row.auth, authHeader: row.authHeader,
      query: list(row.query).map((item, i) => ({ ...item, value: list(keep.query)[i] ?? '' })) };
    return out;
  }
  // The services of a configuration as the program uses them. What came from memory or from the page carries its connection itself.
  function join(config) {
    const saved = object(config.providerConnections) ? config.providerConnections : {};
    delete config.providerConnections;
    return list(config.providers).map(provider => (object(provider) && !Object.hasOwn(provider, 'connection') && Object.hasOwn(saved, provider.id) ? fromDisk(provider, saved[provider.id]) : provider));
  }
  // The services as config.json holds them, and beside them the rows. A service that is gone takes its row along.
  function split(config) {
    if (!Array.isArray(config.providers)) return config;
    const held = config.providers.map(provider => [String(provider.id), toDisk(provider)]).filter(([, row]) => row);
    config.providers = config.providers.map(({ connection, ...provider }) => provider);
    if (held.length) config.providerConnections = Object.fromEntries(held);
    return config;
  }

  return Object.freeze({ LIMITS, KEY_PLACES, MASK, joinedAsBefore, clean, takeOver, address, joinQuery, withoutQuery, shownQuery, addresses, atBackup,
    headers, headersKeyLast, serviceOf: sent => sentBy.get(sent), headerIsPlain, headerOf, secretValues, scrub, mask, maskValue, restoreQuery, maskedFields, withoutCounterpart, loose, valuesToTypeAgain, notWidened, join, split });
})(require('node:url'), require('node:crypto'));

// What cannot be sent as it was written is refused with a code and the number of the line, never dropped or cut in silence. Only
// what changed against the saved service is looked at: a service that was saved before keeps working and can be saved again.
const ProviderConnectionCheck = (({ LIMITS, addresses, joinedAsBefore }) => {
  const NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/, VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;   // what HTTP allows in a header
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const bytes = value => Buffer.byteLength(JSON.stringify(value));
  const nameProblem = name => (!name.trim() ? 'name_empty' : !NAME.test(name.trim()) ? 'name_characters' : name.trim().length > LIMITS.name ? 'name_too_long' : '');
  const valueProblem = value => (value.length > LIMITS.value ? 'value_too_long' : !VALUE.test(value) ? 'value_characters' : '');
  function problems(provider, before) {
    const out = [], say = (field, code, line) => { if (code) out.push({ field, code, ...(line ? { line } : {}) }); };
    const key = String(provider?.apiKey || '').trim(), connection = provider?.connection || {}, was = before?.connection || {};
    if (provider?.apiKey !== before?.apiKey) say('apiKey', key.length > LIMITS.value ? 'key_too_long' : valueProblem(key) && 'key_characters');
    const known = new Set(addresses(before));
    for (const [field, urls] of [['baseUrl', [provider?.baseUrl]], ['audioBaseUrl', [provider?.audioBaseUrl]], ['extraBaseUrls', provider?.extraBaseUrls || []]]) {
      urls.forEach((url, i) => {
        const given = String(url || '').trim(); if (!given || known.has(given)) return;
        const line = field === 'extraBaseUrls' ? i + 1 : 0;
        say(field, given.length > LIMITS.address ? 'address_too_long' : field !== 'baseUrl' && given.includes('?') && !joinedAsBefore(given) ? 'address_parameters' : '', line);
      });
    }
    const headers = Object.entries(provider?.extraHeaders || {});
    if (!same(provider?.extraHeaders || {}, before?.extraHeaders || {})) {
      headers.forEach(([name, value], i) => {
        const twice = headers.slice(0, i).some(([other]) => other.trim().toLowerCase() === name.trim().toLowerCase());
        say('extraHeaders', nameProblem(name) || (twice ? 'name_twice' : valueProblem(String(value))), i + 1);
      });
      say('extraHeaders', headers.length > LIMITS.rows ? 'too_many' : bytes(headers) > LIMITS.bytes ? 'too_large' : '');
    }
    const query = connection.query || [];
    if (!same(query, was.query || [])) {
      query.forEach((row, i) => say('query', !String(row?.name || '').trim() ? 'name_empty' : row.name.length > LIMITS.name ? 'name_too_long' : String(row.value || '').length > LIMITS.value ? 'value_too_long' : '', i + 1));
      say('query', query.length > LIMITS.rows ? 'too_many' : bytes(query) > LIMITS.bytes ? 'too_large' : '');
    }
    if (connection.auth === 'header' && !same([connection.auth, connection.authHeader], [was.auth, was.authHeader])) say('authHeader', nameProblem(String(connection.authHeader || '')));
    return out;
  }
  const FIELDS = Object.freeze({ apiKey: '密钥', baseUrl: '地址', audioBaseUrl: '语音转写地址', extraBaseUrls: '备用地址', extraHeaders: '请求头', query: '网址参数', authHeader: '放密钥的请求头' });
  const SENTENCES = Object.freeze({
    key_too_long: '超过 ' + LIMITS.value + ' 个字，没有保存', key_characters: '里有网络请求不允许的字（例如中文或换行）',
    name_empty: '没有写名称', name_characters: '的名称里有不允许的字：名称只能用英文字母、数字和 - _ . 这类符号，冒号后面的内容写在“值”里', name_too_long: '的名称超过 ' + LIMITS.name + ' 个字',
    name_twice: '的名称和上面某一行相同（不分大小写）', value_characters: '的值里有网络请求不允许的字（例如中文或换行）', value_too_long: '的值超过 ' + LIMITS.value + ' 个字，没有保存',
    too_many: '最多 ' + LIMITS.rows + ' 行', too_large: '加起来太长', address_too_long: '超过 ' + LIMITS.address + ' 个字', address_parameters: '里不能带自己的参数：它和主地址用同一套网址参数',
  });
  const sentence = ({ field, code, line }) => FIELDS[field] + (line ? '第 ' + line + ' 行' : '') + (SENTENCES[code] || code) + '。';
  return Object.freeze({ problems, sentence, FIELDS });
})(ProviderConnection);

// 13bv (loaded last) hangs its routes here: handleApiRoutes(req, res, pathname). computerProxy(url) tells the proxy that this
// computer is set to use for an address, '' = none; without it only the environment variables count.
const ProviderCheckHooks = {};
