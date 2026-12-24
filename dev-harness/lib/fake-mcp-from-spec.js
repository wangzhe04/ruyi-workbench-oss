'use strict';
// A strict MCP server for tests, written only from the text of the specification, revision 2026-07-28, by somebody who had
// not seen Ruyi's client (24 December 2026). fake-mcp-remote.js comes from the author of the client and shares its
// misunderstandings, this one does not. So: if a test fails here, read the page that `problems` names before changing this file.
//
//   const { url, log, problems, close } = await require('./fake-mcp-from-spec').start();
//   node fake-mcp-from-spec.js --stdio     same server over stdin/stdout; problems go to the file PROBLEMS_FILE, one JSON per line
//
// Options of start(): port (0 = any free one), ttlMs (60000), stateTtlMs (600000).
// Use one server per client: ids, refused versions and so on are remembered per server. That memory only feeds
// `problems` and the check for ids used twice; everything else is answered from the request alone (stateless).
// Some rules are stated as plain facts, without a keyword ("removed", "is omitted"); they are noted as MUST.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');

const VERSION = '2026-07-28';
const SUPPORTED = [VERSION];
const SERVER_INFO = { name: 'from-spec-test-server', version: '1.0.0' };
const MCP = 'io.modelcontextprotocol/';
const page = (path) => `https://modelcontextprotocol.io/specification/${VERSION}/${path}`;
const P = {
  changelog: page('changelog'), base: page('basic/index'), versioning: page('basic/versioning'),
  http: page('basic/transports/streamable-http'), stdio: page('basic/transports/stdio'),
  mrtr: page('basic/patterns/mrtr'), cancellation: page('basic/patterns/cancellation'),
  tools: page('server/tools'), resources: page('server/resources'), elicitation: page('client/elicitation'),
};
const CODE = {
  parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603,
  headerMismatch: -32020, missingCapability: -32021, unsupportedVersion: -32022,
};
// Messages of older revisions that this one no longer has.
const REMOVED = new Set(['initialize', 'notifications/initialized', 'ping', 'logging/setLevel', 'resources/subscribe',
  'resources/unsubscribe', 'notifications/roots/list_changed', 'notifications/elicitation/complete', 'tasks/list', 'tasks/result']);
const NAME_SOURCE = new Map([['tools/call', 'name'], ['prompts/get', 'name'], ['resources/read', 'uri']]);
const CLIENT_META = new Set(['protocolVersion', 'clientInfo', 'clientCapabilities', 'logLevel'].map((name) => MCP + name));
const LABEL = '[A-Za-z](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const META_KEY = new RegExp(`^(?:(${LABEL}(?:\\.${LABEL})*)/)?(?:[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)?$`);

/** A JSON-RPC error; `status` is the HTTP status that goes with it (stdio has none). */
class Refusal extends Error {
  constructor(status, code, message, data) { super(message); Object.assign(this, { status, code, data }); }
}
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const usableId = (id) => typeof id === 'string' || Number.isInteger(id);
const idKey = (id) => JSON.stringify(id); // 1 and "1" are different ids
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function errorMessage(id, refusal, method) {
  const error = { code: refusal.code, message: refusal.message };
  if (refusal.data !== undefined) error.data = refusal.data;
  if (method === 'initialize') { // the only hint that an older client can show to its user
    error.message += ` (this server has no initialize; it supports only protocol version ${SUPPORTED.join(', ')})`;
    error.data = { supported: SUPPORTED, ...error.data };
  }
  return { jsonrpc: '2.0', ...(id !== undefined && { id }), error };
}

// ---- results, forms, a small part of JSON Schema ----------------------------------------------------------------

const identify = (result) => ({ ...result, _meta: { [`${MCP}serverInfo`]: SERVER_INFO } });
const complete = (result) => identify({ resultType: 'complete', ...result });
const textResult = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });
const structured = (value) => ({ ...textResult(JSON.stringify(value)), structuredContent: value });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const form = (message, properties, required, mode = 'form') => ({
  method: 'elicitation/create',
  params: { ...(mode && { mode }), message, requestedSchema: { type: 'object', properties, required } },
});

/** Only the keywords that this file uses. Returns the errors in plain words. */
function validate(schema, value, where) {
  const kind = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  const fits = schema.type === undefined || schema.type === kind || (schema.type === 'integer' && Number.isInteger(value));
  if (!fits) return [`${where} is not of type ${schema.type}`];
  const errors = [];
  const limit = (size, min, max, what) => {
    if (size < min || size > max) errors.push(`${where}: ${what} ${size} is outside ${min ?? '-'} to ${max ?? '-'}`);
  };
  const choices = schema.enum ?? (schema.oneOf ?? schema.anyOf)?.map((choice) => choice.const);
  if (choices && !choices.includes(value)) errors.push(`${where} is none of ${choices.join(', ')}`);
  if (kind === 'number') limit(value, schema.minimum, schema.maximum, 'the value');
  if (kind === 'string') {
    limit([...value].length, schema.minLength, schema.maxLength, 'the length');
    const isDate = /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
    if (schema.format === 'date' && !isDate) errors.push(`${where} is not a date`);
  }
  if (kind === 'array') {
    limit(value.length, schema.minItems, schema.maxItems, 'the number of entries');
    value.forEach((entry, index) => errors.push(...validate(schema.items ?? {}, entry, `${where}[${index}]`)));
  }
  if (kind === 'object') {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) errors.push(`${where}.${key} is missing`);
    for (const [key, entry] of Object.entries(value)) {
      const known = Object.hasOwn(schema.properties ?? {}, key);
      if (known) errors.push(...validate(schema.properties[key], entry, `${where}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${where}.${key} is unknown`);
    }
  }
  return errors;
}

