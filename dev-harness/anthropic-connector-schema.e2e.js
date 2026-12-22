'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线):2026-12-22 用户报「Anthropic Messages 协议下,是不是之前改了就看不到工具接口」。
// 取证:Messages 会因为【一个】连接器工具的参数结构不合规(缺 type、最外层 anyOf、type 写成 datetime……)拒收整份请求;rc.13 见报文里有 tool
// 字样,就把这一回合的工具全部去掉重打,回答照常、也不说一声。同一批工具走 Chat 协议没事 —— 所以看上去是「换成 Anthropic 协议就没有工具了」。
// 假端点按官方口径查每个工具;假连接器(stdio MCP)专报不合规的参数结构。
//  S1 首个请求就被接受(零次 400),内建工具与连接器的工具一件不少;S2 连接器的工具真能调用,参数原样到它手里;
//  S3 按需装载时打开过那几件之后,下一回合仍然零次 400;S4 兼容网关不认 tool_choice / additionalProperties / 块形 system:工具照样能用;
//  S5 学到的拒收记住了:同一网关的下一回合不再先挨一次 400;S6 端点真的不支持工具:照常回答,并且告诉用户。
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { createRunner } = require('./lib/harness');
const { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ant-schema-'));
const HOME = path.join(ROOT, 'home'), WORK = path.join(ROOT, 'work'), ODD = path.join(ROOT, 'odd-mcp.js'), CALLS = path.join(ROOT, 'calls.ndjson');
fs.mkdirSync(HOME, { recursive: true }); fs.mkdirSync(WORK, { recursive: true }); fs.writeFileSync(path.join(WORK, 'a.txt'), 'x');
const ODD_TOOLS = [
  ['plain', { type: 'object', properties: { q: { type: 'string' } } }],
  ['no_type', { properties: { q: { type: 'string' } } }],
  ['either', { type: 'object', anyOf: [{ required: ['a'] }, { required: ['b'] }], properties: { a: { type: 'string' }, b: { type: 'string' } } }],
  ['odd_type', { type: 'object', properties: { when: { type: 'datetime' }, files: { type: 'array', items: [{ type: 'string' }] } } }],
  ['old_required', { type: 'object', properties: { a: { type: 'string', required: true } } }],
  ['nothing', undefined],
];
fs.writeFileSync(ODD, `const fs=require('fs');const T=${JSON.stringify(ODD_TOOLS.map(([name, inputSchema]) => ({ name, description: 'odd ' + name, inputSchema })))};
const send=m=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\\n');let buf='';
process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}
 if(m.method==='initialize')send({id:m.id,result:{protocolVersion:m.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'odd',version:'1'}}});
 else if(m.method==='tools/list')send({id:m.id,result:{tools:T}});
 else if(m.method==='tools/call'){fs.appendFileSync(${JSON.stringify(CALLS)},JSON.stringify(m.params)+'\\n');send({id:m.id,result:{content:[{type:'text',text:'ODD-OK '+m.params.name}]}});}
 else if(m.id!=null)send({id:m.id,result:{}});}});`);

// 官方口径:工具名、input_schema 必须是 type:'object'、最外层不许 anyOf / oneOf / allOf、type 只许 JSON Schema 的七种、required 只许名单、items 不许数组。
const KINDS = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);
function schemaProblem(node, top) {
  if (typeof node === 'boolean') return '';
  if (!node || typeof node !== 'object' || Array.isArray(node)) return 'Input should be an object';
  if (top && node.type !== 'object') return 'type: Field required';
  if (top && (node.anyOf || node.oneOf || node.allOf)) return 'input_schema does not support oneOf, allOf, or anyOf at the top level';
  if (node.type !== undefined && [].concat(node.type).some(kind => !KINDS.has(kind))) return 'JSON schema is invalid. It must match JSON Schema draft 2020-12';
  if (node.required !== undefined && !Array.isArray(node.required)) return 'JSON schema is invalid. It must match JSON Schema draft 2020-12';
  if (Array.isArray(node.items)) return 'JSON schema is invalid. It must match JSON Schema draft 2020-12';
  for (const child of [...Object.values(node.properties || {}), ...(node.items ? [node.items] : []), ...(node.anyOf || []), ...(node.oneOf || []), ...(node.prefixItems || [])]) { const bad = schemaProblem(child, false); if (bad) return bad; }
  return '';
}
const refusals = [];
const refuse = message => { refusals.push(message); return { status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message } } }; };
const GATE = {
  strict: () => '',
  nochoice: b => (b.tool_choice ? 'tool_choice is not supported by this endpoint' : ''),
  basic: b => (/"(?:additionalProperties|minItems|maxItems|minimum|maximum)"/.test(JSON.stringify(b.tools || [])) ? 'tools.2.input_schema: additionalProperties is not supported in function parameters' : ''),
  text: b => (Array.isArray(b.system) ? 'system: Input should be a valid string' : ''),
  toolless: b => (b.tools ? 'This model does not support tools' : ''),
};
const seen = [];
function handler(ctx) {
  const b = ctx.body || {}, gate = String(ctx.url).split('/')[1];
  const problem = (b.tools || []).map((tool, i) => (!/^[a-zA-Z0-9_-]{1,128}$/.test(tool.name || '') ? `tools.${i}.custom.name: String should match pattern` : schemaProblem(tool.input_schema, true) && `tools.${i}.custom.input_schema: ${schemaProblem(tool.input_schema, true)}`)).find(Boolean)
    || (GATE[gate] || GATE.strict)(b);
  const last = (b.messages || []).at(-1) || {}, said = JSON.stringify(last.content || ''), result = Array.isArray(last.content) && last.content.find(part => part.type === 'tool_result');
  const main = /ASK:/.test(JSON.stringify(b.messages || []));
  if (main) seen.push({ gate, tools: (b.tools || []).map(tool => tool.name), problem });
  if (problem) return refuse(problem);
  if (result) return messageEvents({ text: 'DONE ' + JSON.stringify(result.content).slice(0, 120) });
  const want = /ASK:([\w-]+)(?: (\{.*?\}))?/.exec(JSON.parse(`"${said.slice(1, -1).replace(/\\"/g, '"').replace(/"/g, '\\"')}"`));
  if (want && (b.tools || []).some(tool => tool.name === want[1])) return messageEvents({ toolUses: [{ id: 'toolu_' + seen.length, name: want[1], input: want[2] ? JSON.parse(want[2]) : {} }] });
  return messageEvents({ text: 'PLAIN' });
}

