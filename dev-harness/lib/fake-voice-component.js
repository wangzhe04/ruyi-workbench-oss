'use strict';
// A made-up voice component for HyperLink. It speaks MCP over stdio, keeps its work in a studio folder of its own and is
// known to the workbench by its declaration alone: nothing in the workbench names it. It counts in milliseconds and has
// no frames and no figure, so it shows whether the core still depends on motion.
//
// As a program:   node fake-voice-component.js <studio folder>
// As a module:    register(components folder, studio folder, changes) writes the registration, declaration() gives the
//                 hyperlink field, wav(ms) makes a small sound file.
//
// voice_generate { text, takes?, lines?, hold?, ahead?, fail?, refuse?, silent?, idempotencyKey? }
//   text     one spoken line per sentence, about 60 ms per letter
//   takes    how many versions of the line
//   lines    also one file per sentence, with a title and the place of the piece in the whole recording (startMs)
//   hold     the job stays unfinished until voice_release is called with its id
//   ahead    how many jobs stand before this one (reported as queue {lane, ahead})
//   silent   the reply to the submission is lost: the component works but never answers this call
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const schema = 'ruyi.hyperlink.v1', id = 'my-voice';
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

// 16-bit mono PCM with a quiet tone.
function wav(ms, pitch = 220) {
  const rate = 8000, count = Math.round(rate * ms / 1000), out = Buffer.alloc(44 + count * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + count * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) out.writeInt16LE(Math.round(6000 * Math.sin(2 * Math.PI * pitch * i / rate)), 44 + i * 2);
  return out;
}
function declaration(studio, changes = {}) {
  return { schema: 1, studio, tools: {
    voice_generate: { role: 'submit', key: 'idempotencyKey' },
    voice_status: { role: 'status', id: 'id' },
    voice_cancel: { role: 'cancel', id: 'id' },
  }, files: { roots: ['jobs'], master: ['audio.speech'], preview: ['image'] }, clock: { unit: 'ms' },
  checks: { integrity: ['artifact_integrity'] }, ...changes };
}
function register(components, studio, changes = {}) {
  const file = path.join(components, id + '.json');
  fs.writeFileSync(file, JSON.stringify({ schema: 1, id, kind: 'mcp', name: 'Local voice', version: '0.1.0',
    run: { command: process.execPath, args: [__filename, studio], cwd: path.dirname(__filename) }, mcp: { transport: 'stdio' },
    hyperlink: declaration(studio), ...changes }));
  return file;
}

