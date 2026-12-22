'use strict';
// A small MCP client for the bundled voice component, for tests: it starts components/voice/server.js with a studio of
// its own and, unless real voices are wanted, with lib/fake-speech-helper.js in place of PowerShell.
const { spawn } = require('node:child_process');
const path = require('node:path');
const SERVER = path.join(__dirname, '..', '..', 'ruyi-workbench', 'components', 'voice', 'server.js');

function start(studio, { fake = {}, real = false, env = {} } = {}) {
  const child = spawn(process.execPath, [SERVER], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, RUYI_VOICE_STUDIO: studio,
    ...(real ? { RUYI_VOICE_HELPER: '' } : { RUYI_VOICE_HELPER: path.join(__dirname, 'fake-speech-helper.js'), RUYI_FAKE_SPEECH: JSON.stringify(fake) }), ...env } });
  const open = new Map(), extra = [];
  let count = 0, buffer = '', errors = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0;) {
      const message = JSON.parse(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      const waiting = open.get(message.id);
      open.delete(message.id);
      if (waiting) waiting(message); else extra.push(message);
    }
  });
  child.stderr.on('data', chunk => { errors += chunk; });
  const closed = new Promise(resolve => child.on('close', code => { for (const waiting of open.values()) waiting({ lost: true }); open.clear(); resolve(code); }));
  const rpc = (method, params) => new Promise(resolve => { open.set(++count, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: count, method, params }) + '\n'); });
  return { child, rpc, closed, extra, errors: () => errors,
    write: text => child.stdin.write(text),
    async call(name, args = {}) { const message = await rpc('tools/call', { name, arguments: args }); return message.result ? JSON.parse(message.result.content[0].text) : message; },
    // The host is gone: no goodbye, exactly this process.
    async crash() { child.kill('SIGKILL'); await closed; },
    async stop() { child.stdin.end(); return closed; } };
}
module.exports = { SERVER, start };
