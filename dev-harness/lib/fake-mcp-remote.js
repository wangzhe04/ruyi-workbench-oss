'use strict';
/*
 * A strict MCP server for tests: the old way (handshake, session), the new way of 2026-07-28 (neither), or both.
 * Strict on purpose. It refuses what the specification lets a server refuse, in the order and with the codes of the official
 * Python library (read, not run: src/mcp/server/_streamable_http_modern.py and src/mcp/shared/inbound.py). It is still built
 * from our own reading, so it cannot find a mistake in that reading.
 *
 *   const server = await startFakeMcp({ speaks: 'new' });       // 'old' | 'new' | 'both' | 'later' (only a version of 2027)
 *   server.url; server.calls; server.speaks = 'new'; await server.close();
 *   server.rule = (msg, headers) => ({ status, body }) | ({ status }) | null   // or a promise of it; null = no answer, undefined = as usual
 *
 * As a local program: node fake-mcp-remote.js new
 *
 * calls: one row for every message, { method, params, headers, id, status?, closed? }. closed = the client hung up first.
 */
const http = require('node:http');

const NEW = '2026-07-28', LATER = '2027-03-30', META = 'io.modelcontextprotocol/';
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const say = (id, result) => ({ jsonrpc: '2.0', id, result });
const no = (id, status, code, message, data) => ({ status, body: { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data ? { data } : {}) } } });
const words = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });

const object = properties => ({ type: 'object', properties });
const TOOLS = [
  { name: 'echo', description: 'repeats', inputSchema: object({ message: { type: 'string' } }) },
  { name: 'find', description: 'has marked arguments', inputSchema: object({ place: { type: 'string', 'x-mcp-header': 'Place' }, open: { type: 'boolean', 'x-mcp-header': 'Open' },
    filter: object({ limit: { type: 'integer', 'x-mcp-header': 'Limit' } }) }) },
];
const MORE_TOOLS = [
  { name: 'unusable', description: 'marks a number with a fraction', inputSchema: object({ price: { type: 'number', 'x-mcp-header': 'Price' } }) },
  { name: 'silent', description: 'never answers', inputSchema: object({}) },
  { name: 'open', description: 'answers and keeps the connection', inputSchema: object({}) },
  { name: 'busy', description: 'reports progress without end', inputSchema: object({}) },
  { name: 'big', description: 'answers more than 8 MB', inputSchema: object({ stream: { type: 'boolean' } }) },
  { name: 'asks', description: 'wants something from the user', inputSchema: object({}) },
  { name: 'fails', description: 'refuses its arguments', inputSchema: object({}) },
  { name: '名字', description: 'a name outside of ASCII', inputSchema: object({}) },
];

function decoded(value) {
  const m = /^=\?base64\?(.*)\?=$/.exec(value);
  return m ? Buffer.from(m[1], 'base64').toString('utf8') : value;
}
// The marks as the server sees them: [header, value in the body].
function marked(schema, args, out = []) {
  for (const [key, sub] of Object.entries(schema?.properties || {})) {
    if (sub['x-mcp-header']) out.push(['mcp-param-' + sub['x-mcp-header'].toLowerCase(), args?.[key]]);
    marked(sub, args?.[key], out);
  }
  return out;
}

// What the new way refuses before it looks at the method. headers = null for a local program.
function refusedNew(msg, headers, version) {
  const { id, method, params } = msg, meta = params?._meta;
  if (!plain(meta) || typeof meta[META + 'protocolVersion'] !== 'string' || !plain(meta[META + 'clientCapabilities'])) return no(id, 400, -32602, 'params._meta must be an object carrying the required envelope keys');
  if (headers) {
    const differs = what => no(id, 400, -32020, what + ' header does not match the request body');
    if (headers['mcp-protocol-version'] !== meta[META + 'protocolVersion']) return differs('mcp-protocol-version');
    if (headers['mcp-method'] !== method) return differs('mcp-method');
    const name = method === 'resources/read' ? params.uri : ['tools/call', 'prompts/get'].includes(method) ? params.name : undefined;
    if (name !== undefined && (headers['mcp-name'] === undefined || decoded(headers['mcp-name']) !== name)) return differs('mcp-name');
  }
  if (meta[META + 'protocolVersion'] !== version) return no(id, 400, -32022, 'Unsupported protocol version', { supported: [version], requested: meta[META + 'protocolVersion'] });
  return null;
}

