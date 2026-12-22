'use strict';
// 假的「开着的编辑器」:一个进程、一份状态,谁最后打开的场景就是谁的 —— 与真编辑器一样,两个代理交错着用就会看到对方的场景。
// 每次调用按时间顺序记进 FAKE_EDITOR_LOG。get_ticket 不看状态、慢慢答,用来看无状态的连接器是不是照旧并行。
const fs = require('fs');
const readline = require('readline');
const names = String(process.env.FAKE_EDITOR_TOOLS || 'open_scene,run_scene,take_shot').split(',');
let scene = 'none';
const log = row => { if (process.env.FAKE_EDITOR_LOG) fs.appendFileSync(process.env.FAKE_EDITOR_LOG, JSON.stringify({ at: Date.now(), ...row }) + '\n'); };
const send = message => process.stdout.write(JSON.stringify(message) + '\n');
readline.createInterface({ input: process.stdin }).on('line', async line => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return;
  const reply = result => send({ jsonrpc: '2.0', id: msg.id, result });
  if (msg.method === 'initialize') return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake-editor', version: '1' } });
  if (msg.method === 'tools/list') return reply({ tools: names.map(name => ({ name, description: name, inputSchema: { type: 'object', properties: { scene: { type: 'string' }, by: { type: 'string' } } } })) });
  if (msg.method !== 'tools/call') return reply({});
  const { name, arguments: args = {} } = msg.params;
  if (name === 'open_scene') scene = String(args.scene);
  // 编辑器只认项目那一份文件(FAKE_EDITOR_PROJECT):代理在自己文件夹里改的,合进项目之后这里才看得到。
  let asset;
  if (name === 'read_asset') { try { asset = fs.readFileSync(require('path').join(process.env.FAKE_EDITOR_PROJECT, String(args.scene)), 'utf8'); } catch { asset = 'missing'; } }
  log({ name, by: args.by, scene, state: 'start' });
  if (name === 'get_ticket') await new Promise(resolve => setTimeout(resolve, 1500));
  log({ name, by: args.by, scene, state: 'end' });
  reply({ content: [{ type: 'text', text: JSON.stringify({ ok: true, scene, ...(asset === undefined ? {} : { asset }) }) }], isError: false });
}).on('close', () => process.exit(0));