// ---- what a client declares that it can be asked ------------------------------------------------------------------

function neededFor(request) {
  if (request.method === 'elicitation/create') return { elicitation: { [request.params.mode ?? 'form']: {} } };
  return request.method === 'roots/list' ? { roots: {} } : { sampling: {} };
}
function declares(caps, need) {
  const [kind, modes] = Object.entries(need)[0];
  if (!isObject(caps?.[kind])) return false;
  if (kind !== 'elicitation') return true;
  const mode = Object.keys(modes)[0]; // an empty elicitation object means "form" only
  return isObject(caps.elicitation[mode]) || (mode === 'form' && Object.keys(caps.elicitation).length === 0);
}
function requireCapabilities(caps, needs) {
  const required = {};
  for (const need of needs.filter((one) => !declares(caps, one))) {
    for (const [kind, modes] of Object.entries(need)) required[kind] = { ...required[kind], ...modes };
  }
  if (Object.keys(required).length === 0) return;
  throw new Refusal(400, CODE.missingCapability, 'Missing required client capability', { requiredCapabilities: required });
}

// ---- tools and resources ------------------------------------------------------------------------------------------

// Every one of these marks breaks a rule for x-mcp-header, so an HTTP client has to leave the whole tool out.
const mark = (name, type = 'string') => ({ type, 'x-mcp-header': name });
const BAD_MARKS = {
  empty: { a: mark('') },
  space: { a: mark('My Header') },
  newline: { a: mark('Bad\r\nX-Injected: 1') },
  twice: { a: mark('Same'), b: mark('SAME') },
  number: { a: mark('Amount', 'number'), b: mark('Fine') },
  in_list: { a: { type: 'array', items: mark('Entry') } },
  in_choice: { a: { oneOf: [mark('Either'), { type: 'integer' }] } },
};
const CITY = object({ city: { type: 'string' }, degrees: { type: 'number' } }, ['city', 'degrees']);
const EXTRAS = [{ const: 'bed', title: 'Extra bed' }, { const: 'desk', title: 'Desk' }, { const: 'view', title: 'Sea view' }];

