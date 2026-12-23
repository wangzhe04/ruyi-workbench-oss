'use strict';
// A stand-in for a speech component (whole clips and live), started by the workbench from its registration.
// It writes one line per request into FAKE_REC_LEDGER: method, path, size and digest of the body, so a test can say what
// really arrived; `asked` says that /health was answered on the same connection before. FAKE_REC_NAME is the name it gives
// there (one per test run, or runs side by side take over each other's). FAKE_REC_REDIRECT makes it answer every recording with a redirect to that address (a component that tries
// to pass a recording on). FAKE_REC_TEXT is what it "hears". This file starts no process.
const http = require('node:http'), crypto = require('node:crypto'), fs = require('node:fs');
const text = process.env.FAKE_REC_TEXT || 'heard', redirect = process.env.FAKE_REC_REDIRECT || '';
const name = process.env.FAKE_REC_NAME || 'fake-local-recognizer', asked = new WeakSet();
http.createServer((req, res) => {
  const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/health') asked.add(req.socket);
  if (req.url === '/health') return answer(200, { ok: true, component: name, version: process.env.FAKE_REC_VERSION || '1.0.0', loaded: true });
  const parts = [];
  req.on('data', part => parts.push(part));
  req.on('end', () => {
    const body = Buffer.concat(parts);
    fs.appendFileSync(process.env.FAKE_REC_LEDGER, JSON.stringify({ method: req.method, url: req.url, bytes: body.length, type: req.headers['content-type'] || '', host: req.headers.host, asked: asked.has(req.socket),
      sha256: crypto.createHash('sha256').update(body).digest('hex'), marker: body.includes('SYNTHETIC-SPOKEN-BYTES') }) + '\n');
    if (redirect && req.method === 'POST') { res.writeHead(307, { location: redirect + req.url }); return res.end(); }
    if (req.url === '/v1/audio/transcriptions') return answer(200, { text });
    if (req.url === '/v1/stream/sessions') return answer(200, { id: 'a'.repeat(32), sampleRate: 16000 });
    if (req.url.endsWith('/audio')) return answer(200, { partial: 'live ' + body.length, finals: [] });
    if (req.url.endsWith('/finish')) return answer(200, { finals: [{ text, startMs: 0, endMs: 900 }] });
    return answer(200, {});
  });
}).listen(Number(process.env.FAKE_REC_PORT), '127.0.0.1');
