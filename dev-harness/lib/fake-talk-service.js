'use strict';
// A stand-in for a service that listens and speaks at once (4.0 live talk): a WebSocket server of a page and a half with the messages that Qwen or Doubao
// document. What it says is written by the test: answer(turn, says) is called when a sentence has ended or a tool has answered.
//   startFakeTalk({ kind: 'qwen' | 'doubao', answer, refuse, silent, late, refuses(turn) → true or an error, heard(ms) → text or { text, after } }) → { url, received, opened, sound(), drop(), close() }
//   says.words(text), says.sound(ms), says.call(name, args) → id, says.done(). turn: { ms (of sound), results: [text] }
const http = require('node:http'), crypto = require('node:crypto');

function frames(onText, onClose) {
  let held = Buffer.alloc(0), whole = [];
  return chunk => {
    held = Buffer.concat([held, chunk]);
    for (;;) {
      if (held.length < 2) return;
      const last = held[0] & 0x80, code = held[0] & 15, masked = held[1] & 0x80; let size = held[1] & 127, at = 2;
      if (size === 126) { if (held.length < 4) return; size = held.readUInt16BE(2); at = 4; } else if (size === 127) { if (held.length < 10) return; size = Number(held.readBigUInt64BE(2)); at = 10; }
      if (!masked) throw new Error('a client has to mask'); if (held.length < at + 4 + size) return;
      const mask = held.subarray(at, at + 4), body = Buffer.from(held.subarray(at + 4, at + 4 + size)); for (let i = 0; i < size; i += 1) body[i] ^= mask[i % 4];
      held = held.subarray(at + 4 + size);
      if (code === 8) return onClose(); if (code > 8) continue;
      whole.push(body); if (last) { onText(Buffer.concat(whole).toString('utf8')); whole = []; }
    }
  };
}
const frame = text => { const body = Buffer.from(text), head = body.length < 126 ? Buffer.from([0x81, body.length]) : body.length < 65536 ? Buffer.from([0x81, 126, body.length >> 8, body.length & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(body.length), 2); return h; })(); return Buffer.concat([head, body]); };

async function startFakeTalk({ kind = 'qwen', answer = () => {}, refuse = 0, silent = false, late = 0, refuses = () => false, heard = () => '听到了' } = {}) {
  const received = [], opened = [], live = new Set(), server = http.createServer((req, res) => { res.writeHead(404); res.end(); }); let calls = 0;
  server.on('connection', socket => { live.add(socket); socket.on('close', () => live.delete(socket)); });
  server.on('upgrade', (req, socket) => {
    opened.push({ url: req.url, headers: req.headers }); socket.on('error', () => {});
    if (refuse) { socket.end(`HTTP/1.1 ${refuse} No\r\ncontent-length: 0\r\n\r\n`); return; }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    const send = message => { if (!socket.destroyed) socket.write(frame(JSON.stringify(message))); };
    let bytes = 0, busy = null, results = [];
    const speak = turn => { const no = refuses(turn); if (no) send({ type: 'error', error: no === true ? { code: 'too_many', message: 'not now' } : no }); else if (late) setTimeout(() => begin(turn), late); else begin(turn); };
    const begin = turn => {
      const mine = busy = {}, on = () => busy === mine; send({ type: 'response.created', response: { id: 'r' } });
      const says = { words: text => on() && send(kind === 'qwen' ? { type: 'response.audio_transcript.delta', delta: text } : { type: 'response.output_text.delta', delta: text }),
        sound: ms => on() && send({ type: kind === 'qwen' ? 'response.audio.delta' : 'response.output_audio.delta', delta: Buffer.alloc(ms * 48, 1).toString('base64') }),
        call: (name, args = {}) => { const id = 'call_' + (calls += 1); if (on()) send({ type: 'response.function_call_arguments.done', ...(kind === 'qwen' ? { call_id: id, name, arguments: JSON.stringify(args) } : { items: [{ call_id: id, name, arguments: JSON.stringify(args) }] }) }); return id; },
        done: () => { if (!on()) return; busy = null; send({ type: 'response.done', response: { status: 'completed', usage: { input_tokens: 120, output_tokens: 30 } } }); } };
      void answer(turn, says);
    };
    socket.on('data', frames(text => {
      const message = JSON.parse(text); received.push(message); const type = message.type;
      if (silent) return;
      if (type === 'session.update') send({ type: 'session.updated', session: {} });
      else if (type === 'session.create') send({ type: 'session.created', session: { id: 's' } });
      else if (type === 'input_audio_buffer.append') bytes += Buffer.from(message.audio, 'base64').length;
      else if (type === 'input_audio_buffer.clear') bytes = 0;
      else if (type === 'input_audio_buffer.commit') { const turn = { ms: Math.round(bytes / 32), results: [] }; bytes = 0; const words = heard(turn.ms), understood = transcript => send({ type: 'conversation.item.input_audio_transcription.completed', transcript }); if (words.after) setTimeout(() => understood(words.text), words.after); else understood(words); if (kind === 'doubao') speak(turn); else results = turn; }
      else if (type === 'response.create') { const turn = Array.isArray(results) ? { ms: 0, results } : results; results = []; speak(turn); }
      else if (type === 'response.cancel') { if (!busy) send({ type: 'error', error: { code: 'invalid_request', message: 'There is no response in progress' } }); else { busy = null; send(kind === 'qwen' ? { type: 'response.done', response: { status: 'cancelled' } } : { type: 'response.canceled' }); } }
      else if (type === 'conversation.item.create') { const got = message.items ? message.items.map(item => item.content[0].text) : [message.item.output]; if (kind === 'doubao') speak({ ms: 0, results: got }); else results = [...(Array.isArray(results) ? results : []), ...got]; }
      else if (type === 'session.close') socket.end();
    }, () => socket.end()));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return { url: 'http://127.0.0.1:' + server.address().port, received, opened, types: () => received.map(one => one.type), sound: () => received.filter(one => one.type === 'input_audio_buffer.append').reduce((sum, one) => sum + Buffer.from(one.audio, 'base64').length, 0) / 32,
    drop() { for (const socket of live) socket.destroy(); }, async close() { this.drop(); await new Promise(done => server.close(done)); } };
}
module.exports = { startFakeTalk };