function serve(studio) {
  const jobs = path.join(studio, 'jobs'), held = path.join(studio, 'held');
  for (const dir of [jobs, held]) fs.mkdirSync(dir, { recursive: true });
  const log = line => fs.appendFileSync(path.join(studio, 'calls.log'), line + '\n');
  const save = job => { fs.mkdirSync(path.join(jobs, job.id), { recursive: true }); fs.writeFileSync(path.join(jobs, job.id, 'job.json'), JSON.stringify(job)); return job; };
  const open = name => { try { return JSON.parse(fs.readFileSync(path.join(jobs, name, 'job.json'), 'utf8')); } catch { return null; } };
  const refuse = error => ({ ok: false, code: 'voice.refused', executed: false, error });
  // One sentence after the other, with exact start and end.
  function speak(job) {
    let at = 0;
    const segments = [], sentences = job.text.split(/(?<=[.!?。！？])\s*/).filter(Boolean);
    for (const s of sentences) { const ms = 200 + 60 * s.length; segments.push({ startMs: at, endMs: at + ms }); at += ms + 150; }
    const durationMs = at - 150, artifacts = [];
    for (let take = 1; take <= job.takes; take++) {
      const file = 'jobs/' + job.id + '/take-' + take + '.wav', bytes = wav(durationMs, 200 + 40 * take);
      if (!fs.existsSync(path.join(studio, file))) fs.writeFileSync(path.join(studio, file), bytes);
      const now = fs.readFileSync(path.join(studio, file));
      artifacts.push({ path: file, role: 'master', type: 'audio.speech', bytes: bytes.length, sha256: hash(bytes), durationMs });
      if (hash(now) !== hash(bytes)) return { ok: true, id: job.id, state: 'failed', code: 'voice.artifact_changed', error: 'A file was changed.' };
    }
    if (job.lines) for (const [i, s] of segments.entries()) {
      const file = 'jobs/' + job.id + '/line-' + (i + 1) + '.wav', bytes = wav(s.endMs - s.startMs, 300 + i);
      if (!fs.existsSync(path.join(studio, file))) fs.writeFileSync(path.join(studio, file), bytes);
      artifacts.push({ path: file, role: 'line', type: 'audio', name: sentences[i], bytes: bytes.length, sha256: hash(bytes), startMs: s.startMs, durationMs: s.endMs - s.startMs });
    }
    return { ok: true, id: job.id, state: 'done', files: artifacts.map(a => a.path), result: { sentences: sentences.length }, rlink: { schema, profile: id,
      operation: 'voice_generate', artifacts, checks: [{ name: 'artifact_integrity', status: 'passed' }, { name: 'loudness', status: job.quiet ? 'failed' : 'passed',
        ...(job.quiet ? { reason: 'The line is very quiet. Raise the gain and try again.' } : {}) }], timeline: { unit: 'ms', precision: 'segment', durationMs, segments } } };
  }
  function status(name) {
    const job = open(name);
    if (!job) return { ok: false, code: 'voice.unknown_job', error: 'No such job.' };
    if (job.cancelled) return { ok: true, id: job.id, state: 'cancelled' };
    if (job.fail) return { ok: true, id: job.id, state: 'failed', error: 'The voice model could not speak this line.' };
    if (fs.existsSync(path.join(held, job.id))) return job.ahead ? { ok: true, id: job.id, state: 'queued', queue: { lane: 'gpu', ahead: job.ahead } } :
      { ok: true, id: job.id, state: 'running', stage: 'speaking', progress: 0.5 };
    return speak(job);
  }
  function call(name, args) {
    if (name === 'voice_generate') {
      if (args.refuse || typeof args.text !== 'string' || !args.text.trim()) return refuse('text is missing.');
      const job = { id: args.idempotencyKey ? hash(schema + '/' + id + '/' + args.idempotencyKey).slice(0, 32) : 'line-' + crypto.randomBytes(4).toString('hex'),
        text: args.text, takes: args.takes || 1, ahead: args.ahead || 0, fail: !!args.fail, quiet: !!args.quiet, lines: !!args.lines };
      if (args.hold || args.ahead) fs.writeFileSync(path.join(held, job.id), '');
      if (!open(job.id)) save(job);
      return args.silent ? null : { ok: true, id: job.id, state: 'queued', ...(args.ahead ? { queue: { lane: 'gpu', ahead: args.ahead } } : {}) };
    }
    if (name === 'voice_status') return status(args.id);
    if (name === 'voice_cancel') { const job = open(args.id); if (!job) return { ok: false, code: 'voice.unknown_job', error: 'No such job.' }; save({ ...job, cancelled: true }); return { ok: true, id: job.id, state: 'cancelled' }; }
    if (name === 'voice_voices') return { ok: true, voices: ['a', 'b'] };
    return { ok: false, error: 'unknown tool' };
  }
  const text = { type: 'string' };
  const tools = [
    { name: 'voice_generate', description: 'Speak a line.', inputSchema: { type: 'object', required: ['text'], properties: { text, takes: { type: 'integer' }, hold: { type: 'boolean' },
      ahead: { type: 'integer' }, fail: { type: 'boolean' }, quiet: { type: 'boolean' }, lines: { type: 'boolean' }, refuse: { type: 'boolean' }, silent: { type: 'boolean' }, idempotencyKey: text } } },
    { name: 'voice_status', description: 'One job.', inputSchema: { type: 'object', required: ['id'], properties: { id: text } } },
    { name: 'voice_cancel', description: 'Stop one job.', inputSchema: { type: 'object', required: ['id'], properties: { id: text } } },
    { name: 'voice_voices', description: 'Names of the voices.', inputSchema: { type: 'object', properties: {} } },
  ];
  require('readline').createInterface({ input: process.stdin }).on('line', line => {
    let request;
    try { request = JSON.parse(line); } catch { return; }
    if (request.id === undefined) return;
    const { method, params } = request;
    let result = {};
    if (method === 'initialize') result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: id, version: '0.1.0' } };
    if (method === 'tools/list') result = { tools };
    if (method === 'tools/call') {
      log(params.name + ' ' + JSON.stringify(params.arguments || {}));
      const value = call(params.name, params.arguments || {});
      if (value === null) return;   // the answer got lost on the way
      result = { content: [{ type: 'text', text: JSON.stringify(value) }] };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n');
  });
}
if (require.main === module) serve(path.resolve(process.argv[2]));
module.exports = { id, server: 'toolbox-' + id, declaration, register, wav, hash };
