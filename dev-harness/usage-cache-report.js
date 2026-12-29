'use strict';
// 缓存命中报告:只读如意自己的用量账本,按服务商、模型、用途算输入里有多少是按缓存价的,并挑出「本该命中却没命中」的回合。
//   node usage-cache-report.js [数据文件夹] [--months 3] [--out 报告.txt]     缺省 ~/.ruyi-workbench(或 RUYI_HOME)
// 单文件、零依赖、不联网、什么都不改。报告里只有数字、服务商名字和模型名:没有对话内容、没有密钥、没有网址、没有会话编号。
const fs = require('fs'), path = require('path'), os = require('os');
const args = process.argv.slice(2), option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : '');
const root = args.find((a, i) => !a.startsWith('--') && !String(args[i - 1] || '').startsWith('--')) || process.env.RUYI_HOME || path.join(os.homedir(), '.ruyi-workbench');
const months = Math.max(1, Number(option('--months')) || 3), WARM_MS = 30 * 60 * 1000, BIG = 8000;
const lines = [], say = (text = '') => lines.push(text);
const pct = (a, b) => (b > 0 ? (a / b * 100).toFixed(1) + '%' : '-'), k = n => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : (n / 1e3).toFixed(1) + 'k');

let config = {};
try { config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { /* 没有也能算 */ }
const providers = new Map((Array.isArray(config.providers) ? config.providers : []).map(p => {
  let official = false; try { official = new URL(p.baseUrl).host === 'api.openai.com'; } catch { /* 空的 */ }
  const rows = [p.pricing, ...(p.pricing?.models || [])].filter(Boolean);
  return [p.id, { label: p.label || p.id, style: p.apiStyle || 'chat', official, priced: rows.some(r => Number(r.inputPerM) > 0), cachePriced: rows.some(r => r.cachedInputPerM != null) }];
}));
const nameOf = id => { const p = providers.get(id); return p ? `${p.label} [${p.style}${p.official ? ' 官方' : ''}]` : id || '(空)'; };

const folder = path.join(root, 'usage');
let files = [];
try { files = fs.readdirSync(folder).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort().slice(-months); } catch { /* 下面会说 */ }
if (!files.length) { console.log('没有找到用量账本: ' + folder); process.exit(1); }
const rows = [];
for (const file of files) for (const line of fs.readFileSync(path.join(folder, file), 'utf8').split('\n')) {
  try { const r = JSON.parse(line); if (r && Number(r.inTok) > 0) rows.push({ ...r, at: Date.parse(r.ts) || 0, month: file.slice(0, 7) }); } catch { /* 空行、写到一半的行 */ }
}
const real = rows.filter(r => !r.estimated).sort((a, b) => a.at - b.at);
say(`如意缓存命中报告 · ${files[0].slice(0, 7)} 到 ${files.at(-1).slice(0, 7)} · 共 ${rows.length} 行,其中 ${rows.length - real.length} 行是估算,不算在内`);
say();
const table = (title, keyOf, list) => {
  const sums = new Map();
  for (const r of list) {
    const key = keyOf(r), s = sums.get(key) || { n: 0, input: 0, cached: 0, output: 0, none: 0, big: 0 }; sums.set(key, s);
    s.n += 1; s.input += r.inTok; s.cached += Math.min(r.inTok, Number(r.cachedInTok) || 0); s.output += Number(r.outTok) || 0;
    if (r.inTok >= BIG) { s.big += 1; if (!r.cachedInTok) s.none += 1; }
  }
  say(title); say('  命中率 | 笔数 | 输入 | 按原价的输入 | 输出 | 完全没命中的(输入 8k 以上)');
  for (const [key, s] of [...sums].sort((a, b) => (b[1].input - b[1].cached) - (a[1].input - a[1].cached)).slice(0, 40)) say(`  ${pct(s.cached, s.input).padStart(6)} | ${String(s.n).padStart(4)} | ${k(s.input).padStart(8)} | ${k(s.input - s.cached).padStart(8)} | ${k(s.output).padStart(7)} | ${s.none}/${s.big}  ${key}`);
  say();
};
const KIND = { turn: '对话', subagent: '子代理', aux: '小请求' }, api = real.filter(r => r.engine !== 'claude');
const used = r => (r.note === 'steward' ? '管家' : KIND[r.kind] || '对话');
table('一、按服务商、模型和用途(按原价付的多的排前面)', r => `${nameOf(r.provider)} · ${r.model || '-'} · ${used(r)}`, api);
table('二、按月和协议', r => `${r.month} · ${providers.get(r.provider)?.style || '已删的服务商'}`, api);
table('三、小请求都是什么', r => `${r.note || '没写'} · ${nameOf(r.provider)}`, api.filter(r => r.kind === 'aux' && r.note !== 'steward'));

// 同一条对话里挨着的两回合:半小时以内、同一家同一个模型,这一回合的开头应该几乎全在缓存里。
const last = new Map(), before = new Map(), groups = { same: [], back: [], first: [], late: [], elsewhere: [] };
for (const r of api.filter(x => ((x.kind || 'turn') === 'turn' || x.note === 'steward') && x.sessionId)) {
  const route = r.provider + '\n' + r.model, key = r.sessionId + '\n' + route, prev = last.get(r.sessionId), mine = before.get(key);
  const kind = !mine ? (prev ? 'elsewhere' : 'first') : r.at - mine.at > WARM_MS ? 'late' : prev.route === route ? 'same' : 'back';
  groups[kind].push({ ...r, route, loss: r.inTok - Math.min(r.inTok, Number(r.cachedInTok) || 0) }); last.set(r.sessionId, { route, at: r.at }); before.set(key, r);
}
const WORDS = { first: '新对话的第一回合', same: '半小时内接着说(本该几乎全命中)', back: '换过别的模型、半小时内又换回来', elsewhere: '换到这条对话里没用过的模型', late: '隔了半小时以上再说' };
say('四、同一条对话里,这一回合和上一回合是什么关系'); say('  命中率 | 回合数 | 输入 | 按原价的输入 | 命中不到一半的回合');
for (const kind of ['same', 'back', 'elsewhere', 'late', 'first']) {
  const list = groups[kind], input = list.reduce((n, r) => n + r.inTok, 0), loss = list.reduce((n, r) => n + r.loss, 0), low = list.filter(r => r.inTok >= BIG && r.loss > r.inTok / 2);
  say(`  ${pct(input - loss, input).padStart(6)} | ${String(list.length).padStart(4)} | ${k(input).padStart(8)} | ${k(loss).padStart(8)} | ${low.length}  ${WORDS[kind]}`);
}
say();
const odd = groups.same.concat(groups.back).filter(r => r.inTok >= BIG && r.loss > r.inTok / 2), by = new Map();
for (const r of odd) { const key = `${nameOf(r.provider)} · ${r.model}`, s = by.get(key) || { n: 0, loss: 0, zero: 0 }; by.set(key, s); s.n += 1; s.loss += r.loss; if (!r.cachedInTok) s.zero += 1; }
say(`五、本该命中、却有一半以上按原价付的回合:${odd.length} 个,合计 ${k(odd.reduce((n, r) => n + r.loss, 0))} token`);
for (const [key, s] of [...by].sort((a, b) => b[1].loss - a[1].loss)) say(`  ${k(s.loss).padStart(8)} | ${s.n} 个回合,其中 ${s.zero} 个一点都没命中  ${key}`);
say();
const blank = [...new Set(api.map(r => r.month))].filter(m => api.filter(r => r.month === m).every(r => !r.cachedInTok)), told = [...new Set(api.filter(r => r.cachedInTok > 0).map(r => r.month))];
const silent = [...new Set(api.map(r => r.provider))].filter(id => { const list = api.filter(r => r.provider === id); return list.length >= 5 && list.every(r => !r.cachedInTok); });
say('六、几句提醒');
if (blank.length && told.length) say(`  ${blank.join('、')} 整月都是 0:多半是那时的版本还没记缓存命中,不代表真没命中。`);
for (const id of silent) say(`  ${nameOf(id)}:从来没报过缓存命中。可能没有缓存,也可能有但没告诉如意。`);
for (const [id, p] of providers) if (p.priced && !p.cachePriced && api.some(r => r.provider === id)) say(`  ${p.label}:填了单价,没填「缓存输入价」。如意把命中的部分也按原价算,显示的费用会偏高(不影响服务商实际扣的钱)。`);
say('  账本一行是一整个回合(里面可能有很多次请求),所以命中率是这一回合合起来的。');
const text = lines.join('\n') + '\n', out = option('--out');
if (out) { fs.writeFileSync(out, '\uFEFF' + text); console.log('写好了: ' + path.resolve(out)); } else console.log(text);