// Gives { status, body }, or { stream: [messages], open: true } for an answer in an event stream (chatty: it stays open and goes on
// writing comments), or null for no answer.
function answerNew(msg, headers, state) {
  const { id, method, params } = msg, refused = refusedNew(msg, headers, state.speaks === 'later' ? LATER : NEW);
  if (refused) return refused;
  const good = result => ({ status: 200, body: say(id, { resultType: 'complete', _meta: { [META + 'serverInfo']: { name: 'fake-new', version: '1' } }, ...result }) });
  const listed = result => good({ ttlMs: state.ttlMs ?? 3600000, cacheScope: 'public', ...result });
  if (method === 'server/discover') return listed({ supportedVersions: [NEW], capabilities: { tools: {}, resources: { subscribe: true } } });
  if (method === 'tools/list') return listed(params.cursor === 'more' ? { tools: MORE_TOOLS } : { tools: state.tools || TOOLS, nextCursor: 'more' });
  if (method === 'resources/list') return listed({ resources: [{ uri: 'note://one', name: 'one', mimeType: 'text/plain' }] });
  if (method === 'resources/read') return listed({ contents: [{ uri: params.uri, mimeType: 'text/plain', text: 'the note' }] });
  if (method !== 'tools/call') return no(id, 404, -32601, 'Method not found');
  const tool = [...(state.tools || TOOLS), ...MORE_TOOLS].find(t => t.name === params.name);
  if (!tool) return no(id, 400, -32602, 'Unknown tool');
  if (headers) for (const [header, value] of marked(tool.inputSchema, params.arguments)) {
    if ((value === undefined) !== (headers[header] === undefined) || value !== undefined && decoded(headers[header]) !== String(value)) return no(id, 400, -32020, header + ' header does not match the request body');
  }
  if (tool.name === 'silent') return null;
  if (tool.name === 'open') return { stream: [{ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } }, good(words('still here')).body], open: true };
  if (tool.name === 'busy') return { busy: true };
  if (tool.name === 'big') return params.arguments.stream ? { stream: [good(words('x'.repeat(9 * 1024 * 1024))).body] } : good(words('x'.repeat(9 * 1024 * 1024)));
  if (tool.name === 'asks') return good({ resultType: 'input_required', requestState: 'opaque', inputRequests: { a: { method: 'elicitation/create', params: { message: 'Which one?', requestedSchema: object({ which: { type: 'string' } }) } } } });
  if (tool.name === 'fails') return no(id, 400, -32602, 'Invalid arguments');
  return good(words({ ok: true, tool: tool.name, got: params.arguments }));
}

function answerOld(msg, headers, state) {
  const { id, method, params } = msg;
  if (method === 'initialize') return { status: 200, session: 'session-1', body: say(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake-old', version: '1' } }) };
  if (id === undefined) return { status: 202 };
  if (headers && state.session !== false && headers['mcp-session-id'] !== 'session-1') return no(null, 400, -32000, 'Bad Request: No valid session ID provided');
  if (method === 'tools/list') return { status: 200, body: say(id, { tools: TOOLS }) };
  if (method === 'tools/call') return params.name === 'fails' ? no(id, 400, -32602, 'Invalid arguments') : { status: 200, body: say(id, words({ ok: true, tool: params.name, got: params.arguments })) };
  return no(id, 200, -32601, 'Method not found');
}

function answer(msg, headers, state) {
  if (state.speaks === 'old') return answerOld(msg, headers, state);
  if (state.speaks === 'both' && !msg.params?._meta?.[META + 'protocolVersion']) return answerOld(msg, headers, state);
  return answerNew(msg, headers, state);
}

async function startFakeMcp(options = {}) {
  const state = { speaks: 'new', calls: [], ...options };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', d => { raw += d; });
    req.on('end', async () => {
      let msg = null;
      try { msg = JSON.parse(raw); } catch { /* below */ }
      const row = { method: msg?.method, params: msg?.params, id: msg?.id, headers: req.headers, raw, http: req.method };
      state.calls.push(row);
      const send = (status, body, more = {}) => { row.status = status; if (body === undefined) { res.writeHead(status, more); res.end(); } else { res.writeHead(status, { 'content-type': 'application/json', ...more }); res.end(JSON.stringify(body)); } };
      if (state.bare) return send(state.bare);                                   // a gateway in front, or a wrong key: no JSON at all
      if (state.mute) return;
      if (req.method !== 'POST') return send(405);
      if (!/application\/json/.test(req.headers.accept) || !/text\/event-stream/.test(req.headers.accept)) return send(406);
      if (!msg) { const bad = no(null, 400, -32700, 'Parse error'); return send(bad.status, bad.body); }
      let timer = null;
      res.on('close', () => { clearInterval(timer); if (!res.writableEnded) row.closed = true; });
      const special = await state.rule?.(msg, req.headers), out = special === undefined ? answer(msg, req.headers, state) : special;
      if (!out) return;
      if (!out.stream && !out.busy) return send(out.status, out.body, out.session ? { 'mcp-session-id': out.session } : {});
      row.status = 200;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': hello\n\n');
      const again = text => { timer = setInterval(() => res.write(text + '\n\n'), 100); };
      if (out.busy) return again('data: ' + JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } }));
      for (const message of out.stream) {
        const text = JSON.stringify(message), cut = text.indexOf(',') + 1;
        res.write('event: message\r\ndata: ' + text.slice(0, cut) + '\r\ndata: ' + text.slice(cut) + '\r\n\r\n');
      }
      if (out.chatty) again(': still here');   // a sign of life that says nothing
      else if (!out.open) res.end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  state.url = `http://127.0.0.1:${server.address().port}/mcp`;
  state.close = () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  return state;
}

module.exports = { startFakeMcp, NEW, LATER, META, no, say, words };

if (require.main === module) {
  const state = { speaks: process.argv[2] || 'new', ttlMs: 0 };
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const msg = JSON.parse(line);
    if (process.env.FAKE_MCP_LOG) require('node:fs').appendFileSync(process.env.FAKE_MCP_LOG, line + '\n');
    if (msg.id === undefined) return;
    const out = answer(msg, null, state);
    for (const body of out?.stream || (out?.body ? [out.body] : [])) process.stdout.write(JSON.stringify(body) + '\n');
  });
}