const TOOLS = [
  { name: 'echo', description: 'Returns the text it is given.', inputSchema: object({ text: { type: 'string' } }, ['text']),
    run: (call, args) => textResult(args.text) },
  ...Object.entries(BAD_MARKS).map(([kind, properties]) => ({ name: `bad_mark_${kind}`, badMark: true,
    description: 'Has an invalid x-mcp-header mark; an HTTP client must leave it out.', inputSchema: { type: 'object', properties },
    run: () => textResult('This tool should not have been offered over HTTP.') })),
  { name: 'mirror', description: 'Has arguments that are repeated in headers. Returns its arguments as JSON.',
    inputSchema: object({
      text: mark('Text'),
      count: { ...mark('Count', 'integer'), minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER },
      flag: mark('Flag', 'boolean'),
      place: { type: 'object', properties: { city: mark('Place-City'), street: { type: 'string' } } },
      unmarked: { type: 'string' },
    }),
    run: (call, args) => textResult(JSON.stringify(args)) },
  { name: 'count_slowly', description: 'Answers as an event stream; reports progress first if the request has a progressToken.',
    inputSchema: object({ steps: { type: 'integer', minimum: 1, maximum: 100 }, pauseMs: { type: 'integer', minimum: 0, maximum: 1000 } }),
    async run(call, { steps = 3, pauseMs = 20 }) {
      call.openStream();
      for (let step = 1; step <= steps && !call.stopped; step += 1) {
        call.progress(step, steps, `step ${step} of ${steps}`);
        await pause(pauseMs);
      }
      return textResult(`counted to ${steps}`);
    } },
  { name: 'wait_forever', description: 'Never answers. With silent=true not even the HTTP headers come.',
    inputSchema: object({ silent: { type: 'boolean' } }),
    run(call, { silent = false }) { if (!silent) call.openStream(); return new Promise(() => {}); } },
  { name: 'always_fails', description: 'Reports an error of its own.', inputSchema: object({}),
    run: () => textResult('The printer is out of paper. Add paper and try again.', true) },
  { name: 'weather', description: 'Returns a structured object.', inputSchema: object({ city: { type: 'string' } }, ['city']), outputSchema: CITY,
    run: (call, args) => structured({ city: args.city, degrees: 21.5 }) },
  { name: 'cities', description: 'Returns a structured list.', inputSchema: object({}), outputSchema: { type: 'array', items: CITY },
    run: () => structured([{ city: 'Oslo', degrees: 4 }, { city: 'Lima', degrees: 19 }]) },
  { name: 'book_room', description: 'Asks twice: one form with five kinds of fields, then two short forms at once.',
    inputSchema: object({ hotel: { type: 'string' } }),
    rounds: () => [{
      booking: form('Who is coming, and which room?', {
        name: { type: 'string', title: 'Name', description: 'Name of the guest', minLength: 2, maxLength: 40 },
        guests: { type: 'integer', title: 'Guests', minimum: 1, maximum: 6, default: 2 },
        breakfast: { type: 'boolean', title: 'Breakfast', default: false },
        room: { type: 'string', title: 'Room', oneOf: [{ const: 's', title: 'Single' }, { const: 'd', title: 'Double' }] },
        extras: { type: 'array', title: 'Extras', minItems: 1, maxItems: 2, items: { anyOf: EXTRAS } },
      }, ['name', 'guests', 'breakfast', 'room']),
    }, {
      arrival: form('On which day do you arrive?', { day: { type: 'string', title: 'Day', format: 'date' } }, ['day'], null), // no mode = form
      floor: form('Which floor do you like?', { floor: { type: 'string', title: 'Floor', enum: ['low', 'high'] } }, ['floor']),
    }],
    done: (answers) => textResult(JSON.stringify(answers)) },
  { name: 'ask_without_state', description: 'Asks once, on an event stream, and gives no requestState.', inputSchema: object({}),
    stream: true, stateless: true,
    rounds: () => [{ colour: form('Which colour?', { colour: { type: 'string', enum: ['red', 'blue'] } }, ['colour']) }],
    done: (answers) => textResult(JSON.stringify(answers)) },
  { name: 'retry_later', description: 'Gives only a requestState: nothing is asked, the client just calls again.', inputSchema: object({}),
    rounds: () => [{}], done: () => textResult('ready now') },
  { name: 'open_page', description: 'Wants the user to open a web address.', inputSchema: object({}),
    rounds: (settings) => [{ visit: { method: 'elicitation/create',
      params: { mode: 'url', url: settings.pageUrl, message: 'Please open this page and confirm there.' } } }],
    done: () => textResult('The user agreed to open the page.') },
  { name: 'ask_undeclared', description: 'Needs a kind of input that the calling client did not declare.', inputSchema: object({}),
    run(call) {
      const kinds = [{ sampling: {} }, { roots: {} }, { elicitation: { url: {} } }, { elicitation: { form: {} } }];
      requireCapabilities(call.caps, kinds.filter((need) => !declares(call.caps, need)).slice(0, 1));
      return textResult('This client declares every kind of input, so there is nothing to refuse.');
    } },
];
const RESOURCES = [
  { uri: 'test://notes/first.txt', name: 'first.txt', description: 'A short text', mimeType: 'text/plain', text: 'Hello from the first note.' },
  { uri: 'test://pictures/dot%20one.bin', name: 'dot one.bin', description: 'Four bytes', mimeType: 'application/octet-stream', blob: 'AAEC/w==' },
];
const TOOLS_PER_PAGE = 7;
const cursorFor = (number) => Buffer.from(`tools/${number}`).toString('base64url');

// ---- requestState: signed, bound to one request, with an end ------------------------------------------------------

const SECRET = 'for tests only; fixed, so that a server that was started again still accepts its states';
const sign = (body) => crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
function sealState(state) {
  const body = Buffer.from(JSON.stringify(state)).toString('base64url');
  return `${body}.${sign(body)}`;
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join()}]`;
  if (!isObject(value)) return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join()}}`;
}
const digestOf = (...parts) => crypto.createHash('sha256').update(canonical(parts)).digest('base64url');

// ---- HTTP headers -------------------------------------------------------------------------------------------------

/** null if the header is absent, else { value } or { error }. */
function readHeader(req, name) {
  const values = req.headersDistinct[name.toLowerCase()];
  if (!values) return null;
  if (values.length > 1) return { error: 'was sent more than once' };
  const value = values[0].replace(/^[ \t]+|[ \t]+$/g, '');
  return /[^\t\x20-\x7e]/.test(value) ? { error: 'has characters that must be sent as Base64' } : { value };
}
/** The same for Mcp-Name and Mcp-Param-*, which may be written as =?base64?...?= */
function readEncodedHeader(req, name) {
  const header = readHeader(req, name);
  if (!header?.value?.startsWith('=?base64?') || !header.value.endsWith('?=')) return header;
  const inner = header.value.slice(9, -2);
  const bytes = Buffer.from(inner, 'base64');
  if (header.value.length < 11 || bytes.toString('base64') !== inner) return { error: 'is marked as Base64 but is not valid Base64' };
  try { return { value: utf8.decode(bytes) }; } catch { return { error: 'is Base64 of something that is not UTF-8' }; }
}
function acceptedTypes(accept = '') {
  const parts = accept.toLowerCase().split(',').map((part) => part.split(';').map((piece) => piece.trim()));
  return new Set(parts.filter(([, ...options]) => !options.some((option) => /^q\s*=\s*0(\.0*)?$/.test(option))).map(([type]) => type));
}
function markedProperties(schema, path = []) {
  return Object.entries(schema.properties ?? {}).flatMap(([key, property]) => [
    ...(Object.hasOwn(property, 'x-mcp-header') ? [{ path: [...path, key], name: property['x-mcp-header'] }] : []),
    ...markedProperties(property, [...path, key]),
  ]);
}
function checkParamHeaders(tool, args, req, mismatch, say) {
  for (const { path, name } of markedProperties(tool.inputSchema)) {
    const label = `Mcp-Param-${name}`;
    const value = path.reduce((at, key) => (isObject(at) && Object.hasOwn(at, key) ? at[key] : undefined), args);
    const header = readEncodedHeader(req, label);
    if (value === undefined || value === null) {
      if (header) mismatch(`the header ${label} was sent although the call has no value for ${path.join('.')}`);
    } else if (typeof value === 'object') {
      continue; // wrong type: the check of the arguments answers this
    } else if (!header || header.error) {
      mismatch(`the header ${label} ${header ? header.error : 'is missing'}`);
    } else {
      const isNumber = typeof value === 'number';
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) say('MUST', P.http, `${path.join('.')} is a whole number outside the safe range`);
      const same = isNumber ? /^[+-]?\d+(\.\d+)?$/.test(header.value) && Number(header.value) === value : header.value === String(value);
      if (!same) mismatch(`the header ${label} is "${header.value}", the body says ${JSON.stringify(value)}`);
      else if (header.value !== String(value)) say('MUST', P.http, `the header ${label} writes the whole number ${value} as "${header.value}"`);
    }
  }
}

