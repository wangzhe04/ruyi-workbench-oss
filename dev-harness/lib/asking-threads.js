'use strict';
// The invented world of the browser tests about what waits for the person in the new look (next-look-asks.browser, next-look-knock.browser): some threads in three folders, and a service that
// asks what the line "做：X" says (SAY below). Anything else it answers with one sentence. 做：挂着 goes on for ever.
//   const w = await openAskingThreads({ ok, prefix, config });
//   waiting: [[title, kind]]   these ask already when the page is opened for the first time. What comes later than the first report is no part of it: it knocks
//   w.run(title, kind)   a turn that begins elsewhere, not on this page: a page has six connections, and each turn of its own takes one
//   w.piece(body)        runs in the page: piece = what is asked in the talk, card = the card above the box, $ = by id
//   w.heard()            the answers of the tools that the model was given
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { startBrowserFixture, sleep } = require('./browser-fixture');
const PUBLIC = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public');
const zh = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', 'zh-CN.json'), 'utf8')), en = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', 'en-US.json'), 'utf8'));

// A picture of one colour, 160 x 90.
function picture([r, g, b]) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), crc = bytes => { let c = 0xffffffff; for (const x of bytes) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + body.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), 4 + body.length); return out; };
  const head = Buffer.alloc(13), line = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(160).fill(Buffer.from([r, g, b])))]); head.writeUInt32BE(160, 0); head.writeUInt32BE(90, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(90).fill(line)))), chunk('IEND', Buffer.alloc(0))]);
}
const PICTURES = { '工厂航拍.png': [120, 150, 190], '客户合影.png': [200, 150, 120], '纯色加标题.png': [31, 63, 102] };
const SCANS = ['合同_2021-03_宏达.pdf', '合同_2021-04_远洋国际货运代理有限公司（补充协议二，盖章版）.pdf', '验收单_2021-06.pdf', '合同_2021-07_立新.pdf', '合同_2021-11_海通.pdf', '验收单_2022-01.pdf', ...Array.from({ length: 17 }, (_, i) => `合同_2022-${String(2 + (i >> 1)).padStart(2, '0')}_第${i + 1}份.pdf`)];
const LARGE = '大录像.bin', COMMAND = 'Get-ChildItem .\\扫描件 -Recurse | Remove-Item -Force';
const one = (id, label, description = '', image = '') => ({ id, label, ...(description ? { description } : {}), ...(image ? { image } : {}) });
const duty = day => ({ id: 'd' + day, question: `1 月 ${day} 日谁值班？`, answerMode: 'single', options: [one('cx', '陈晓', '上次是国庆值的'), one('lm', '李明', '他说过可以换')] });
const question = questions => ['request_user_input', { questions }];
const SAY = {
  图: ['三版都切好了。选一版，我就放上去。', ...question([{ id: 'q', question: '首页用哪一版大图？', answerMode: 'single', options: [one('air', '工厂航拍', '气派，但手机上看不清', '工厂航拍.png'), one('people', '客户合影', '亲切，要先拿到 3 位客户的授权', '客户合影.png'), one('plain', '纯色加标题', '最快，今天就能上线', '纯色加标题.png')] }])],
  两问: ['值班表排了一半。', ...question([duty(2), duty(3)])],
  两短问: ['', ...question([duty(2), duty(3)])],
  选图: ['', ...question([{ id: 'q', question: '要保留哪些图片？', answerMode: 'multiple', allowOther: false, options: [one('a', '航拍版', '', '工厂航拍.png'), one('b', '纯色版', '', '纯色加标题.png')] }])],
  多选: ['', ...question([{ id: 'q', question: '周报里放哪几个区？', answerMode: 'multiple', options: [one('sh', '上海'), one('sz', '苏州'), one('nb', '宁波', '只有两家客户')] }])],
  删: ['删之前请你看一眼名单。', 'file_delete', { paths: SCANS.map(name => '扫描件/' + name) }],
  删大: ['这个录像太大。', 'file_delete', { path: LARGE }],
  下载: ['', 'http_download', { url: 'http://127.0.0.1:9/report?q=' + 'x'.repeat(900), dest: 'report.txt' }],
  覆盖: ['', 'file_copy', { from: '扫描件/' + SCANS[0], to: '扫描件/' + SCANS[1], overwrite: true }],
  原地复制: ['', 'file_copy', { from: '扫描件/' + SCANS[1], to: '扫描件/' + SCANS[1], overwrite: true }],
  移动: ['', 'file_move', { from: '扫描件/' + SCANS[0], to: '移出.pdf' }],
  脚本: ['', 'script_run', { language: 'python', code: '#' + 'x'.repeat(200001) + '\nprint(42)' }],
  命令: ['我用一条命令清掉它们。', 'powershell_run', { command: COMMAND }],
  写: ['我把周报写下来。', 'file_write', { path: '周报.md', content: '# 三季度周报\n' }],
};
const HANGS = '挂着';

