'use strict';
// Fakes for HyperLink jobs that outlive their turn. No model, no network. Roles by argv:
//   node fake-motion-engine.js --engine   a motion engine over stdio MCP. Like the real one it keeps
//                                         <cwd>/studio/jobs/<id>/status.json, writes it by itself while nobody asks, and
//                                         takes the job id from the request key. A job with fixture.release goes on until
//                                         a file <cwd>/release-<name> exists. Every call is noted in engine-calls.log.
//   node fake-motion-engine.js            a fake Claude CLI (WCW_FAKE_CLAUDE). For the word NODE_<label>_ in its task it submits
//                                         one motion at the MCP server of its config, asks for the status once and stops.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), readline = require('node:readline');
const { createHash } = require('node:crypto');
const sha = value => createHash('sha256').update(value).digest('hex');
const keyOf = label => sha('fixture/' + label).slice(0, 32), jobOf = label => sha('ruyi.hyperlink.v1/motion/' + keyOf(label)).slice(0, 32);
const submission = (label, fixture = {}, extra = {}) => ({ idempotencyKey: keyOf(label), fixture, ...extra });
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function engine() {
  const root = path.join(process.cwd(), 'studio'), log = path.join(process.cwd(), 'engine-calls.log');
  const properties = { idempotencyKey: { type: 'string' }, fixture: { type: 'object' }, expectedSources: { type: 'object' } };
  const tools = [{ name: 'motion_compose', description: 'Compose motion clips', inputSchema: { type: 'object', properties } },
    { name: 'kimodo_status', description: 'Status of a motion job', inputSchema: { type: 'object', properties: { id: { type: 'string' }, wait: { type: 'number' }, scope: { type: 'string' } }, required: ['id'] } },
    { name: 'kimodo_cancel', description: 'Cancel a motion job', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } }];
  const fileOf = id => path.join(root, 'jobs', id, 'status.json');
  const save = (id, value) => { const at = fileOf(id); fs.writeFileSync(at + '.tmp', JSON.stringify(value)); fs.renameSync(at + '.tmp', at); return value; };
  function status(id) {
    if (!fs.existsSync(fileOf(id))) return null;   // like the real engine: an error in plain words, without a code (plugin.py)
    const now = read(fileOf(id)), spec = read(path.join(root, 'jobs', id, 'request.json'));
    if (now.state !== 'running' || spec.release && !fs.existsSync(path.join(process.cwd(), 'release-' + spec.release))) return { ok: true, ...now };
    if (spec.fails) return { ok: true, ...save(id, { id, state: 'failed', error: 'Out of memory.' }) };
    const file = 'jobs/' + id + '/motion.npz', bytes = Buffer.from('npz ' + id);
    fs.writeFileSync(path.join(root, file), bytes);
    return { ok: true, ...save(id, { id, state: 'done', files: [file], rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'motion_compose', checks: [{ name: 'artifact_integrity', status: 'passed' }],
      artifacts: [{ path: file, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, skeleton: 'somaskel77', bytes: bytes.length, sha256: sha(bytes) }] } }) };
  }
  setInterval(() => { try { for (const id of fs.readdirSync(path.join(root, 'jobs'))) status(id); } catch { /* no job yet */ } }, 100).unref();
  readline.createInterface({ input: process.stdin }).on('line', line => {
    let msg; try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return;
    let result = {};
    if (msg.method === 'initialize') result = { protocolVersion: msg.params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake-motion', version: '2.1.0' } };
    if (msg.method === 'tools/list') result = { tools };
    if (msg.method === 'tools/call') {
      const { name, arguments: args = {} } = msg.params; let value;
      fs.appendFileSync(log, JSON.stringify({ tool: name, id: args.id || sha('ruyi.hyperlink.v1/motion/' + args.idempotencyKey).slice(0, 32) }) + '\n');
      if (name === 'motion_compose') {
        const id = sha('ruyi.hyperlink.v1/motion/' + args.idempotencyKey).slice(0, 32);
        fs.mkdirSync(path.join(root, 'jobs', id), { recursive: true });
        if (!fs.existsSync(fileOf(id))) {
          fs.writeFileSync(path.join(root, 'jobs', id, 'request.json'), JSON.stringify(args.fixture || {}));
          save(id, { id, state: 'running', stage: 'queued' });
        }
        value = { ok: true, id, state: 'running', stage: 'queued' };
      } else value = name === 'kimodo_status' ? status(args.id) : { ok: true, id: args.id, state: 'cancelling' };
      result = value ? { content: [{ type: 'text', text: JSON.stringify(value) }] } : { isError: true, content: [{ type: 'text', text: 'No job has this ID. Nothing was submitted under it.' }] };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  });
}

async function claude() {
  const at = process.argv.indexOf('--mcp-config'), emit = row => process.stdout.write(JSON.stringify(row) + '\n'), session_id = 'fake-' + process.pid;
  let servers = {}, input = '', started = false;
  try { servers = read(process.argv[at + 1]).mcpServers || {}; } catch { /* a helper without tools */ }
  const run = async () => {
    if (started) return; started = true;
    emit({ type: 'system', subtype: 'init', session_id, tools: [], model: 'fake' });
    const label = [...input.matchAll(/NODE_([a-z0-9-]+)_/g)].at(-1)?.[1], own = servers['toolbox-kimodo'];
    if (label && own) {
      const child = cp.spawn(own.command, own.args || [], { cwd: own.cwd, env: { ...process.env, ...own.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }), pending = new Map();
      let next = 0;
      readline.createInterface({ input: child.stdout }).on('line', line => { const row = JSON.parse(line); pending.get(row.id)?.(row); });
      const rpc = (method, params) => new Promise(resolve => { const id = ++next; pending.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
      const use = async (name, args) => {
        const id = 'toolu_' + label + '_' + name;
        emit({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'mcp__toolbox-kimodo__' + name, input: args }] } });
        const { result } = await rpc('tools/call', { name, arguments: args });
        emit({ type: 'user', session_id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: false, content: result.content }] } });
      };
      await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'fake', version: '1' } });
      await use('motion_compose', submission(label));
      await new Promise(resolve => setTimeout(resolve, 300));
      await use('kimodo_status', { id: jobOf(label) });
      child.stdin.end();
      await new Promise(resolve => { child.once('close', resolve); setTimeout(() => { child.kill(); resolve(); }, 1000).unref(); });
    }
    emit({ type: 'assistant', session_id, message: { role: 'assistant', content: [{ type: 'text', text: 'Finished.' }] } });
    emit({ type: 'result', subtype: 'success', is_error: false, result: 'Finished.', session_id, num_turns: 1, duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } });
    process.stdin.destroy();
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', text => { input += text; if (input.includes('\n')) void run(); });
  process.stdin.once('end', () => void run()); process.stdin.on('error', () => {});
}

module.exports = { file: __filename, keyOf, jobOf, submission, sha };
if (require.main === module) {
  if (process.argv.includes('--engine')) engine();
  else if (process.argv.includes('--version')) console.log('1.0.0-fake');
  else void claude();
}