// ---- _meta --------------------------------------------------------------------------------------------------------

function checkMeta(params, refuse, say) {
  const bad = (what) => refuse('MUST', P.base, what, 400, CODE.invalidParams);
  if (params !== undefined && !isObject(params)) return bad('params is not an object');
  const meta = params?._meta;
  if (!isObject(meta)) return bad('the request has no _meta object');
  const [version, info, caps, logLevel] = ['protocolVersion', 'clientInfo', 'clientCapabilities', 'logLevel'].map((name) => meta[MCP + name]);
  if (typeof version !== 'string') bad(`_meta has no text ${MCP}protocolVersion`);
  if (!isObject(caps)) bad(`_meta has no object ${MCP}clientCapabilities`);
  if (info === undefined) say('SHOULD', P.base, `_meta has no ${MCP}clientInfo`);
  else if (typeof info?.name !== 'string' || typeof info?.version !== 'string') bad(`${MCP}clientInfo has no name and version`);
  if (logLevel !== undefined && typeof logLevel !== 'string') bad(`${MCP}logLevel is not text`);
  if (meta.traceparent !== undefined && !/^[\da-f]{2}-[\da-f]{32}-[\da-f]{16}-[\da-f]{2}$/.test(meta.traceparent)) {
    say('MUST', P.base, 'the _meta key traceparent does not follow W3C Trace Context');
  }
  for (const key of Object.keys(meta)) {
    const match = META_KEY.exec(key);
    const reserved = ['modelcontextprotocol', 'mcp'].includes(match?.[1]?.split('.')[1]);
    if (!match) say('MUST', P.base, `"${key}" is not a valid name for a _meta key`);
    else if (reserved && !CLIENT_META.has(key) && !isObject(caps?.extensions)) {
      say('MUST', P.base, `the _meta key "${key}" uses a prefix reserved for MCP, which has no such key for requests`);
    }
  }
  if (isObject(caps) && caps.elicitation !== undefined && !['form', 'url'].some((mode) => declares(caps, { elicitation: { [mode]: {} } }))) {
    say('MUST', P.elicitation, 'declares elicitation with neither the mode form nor the mode url');
  }
  for (const name of Object.keys(isObject(caps?.extensions) ? caps.extensions : {})) {
    if (!META_KEY.exec(name)?.[1]) say('MUST', P.versioning, `the extension name "${name}" has no valid prefix`);
  }
}

// ---- the server without its transport -----------------------------------------------------------------------------

