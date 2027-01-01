'use strict';
// A stand-in for a speech component (whole clips and live), started by the workbench from its registration.
// It writes one line per request into FAKE_REC_LEDGER: method, path, size and digest of the body, so a test can say what
// really arrived; `asked` says that /health was answered on the same connection before. FAKE_REC_NAME is the name it gives
// there (one per test run, or runs side by side take over each other's). FAKE_REC_REDIRECT makes it answer every recording with a redirect to that address (a component that tries
// to pass a recording on). FAKE_REC_TEXT is what it "hears"; FAKE_REC_TEXT_FILE: a file with those words, read for every clip. FAKE_REC_SLOW: milliseconds a clip takes. FAKE_REC_HANGUP: it ends the
// connection after /health. FAKE_REC_ODD: after the first clip /health is 'long' (100 KB) or 'nameless'. FAKE_REC_LATE: milliseconds before it listens.
// FAKE_REC_FULL: the graphics card has no room (docs/11 of the toolbox): X-Ruyi-No-Room 'refuse' gets 503 no_room. This file starts no process.
const http = require('node:http'), crypto = require('node:crypto'), fs = require('node:fs');
const text = process.env.FAKE_REC_TEXT || 'heard', redirect = process.env.FAKE_REC_REDIRECT || '';
const name = process.env.FAKE_REC_NAME || 'fake-local-recognizer', asked = new WeakSet(); let clips = 0, hangs = false;
const server = http.createServer((req, res) => {
  const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/die') process.exit(3);       // it crashes
  if (req.url === '/hang') hangs = true;         // it is there and says nothing any more
  if (hangs) return;
  if (req.url === '/health') asked.add(req.socket);
  if (req.url === '/health' && process.env.FAKE_REC_HANGUP) res.setHeader('connection', 'close');
  if (req.url === '/health' && clips && process.env.FAKE_REC_ODD) return answer(200, process.env.FAKE_REC_ODD === 'long' ? { pad: 'x'.repeat(100000), ok: true, component: name, version: '1.0.0' } : { ok: false, loading: true });
  if (req.url === '/health') return answer(200, { ok: true, component: name, version: process.env.FAKE_REC_VERSION || '1.0.0', loaded: true });
  const parts = [];
  req.on('data', part => parts.push(part));
  req.on('end', () => {
    const body = Buffer.concat(parts);
    fs.appendFileSync(process.env.FAKE_REC_LEDGER, JSON.stringify({ method: req.method, url: req.url, bytes: body.length, type: req.headers['content-type'] || '', host: req.headers.host, asked: asked.has(req.socket),
      sha256: crypto.createHash('sha256').update(body).digest('hex'), ...(req.headers['x-ruyi-no-room'] ? { noRoom: req.headers['x-ruyi-no-room'] } : {}), marker: body.includes('SYNTHETIC-SPOKEN-BYTES') }) + '\n');
    if (redirect && req.method === 'POST') { res.writeHead(307, { location: redirect + req.url }); return res.end(); }
    if (process.env.FAKE_REC_FULL && req.headers['x-ruyi-no-room'] === 'refuse') return answer(503, { error: { message: 'no room', type: 'no_room' } });
    if (req.url === '/v1/audio/transcriptions') { clips++; return void setTimeout(() => answer(200, { text: process.env.FAKE_REC_TEXT_FILE ? fs.readFileSync(process.env.FAKE_REC_TEXT_FILE, 'utf8') : text }), Number(process.env.FAKE_REC_SLOW) || 0); }
    if (req.url === '/v1/stream/sessions') return answer(200, { id: 'a'.repeat(32), sampleRate: 16000 });
    if (req.url.endsWith('/audio')) return answer(200, { partial: 'live ' + body.length, finals: [] });
    if (req.url.endsWith('/finish')) return answer(200, { finals: [{ text, startMs: 0, endMs: 900 }] });
    return answer(200, {});
  });
});
setTimeout(() => server.listen(Number(process.env.FAKE_REC_PORT), '127.0.0.1'), Number(process.env.FAKE_REC_LATE) || 0);
