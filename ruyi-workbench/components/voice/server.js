#!/usr/bin/env node
'use strict';
// Local voice: lines of dialogue to sound with the time of every word, with the voices that Windows already has. Offline, no
// dependency. MCP over stdio. It is also the example of a component that takes part in Ruyi HyperLink with nothing but
// the declaration in component.json and receipts in the format ruyi.hyperlink.v1.
const path = require('node:path');
const os = require('node:os');
const { Speech } = require('./lib/speech');
const { Jobs } = require('./lib/jobs');
const text = require('./lib/text');
const guide = require('./lib/guide');

const { version } = require('./component.json');
// The workbench gives a bundled component its own folder. Without one, for example in a test client, the temporary folder serves.
const studio = path.resolve(process.env.RUYI_VOICE_STUDIO || path.join(process.env.RUYI_COMPONENT_DATA || path.join(os.tmpdir(), 'ruyi-voice'), 'studio'));
const speech = new Speech({ workDir: path.dirname(studio) }), jobs = new Jobs({ root: studio, speech, version });

const number = (minimum, maximum, description) => ({ type: 'number', minimum, maximum, ...(description ? { description } : {}) });
const id = { type: 'string', description: 'Job id. Lost? hyperlink action=list profile=voice.' };
const manner = { voice: { type: 'string', description: 'Name from voice_voices, or male / female.' }, rate: number(0.5, 2, '1 = normal'), pitch: number(-5, 5, 'semitones'), volume: number(0, 1) };
const TOOLS = [
  { name: 'voice_generate', description: 'Speak lines of dialogue offline with the voices of Windows. Returns a WAV of all lines and one per line, word times in ms, mouth shapes and subtitles. New to this? voice_voices with help:true first.',
    inputSchema: { type: 'object', required: ['lines'], properties: {
      lines: { type: 'array', minItems: 1, maxItems: text.LIMITS.lines, items: { type: 'object', required: ['text'], properties: {
        text: { type: 'string' }, speaker: { type: 'string', description: 'Character. Each gets a voice of its own.' }, ...manner,
        pauseAfterMs: { type: 'integer', minimum: 0, maximum: text.LIMITS.pauseMs, description: 'Default 400.' }, emphasis: { type: 'array', items: { type: 'string' }, description: 'Words of this line to stress.' } } } },
      speakers: { type: 'object', description: 'Casting by speaker name.', additionalProperties: { type: 'object', properties: manner } },
      language: { type: 'string', description: 'Of text in Latin letters, such as en-GB or fr. Default en.' },
      idempotencyKey: { type: 'string', description: 'Set by the host.' } } } },
  { name: 'voice_status', description: 'Result or progress of a voice job. Goes on with a job whose process was lost.',
    inputSchema: { type: 'object', required: ['id'], properties: { id, lines: { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: 20, description: 'List the word times of these lines only.' } } }, annotations: { readOnlyHint: true } },
  { name: 'voice_cancel', description: 'Stop a running voice job.', inputSchema: { type: 'object', required: ['id'], properties: { id } } },
  { name: 'voice_voices', description: 'Installed voices with language and gender. help:true adds how to write lines and plan gestures.',
    inputSchema: { type: 'object', properties: { language: { type: 'string' }, help: { type: 'boolean' } } }, annotations: { readOnlyHint: true } }
];

async function voices(args) {
  const all = text.shelf(await speech.voices(true)), wanted = typeof args.language === 'string' && args.language ? text.candidates(all, args.language) : all;
  const rows = wanted.map(v => ({ voice: v.call, language: v.language, gender: v.gender, id: v.id }));
  return { ok: true, voices: rows,
    ...(rows.length ? {} : { hint: (speech.trouble ? 'Windows answered: ' + speech.trouble + ' ' : '') + 'No voice' + (args.language ? ' for ' + args.language : '') + ' is installed. The user can add one: ' + text.ADD + '.' }),
    ...(args.help ? guide : {}) };
}
const run = {
  voice_generate: (args, accepted) => jobs.submit(args, accepted),
  voice_status: args => jobs.status(args.id, { lines: args.lines }),
  voice_cancel: args => jobs.cancel(args.id),
  voice_voices: voices
};
async function call(name, args) {
  let job = false;
  try { return await run[name](args && typeof args === 'object' && !Array.isArray(args) ? args : {}, () => { job = true; }); }
  catch (e) {
    const known = ['arguments', 'voice_missing', 'voice_unknown', 'platform', 'key_used', 'not_found', 'speech_blocked', 'speech_starting'].includes(e.code);
    if (!known) process.stderr.write(String(e.stack || e).slice(0, 2000) + '\n');
    // `executed:false` tells the workbench that there is no job to look for.
    const nothing = name === 'voice_generate' && (!job || e.refused);
    return { ok: false, code: 'voice.' + (e.code && /^[a-z_]{1,40}$/.test(e.code) ? e.code : 'internal'), error: String(e.message || e).slice(0, 1500), ...(nothing ? { executed: false } : {}) };
  }
}

// ---- MCP over stdio: one JSON message per line ----
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
async function answer(message) {
  const { id: number, method, params } = message;
  if (number === undefined || number === null) return;
  if (method === 'initialize') return send({ id: number, result: { protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'ruyi-voice', version } } });
  if (method === 'ping') return send({ id: number, result: {} });
  if (method === 'tools/list') return send({ id: number, result: { tools: TOOLS } });
  if (method === 'tools/call') {
    if (!Object.hasOwn(run, String(params?.name))) return send({ id: number, error: { code: -32602, message: 'Unknown tool.' } });
    const result = await call(params.name, params.arguments);
    return send({ id: number, result: { content: [{ type: 'text', text: JSON.stringify(result) }], ...(result.ok === false ? { isError: true } : {}) } });
  }
  send({ id: number, error: { code: -32601, message: 'Unknown method.' } });
}
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  for (let at; (at = buffer.indexOf('\n')) >= 0;) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    if (!line) continue;
    let message;
    try { message = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'This line is not JSON.' } }); continue; }
    if (message && typeof message === 'object') answer(message).catch(e => { if (message.id !== undefined) send({ id: message.id, error: { code: -32603, message: String(e.message || e).slice(0, 300) } }); });
  }
  if (buffer.length > 8 * 1024 * 1024) process.exit(1);
});
// The host went away. Work in progress is done again when somebody asks for it by id.
const leave = () => { speech.close(); setTimeout(() => process.exit(0), 50); };
process.stdin.on('end', leave);
process.stdin.on('error', leave);
process.stdout.on('error', () => process.exit(0));