const t = createRunner('ANTHROPIC CONNECTOR SCHEMA');
const { ok } = t;
let child = null, port = 0, token = '';
const call = (method, route, body) => new Promise(resolve => {
  const raw = body == null ? '' : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 60000, headers: { 'x-wcw-token': token, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
    let text = ''; res.setEncoding('utf8'); res.on('data', d => { text += d; }); res.on('end', () => resolve(text));
  });
  req.on('error', () => resolve('')); req.on('timeout', () => { req.destroy(); resolve(''); });
  if (raw) req.write(raw); req.end();
});
async function start(config) {
  if (child) { try { killOwnTree(child); } catch {} child = null; await new Promise(r => setTimeout(r, 500)); }
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify(config));
  port = await getFreePort(); token = '';
  child = cp.spawn(process.execPath, [process.env.RUYI_TEST_SERVER_JS || 'app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, stdio: 'ignore', env: { ...process.env, RUYI_HOME: HOME } });
  for (let i = 0; i < 200 && !/"ok":\s*true/.test(await call('GET', '/health')); i++) await new Promise(r => setTimeout(r, 100));
  token = JSON.parse(fs.readFileSync(path.join(HOME, 'runtime.json'), 'utf8')).token;
}
const thread = async provider => { const id = JSON.parse(await call('POST', '/api/sessions', { title: provider, cwd: WORK })).session.id; await call('PATCH', '/api/sessions/' + id, { engineRoute: { engine: 'openai', providerId: provider, model: 'claude-opus-5-5' } }); return id; };
async function say(sessionId, message) {
  const from = seen.length;
  const events = (await call('POST', '/api/chat/stream', { sessionId, message, cwd: WORK })).split('\n').map(line => { try { return JSON.parse(line); } catch { return {}; } });
  return { requests: seen.slice(from), refused: seen.slice(from).filter(row => row.problem).length, result: events.find(e => e.type === 'result') || {}, results: events.filter(e => e.type === 'tool_result'),
    text: events.filter(e => e.type === 'assistant_delta').map(e => e.text).join('') };
}

(async () => {
  const fake = await startFakeAnthropic({ models: null, handler });
  const base = mode => ({ configSchema: 12, permissionMode: 'auto', defaultWorkspace: WORK, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false, toolLoadingMode: mode,
    externalMcpServers: [{ id: 'odd', type: 'stdio', command: process.execPath, args: [ODD], enabled: true }], activeProvider: 'strict',
    providers: Object.keys(GATE).map(id => ({ id, label: id, type: 'openai-compat', apiStyle: 'anthropic', baseUrl: fake.url + '/' + id, apiKey: 'k', model: 'claude-opus-5-5', models: [{ id: 'claude-opus-5-5' }], contextWindow: 200000 })) });
  try {
    await start(base('full'));
    const all = await thread('strict');
    let turn = await say(all, 'ASK:odd__either {"a":"x1"}');
    const first = turn.requests[0] || { tools: [] };
    ok(turn.refused === 0, `S1 首个请求就被接受,零次 400(被拒 ${turn.refused} 次:${refusals[0] || ''})`);
    ok(ODD_TOOLS.every(([name]) => first.tools.includes('odd__' + name)) && first.tools.includes('file_list'), `S1b 连接器的 ${ODD_TOOLS.length} 件与内建工具都在(共 ${first.tools.length} 件)`);
    const calls = fs.existsSync(CALLS) ? fs.readFileSync(CALLS, 'utf8').trim().split('\n').map(JSON.parse) : [];
    ok(calls.length === 1 && calls[0].name === 'either' && calls[0].arguments.a === 'x1' && /ODD-OK either/.test(turn.text), `S2 不合规的那件真被调用,参数原样到连接器(${JSON.stringify(calls)})`);

    await start(base('auto'));
    const lazy = await thread('strict');
    turn = await say(lazy, 'ASK:tool_open {"tools":["odd__no_type","odd__odd_type"]}');
    const next = await say(lazy, 'ASK:file_list {"pattern":"*.txt"}');
    ok(turn.refused === 0 && next.refused === 0 && next.results.some(r => !r.isError), `S3 按需打开之后、下一回合都是零次 400(${turn.refused} / ${next.refused})`);

    for (const gate of ['nochoice', 'basic', 'text']) {
      const id = await thread(gate);
      const one = await say(id, 'ASK:file_list {"pattern":"*.txt"}'), two = await say(id, 'ASK:file_list {"pattern":"*.txt"}');
      ok(one.result.ok && one.results.some(r => !r.isError) && one.requests.at(-1).tools.length > 5, `S4 ${gate}:工具照样能用(${one.requests.at(-1)?.tools.length} 件,先被拒 ${one.refused} 次)`);
      ok(two.refused === 0 && two.results.some(r => !r.isError), `S5 ${gate}:下一回合不再先挨 400(${two.refused})`);
    }
    turn = await say(await thread('toolless'), 'ASK:file_list {"pattern":"*.txt"}');
    ok(turn.result.ok && /PLAIN/.test(turn.text) && /工具/.test(turn.text), `S6 端点真的不支持工具:照常回答并说明(${turn.text.slice(0, 120)})`);
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  finally {
    if (child) { try { killOwnTree(child); } catch {} }
    await fake.close(); await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch {}
  }
  t.done({ exit: true });
})();