function createCore(settings) {
  const log = [];
  const problems = [];
  const running = new Map(); // id -> call that has no answer yet
  const abandoned = new Set(); // ids of calls that were stopped before they had an answer
  const seenIds = new Set();
  const refusedVersions = new Set();
  const listFirst = new Set(); // tools whose Mcp-Param headers were refused: the client should ask for the list again
  const askedWithoutState = new Map(); // digest of a request -> id under which ask_without_state asked

  const open = (fields) => { const entry = { number: log.length + 1, clientClosedFirst: false, ...fields }; log.push(entry); return entry; };
  const note = (entry, level, where, problem) => {
    const found = { level, page: where, problem, request: entry.number, id: entry.body?.id, method: entry.body?.method };
    problems.push(found);
    settings.onProblem?.(found);
  };

  /** Notes every problem and returns the refusals, the one to answer with first. */
  function checkRequest({ id, method, params }, req, say) {
    const refusals = [];
    const refuse = (level, where, what, status, code) => { say(level, where, what); refusals.push(new Refusal(status, code, what)); };
    const mismatch = (what) => refuse('MUST', P.http, what, 400, CODE.headerMismatch);
    if (!req && seenIds.size === 0 && method !== 'server/discover') {
      say('SHOULD', P.stdio, `the first request was ${method}; to ask server/discover first is recommended`);
    }
    seenIds.add(idKey(id));

    const inBody = isObject(params?._meta) ? params._meta[`${MCP}protocolVersion`] : undefined;
    const inHeader = req ? readHeader(req, 'MCP-Protocol-Version') : null;
    if (req && (!inHeader || inHeader.error)) mismatch(`the header MCP-Protocol-Version ${inHeader ? inHeader.error : 'is missing'}`);
    else if (req && typeof inBody === 'string' && inBody !== inHeader.value) {
      mismatch(`the header MCP-Protocol-Version is "${inHeader.value}", the body says "${inBody}"`);
    }
    const requested = inHeader?.value ?? inBody;
    if (refusals.length === 0 && typeof requested === 'string' && requested !== VERSION) {
      // The other rules are rules of this revision, so they do not bind a client that speaks another one.
      if (refusedVersions.has(requested)) say('SHOULD', P.versioning, `asked for version ${requested} again after it was told what is supported`);
      refusedVersions.add(requested);
      return [new Refusal(400, CODE.unsupportedVersion, 'Unsupported protocol version', { supported: SUPPORTED, requested })];
    }

    if (req) {
      const compare = (name, header, expected) => {
        if (!header || header.error) mismatch(`the header ${name} ${header ? header.error : 'is missing'}`);
        else if (header.value !== expected) mismatch(`the header ${name} is "${header.value}", the body says "${expected}"`);
      };
      compare('Mcp-Method', readHeader(req, 'Mcp-Method'), method);
      const named = params?.[NAME_SOURCE.get(method)];
      if (typeof named === 'string') compare('Mcp-Name', readEncodedHeader(req, 'Mcp-Name'), named);
      const accepted = acceptedTypes(req.headers.accept);
      for (const type of ['application/json', 'text/event-stream']) if (!accepted.has(type)) mismatch(`the header Accept does not list ${type}`);
      if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) {
        say('SHOULD', P.http, 'Content-Type is not application/json (the page only shows it in its examples; RFC 9110, 8.3 has the SHOULD)');
      }
    }
    checkMeta(params, refuse, say);

    if (running.has(idKey(id))) refuse('MUST', P.base, `the id ${idKey(id)} belongs to a request that has no answer yet`, 400, CODE.invalidRequest);
    else if (abandoned.has(idKey(id))) say('MUST', P.base, `the id ${idKey(id)} was used before, by a request that was stopped without an answer`);
    if (REMOVED.has(method)) say('MUST', P.changelog, `sent ${method}, which this revision no longer has`);
    else if (method.startsWith('notifications/')) say('MUST', P.base, `sent the notification ${method} with an id`);
    if (!METHODS.has(method)) refusals.push(new Refusal(404, CODE.methodNotFound, `Method not found: ${method}`));
    if (isObject(params)) checkParams(method, params, req, refuse, mismatch, say, refusals);
    return refusals;
  }

  function checkParams(method, params, req, refuse, mismatch, say, refusals) {
    const bad = (where, what) => refuse('MUST', where, what, 400, CODE.invalidParams);
    if (!NAME_SOURCE.has(method) && ('inputResponses' in params || 'requestState' in params)) {
      say('MUST', P.mrtr, `sent inputResponses or requestState with ${method}, which can never ask for input`);
    }
    if (params.inputResponses !== undefined && !isObject(params.inputResponses)) bad(P.mrtr, 'inputResponses is not an object');
    if (method.endsWith('/list') && 'cursor' in params && typeof params.cursor !== 'string') bad(P.tools, 'the cursor is not text');
    if (method === 'resources/read' && typeof params.uri !== 'string') bad(P.resources, 'resources/read has no uri');
    if (method === 'tools/list') listFirst.clear();
    if (method !== 'tools/call') return;
    const { name, arguments: args = {} } = params;
    if (typeof name !== 'string') return bad(P.tools, 'tools/call has no name');
    if (!isObject(args)) return bad(P.tools, 'the arguments of tools/call are not an object');
    if (listFirst.delete(name)) say('SHOULD', P.http, `called ${name} again after a header error without asking for tools/list first`);
    const tool = TOOLS.find((one) => one.name === name);
    if (!req || !tool || tool.badMark) return undefined;
    const before = refusals.length;
    checkParamHeaders(tool, args, req, mismatch, say);
    if (refusals.length > before) listFirst.add(name);
    return undefined;
  }

  function openState(call, digest) {
    const sent = call.params.requestState;
    if (sent === undefined) return null;
    const reject = (what, code = CODE.invalidParams) => { call.say('MUST', P.mrtr, what); throw new Refusal(400, code, what); };
    const [body, signature] = typeof sent === 'string' ? sent.split('.') : [];
    if (!signature || sent !== `${body}.${sign(body)}`) reject('sent a requestState that this server did not make, or changed it');
    const state = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (state.digest !== digest) reject('used the requestState for another request, or changed the arguments of the call');
    if (state.ids.includes(call.key)) reject(`retried with the id ${call.key}, which an earlier round already had`, CODE.invalidRequest);
    if (Date.now() > state.expires) throw new Refusal(400, CODE.invalidParams, 'The requestState is too old; start again without it');
    return state;
  }

  function checkAnswer(call, key, request, answer) {
    const bad = (level, what) => {
      call.say(level, P.elicitation, `the answer "${key}": ${what}`);
      throw new Refusal(400, CODE.invalidParams, `Invalid answer "${key}": ${what}`);
    };
    if (!declares(call.caps, neededFor(request))) call.say('MUST', P.elicitation, `answers "${key}" but does not declare this kind of input on the retry`);
    if (!isObject(answer) || !['accept', 'decline', 'cancel'].includes(answer.action)) bad('MUST', 'the action is not accept, decline or cancel');
    if (answer.action !== 'accept') return;
    if (request.params.mode === 'url') {
      if (answer.content !== undefined) call.say('MUST', P.elicitation, `the answer "${key}" to a web address has content, which must be left out`);
      return;
    }
    if (!isObject(answer.content)) bad('MUST', 'accepts a form without content');
    const errors = validate(request.params.requestedSchema, answer.content, 'content');
    if (errors.length > 0) bad('SHOULD', `does not fit the form: ${errors.join('; ')}`);
  }

  /** One request of a tool that asks: take the answers that came, then ask what is still open, or finish. */
  function askUser(call, tool, digest, state) {
    const rounds = tool.rounds(settings);
    const responses = call.params.inputResponses;
    const answers = { ...state?.answers };
    let round = state?.round ?? 0;
    let wanted = state?.wanted ?? Object.keys(rounds[0]);
    if (!tool.stateless && !state && responses) call.say('MUST', P.mrtr, 'answered without sending back the requestState, so the questions start again');
    if (state || (tool.stateless && responses)) {
      if (tool.stateless && askedWithoutState.get(digest) === call.key) call.say('MUST', P.mrtr, `retried with the same id ${call.key}`);
      for (const key of Object.keys(responses ?? {})) if (!wanted.includes(key)) call.say('MUST', P.mrtr, `answered under the key "${key}", which was not asked`);
      const missing = wanted.filter((key) => !Object.hasOwn(responses ?? {}, key));
      for (const key of missing) call.say('MUST', P.mrtr, `retried without an answer under the key "${key}"`);
      for (const key of wanted.filter((one) => !missing.includes(one))) {
        checkAnswer(call, key, rounds[round][key], responses[key]);
        if (responses[key].action !== 'accept') return complete(textResult(`The user chose ${responses[key].action} at "${key}". Nothing was done.`));
        answers[key] = responses[key].content ?? {};
      }
      if (missing.length === 0) round += 1;
      wanted = missing.length > 0 ? missing : Object.keys(rounds[round] ?? {});
    }
    if (round >= rounds.length) return complete(tool.done(answers));
    const inputRequests = Object.fromEntries(wanted.map((key) => [key, rounds[round][key]]));
    requireCapabilities(call.caps, Object.values(inputRequests).map(neededFor));
    const result = { resultType: 'input_required', ...(wanted.length > 0 && { inputRequests }) };
    if (tool.stateless) askedWithoutState.set(digest, call.key);
    else {
      const ids = [...(state?.ids ?? []), call.key];
      result.requestState = sealState({ digest, round, wanted, answers, ids, expires: Date.now() + settings.stateTtlMs });
    }
    return identify(result);
  }

  async function callTool(call) {
    const { name, arguments: args = {}, inputResponses } = call.params;
    const tool = TOOLS.find((one) => one.name === name);
    if (!tool) throw new Refusal(200, CODE.invalidParams, `Unknown tool: ${name}`);
    if (tool.badMark && call.isHttp) call.say('MUST', P.http, `called ${name}; its x-mcp-header mark is invalid, so it must be left out of the tools`);
    const digest = digestOf('tools/call', name, args);
    const state = openState(call, digest);
    const errors = tool.badMark ? [] : validate(tool.inputSchema, args, 'arguments');
    if (errors.length > 0) return complete(textResult(`Invalid arguments: ${errors.join('; ')}`, true));
    if (!tool.rounds && inputResponses) call.say('MUST', P.mrtr, `sent inputResponses to ${name}, which had not asked for anything`);
    const result = tool.rounds ? askUser(call, tool, digest, state) : complete(await tool.run(call, args));
    if (tool.stream) call.openStream();
    return result;
  }

  const cacheable = (result, cacheScope = 'public') => complete({ ...result, ttlMs: settings.ttlMs, cacheScope });
  const METHODS = new Map([
    ['server/discover', () => cacheable({
      supportedVersions: SUPPORTED, capabilities: { tools: {}, resources: {} }, instructions: 'A server for tests. Nothing it does has an effect.',
    })],
    ['tools/list', ({ params: { cursor } }) => {
      const pages = Array.from({ length: Math.ceil(TOOLS.length / TOOLS_PER_PAGE) }, (_, index) => index);
      const current = cursor === undefined ? 0 : pages.slice(1).find((number) => cursorFor(number) === cursor);
      if (current === undefined) throw new Refusal(200, CODE.invalidParams, `Unknown cursor: ${cursor}`);
      const tools = TOOLS.slice(current * TOOLS_PER_PAGE, (current + 1) * TOOLS_PER_PAGE)
        .map(({ name, description, inputSchema, outputSchema }) => ({ name, description, inputSchema, ...(outputSchema && { outputSchema }) }));
      return cacheable({ tools, ...(current + 1 < pages.length && { nextCursor: cursorFor(current + 1) }) });
    }],
    ['tools/call', callTool],
    ['resources/list', ({ params: { cursor } }) => {
      if (cursor !== undefined) throw new Refusal(200, CODE.invalidParams, `Unknown cursor: ${cursor}`);
      return cacheable({ resources: RESOURCES.map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })) });
    }],
    ['resources/read', (call) => {
      const { uri, inputResponses } = call.params;
      openState(call, digestOf('resources/read', uri)); // no resource ever asks, so any requestState is refused
      if (inputResponses) call.say('MUST', P.mrtr, 'sent inputResponses to resources/read, which had not asked for anything');
      const found = RESOURCES.find((one) => one.uri === uri);
      if (!found) throw new Refusal(200, CODE.invalidParams, 'Resource not found', { uri });
      const { mimeType, text, blob } = found;
      return cacheable({ contents: [{ uri, mimeType, ...(blob === undefined ? { text } : { blob }) }] }, 'private');
    }],
  ]);

  function takeNotification({ method, params }, channel, isHttp, say) {
    const cancels = method === 'notifications/cancelled';
    if (!method.startsWith('notifications/')) say('MUST', P.base, `the request ${method} has no id`);
    else if (!cancels) say('MUST', REMOVED.has(method) ? P.changelog : P.http, `sent ${method}; the only notification of a client is notifications/cancelled`);
    if (isHttp) {
      if (cancels) say('SHOULD', P.cancellation, 'sent notifications/cancelled over HTTP, where closing the answer stream is the signal');
      channel.answer(400, errorMessage(undefined, new Refusal(400, CODE.methodNotFound, `This revision has no notification ${method} over HTTP`)));
      return;
    }
    if (!cancels) return; // a notification never gets an answer
    const target = params?.requestId;
    if (!usableId(target)) say('MUST', P.cancellation, 'notifications/cancelled has no usable requestId');
    else if (!seenIds.has(idKey(target))) say('MUST', P.cancellation, `notifications/cancelled names ${idKey(target)}, an id the client never used`);
    else running.get(idKey(target))?.stop();
  }

  function shapeProblem(message, isHttp) {
    const transport = isHttp ? P.http : P.stdio;
    if (Array.isArray(message)) return [transport, 'sent a list of messages; only one message at a time is allowed'];
    if (!isObject(message) || message.jsonrpc !== '2.0') return [P.base, 'sent something that is not a JSON-RPC 2.0 message'];
    if ('result' in message || 'error' in message) return [transport, 'sent a JSON-RPC response, which a client must not do'];
    if (typeof message.method !== 'string') return [P.base, 'sent a message without a method'];
    if ('id' in message && !usableId(message.id)) return [P.base, 'the id is neither text nor a whole number'];
    return null;
  }

  /** `channel` has openStream(), event(message) and answer(status, message); `req` is null over stdio. */
  function receive(bytes, entry, channel, req) {
    const say = (level, where, what) => note(entry, level, where, what);
    let message;
    try {
      message = JSON.parse(utf8.decode(bytes));
    } catch {
      entry.rawBody = bytes.toString();
      say('MUST', req ? P.base : P.stdio, 'sent something that is not JSON in UTF-8');
      channel.answer(400, errorMessage(undefined, new Refusal(400, CODE.parse, 'Parse error')));
      return;
    }
    entry.body = message;
    const wrong = shapeProblem(message, Boolean(req));
    if (wrong) {
      say('MUST', ...wrong);
      const id = isObject(message) && !('result' in message) && !('error' in message) && usableId(message.id) ? message.id : undefined;
      channel.answer(400, errorMessage(id, new Refusal(400, CODE.invalidRequest, `Invalid Request: ${wrong[1]}`), message?.method));
      return;
    }
    if (!('id' in message)) { takeNotification(message, channel, Boolean(req), say); return; }
    const [refusal] = checkRequest(message, req, say);
    if (refusal) channel.answer(refusal.status, errorMessage(message.id, refusal, message.method));
    else run(message, entry, channel, Boolean(req), say);
  }

  function run({ id, method, params }, entry, channel, isHttp, say) {
    const key = idKey(id);
    const call = {
      key, params, isHttp, say, caps: params._meta[`${MCP}clientCapabilities`], stopped: false, finished: false,
      openStream() { if (!call.stopped) channel.openStream(); },
      progress(progress, total, message) {
        const { progressToken } = params._meta; // without a token the client did not ask for progress
        if (call.stopped || !usableId(progressToken)) return;
        channel.event({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress, total, message } });
      },
      finish(status, answer) {
        if (call.stopped || call.finished) return;
        call.finished = true;
        running.delete(key);
        channel.answer(status, answer);
      },
      stop() { // after this nothing more is sent for the request
        if (call.stopped || call.finished) return;
        call.stopped = true;
        entry.stopped = true;
        running.delete(key);
        abandoned.add(key);
      },
    };
    running.set(key, call);
    channel.stop = call.stop;
    Promise.resolve(call).then(METHODS.get(method)).then(
      (result) => call.finish(200, { jsonrpc: '2.0', id, result }),
      (error) => {
        const refusal = error instanceof Refusal ? error : new Refusal(500, CODE.internal, `Internal error: ${error.message}`);
        call.finish(refusal.status, errorMessage(id, refusal, method));
      },
    );
  }

  return { log, problems, open, note, receive };
}

