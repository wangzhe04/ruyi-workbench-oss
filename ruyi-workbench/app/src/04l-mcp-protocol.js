// 04l-mcp-protocol.js - the two ways of speaking MCP, and how a connection finds out which one a server understands (155: EXT-16).
//
//   session    up to 2025-11-25. `initialize` comes first, then bare requests. A remote server may hand out a session number.
//   stateless  2026-07-28. No handshake, no session. Every request says for itself which version it speaks and what the client
//              can do, and over HTTP it repeats the essentials in its headers. Closing the connection stops a call.
//
// The old way is asked first: whatever worked before gets exactly the bytes it got before, and an old server meets no message
// it does not know. A server that refuses the handshake is asked once in the new way (`server/discover`). Only a proper answer
// to that counts, not the code of the refusal, because servers refuse in many ways: the official Python library answers the
// handshake with 400 and -32602, others with 404 or -32601. The result holds as long as the connection, nothing is stored.
//
// A later version is one more row here. Functions without state and without a reference to another module: processes,
// connections and time limits belong to the two clients in 04-permission-runtime.
const McpProtocol = (() => {
  const META = 'io.modelcontextprotocol/', MARK = 'x-mcp-header', NEWEST = '2026-07-28';
  const HEADERS_DIFFER = -32020, NEEDS_MORE = -32021, VERSION_UNKNOWN = -32022;
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);

  // What a server answered instead of a result, with what is needed to tell the cases apart.
  const codeOf = error => Number.isInteger(error?.code) ? error.code : 0;
  function refusal(error, httpStatus = 0) {
    const said = ['string', 'number'].includes(typeof error?.message) ? String(error.message) : '';
    return Object.assign(new Error(said || 'mcp error'), { rpcCode: codeOf(error), rpcData: error?.data, httpStatus });
  }
  // It understood nothing of this, or does not want this form. Not: a wrong key, later, or a server in trouble.
  function refused(error) {
    const status = Number(error?.httpStatus) || 0;
    if ([401, 403, 407, 408, 429].includes(status)) return false;
    return Number.isInteger(error?.rpcCode) || status >= 400 && status < 500;
  }
  // The server may have been exchanged for another version while we were connected. Which refusals are worth a question:
  // in the old way the ones that a server of the new way gives (all of them say that nothing was carried out), in the new way
  // the ones without a reason, with a number from the range that the new way gave up, "invalid request" or "unknown version".
  function doubtful(wire, httpStatus, error) {
    const code = codeOf(error);
    if (!wire.stateless) return httpStatus === 400 && [-32600, -32602, HEADERS_DIFFER, VERSION_UNKNOWN].includes(code);
    return httpStatus === 400 && [-32600, VERSION_UNKNOWN].includes(code) || (httpStatus === 400 || httpStatus === 404) && (!error || code <= -32000 && code >= -32019);
  }

  // ---- headers of the new way ----
  // Plain characters go as they are, everything else as base64. Something that only looks like base64 is wrapped too.
  function headerValue(value) {
    const said = String(value);
    return /^(?:[!-~](?:[ -~]*[!-~])?)?$/.test(said) && !/^=\?base64\?/i.test(said) ? said : '=?base64?' + Buffer.from(said, 'utf8').toString('base64') + '?=';
  }
  // A server can mark an argument of a tool with `x-mcp-header`. Its value then also stands in the header Mcp-Param-<name>.
  // Valid on text, whole numbers and yes/no that are reached through `properties` alone, each name once. null = not valid.
  // More than 64 of them, or one deeper than 32 levels, is nobody's honest description of a tool.
  const SAMPLES = new Set(['default', 'const', 'enum', 'examples']);   // values, not a description of values
  function marks(schema) {
    const found = [], names = new Set();
    let valid = true;
    const walk = (node, at) => {
      if (Array.isArray(node)) { for (const item of node) walk(item, null); return; }
      if (!plain(node)) return;
      if (Object.hasOwn(node, MARK)) {
        const name = node[MARK], key = String(name).toLowerCase();
        if (!at?.length || found.length >= 64 || typeof name !== 'string' || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name) || names.has(key) || !['string', 'integer', 'boolean'].includes(node.type)) valid = false;
        else { names.add(key); found.push({ name, at }); }
      }
      for (const [key, value] of Object.entries(node)) {
        if (key === MARK || SAMPLES.has(key)) continue;
        if (key === 'properties' && plain(value)) for (const [field, inner] of Object.entries(value)) walk(inner, at && at.length < 32 ? [...at, field] : null);
        else walk(value, null);
      }
    };
    try { walk(schema, []); } catch { return null; }   // nested so deep that it cannot be read
    return valid ? found : null;
  }
  // The specification asks for this: a tool with an invalid mark is not offered.
  function sortOut(tools) {
    const usable = [], left = [];
    for (const tool of tools) if (plain(tool) && marks(tool.inputSchema) === null) left.push(typeof tool.name === 'string' ? tool.name.slice(0, 120) : ''); else usable.push(tool);
    return { usable, left };
  }
  function headers(method, params, tool) {
    const name = method === 'resources/read' ? params?.uri : method === 'tools/call' || method === 'prompts/get' ? params?.name : undefined;
    const out = { 'MCP-Protocol-Version': NEWEST, 'Mcp-Method': method, ...(name === undefined ? {} : { 'Mcp-Name': headerValue(name) }) };
    for (const { name: header, at } of tool && marks(tool.inputSchema) || []) {
      let value = params?.arguments;
      for (const field of at) value = plain(value) && Object.hasOwn(value, field) ? value[field] : undefined;
      if (['string', 'number', 'boolean'].includes(typeof value)) out['Mcp-Param-' + header] = headerValue(value);
    }
    return out;
  }

  // ---- the two rows ----
  const MINUTE = 60000, DAY = 24 * 60 * MINUTE;
  const session = Object.freeze({ stateless: false, version: '', params: given => given || {}, headers: () => null, goodFor: () => Infinity });
  const stateless = identity => Object.freeze({
    stateless: true, version: NEWEST,
    // The arguments stay the same object: they were checked, and they are compared once more right before they are sent.
    // asks: a person is at hand, so the server may answer with a form or a web address (04m). Never offered: calling a model
    // for the server, lists of folders.
    params: (given, asks) => ({ ...given, _meta: { ...given?._meta, [META + 'protocolVersion']: NEWEST, [META + 'clientCapabilities']: asks ? { elicitation: { form: {}, url: {} } } : {}, [META + 'clientInfo']: identity } }),
    headers,
    // How long a list may be used, in milliseconds. A hint of the server, kept between five minutes and a day.
    goodFor: listed => Math.min(DAY, Math.max(5 * MINUTE, Number(listed?.ttlMs) || 0)),
  });

  // ---- opening ----
  const versions = list => (Array.isArray(list) ? list : []).filter(v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)).slice(0, 10);
  function tooNew(theirs) {
    const said = theirs.join(', ');
    return Object.assign(new Error(`这个服务只会 MCP 协议版本 ${said}，这一版如意最高会 ${NEWEST}。 / This service only speaks MCP protocol version ${said}. This Ruyi speaks up to ${NEWEST}.`), { tooNew: true });
  }
  // Asks in the new way. null = not a server of the new way.
  // ask(wire): sends `server/discover` in the way of that row and gives its result.
  async function askNew({ identity, ask }) {
    const wire = stateless(identity);
    let about;
    try { about = await ask(wire); }
    catch (error) {
      const theirs = error?.rpcCode === VERSION_UNKNOWN ? versions(error.rpcData?.supported) : [];
      if (theirs.length && !theirs.includes(NEWEST)) throw tooNew(theirs);
      return null;
    }
    const theirs = versions(about?.supportedVersions);
    if (!theirs.length) return null;
    if (!theirs.includes(NEWEST)) throw tooNew(theirs);
    const can = plain(about.capabilities) ? about.capabilities : {};
    return {
      wire, serverInfo: plain(about._meta?.[META + 'serverInfo']) ? about._meta[META + 'serverInfo'] : {},
      // Watching one resource went away with the session. What takes its place is a stream of its own, which Ruyi does not open.
      capabilities: plain(can.resources) ? { ...can, resources: { ...can.resources, subscribe: false } } : can,
    };
  }
  // null = the old way works. initialize(): the handshake as it always was.
  async function open({ identity, initialize, ask }) {
    try { await initialize(); return null; }
    catch (first) {
      const found = refused(first) ? await askNew({ identity, ask }) : null;
      if (!found) throw first;   // what the user reads is the answer to the handshake, as before
      return found;
    }
  }

  return Object.freeze({ session, open, refusal, refused, doubtful, sortOut, HEADERS_DIFFER, NEEDS_MORE });
})();
