'use strict';
// A synthetic, plain data folder with one record of every family that the 3.1 encryption could seal, plus the things
// it left alone. Used by the backup tests (as it is) and by data-converter-old-versions.js (sealed by a published
// version, then compared after conversion). Content is invented; names contain Chinese characters and spaces on purpose.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), crypto = require('node:crypto');
const { wholeTextCases } = require('./work-data-migration-corpus');

const PROJECT = '0123456789abcdef';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function configFor(workspace, extra = {}) {
  return { configSchema: 14, locale: 'zh-CN', workDataEncryptionV1: false, permissionMode: 'ask', stewardEnabledV1: false,
    schedulerEnabledV1: false, autoImportClaudeCodeMcp: false, importAgentInstructions: false, includeWorkbenchMcp: false,
    includeDesktopMcp: false, warmMcpOnStart: false, workspaces: workspace ? [workspace] : [], ...extra };
}

// Returns { files: Map(relative -> Buffer) } of what was written; `untouched` are the ones a running server leaves alone.
// `lookalike`: a file of the user that only looks sealed. The 3.1 encryption refuses a folder that has one.
function seed(root, { workspace = '', config = {}, sessions = 2, rows = 5, bigBytes = 0, works = true, lookalike = false } = {}) {
  const files = new Map(), untouched = new Set();
  const put = (rel, data, stable = true) => {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
    const file = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    files.set(rel, bytes); if (stable) untouched.add(rel);
  };
  put('config.json', JSON.stringify(configFor(workspace, config), null, 2), false);
  const index = [];
  for (let n = 0; n < sessions; n++) {
    const id = n ? 'sess_seed' + n : 'sess_one', messages = [], provider = [];
    for (let i = 0; i < rows; i++) {
      messages.push(JSON.stringify({ role: i % 2 ? 'assistant' : 'user', content: `第 ${i} 条 "引号" \u2028 ${'字'.repeat(40)}`, createdAt: '2026-10-24T12:00:0' + (i % 10) + '.000Z' }));
      provider.push(JSON.stringify({ role: i % 2 ? 'assistant' : 'user', content: 'provider ' + i }));
    }
    const head = { schemaVersion: 1, storageVersion: 2, id, title: '合成会话 ' + n, createdAt: '2026-10-24T12:00:00.000Z', updatedAt: '2026-10-24T12:00:09.000Z',
      cwd: workspace, engineType: 'openai', messageCount: rows, providerHistoryCount: rows };
    put(`sessions/${id}.json`, JSON.stringify(head, null, 2), false);
    put(`sessions/${id}.messages.ndjson`, messages.map(r => r + '\n').join(''));
    put(`sessions/${id}.provider.ndjson`, provider.map(r => r + '\n').join(''));
    index.push({ id, title: head.title, updatedAt: head.updatedAt, createdAt: head.createdAt });
  }
  put('sessions/sess_one.interventions.ndjson', JSON.stringify({ id: 'iv1', kind: 'permission', at: 1 }) + '\n', false);
  put('sessions/sess_one.changes.ndjson', JSON.stringify({ id: 'ch1', path: 'C:/项目/一.txt' }) + '\n');
  put('sessions/sess_one.messages.ndjson.prevbody', files.get('sessions/sess_one.messages.ndjson'));
  const skip = new Set(['session-head', 'session-index', 'web-cache', 'proxy-models-cache', 'pretender-index', 'session-search-index']);
  for (const [family, rel, shape] of wholeTextCases) {
    if (skip.has(family)) continue;
    // The published versions refuse a sealed record of the wrong shape, and with it the whole function that reads it.
    const special = { 'agent-instructions-import': { schema: 1, sources: {} }, 'migration-log': { schema: 1, id: '2026-10-24T12-00-00-000Z', createdAt: '2026-10-24T12:00:00.000Z', files: [] },
      'skill-import-record': { schema: 1, source: 'claude-code', plugin: '', sourcePath: 'C:/旧/技能', importedAt: '2026-10-24T12:00:00.000Z', sourceTreeHash: 'a', copyTreeHash: 'b' } }[family];
    const value = special || (shape === 'array' ? [{ id: family, text: '中文 ' + family }] : shape === 'markdown' ? '---\nname: note\ndescription: 说明\n---\n\n正文里提到 "workData": 2 也只是文字。\n'
      : { schema: 1, id: family === 'agent-run-snapshot' ? 'run_one' : family, sessionId: 'sess_one', status: 'succeeded', text: '中文 ' + family });
    put(rel, typeof value === 'string' ? value : JSON.stringify(value, null, 1), !/scheduler|external-bots|steward|engine-transcripts|background-jobs|agent-instructions|agent-runs|_usage/.test(rel));
  }
  put('agent-runs/sess_one/run_one.events.ndjson', [0, 1, 2].map(seq => JSON.stringify({ seq, type: 'step', text: '事件 ' + seq }) + '\n').join(''), false);
  put('agent-runs/sess_one/run_old.events.ndjson.gz', zlib.gzipSync([0, 1].map(seq => JSON.stringify({ seq, type: 'old', text: '归档 ' + seq }) + '\n').join('')));
  put('checkpoints/sess_one/1-1.gz', zlib.gzipSync('旧文件内容\r\n'));
  put('checkpoints/sess_one/history-1.json.gz', zlib.gzipSync(JSON.stringify([{ role: 'user', content: '历史快照' }])));
  put('steward/inbox-v1.ndjson', JSON.stringify({ id: 'in1', text: '收件' }) + '\n', false);
  put('steward/decisions-v1.ndjson', JSON.stringify({ id: 'd1', text: '决定' }) + '\n', false);
  put('scheduler/fires-v1.ndjson', JSON.stringify({ id: 'f1', taskId: 't' }) + '\n', false);
  put('logs/workbench-2026-10-20.ndjson', JSON.stringify({ at: '2026-10-20T00:00:00.000Z', kind: 'seed', path: 'C:/x' }) + '\n', false);
  put('usage/2026-10.jsonl', JSON.stringify({ at: '2026-10-01', cost: 1 }) + '\n');
  put('uploads/file_abc123/附件 一.txt', '附件内容 '.repeat(50000));
  put('uploads/file_def456/data.json', JSON.stringify({ note: '用户自己的 JSON', ...(lookalike ? { workData: 2, envelope: '不是密文' } : {}) }));
  put('uploads/toolimg_0a1b/shot.png', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), crypto.createHash('sha512').update('png').digest()]));
  put('skills/tool_two/SKILL.md', '---\nname: tool_two\ndescription: 技能\n---\n内容');
  put('skills/tool_two/子 目录/说明.md', '嵌套');
  put('generated/readme.txt', 'generated');
  put('hyperlink/' + 'a'.repeat(64) + '/' + 'b'.repeat(32) + '.json', { schema: 'ruyi.hyperlink.receipt.v2', run: 'b'.repeat(32), state: 'done' });
  put('storage-trend.json', { schema: 1, samples: [] }, false);
  put('webcache/' + 'e'.repeat(64) + '.json', { url: 'https://example.invalid/', text: '网页缓存' }, false);
  put('agent-worktrees/wt1/file.txt', '工作树');
  put('sessions/sess_one.json.1234.0123abcd.tmp', '写到一半');
  if (bigBytes) put('uploads/file_big001/大 文件.bin', crypto.createHash('shake256', { outputLength: bigBytes }).update('big').digest());
  if (works) {
    const dir = root + '-components';
    fs.mkdirSync(path.join(dir, 'voice', 'studio', '配音 一'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'voice', 'studio', '配音 一', 'result.wav'), Buffer.alloc(70000, 7));
    fs.writeFileSync(path.join(dir, 'voice', 'studio', '配音 一', 'line.json'), JSON.stringify({ text: '台词' }));
  }
  return { files, untouched, index };
}

// Every regular file below root: relative path -> sha256.
function census(root) {
  const out = new Map();
  const walk = rel => { for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const next = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) walk(next); else if (entry.isFile()) out.set(next, hash(fs.readFileSync(path.join(root, next))));
  } };
  if (fs.existsSync(root)) walk('');
  return out;
}

module.exports = { seed, census, configFor, hash, PROJECT };