async function openAskingThreads({ ok, prefix, config = {}, threads = ['首页大图定稿', '清掉两年前的旧扫描件', '三张销售表合成周报', '元旦值班表', '产品页翻译'], width = 1440, height = 900, waiting = [] }) {
  const ids = {}, dirs = {}, tools = [];
  const provider = async ctx => {
    const at = ctx.messages.map(message => message?.role).lastIndexOf('user'), user = ctx.messages[at], words = typeof user?.content === 'string' ? user.content : (user?.content || []).map(part => part.text || '').join('\n');
    const results = ctx.messages.slice(at).filter(message => message.role === 'tool').map(message => String(message.content)), kind = /^做：(\S+)$/m.exec(words)?.[1];
    if (results.length) tools.push(...results);
    if (kind === HANGS) { ctx.text('开工了。'); await sleep(600000); return; }
    if (kind && SAY[kind] && !results.length) { const [text, tool, args] = SAY[kind]; if (text) ctx.text(text); ctx.toolCall(tool, args, 'call_' + Math.random().toString(36).slice(2, 10)); return; }
    ctx.text('好了，都做完了。'); ctx.stop();
  };
  const begin = (f, title, kind) => { void f.request('POST', '/api/chat/stream', { sessionId: ids[title], message: '做：' + kind }, 900000); };
  const open = async f => (await f.request('GET', '/api/interventions?limit=100'))?.json?.pending || [];
  const asks = async (f, title) => { for (let i = 0; i < 150; i++) { const found = (await open(f)).find(iv => iv.sessionId === ids[title]); if (found) return found; await sleep(100); } return null; };
  const fx = await startBrowserFixture({ ok, prefix, width, height, provider, config: { theme: 'light', uiMode: undefined, newLook: true, ...config },
    prepare: async f => {
      for (const title of threads) {
        const cwd = dirs[title] = path.join(f.work, title); fs.mkdirSync(path.join(cwd, '扫描件'), { recursive: true });
        for (const [name, colour] of Object.entries(PICTURES)) fs.writeFileSync(path.join(cwd, name), picture(colour));
        for (const name of SCANS) fs.writeFileSync(path.join(cwd, '扫描件', name), 'x');
        ids[title] = (await f.request('POST', '/api/sessions', { title, cwd }))?.json?.session?.id;
      }
      fs.writeFileSync(path.join(dirs['清掉两年前的旧扫描件'], LARGE), Buffer.alloc(7 * 1024 * 1024));   // more than a checkpoint keeps
      await f.request('POST', '/api/chat/stream', { sessionId: ids['三张销售表合成周报'], message: '说一句', cwd: dirs['三张销售表合成周报'] }, 60000);
      for (const [title, kind] of waiting) { begin(f, title, kind); if (!await asks(f, title)) throw new Error('It does not ask: ' + title); }
    } });
  const run = (title, kind) => begin(fx, title, kind);
  const press = async title => {
    const selector = `#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title`;
    if (!await fx.waitForEval(`(() => { const row = document.querySelector('${selector}'); if (!row) return null; row.click(); return true; })()`, 250))
      throw new Error('Thread missing from the task list: ' + title);
    return true;
  };
  const shown = title => fx.waitForEval(`window.state.currentSession?.id === '${ids[title]}' || null`, 200);
  const piece = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), piece = document.querySelector('.look-asking > .look-asked'), card = document.querySelector('.look-card'); ${body} })()`);
  const until = (body, tries = 250) => fx.waitForEval(`(() => { const $ = id => document.getElementById(id), piece = document.querySelector('.look-asking > .look-asked'), card = document.querySelector('.look-card'); return (${body}) || null; })()`, tries);
  const pending = () => open(fx), asked = title => asks(fx, title);
  // A thread asks, one goes to it, and what it asks stands there long enough to be pressed.
  const goTo = async (title, kind) => { if (kind) { run(title, kind); await asked(title); } await press(title); await shown(title); await until(`piece?.dataset.id && window.state.currentSession.id === '${ids[title]}'`); await sleep(750); };
  const type = text => fx.cdp.send('Input.insertText', { text });
  const heard = async (part, tries = 100) => { for (let i = 0; i < tries; i++) { const found = tools.find(text => text.includes(part)); if (found) return found; await sleep(100); } return ''; };
  return { fx, close: more => fx.close(more), ids, dirs, run, press, shown, piece, until, pending, asked, goTo, type, heard, tools };
}
module.exports = { COMMAND, HANGS, LARGE, SAY, SCANS, en, openAskingThreads, zh };
