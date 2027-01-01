'use strict';
// The desktop component as the workbench sees it, for the tests of the stop key: an MCP server over stdio with the names and the two files of
// the real one (mcp/ai-computer-control, utils/hands.py) and no mouse, no keyboard and no hot key.
//   WCW_DATA_DIR/press            put there by the test: "the person presses the stop key now". The component lets go, writes hands-stopped.json and answers.
//                                 With "person" in it: the person took the mouse.
//   WCW_DATA_DIR/calls.ndjson     every call that arrived: { tool, args, at }, and { stopped, at } when the key came
//   WCW_DATA_DIR/answer.json      put there by the test: the next call that acts gets this answer, once (a window that nobody has handed over, …)
//   FAKE_SHARING                  a component of 4.0, which knows whose a window is; without it, one of 3.4
// mouse_drag lasts args.duration seconds. An answer of mouse_move says once that another program owns the chosen key.
const fs = require('fs'), path = require('path');
const DIR = process.env.WCW_DATA_DIR, STOPPED = path.join(DIR, 'hands-stopped.json'), PRESS = path.join(DIR, 'press'), ONCE = path.join(DIR, 'answer.json');
const note = row => fs.appendFileSync(path.join(DIR, 'calls.ndjson'), JSON.stringify({ ...row, at: Date.now() }) + '\n');
const answer = { ok: false, stopped_by_person: true, error: 'The person pressed the stop key.' };
const tools = ['mouse_click', 'mouse_drag', 'mouse_move', 'type_text', 'batch_actions', 'screenshot', 'diagnostics', 'read_file']
  .map(name => ({ name, description: name, inputSchema: { type: 'object', properties: { x: { type: 'number' }, duration: { type: 'number' }, actions: { type: 'array' }, path: { type: 'string' } } } }));

async function call(tool, args) {
  if (tool === 'diagnostics') return { ok: true, version: 'fake', optional: {}, ...(process.env.FAKE_NO_STOP_KEY ? {} : { stop_key: { chosen: 'ctrl-alt-esc', ...(process.env.FAKE_SHARING ? { sharing: true } : {}) } }) };
  note({ tool, args });
  if (tool === 'screenshot' || tool === 'read_file') return { ok: true, note: 'looked' };
  if (fs.existsSync(STOPPED)) return answer;
  if (fs.existsSync(ONCE)) { const row = JSON.parse(fs.readFileSync(ONCE, 'utf8')); fs.rmSync(ONCE); return row; }
  const end = Date.now() + (Number(args.duration) || 0) * 1000;
  while (Date.now() < end) {
    if (fs.existsSync(PRESS)) {
      const why = fs.readFileSync(PRESS, 'utf8') === 'person' ? 'person' : 'key';
      fs.rmSync(PRESS, { force: true });
      fs.writeFileSync(STOPPED + '.tmp', JSON.stringify({ why, key: 'Ctrl+Alt+Esc', at: Date.now() / 1000, pid: process.pid, created: 1 }));
      fs.renameSync(STOPPED + '.tmp', STOPPED);
      note({ stopped: tool });
      return why === 'person' ? { ...answer, person_took_over: true, error: 'The person took the mouse or keyboard.' } : answer;
    }
    if (fs.existsSync(STOPPED)) { note({ stopped: tool }); return answer; }   // written by somebody else: the real one looks before every movement
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  return { ok: true, tool, ...(tool === 'mouse_move' ? { stop_key: { key: 'Ctrl+Alt+Backspace', instead_of: 'Ctrl+Alt+Esc' } } : {}) };
}

let text = '';
const send = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
process.stdin.on('data', chunk => {
  text += chunk;
  for (let nl; (nl = text.indexOf('\n')) >= 0;) {
    const line = text.slice(0, nl); text = text.slice(nl + 1);
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id == null) continue;
    if (msg.method === 'initialize') send(msg.id, { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake-desktop', version: '1' } });
    else if (msg.method === 'tools/list') send(msg.id, { tools });
    else if (msg.method === 'tools/call') void call(msg.params.name, msg.params.arguments || {}).then(out => send(msg.id, { content: [{ type: 'text', text: JSON.stringify(out) }], isError: false }));
    else send(msg.id, {});
  }
});
process.stdin.on('end', () => process.exit(0));
