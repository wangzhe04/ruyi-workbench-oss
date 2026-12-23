// 最小的假 Kimi Code(ACP over stdio):一回合只写一个文件(经如意的 fs/write_text_file)、说一句话、正常收尾。
// 够用来验「回合收尾」那一段;要测权限、终端、计划、插话等,用 kimi-agent-cli.e2e.js 里那份完整的。
import path from 'node:path';
import readline from 'node:readline';
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('0.37.2-test'); process.exit(0); }
if (args[0] !== 'acp') process.exit(2);
const send = row => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...row }) + '\n');
const reply = (id, result) => send({ id, result });
const waiting = new Map();
// 如意只设置代理广告过的取值,所以模式、模型、思考档都要如实列出来。
const chosen = { mode: 'default', model: '', thinking: 'high' };
const choices = { mode: ['default', 'plan', 'auto', 'yolo'], model: ['kimi-code/k3-256k'], thinking: ['low', 'medium', 'high', 'max'] };
const configOptions = () => Object.keys(choices).map(id => ({ id, currentValue: chosen[id], options: choices[id].map(value => ({ value })) }));
readline.createInterface({ input: process.stdin }).on('line', line => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (!msg.method) { const next = waiting.get(String(msg.id)); waiting.delete(String(msg.id)); if (next) next(msg); return; }
  if (msg.method === 'initialize') return reply(msg.id, { protocolVersion: 1, agentInfo: { name: 'Kimi Code CLI', version: '0.37.2-test' },
    agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, promptCapabilities: { embeddedContext: true } } });
  if (msg.method === 'session/new') return reply(msg.id, { sessionId: 'kimi-writer', configOptions: configOptions(),
    modes: { currentModeId: chosen.mode, availableModes: choices.mode.map(id => ({ id })) } });
  if (msg.method === 'session/set_config_option') { chosen[msg.params.configId] = msg.params.value; return reply(msg.id, { configOptions: configOptions() }); }
  if (msg.method === 'session/prompt') {
    const sessionId = String(msg.params.sessionId), file = path.join(process.cwd(), 'kimi-report.md');
    const update = value => send({ method: 'session/update', params: { sessionId, update: value } });
    update({ sessionUpdate: 'tool_call', toolCallId: 'write-1', title: 'Write', kind: 'edit', status: 'in_progress', rawInput: { path: file, content: '# Kimi report' } });
    waiting.set('write-1', written => {
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'write-1', status: written.error ? 'failed' : 'completed', rawOutput: written.error ? written.error.message : 'written' });
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: written.error ? 'KIMI_WRITE_FAILED: ' + written.error.message : '写好了 [报告](kimi-report.md)。' } });
      update({ sessionUpdate: 'usage_update', used: 1200, size: 262144 });
      reply(msg.id, { stopReason: 'end_turn', usage: { inputTokens: 100, outputTokens: 7, totalTokens: 107 } });
    });
    return send({ id: 'write-1', method: 'fs/write_text_file', params: { sessionId, path: file, content: '# Kimi report' } });
  }
  if (msg.id !== undefined) reply(msg.id, {});
});
