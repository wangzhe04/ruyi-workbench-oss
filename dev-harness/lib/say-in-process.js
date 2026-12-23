'use strict';
// POST /api/chat/say inside the process of a test: the handler itself (src/13br), with a request that has a body and a
// response that is remembered. `app` comes from loadServerInternals([..., 'ThreadHooks']). For words a person typed; the
// steward's own words go through StewardHooks.threadContinue.
const { Readable } = require('node:stream');

// `page` is the connection: set `destroyed` on it and the page has gone.
async function sayTo(app, sessionId, message, more = {}, page = {}) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ sessionId, message, whenIdle: 'run', ...more }))]), { method: 'POST', url: '/api/chat/say', headers: {} });
  const got = { status: 0, text: '' };
  const res = Object.assign(page, { headersSent: false, writeHead(status) { got.status = status; this.headersSent = true; }, end(chunk) { got.text += chunk || ''; } });
  await app.ThreadHooks.say(req, res);
  const body = JSON.parse(got.text);
  return body.ok === true ? { status: got.status, ...body } : { status: got.status, ok: false, error: body.error?.code, message: body.error?.message, params: body.error?.params };
}

module.exports = { sayTo };
