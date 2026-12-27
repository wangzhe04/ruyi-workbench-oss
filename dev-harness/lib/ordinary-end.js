'use strict';
// Two ordinary ways in which a server ends, for a test that starts it itself (steward-restart-replay.e2e.js). Nothing is killed here.
//   windowOwner()   plays the desktop window (RuyiDesktop.cs) at the other end of its private pipe: env for the server, close() asks it to end
//                   as the closing of the window does, and an update after it (13ax desktopLifetimeStop). Windows only, like the pipe.
//   CTRL_C          a preload (--require) with an ipc channel: child.send('ctrl-c') is what Ctrl+C in its console is to it. Windows cannot send
//                   that signal to one program alone, so the handler of the program (13 exitAfterCleanup) is called from the inside.
const crypto = require('node:crypto'), net = require('node:net');

function windowOwner() {
  const pipe = 'ruyi-desktop-' + crypto.randomBytes(32).toString('hex'), cap = crypto.randomBytes(32).toString('hex');
  let socket = null, buffer = '';
  const say = frame => socket.write(JSON.stringify({ schema: 1, ...frame }) + '\n');
  const server = net.createServer(client => {
    socket = client; client.setEncoding('utf8'); client.on('error', () => {});
    client.on('data', chunk => {
      buffer += chunk;
      for (let at; (at = buffer.indexOf('\n')) !== -1; buffer = buffer.slice(at + 1)) {
        const frame = JSON.parse(buffer.slice(0, at));
        owner.heard.push(frame.kind); say({ seq: frame.seq, kind: frame.kind === 'hello' && frame.cap !== cap ? 'error' : 'ok' });
      }
    });
  });
  const owner = {
    heard: [],                                                // hello, serving, finished; or uncertain when it could not end cleanly
    env: { RUYI_DESKTOP_CONTROL_V1: JSON.stringify({ schema: 1, pipe, cap, role: 'serve' }) },
    ready: new Promise((resolve, reject) => { server.once('error', reject); server.listen('\\\\.\\pipe\\' + pipe, resolve); }),
    close: () => say({ seq: 0, kind: 'close' }),
    end: () => { socket?.destroy(); server.close(); },
  };
  return owner;
}

module.exports = { windowOwner, CTRL_C: require.resolve('./end-as-ctrl-c.cjs') };
