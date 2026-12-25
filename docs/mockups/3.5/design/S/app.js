'use strict';
/* One small program draws all pages from one state. A page is only a starting state (data-start in its body). */
const $ = (s, r = document) => r.querySelector(s), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const IC = { plus: '<path d="M8 3v10M3 8h10"/>', find: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3 3"/>', mic: '<rect x="6" y="2.2" width="4" height="7" rx="2"/><path d="M3.8 7.8a4.2 4.2 0 0 0 8.4 0M8 12v2"/>', up: '<path d="M8 13V3.500M4 7.300l4-4 4 4"/>', stop: '<rect x="4.500" y="4.500" width="7" height="7" rx="1.200" fill="currentColor" stroke="none"/>', down: '<path d="m4 6 4 4 4-4"/>', right: '<path d="m6 4 4 4-4 4"/>', x: '<path d="m4 4 8 8M12 4l-8 8"/>', ok: '<path d="m3 8.500 3.300 3.300L13 5"/>', copy: '<rect x="5.500" y="5.500" width="8" height="8" rx="1.800"/><path d="M10.500 3.200A1.700 1.700 0 0 0 9 2.500H4.200a1.700 1.700 0 0 0-1.700 1.700V9c0 .6.3 1.200.7 1.500"/>', more: '<g fill="currentColor" stroke="none"><circle cx="3.500" cy="8" r="1.200"/><circle cx="8" cy="8" r="1.200"/><circle cx="12.500" cy="8" r="1.200"/></g>' };
const ic = k => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true">${IC[k]}</svg>`, sign = s => `<i class="sign ${s || ''}" aria-hidden="true"></i>`;
const MARK = '<svg class="mark" viewBox="0 0 16 16" role="img" aria-label="如意"><path fill="currentColor" d="M8 2.05C8.08 2.05 8.15 2.09 8.2 2.16C8.46 2.54 8.72 2.93 8.98 3.31C9.14 3.55 9.29 3.78 9.46 4.01C9.72 4.36 9.99 4.69 10.29 5C10.95 5.68 11.59 6.15 12.42 6.6C12.9 6.86 13.3 7.1 13.7 7.48C14.1 7.86 14.43 8.31 14.65 8.82C15.12 9.86 15.13 11.05 14.62 12.07C13.87 13.59 12.02 14.47 10.42 13.75C9.35 13.27 8.71 12.12 9.02 10.96C9.18 10.44 9.68 10.12 10.22 10.25C10.77 10.39 11.08 10.93 10.94 11.48C10.88 11.71 11.13 11.91 11.33 11.97C11.62 12.06 11.96 11.98 12.22 11.83C12.52 11.66 12.74 11.37 12.86 11.05C13.01 10.58 12.94 10.07 12.69 9.66C12.37 9.14 11.95 8.95 11.41 8.74C10.19 8.27 9.15 7.71 8.17 6.82C8.12 6.78 8.07 6.75 8 6.75C7.93 6.75 7.88 6.78 7.83 6.82C6.85 7.71 5.81 8.27 4.59 8.74C4.05 8.95 3.63 9.14 3.31 9.66C3.06 10.07 2.99 10.58 3.14 11.05C3.26 11.37 3.48 11.66 3.78 11.83C4.04 11.98 4.38 12.06 4.67 11.97C4.87 11.91 5.12 11.71 5.06 11.48C4.92 10.93 5.23 10.39 5.78 10.25C6.32 10.12 6.82 10.44 6.98 10.96C7.29 12.12 6.65 13.27 5.58 13.75C3.98 14.47 2.13 13.59 1.38 12.07C0.87 11.05 0.88 9.86 1.35 8.82C1.57 8.31 1.9 7.86 2.3 7.48C2.7 7.1 3.1 6.86 3.58 6.6C4.41 6.15 5.05 5.68 5.71 5C6.01 4.69 6.28 4.36 6.54 4.01C6.71 3.78 6.86 3.55 7.02 3.31C7.28 2.93 7.54 2.54 7.8 2.16C7.85 2.09 7.92 2.05 8 2.05Z"/></svg>';
const btn = (act, arg, text, cls = 'word', more = '') => `<button class="${cls}" data-do="${act}" data-arg="${esc(arg ?? '')}" ${more}>${text}</button>`;
const icon = (act, arg, i, label, more = '') => btn(act, arg, ic(i), 'icon', `aria-label="${label}" title="${label}" ${more}`);

const S = { view: 'work', cur: 'zhoubao', world: '', side: {}, menu: null, card: null, away: {}, drafts: {}, seek: null, seeAll: {}, cmd: {}, model: 'DeepSeek V3', think: '一般', rights: '危险的才问', steward: true, said: [], place: '销售周报', open: null, first: null, set: {}, note: '', scroll: null, wide: false };
const still = document.body.hasAttribute('data-still') || /[?&]still/.test(location.search);
Object.assign(S, JSON.parse(document.body.dataset.start || '{}'));
let { T, G, older } = WORLD(S.world); if (still) document.documentElement.dataset.still = '';
const pos = {}, later = (ms, f) => setTimeout(f, ms), cur = () => T[S.cur], isPage = () => S.view === 'settings', where = () => S.view === 'steward' ? 'steward' : S.cur;
const files = t => [...(t.files || []), ...t.talk.flatMap(m => m.files || [])];
const ORDER = { wait: 0, fail: 1, done: 2 }, WORD = { wait: '等你', run: '在跑', done: '做完了', fail: '没做成' };
const secs = t => { const m = /(\d+) (秒|分钟)/.exec(t.waited || ''); return m ? m[1] * (m[2] === '秒' ? 1 : 60) : 0; };   // first come, first served
const oneLine = t => t.st === 'wait' ? (t.ask.short || t.ask.q) : t.st === 'run' ? t.now : t.one || '';

/* ---- pieces ---- */
function fileRow(id, f, i) {
  const open = S.side[id]?.file === f.n;
  return `<div class="file ${f.gone ? 'gone' : ''}"><span class="fn ell">${f.n}</span><span class="fm">${f.gone ? '撤销了' : f.m}</span>${f.gone ? btn('undo', id + '|' + f.n, '放回来') : btn('undo', id + '|' + f.n, '撤销') + (open ? '<button class="btn" disabled>开着</button>' : btn('file', id + '|' + f.n, '打开', i ? 'btn' : 'btn main'))}</div>`;
}
const filesBox = (id, list) => list?.length ? `<div class="files">${list.map((f, i) => fileRow(id, f, i)).join('')}</div>` : '';
function ask(id, at) {
  const t = T[id], a = t.ask; if (!a) return '';
  if (a.kind === 'q') return `<section class="ask"><h2>${sign('wait')}${a.q}</h2><div class="choices">${a.opts.map(([p, n, m]) => `<button class="choice" data-do="answer" data-arg="${id}|${n}">${p ? `<span class="pic">${PIC[p]}</span>` : ''}<span class="tx"><span class="cn">${n}</span><span class="cm">${m}</span></span></button>`).join('')}</div>${at === 'talk' ? '' : `<label class="field"><input data-own="${id}" placeholder="或者写给「${t.n}」" aria-label="写给「${t.n}」">${icon('own', id, 'up', '发给它')}</label>`}</section>`;
  const k = id + at, all = S.seeAll[id], names = a.names ? (all ? [...a.names, ...Array.from({ length: a.all - a.names.length }, (_, i) => `合同_2022-${String(2 + (i >> 1)).padStart(2, '0')}_第${i + 1}份.pdf`)] : a.names.slice(0, at === 'side' ? 4 : 6)) : [];
  return `<section class="ask"><h2>${sign('wait')}${a.q}</h2>${a.unknown ? '<p>它要跑起来才知道。命令跑过就撤不回，拿不准就先不跑。</p>' : a.soft ? `<p>${a.note}</p>` : `<p class="warn">不进回收站，删了找不回来。</p><p class="quiet">${a.note}</p>`}
  ${names.length ? `<div class="names">${names.map(n => `<span class="ell">${n}</span>`).join('')}</div>` : ''}${S.cmd[id] || a.unknown ? `<pre>${esc(a.cmd)}</pre>` : ''}
  <div class="links">${a.all && !all ? btn('all', id, `看全部 ${a.all} 个`) : ''}${a.each ? btn('note', '一个一个问', '一个一个定') : ''}${a.unknown || a.soft ? '' : btn('cmd', id, S.cmd[id] ? '收起命令' : '看原命令')}</div>
  <div class="does">${btn('answer', id + '|no', a.no, 'btn even')}${btn('answer', id + '|yes', a.yes, 'btn even')}</div></section>`;
}
const failBox = id => T[id].fail ? `<section class="ask"><h2>${sign('fail')}没做成：DeepSeek 不认这段密钥</h2><p class="quiet">改好的 13 处都在。接上之后，从第 14 处接着改。</p><label class="field" style="margin-top:var(--s-2)"><input type="password" data-key placeholder="把新的密钥贴在这里，只存在这台电脑上" aria-label="新的密钥"></label><div class="does">${btn('fixed', id, '接上，接着做', 'btn main')}${btn('menu', 'model', '换一个模型接着做')}${btn('raw', id, '看原话')}</div>${S.cmd[id] ? '<pre>401 Unauthorized: Authentication Fails, Your api key is invalid</pre>' : ''}</section>` : '';
function talk(id) {
  const t = T[id], last = t.talk.length - 1;
  return t.talk.map((m, i) => m.u != null ? `<div class="me">${esc(m.u)}</div>` : m.brk ? `<div class="break">${m.brk}</div>` : `${m.steps ? btn('side', 'proc', `<span class="drop">做了 ${m.steps} 步${ic('right')}</span>`, 'word steps') : ''}<div class="say">${m.a}</div>${filesBox(id, m.files)}${i === last && !['wait', 'fail', 'run'].includes(t.st) ? `<div class="after">${icon('note', '抄下来了', 'copy', '复制')}${icon('menu', 'answer', 'more', '更多')}<span class="note">${m.cmd ? '跑了 1 条命令，命令撤不回' : ''}</span><span class="grow"></span>${m.files ? btn('undoall', id, '全部撤销') : ''}</div>` : ''}`).join('')
    + (t.st === 'wait' ? ask(id, 'talk') : t.st === 'fail' ? failBox(id) : t.st === 'run' ? `<p class="now">${sign('run')}${t.now}</p>` : '');
}

/* ---- left ---- */
function row(id, extra = '') {
  const t = T[id], on = (S.view === 'work' || S.view === 'steward') && S.cur === id;
  return `<div class="row ${on ? 'on' : ''} ${['wait', 'done', 'fail'].includes(t.st) ? 'need' : ''} ${extra ? 'found' : ''}"><button class="go" data-do="open" data-arg="${id}" ${on ? 'aria-current="true"' : ''}>${sign(t.st)}<span class="name ell">${extra && S.seek ? t.n.replaceAll(S.seek, `<mark>${esc(S.seek)}</mark>`) : t.n}</span><span class="when ${t.st}">${WORD[t.st] || t.at}</span></button>${icon('menu', 'row:' + id, 'more', '更多', `aria-expanded="${S.menu === 'row:' + id}"`)}${extra}</div>`;
}
function left() {
  if (S.first) return '';
  const run = Object.values(T).filter(t => t.st === 'run').length, seeking = S.seek !== null;
  let list;
  if (seeking && S.seek) {
    const hit = Object.keys(T).map(id => { const t = T[id], all = t.talk.map(m => m.u || (m.a || '').replace(/<[^>]+>/g, ' ')).join(' ').replace(/\s+/g, ' '), i = all.indexOf(S.seek), f = files(t).find(x => x.n.includes(S.seek)); return t.n.includes(S.seek) || i >= 0 || f ? [id, f ? f.n : i >= 0 ? (i > 6 ? '…' : '') + all.slice(Math.max(0, i - 6), i + 14) + '…' : t.dir] : null; }).filter(Boolean);
    list = hit.length ? hit.map(([id, s]) => row(id, `<span class="hit ell">${esc(s).replaceAll(esc(S.seek), `<mark>${esc(S.seek)}</mark>`)}</span>`)).join('') : `<p class="empty">没有提到「${esc(S.seek)}」的对话。<br>换个词，或者问管家。</p>`;
  } else list = G.length ? G.map(([g, ids]) => `<div class="group"><span class="grow ell">${g}</span>${icon('new', T[ids[0]]?.dir || g, 'plus', `在「${g}」里再开一个`)}</div>${ids.map(id => row(id)).join('')}`).join('') + (older ? `<div class="group"><button class="grow" data-do="note" data-arg="更早的按日子排在这里">更早，${older} 件</button></div>` : '') : '<p class="empty">交代的事排在这里，<br>办好的也收在这里。</p>';
  return `<div class="views" role="tablist"><button role="tab" data-do="view" data-arg="steward" aria-selected="${S.view === 'steward'}">管家</button><button role="tab" data-do="view" data-arg="work" aria-selected="${S.view !== 'steward'}">工作台</button></div>
  <div class="make">${seeking ? `<label class="seek">${ic('find')}<input id="seek" value="${esc(S.seek)}" placeholder="找对话、文件、说过的话" aria-label="搜索">${icon('seek', 'off', 'x', '不找了')}</label>` : `<button data-do="new" class="${S.cur === 'new' && S.view === 'work' ? 'on' : ''}">${ic('plus')}新任务</button><button class="find" data-do="seek" aria-label="搜索">搜索</button>`}</div>
  <nav class="list" aria-label="任务">${list}</nav>
  <div class="under">${run ? `<div class="live"><span class="grow">${run} 件在跑</span>${btn('stopall', '', '全部停下')}</div>` : ''}<div class="doors2">${btn('menu', 'more', '更多', '', `aria-expanded="${S.menu === 'more'}"`)}${btn('view', 'settings', '设置', isPage() ? 'on' : '')}</div></div>`;
}

/* ---- middle ---- */
function head() {
  if (S.first) return '';
  const drop = (n, k, w) => `<button class="title" data-do="menu" data-arg="${k}" aria-haspopup="menu" aria-expanded="${S.menu === k}"><span class="ell">${n}</span>${ic('down')}</button><span class="where ell">${w || ''}</span>`;
  const inner = isPage() ? `<span class="title">设置</span><span class="grow"></span>${icon('view', 'work', 'x', '回到刚才')}` : S.view === 'steward' ? drop('管家', 'steward') : S.cur === 'new' ? '<span class="title">新任务</span>' : drop(cur().n, 'title', cur().dir);
  return `<div class="lane">${inner}</div>`;
}
function doors() {
  if (S.first || isPage()) return '';
  const s = S.side[where()];
  if (S.view === 'steward') return s ? `<span class="word on guest grow ell">${T[s.id].n}</span>${icon('side', '', 'x', '关上')}` : '';
  if (S.cur === 'new') return '';
  const n = files(cur()).filter(f => !f.gone).length;
  return `${btn('side', 'proc', '过程', 'word' + (s?.tab === 'proc' ? ' on' : ''), `aria-expanded="${s?.tab === 'proc'}"`)}${n ? btn('side', 'res', `成果 ${n}`, 'word' + (s?.tab === 'res' ? ' on' : ''), `aria-expanded="${s?.tab === 'res'}"`) : ''}${s ? icon('side', '', 'x', '关上') : ''}`;
}
function overview() {
  const by = s => Object.keys(T).filter(id => T[id].st === s), w = by('wait').length, d = by('done').length, line = id => {
    const t = T[id], a = t.ask;
    return `<div class="ov">${sign(t.st)}<div class="grow"><button class="ovn" data-do="brief" data-arg="${id}">${t.n}</button><span class="quiet">${t.st === 'wait' && a.kind === 'p' && !a.soft ? '要删 23 个文件。删了找不回来，我没替你点头' : oneLine(t)}</span>${t.st === 'wait' && a.kind === 'q' ? `<div class="does">${a.opts.map(o => btn('answer', id + '|' + o[1], o[1], 'btn')).join('')}</div>` : ''}</div>${t.st === 'run' ? '' : btn('brief', id, t.st === 'wait' ? (a.kind === 'q' ? '看三版' : '看名单') : '去看', 'word act')}</div>`;
  };
  const ids = ['wait', 'fail', 'done', 'run'].flatMap(by), CN = ['零', '一', '两', '三', '四', '五'];
  return `<div class="say"><p><b>你回来了。${w ? `${CN[w] || w}件等你${d ? `，${CN[d]}件做完了` : ''}。` : d ? `${CN[d]}件做完了。` : '没有等你的事。'}</b></p></div><div class="ovs">${ids.map(line).join('')}</div>${btn('note', '定时任务在「更多」里', '<span class="drop">接下来：明早 9 点看一眼合同进度' + ic('right') + '</span>', 'word next')}`;
}
function settings() {
  return `<div class="set"><label class="field">${ic('find')}<input placeholder="找一项，比如 深色、备份、快捷键" aria-label="找一项设置"></label>${SETTINGS.map(([n, s, o], i) => { const b = `<button class="line" data-do="line" data-arg="${i}" aria-expanded="${S.open === i}"><b>${n}</b><span>${s}</span></button>`; return S.open === i ? `<div class="open">${b}${o.map(([l, c, x], j) => `<div class="opts"><span>${l}</span><div class="seg">${c.map((v, k) => `<button data-do="opt" data-arg="${i}|${j}|${k}" ${x == null ? '' : `aria-pressed="${(S.set[i + '.' + j] ?? x) === k}"`}>${v}</button>`).join('')}</div></div>`).join('')}</div>` : b; }).join('')}<div class="links" style="margin-top:var(--s-3)">${btn('note', '18 页都在这里，按字找', '<span class="drop">全部选项' + ic('right') + '</span>')}</div></div>`;
}
function talkArea() {
  if (S.first) return '';
  let h;
  if (isPage()) h = settings();
  else if (S.view === 'steward') h = `<div class="me">销售周报那件怎么样了？</div><div class="say"><p>写好了，两页。合肥和南京掉得最多，南京是两家老客户没有续单。</p></div>${T.zhoubao ? filesBox('zhoubao', T.zhoubao.talk.at(-1).files?.slice(0, 1)) : ''}<div class="break">你离开了 3 小时</div>${overview()}${S.said.map(m => m.u ? `<div class="me">${esc(m.u)}</div>` : `<div class="say"><p>${m.a}</p></div>`).join('')}`;
  else if (S.cur === 'new') h = `<div class="start"><h1 class="big">要做什么？</h1><p>直接写就行。也可以从这几样开始：</p><div class="tries">${['读一份 PDF，写成摘要', '把几张表合成一张', '整理一个文件夹'].map(x => btn('try', x, x, '')).join('')}${btn('note', '16 个一键任务', '全部一键任务', 'quiet')}</div></div>`;
  else h = talk(S.cur);
  return `<div class="lane">${h}</div>`;
}
function waiting() {
  const here = S.view === 'steward' ? (S.said.length ? S.side.steward?.id : '*') : S.cur; if (here === '*' || isPage()) return [];
  return Object.keys(T).filter(id => id !== here && T[id].st in ORDER && !S.away[id]).sort((a, b) => !!T[b].left - !!T[a].left || ORDER[T[a].st] - ORDER[T[b].st] || secs(T[b]) - secs(T[a]));
}
function foot() {
  if (S.first || isPage()) return '';
  const q = waiting(), t = S.view === 'work' ? cur() : null, id = q[0], k = id && T[id]; let top = '';
  if (S.card && T[S.card]?.st === 'wait') { const c = T[S.card]; top = `<div class="knock"></div><section class="card" aria-label="${c.n}"><div class="from">${btn('go', S.card, `<span class="drop">${c.n}${ic('right')}</span>`)}<span class="grow"></span>${q.length > 1 ? btn('menu', 'queue', `还有 ${q.length - 1} 件`) : ''}${icon('card', '', 'x', '先不答')}</div>${ask(S.card, 'card')}</section>`; }
  else if (S.note) top = `<div class="knock"><span class="ks">${S.note}</span></div>`;
  else if (k) top = `<div class="knock">${sign(k.st)}<span class="kn ell">${k.n}</span><span class="ks ell">${oneLine(k)}</span>${k.st === 'wait' ? `<span class="kw ${k.left ? 'bad' : ''}">${k.left || '等了 ' + k.waited}</span>` : ''}${q.length > 1 ? btn('menu', 'queue', `还有 ${q.length - 1} 件`, 'word', `aria-expanded="${S.menu === 'queue'}"`) : ''}${k.st === 'wait' ? btn('card', id, k.ask.kind === 'q' ? '回答' : '看看', 'word act') : btn('go', id, '去看', 'word act')}${icon('away', id, 'x', '先收起来，列表里还在')}</div>`;
  else top = '<div class="knock"></div>';
  const ph = S.view === 'steward' ? '跟管家说，@ 可以直接交给一个对话' : S.cur === 'new' ? '说你想做什么' : t.st === 'wait' ? (t.ask.kind === 'q' ? '或者写你自己的回答' : '或者说怎么改，比如：先挪到一个文件夹里') : t.st === 'run' ? '想到什么就补一句，它会接着听' : '接着说', d = S.drafts[where()] || '';
  const rl = (S.view === 'steward' ? '新任务：' : '') + S.rights + (S.steward && S.rights !== '什么都不问' ? '，管家可代批' : '');
  const w = (k, l, c = '') => btn('menu', k, `<span>${l}</span>${ic('down')}`, 'word drop ' + c, `aria-haspopup="menu" aria-expanded="${S.menu === k}"`);
  return `<div class="lane">${top}<div class="box ${d ? 'has' : ''}">${icon('menu', 'plus', 'plus', '加东西', `aria-expanded="${S.menu === 'plus'}"`)}<textarea id="say" rows="1" placeholder="${ph}" aria-label="${ph}">${esc(d)}</textarea>${icon('note', '在听', 'mic', '说话')}${t && ['run', 'wait'].includes(t.st) ? btn('stop', S.cur, ic('stop') + '停下', 'word stop') : ''}<button class="send" data-do="send" aria-label="发送">${ic('up')}</button></div>
  <div class="words">${w('model', `${S.model} · ${S.think}`)}${w('rights', rl, S.rights === '什么都不问' ? 'red' : '')}<span class="grow"></span>${S.view === 'work' && S.cur === 'new' ? w('place', `放在「${S.place}」里`) : ''}</div></div>`;
}

/* ---- right ---- */
function preview(id, name) {
  const t = T[id], f = files(t).find(x => x.n === name); if (!f) return '';
  return `<div class="paper">${PAPER[name] || ''}</div><div class="tools">${btn('note', '在 Word 里打开了', f.ch ? '在浏览器里看' : /xlsx$/.test(name) ? '用 Excel 打开' : '用 Word 打开', '')}${btn('note', '文件夹打开了', '在文件夹里看')}<span class="grow"></span>${btn('wide', '', S.wide ? '缩回去' : '放大')}</div>`.replace('class=""', 'class="word act"');
}
function side() {
  const s = !S.first && !isPage() && S.side[where()]; if (!s) return '';
  if (S.view === 'steward') {
    const id = s.id, t = T[id], fl = files(t);
    return `<div class="scroll brief">${t.st === 'wait' ? ask(id, 'side') : t.st === 'fail' ? failBox(id) : t.st === 'run' ? `<p class="now" style="margin-top:0">${sign('run')}${t.now}</p><p style="margin-top:var(--s-2)">${t.talk.at(-1).a}</p>` : `<div class="say">${t.talk.at(-1).a}</div>`}${fl.length ? `<div style="margin-top:var(--s-4)">${fl.map(f => btn('bfile', id + '|' + f.n, `<span class="ell">${f.n}</span><span class="fm">${f.m}</span>`, 'pick' + (s.file === f.n ? ' on' : ''))).join('')}</div>` : ''}${s.file ? `<div class="paper" style="flex:none">${PAPER[s.file] || ''}</div>` : ''}</div><div class="tools">${btn('go', id, '在工作台打开', 'btn')}${t.st === 'run' ? btn('stop', id, '停下') : ''}</div>`;
  }
  const id = S.cur, t = T[id];
  if (s.tab === 'res') { const fl = files(t); return `<div>${fl.map(f => btn('file', id + '|' + f.n, `<span class="ell">${f.n}</span><span class="fm">${f.m}</span>`, 'pick' + (s.file === f.n ? ' on' : ''))).join('')}</div>${preview(id, s.file)}`; }
  const part = (h, b, w, a) => `<div class="part"><h3>${h}${w ? btn('note', a || w, w) : ''}</h3>${b.map(x => `<p>${x}</p>`).join('')}</div>`, z = id === 'zhoubao';
  return `<div class="scroll">${part(`做了 ${t.talk.at(-1).steps || 1} 步`, z ? ['读了 7 月、8 月、9 月三张销售表', '合成一张，去掉 6 处多余的空格', '“宁波市”并进“宁波”', '算每个区的环比', '写周报，两页', '存成两个文件'] : ['读了要改的文件', '列出每一处', '一页一页地改'], '看每一步')}${t.helpers ? part('帮手', ['链接检查员：查到第 180 个，共 312 个'], '看分工图') : ''}${part(`文件夹「${t.dir}」`, [z ? '一共 9 个文件，这次动了 2 个' : '一共 31 个文件'], '打开')}${part('带上的记忆', ['周报先说结论', '金额用万元，留整数'], '改')}${part('用了多少', ['2 分 10 秒，约 0.4 元', '对话还很宽裕'], '细看')}${part('完整记录', ['每一次调用、每一次放行'], '看记录')}</div>`;
}

/* ---- menus ---- */
const it = (act, arg, l, r = '', on) => `<button class="it" role="menuitem" data-do="${act}" data-arg="${esc(arg)}">${on == null ? '' : `<span class="tick">${on ? ic('ok') : ''}</span>`}<span>${l}</span>${r ? `<span class="r">${r}</span>` : ''}</button>`;
const sw = (act, l, on) => `<button class="it" role="menuitemcheckbox" data-do="${act}" aria-checked="${on}"><span>${l}</span><i class="switch"></i></button>`;
const MENU = {
  model: () => ['roomy', `<h4>想多久</h4><div class="seg">${['快', '一般', '仔细'].map(x => `<button data-do="think" data-arg="${x}" aria-pressed="${S.think === x}">${x}</button>`).join('')}</div><p class="say2">越仔细越慢，用量也越多。所有用 DeepSeek 的对话会一起改。</p><h4>用哪个模型<span>只改这个对话</span></h4>${[['DeepSeek V3', '平常用它'], ['DeepSeek R1', ''], ['通义千问 Plus', ''], ['通义千问 看图', '能看图'], ['Qwen 8B', '在这台电脑上，不花钱']].map(([n, r]) => it('model', n, n, r, S.model === n)).join('')}${it('note', '全部模型和服务', '<span class="quiet">更多模型、Claude Code、Kimi Code</span>', '', false)}<hr><div class="line">这个对话还很宽裕${btn('note', '整理好了，前面的话都还在', '整理一下')}</div>`],
  rights: () => ['roomy', `${[['先出计划，不动手', '看完计划，你点头了再做。'], ['每步都问', '改文件、跑命令之前都问你。只是看，不问。'], ['改文件不问', '跑命令、往外发东西，还是问你。'], ['危险的才问', '改文件、跑命令直接做，做完告诉你。付款、关机、改系统设置、发邮件，还有看不懂的命令，一定等你。' + (S.steward ? '删文件、装卸软件、关程序、往外发也会停下，不过管家可以按规则替你点头，每次写下理由。' : '删文件、装卸软件、关程序、往外发，也等你。')], ['什么都不问', '连付款、关机、发邮件也直接做，没人把关。选了会再问你一遍。', 1]].map(([n, m, r]) => `<button class="it two" role="menuitemradio" aria-checked="${S.rights === n}" data-do="${r ? 'danger' : 'rights'}" data-arg="${n}"><span class="tick">${S.rights === n ? ic('ok') : ''}</span><span><span class="${r ? 'bad' : ''}">${n}</span><small>${m}</small></span></button>`).join('')}<hr><div class="line">${S.steward ? '管家可代批，在设置里开着' : '管家不代批'}${btn('tosteward', '', '去改')}</div><div class="line">${S.view === 'steward' ? '以后的新任务都这样' : '只改这个对话'}${S.view === 'steward' ? '' : btn('newrule', '', '新任务也这样')}</div>`],
  plus: () => ['', it('note', '挑文件的窗口', '添加文件', '也可以拖进来') + it('note', '一键任务和技能', '一键任务和技能', '/') + it('note', '请帮手一起做', '请帮手一起做') + sw('hide', '发出去之前藏起密钥', S.hide !== false)],
  more: () => ['', it('note', '定时任务', '定时任务', '2') + it('note', '做过的事', '做过的事') + it('note', '它记得的', '它记得的') + it('note', '用量', '用量', '本月 12.8 元') + '<hr>' + it('note', '一键任务和技能', '一键任务和技能') + it('note', '帮手怎么分工', '帮手怎么分工') + it('note', '作品', '作品') + it('note', '扩展', '扩展', '认扫描件、听写…') + '<hr>' + it('note', '看板', '看板') + it('note', '整理和清理', '整理和清理') + it('note', '帮助', '帮助')],
  queue: () => ['lane-wide', waiting().map(id => { const t = T[id]; return `<div class="line" style="font-size:var(--fs-ui)">${sign(t.st)}<b class="nobreak" style="color:var(--c-ink);margin:0 var(--s-2) 0 var(--s-1)">${t.n}</b><span class="grow ell">${oneLine(t)}</span><span class="r ${t.left ? 'bad' : ''}" style="flex:none;font-size:var(--fs-small);margin-left:var(--s-3)">${t.left || (t.waited ? '等了 ' + t.waited : '')}</span><span style="flex:none;min-width:var(--s-7);text-align:right">${btn(t.st === 'wait' ? 'card' : 'go', id, t.st === 'wait' ? (t.ask.kind === 'q' ? '回答' : '看看') : '去看', 'word act')}</span></div>`; }).join('')],
  steward: () => ['', it('note', '它记得的', '它记得的') + it('note', '管家自己的模型', '管家用的模型', S.model) + it('note', '导出', '导出') + '<hr>' + it('fresh', '', '从头说起…')],
  answer: () => ['', it('note', '念给你听', '念给我听') + it('note', '存成文件', '存成文件') + it('note', '重新做一遍', '重新做一遍') + '<hr>' + it('side', 'proc', '用了多少', '2 分 10 秒')],
  place: () => ['', ['销售周报', '官网改版', '合同归档', '如意工作区'].map(x => it('place', x, x, '', S.place === x)).join('') + '<hr>' + it('note', '挑一个文件夹', '别的文件夹…')],
  title: () => MENU.row(S.cur),
  row: id => ['', it('note', '改名', '改名') + it('note', '置顶了', '置顶') + sw('watch', '请管家盯着', S.watch !== false) + '<hr>' + it('new', T[id].dir, '在这个任务里再开一个') + it('note', '交给另一个对话', '交给另一个对话接着做') + it('note', '文件夹打开了', '打开文件夹', T[id].dir) + '<hr>' + it('note', '导出', '导出') + it('note', '用量', '用量', '约 0.4 元') + it('ask-delete', id, '<span class="bad">删除…</span>')],
  danger: () => ['roomy', `<h4>什么都不问？</h4><p class="say2" style="font-size:var(--fs-ui)">它会直接改文件、跑命令、付款、关机、发邮件，一步都不问你，也没人把关。文件改动能撤销，别的撤不回。</p><div class="line" style="gap:var(--s-2);padding:var(--s-1) var(--s-3) var(--s-2)">${btn('close', '', '算了', 'btn even')}${btn('rights', '什么都不问', '就这样，不问', 'btn even')}</div>`]
};
function layer() {
  const L = $('#layer'), k = S.menu; if (!k) { put(L, ''); return; }
  const [name, arg] = k.split(':'), [cls, html] = MENU[name](arg); L.className = cls; put(L, html); L.setAttribute('role', 'menu');
  const a = $(`[data-do="menu"][data-arg="${k === 'danger' ? 'rights' : k}"]`)?.getBoundingClientRect() || { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 };
  const lane = $('#foot .lane')?.getBoundingClientRect(), r = L.getBoundingClientRect(), W = L.offsetWidth, H = L.offsetHeight, g = 4;
  let x = name === 'queue' ? lane.left : name === 'place' ? a.right - W : a.left, y = a.top > innerHeight / 2 ? a.top - H - g : a.bottom + g;
  if (name === 'more') x = a.left; L.style.left = Math.max(8, Math.min(x, innerWidth - W - 8)) + 'px'; L.style.top = Math.max(8, Math.min(y, innerHeight - H - 8)) + 'px';
}

/* ---- first start ---- */
function first() {
  const f = S.first; if (!f) return '';
  const h = (t, p) => `${MARK}<h1 class="big">${t}</h1><p>${p}</p>`;
  if (f === 'test' || f === 'ok') return `<div class="in">${h(f === 'ok' ? '接上了' : '正在接上', f === 'ok' ? '它真的答了一句，可以用了。' : '认出来了，正在问它一句话。')}<div class="check"><div>${sign('done')}DeepSeek，密钥尾号 a91f</div><div>${sign(f === 'ok' ? 'done' : 'run')}${f === 'ok' ? '问它「在吗」，它答「在的，有什么要做？」' : '问它「在吗」'}</div></div>${f === 'ok' ? btn('begin', '', '开始用', 'btn main') : ''}</div>`;
  const bad = f === 'bad', own = f === 'own' || bad;
  return `<div class="in">${h('先接一个 AI 服务，我才能干活', '把服务网站给你的那几行整段贴进来，密钥、网址和模型我自己认。')}
  ${own ? `<div class="own">${bad ? `<p><b class="bad">没认出密钥。</b>它一般是 sk- 开头的一长串。可以再贴一次，也可以自己填：</p>` : ''}<label class="field"><span>网址</span><input placeholder="https://" value="${bad ? esc((/https?:\/\/\S+/.exec(S.drafts.paste || '') || [''])[0]) : ''}"></label><label class="field"><span>密钥</span><input type="password" placeholder="sk-"></label><label class="field"><span>模型</span><input placeholder="不知道就空着，我去问它"></label><div class="does">${btn('connect', '', '接上', 'btn main')}${btn('first', 'paste', '还是贴一段')}</div></div>` : `<div class="paste"><textarea id="paste" placeholder="贴在这里，大概长这样：&#10;https://…&#10;sk-…" aria-label="贴在这里">${esc(S.drafts.paste || '')}</textarea>${btn('connect', '', '接上', 'btn main')}</div>`}
  <p class="note">接上之后我会真问它一句，答上来才算好。密钥只存在这台电脑上，费用由那家服务收。</p>
  <div class="links" style="margin-top:var(--s-3)">${btn('first', f === 'help' ? 'paste' : 'help', '不知道去哪儿拿密钥？', 'word act')}${own ? '' : btn('first', 'own', '自己填')}${btn('note', '', '用 Claude Code 或 Kimi Code')}${btn('note', '', '请同事帮我接')}</div>
  ${f === 'help' ? `<div class="panel"><ol><li>挑一家 AI 服务，在它的网站上注册。你们公司可能已经有一家，先问问管电脑的同事。</li><li>给账户充一点钱。读一份十来页的文件，一般几分钱到几毛钱，以那家的价目为准。</li><li>在网站上找「API 密钥」，新建一个，连同网址一起复制，贴到上面。</li></ol></div>` : ''}
  ${S.local ? `<p class="note">这台电脑上已经有 Qwen 8B，不花钱，慢一些。${btn('local', '', '就用它', 'word act')}</p>` : ''}</div><div class="foot">${btn('note', '', '设置')}</div>`;
}

/* ---- draw: only what has changed is touched ---- */
const put = (n, h) => { if (n._h !== h) { n._h = h; n.innerHTML = h; return true; } };
function draw() {
  const f = document.activeElement, keep = f && f.id && [f.id, f.selectionStart], w = where() + S.view, T0 = $('#talk'); if (T0._w) pos[T0._w] = [T0.scrollTop, T0.scrollTop + T0.clientHeight > T0.scrollHeight - 40];
  const list0 = $('.list')?.scrollTop;
  put($('#first'), first()); const L = $('#left'); L.hidden = $('#main').hidden = !!S.first; L.style.display = S.first ? 'none' : '';
  if (put(L, left()) && list0) $('.list').scrollTop = list0;
  document.body.className = (S.side[where()] && !isPage() && !S.first ? 'side-open' : '') + (S.wide ? ' wide' : '');
  put($('#head'), head()); put($('#doors'), doors()); const moved = put($('#talk'), talkArea()); put($('#foot'), foot()); put($('#side'), side());
  if (T0._w !== w || moved) { const p = pos[w]; T0.scrollTop = p && !p[1] ? p[0] : isPage() ? 0 : 1e6; if (S.scroll != null) { T0.scrollTop = S.scroll; S.scroll = null; } T0._w = w; }
  document.title = S.first || isPage() ? '如意' : S.view === 'steward' ? '管家 · 如意' : (cur()?.n || '新任务') + ' · 如意';
  { const l = $('.list'); l?.classList.toggle('more', l.scrollHeight - l.scrollTop - l.clientHeight > 8); }
  layer(); latest(); if (keep) { const n = document.getElementById(keep[0]); if (n && n !== document.activeElement) { n.focus(); try { n.setSelectionRange(keep[1], keep[1]); } catch { } } }
  if (window.EN && /[?&]en/.test(location.search)) { const w2 = document.createTreeWalker(document.body, 4); for (let n; (n = w2.nextNode());) if (EN[n.nodeValue.trim()]) n.nodeValue = EN[n.nodeValue.trim()]; document.querySelectorAll('textarea').forEach(n => n.placeholder = EN[n.placeholder] || n.placeholder); }
}
function latest() { const t = $('#talk'), far = !isPage() && !S.first && t.scrollHeight - t.scrollTop - t.clientHeight > 240; let b = $('.latest'); if (far && !b) $('#foot .lane').insertAdjacentHTML('beforeend', btn('latest', '', ic('down'), 'icon latest', 'aria-label="回到最新"')); else if (!far && b) b.remove(); }
const say = n => { S.note = n; clearTimeout(say.t); say.t = later(2600, () => { S.note = ''; draw(); }); };
const see = id => { if (T[id]?.st === 'done') T[id].st = ''; };
function finish(id, ms) { later(ms, () => { const t = T[id]; if (t?.st !== 'run') return; t.st = S.view === 'work' && S.cur === id ? '' : 'done'; t.at = '刚刚'; t.one = t.after || '做完了'; t.talk.push({ steps: 2, a: `<p>${t.after || '做完了。'}</p>`, files: t.newfile ? [t.newfile] : undefined }); delete S.away[id]; draw(); }); }
const act = {
  open: id => { see(id); S.cur = id; S.card = null; if (S.view === 'steward') S.side.steward = { id }; else S.view = 'work'; if (S.seek !== null) S.seek = null; },
  go: id => { see(id); S.cur = id; S.view = 'work'; S.card = null; },
  brief: id => { see(id); S.cur = id; S.side.steward = { id }; },
  view: v => { S.view = v; S.card = null; S.wide = false; if (v === 'steward' && S.side.steward) S.side.steward = { id: S.cur in T ? S.cur : S.side.steward.id }; },
  side: tab => { const w = where(), s = S.side[w]; S.wide = false; if (!tab || s?.tab === tab) delete S.side[w]; else S.side[w] = { tab, file: s?.file || files(cur()).find(f => !f.gone)?.n }; },
  file: a => { const [id, n] = a.split('|'); if (S.view === 'steward') { S.cur = id; S.side.steward = { id, file: n }; } else S.side[id] = { tab: 'res', file: n }; },
  bfile: a => { const [id, n] = a.split('|'); S.side.steward = { id, file: S.side.steward.file === n ? null : n }; },
  undo: a => { const [id, n] = a.split('|'), f = files(T[id]).find(x => x.n === n); f.gone = !f.gone; if (f.gone && S.side[id]?.file === n) delete S.side[id]; },
  undoall: id => { files(T[id]).forEach(f => f.gone = true); delete S.side[id]; say('两个新文件都撤了。跑过的命令撤不回'); },
  menu: k => { S.menu = S.menu === k ? null : k; return 'keep'; }, close: () => { },
  card: id => { S.card = id || null; later(0, () => $('.card .choice, .card .even')?.focus({ preventScroll: true })); },
  away: id => { S.away[id] = 1; }, all: id => { S.seeAll[id] = 1; }, cmd: id => { S.cmd[id] = !S.cmd[id]; }, raw: id => { S.cmd[id] = !S.cmd[id]; },
  answer: a => { const [id, v] = a.split('|'), t = T[id], p = t.ask.kind === 'p'; S.card = null; const no = v === 'no'; t.talk.push({ u: p ? (no ? t.ask.no : t.ask.yes) : v }); if (no) { t.st = ''; t.at = '刚刚'; t.talk.push({ a: '<p>好，没动。文件都还在原来的地方。</p>' }); } else { t.st = 'run'; t.now = p ? '在做' : `按「${v}」接着做`; finish(id, 5000); } if (S.view === 'steward' || S.cur !== id) say(no ? `${t.n}：没动，文件都在` : `${t.n}：答了「${p ? t.ask.yes : v}」，它接着做了`); },
  own: id => { const v = $(`[data-own="${id}"]`).value.trim(); if (v) act.answer(id + '|' + v); },
  stop: id => { T[id].st = ''; T[id].at = '刚刚'; T[id].talk.push({ a: '<p>停下了。做好的都还在，说一声就接着做。</p>' }); }, stopall: () => { Object.values(T).forEach(t => { if (t.st === 'run') { t.st = ''; t.at = '停下了'; } }); say('都停下了，做好的都还在'); },
  think: x => { S.think = x; return 'keep'; }, model: x => { S.model = x; if (cur()?.st === 'fail') act.fixed(S.cur); },
  rights: x => { S.rights = x; }, danger: () => { S.menu = 'danger'; return 'keep'; }, newrule: () => say(`以后的新任务也「${S.rights}」。设置里可以改回来`), tosteward: () => { S.view = 'settings'; S.open = 2; },
  hide: () => { S.hide = S.hide === false; return 'keep'; }, watch: () => { S.watch = S.watch === false; return 'keep'; },
  new: dir => { S.place = dir || (cur()?.dir) || S.place; S.cur = 'new'; S.view = 'work'; S.card = null; later(0, () => $('#say')?.focus()); }, place: x => { S.place = x; }, try: x => { S.drafts.new = x; act.send(); },
  seek: a => { S.seek = a === 'off' ? null : ''; later(0, () => $('#seek')?.focus()); }, line: i => { S.open = S.open === +i ? null : +i; }, opt: a => { const [i, j, k] = a.split('|').map(Number); S.set[i + '.' + j] = k; if (i === 8 && !j) document.documentElement.dataset.theme = ['', 'light', 'dark'][k]; if (i === 2 && !j) S.steward = !k; },
  fixed: id => { T[id].st = 'run'; T[id].fail = 0; finish(id, 5000); }, note: n => { if (n) say(n); }, wide: () => { S.wide = !S.wide; }, latest: () => { $('#talk').scrollTo({ top: 1e6, behavior: 'smooth' }); return 'no'; },
  fresh: () => say('先问一句：从头说起，还是接着上次？旧的会留着，随时能翻'), 'ask-delete': () => say('先问一句再删，删了找不回来'),
  first: x => { S.first = x; }, connect: () => { const v = $('#paste')?.value || $('#first [type=password]')?.value || ''; if (v && !/sk-/.test(v)) { S.first = 'bad'; return; } S.first = 'test'; later(1200, () => { S.first = 'ok'; draw(); }); }, local: () => { S.first = 'ok'; S.model = 'Qwen 8B'; }, begin: () => { S.first = null; ({ T, G, older } = WORLD('fresh')); S.view = 'work'; S.cur = 'new'; S.place = '如意工作区'; later(0, () => $('#say')?.focus()); },
  send: () => {
    const w = where(), v = (S.drafts[w] || '').trim(); if (!v) return; S.drafts[w] = ''; const b = $('#say'); if (b) b.value = '';
    if (w === 'steward') { S.said.push({ u: v }); later(900, () => { S.said.push({ a: '好，我来安排。做到哪一步会告诉你。' }); draw(); }); return; }
    if (w === 'new') { const id = 't' + Date.now(), pdf = /PDF/.test(v); T[id] = { n: v.slice(0, 14), dir: S.place, st: 'run', now: pdf ? '在读「放假通知.pdf」' : '在想怎么做', at: '刚刚', talk: [{ u: v }], after: pdf ? '读完了。<b>元旦从 1 月 1 日放到 3 日，4 日上班。</b>值班表 12 月 28 日前交行政。摘要写成了一页。' : '做好了。', newfile: pdf ? { n: '放假通知摘要.docx', m: '一页，新做的' } : null }; const g = G.find(x => T[x[1][0]]?.dir === S.place); if (g) g[1].unshift(id); else G.unshift([S.place, [id]]); S.cur = id; finish(id, 1600); return; }
    const t = T[w]; if (t.st === 'wait') return act.answer(w + '|' + v); t.talk.push({ u: v }); if (t.st !== 'run') { t.st = 'run'; t.now = '在做'; t.after = '好，照你说的改了。'; finish(w, 1600); }
  }
};
function doIt(k, arg) { const was = S.cur; const m = S.menu, r = act[k](arg); if (r === 'no') return; if (r !== 'keep' && S.menu === m) S.menu = null; if (S.cur !== was) S.prev = was; draw(); }
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) return doIt(b.dataset.do, b.dataset.arg); if (S.menu && !e.target.closest('#layer')) { S.menu = null; draw(); } });
document.addEventListener('input', e => { const n = e.target; if (n.id === 'say') { S.drafts[where()] = n.value; n.parentElement.classList.toggle('has', !!n.value.trim()); n.style.height = 'auto'; n.style.height = Math.max(32, n.scrollHeight) + 'px'; const f = $('#foot'); f._h = null; } if (n.id === 'seek') { S.seek = n.value; draw(); } if (n.id === 'paste') S.drafts.paste = n.value; });
document.addEventListener('keydown', e => {
  const n = e.target; if (n.id === 'say' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); return doIt('send'); } if (n.dataset?.own && e.key === 'Enter') return doIt('own', n.dataset.own);
  if (e.key === 'Escape') { if (S.menu) S.menu = null; else if (S.card) S.card = null; else if (S.seek !== null) S.seek = null; else if (S.side[where()]) act.side(''); else if (isPage()) act.view('work'); return draw(); }
  if (e.ctrlKey && e.key === '`') { e.preventDefault(); return doIt('view', S.view === 'steward' ? 'work' : 'steward'); }
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); return doIt('seek', ''); }
  if (e.ctrlKey && e.key.toLowerCase() === 'j') { e.preventDefault(); const q = waiting().find(id => T[id].st === 'wait'); if (q) doIt('card', q); return; }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); if (T[S.prev]) doIt('open', S.prev); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); const f = S.view === 'work' && cur() && files(cur()).find(f => !f.gone); if (f) doIt('file', S.cur + '|' + f.n); return; }
  const c = n.closest?.('.choices'); if (c && /^[1-9]$/.test(e.key)) { const b = c.children[e.key - 1]; if (b) doIt('answer', b.dataset.arg); return; }
  if (/^Arrow(Up|Down)$/.test(e.key) && (c || n.closest?.('#layer'))) { const all = [...(c || $('#layer')).querySelectorAll('button')], i = all.indexOf(n) + (e.key === 'ArrowDown' ? 1 : -1); all[(i + all.length) % all.length]?.focus(); e.preventDefault(); }
});
document.body.insertAdjacentHTML('afterbegin', '<aside id="left"></aside><main id="main"><header id="head"></header><div id="talk"></div><footer id="foot"></footer></main><div id="doors"></div><aside id="side"></aside><div id="layer"></div><div id="first"></div>');
$('#talk').addEventListener('scroll', latest, { passive: true }); addEventListener('resize', draw); $('#left').addEventListener('scroll', e => e.target.classList.toggle('more', e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight > 8), true);
{ const q = new URLSearchParams(location.search); if (q.get('look')) document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${esc(q.get('look'))}">`); if (q.get('theme') || S.theme) document.documentElement.dataset.theme = q.get('theme') || S.theme; if (q.get('world')) ({ T, G, older } = WORLD(S.world = q.get('world'))); }
draw(); document.fonts?.ready.then(draw);