// ---- Streamable HTTP ----------------------------------------------------------------------------------------------

async function start(options = {}) {
  const settings = { port: 0, ttlMs: 60000, stateTtlMs: 600000, ...options };
  const core = createCore(settings);
  let origins = [];
  let closing = false;

  async function serve(req, res) {
    const entry = core.open({ transport: 'http', httpMethod: req.method, path: req.url, headers: { ...req.headers }, rawHeaders: req.rawHeaders });
    const say = (level, where, what) => core.note(entry, level, where, what);
    const plain = (status, body, headers) => {
      Object.assign(entry, { status, answer: body });
      req.resume();
      res.writeHead(status, { 'Content-Type': 'text/plain', ...headers }).end(body);
    };
    const channel = {
      openStream() {
        if (res.headersSent) return;
        Object.assign(entry, { status: 200, events: [] });
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
        res.write(':\r\n'); // a comment line, which clients must ignore
      },
      event(message) {
        channel.openStream();
        entry.events.push(message);
        res.write(`data: ${JSON.stringify(message)}\n\n`);
      },
      answer(status, message) {
        if (entry.events) { channel.event(message); res.end(); return; }
        Object.assign(entry, { status, answer: message });
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(message));
      },
    };
    res.on('error', () => {}); // a write into a connection that is just being closed
    res.on('close', () => { // closing the connection cancels the request
      if (res.writableEnded) return;
      if (!closing) entry.clientClosedFirst = true;
      channel.stop?.();
    });

    const { origin } = req.headers;
    if (origin !== undefined && !origins.includes(origin)) {
      req.resume();
      channel.answer(403, errorMessage(undefined, new Refusal(403, CODE.invalidRequest, `Origin not allowed: ${origin}`)));
      return;
    }
    const path = req.url.split('?')[0];
    if (path === '/visit' && req.method === 'GET') { plain(200, 'Thank you, this page was opened.'); return; }
    if (path !== '/mcp') {
      if (req.method === 'POST') say('MUST', P.http, `sent a message to ${path} and not to the MCP endpoint /mcp`);
      plain(404, 'The MCP endpoint is /mcp');
      return;
    }
    for (const old of ['Mcp-Session-Id', 'Last-Event-ID']) {
      if (req.headers[old.toLowerCase()] !== undefined) say('MUST', P.http, `sent the header ${old}, which is not part of this revision`);
    }
    if (req.method !== 'POST') {
      say('MUST', P.http, `used HTTP ${req.method}; the endpoint of this revision has only POST`);
      plain(405, 'Only POST is allowed', { Allow: 'POST' });
      return;
    }
    const chunks = [];
    try { for await (const chunk of req) chunks.push(chunk); } catch { return; } // the client went away in the middle
    if (!entry.clientClosedFirst) core.receive(Buffer.concat(chunks), entry, channel, req);
  }

  const server = http.createServer((req, res) => { serve(req, res).catch((error) => { console.error(error); res.destroy(); }); });
  server.on('clientError', (error, socket) => {
    // Node itself refuses control characters in a header; anything else here is a broken connection.
    if (!/^HPE_(INVALID_HEADER_TOKEN|LF_EXPECTED|CR_EXPECTED)$/.test(error.code) || !socket.writable) { socket.destroy(); return; }
    const answer = errorMessage(undefined, new Refusal(400, CODE.headerMismatch, 'A header has characters that are not allowed'));
    const entry = core.open({ transport: 'http', httpError: error.code, status: 400, answer });
    core.note(entry, 'MUST', P.http, `sent a header with characters that are not allowed (${error.code}); such values must be sent as Base64`);
    const body = JSON.stringify(answer);
    socket.end(`HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
  });
  await new Promise((resolve, reject) => { server.once('error', reject).listen(settings.port, '127.0.0.1', resolve); });
  const { port } = server.address();
  origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
  settings.pageUrl = `http://127.0.0.1:${port}/visit`; // on this server, so that the log shows whoever opens it
  const close = () => new Promise((resolve) => { closing = true; server.close(() => resolve()); server.closeAllConnections(); });
  return { url: `http://127.0.0.1:${port}/mcp`, log: core.log, problems: core.problems, close };
}

// ---- stdio --------------------------------------------------------------------------------------------------------

function runStdio() {
  const file = process.env.PROBLEMS_FILE;
  if (file) fs.appendFileSync(file, ''); // so that "no problems" differs from "never started"; kept when started again
  const onProblem = (problem) => { if (file) fs.appendFileSync(file, `${JSON.stringify(problem)}\n`); };
  const core = createCore({ ttlMs: 60000, stateTtlMs: 600000, pageUrl: 'https://example.com/visit', onProblem });
  const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
  let rest = Buffer.alloc(0);
  process.stdout.on('error', () => process.exit(0));
  process.stdin.on('data', (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    for (let end = rest.indexOf(10); end >= 0; end = rest.indexOf(10)) {
      const line = rest.subarray(0, end);
      rest = rest.subarray(end + 1);
      const entry = core.open({ transport: 'stdio' });
      core.receive(line, entry, {
        openStream() {},
        event(message) { (entry.events ??= []).push(message); write(message); },
        answer(status, message) { entry.answer = message; write(message); },
      }, null);
    }
  });
  process.stdin.on('end', () => {
    if (rest.length > 0) core.note(core.open({ transport: 'stdio', rawBody: rest.toString() }), 'MUST', P.stdio, 'the last message does not end with a newline');
    process.stdout.write('', () => process.exit(0)); // the end of the input is the signal to stop
  });
}

module.exports = { start };
if (require.main === module) {
  if (process.argv.includes('--stdio')) runStdio();
  else start({ port: Number(process.env.PORT) || 0 }).then(({ url }) => console.log(url));
}
