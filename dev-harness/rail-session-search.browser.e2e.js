#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）
// 浏览器 e2e:左栏会话搜索「搜得全、看得出为什么搜到」。
//   S1 左栏只取最新 200 条会话;一条更早的会话,它的关键词在长对话【中间】—— 搜得到、并且画得出来
//      (修前:索引只收首条 user + 末尾 6 条,中间那句搜不到;就算后端搜到,不在那 200 条里的也画不出来);
//   S2 命中行下挂着摘录,摘录里有查询词;
//   S3 标题含查询词的会话,即使后端内容搜索没把它排进结果,也照样留在左栏(并集,不是只认后端)。
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('RAIL SESSION SEARCH BROWSER');
const { ok } = t;

const EARLY_WINDOW = 10;   // 01-config THREAD_INDEX_RECENT_MIN
const EARLY_COUNT = 15;
const OLDEST = 'sess_oldest';   // 比那 15 条还早一条：S7e 搜到它再删掉（开机以后才放进去：开机时多于 16 条,第一发搜索就不等索引了）
const earlyId = i => 'sess_early_' + String(i).padStart(3, '0');
function seedOldSession(fx, sid, title, second) {
  const dir = path.join(fx.home, 'sessions');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date(Date.UTC(2025, 10, 1, 0, 0, second)).toISOString();
  const head = { schemaVersion: 4, storageVersion: 2, id: sid, missionId: sid, kind: 'quick_ask', title,
    summary: '很久以前聊过', cwd: fx.work, pinned: false, createdAt: stamp, updatedAt: stamp, turnSeq: 1, messageCount: 0, providerHistoryCount: 0, mission: null };
  const file = path.join(dir, sid + '.json');
  fs.writeFileSync(file, JSON.stringify(head), 'utf8');
  fs.writeFileSync(path.join(dir, sid + '.messages.ndjson'), '', 'utf8');
  fs.writeFileSync(path.join(dir, sid + '.provider.ndjson'), '', 'utf8');
  const when = Date.parse(stamp) / 1000;
  fs.utimesSync(file, when, when);
}
const seedEarlySessions = fx => { for (let i = 0; i < EARLY_COUNT; i++) seedOldSession(fx, earlyId(i), '较早的线程 ' + i, i); };

(async () => {
  let fx = null;
  try {
    // S8–S13(150 号文 U1／U2)要几条【窗口外】的较早线程:13e 只给 threadVisible 窗口内的会话造卡片,窗口外的切片
    // card:null。开机前把 15 条旧会话直接写进数据根(updatedAt 一年前、mtime 逐条递增),窗口钳到下限 10 ——
    // 最老的 5 条在窗口外。之后建的 207 条都是「今天」的会话,不受窗口影响,S1–S7 的前提不变。
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-rail-search-', config: { newLook: false, threadIndexRecent: EARLY_WINDOW }, beforeServe: seedEarlySessions });
    const create = async title => {
      const r = await fx.request('POST', '/api/sessions', { title, cwd: fx.work });
      return r && r.json && r.json.session ? r.json.session.id : '';
    };
    const oldId = await create('很早以前的一条');
    ok(Boolean(oldId), 'S0 建出那条老会话');
    // 关键词在第 3 条，后面的闲聊超过 150 条，默认消息窗口不渲染命中行。
    const rows = [
      { role: 'user', content: '先帮我看看项目结构' },
      { role: 'assistant', content: '项目分三层。' },
      { role: 'user', content: '下载器要支持断点续传,中断后从已下载的字节接着拉' },
      { role: 'assistant', content: '用 Range 请求头实现了。' },
      ...Array.from({ length: 151 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `后续闲聊第 ${i} 条` })),
    ];
    // 先完整读一次老会话:修前新会话的第一次装载会补默认字段并回写(还把 updatedAt 推到现在)。那一次回写要是落在
    // 下面改盘【之后】,老会话就被顶回列表最上面,S1 的前提不成立(Windows CI 上偶发红)。现在装载不再回写,
    // 这一读仍留着:改盘之前把「第一次装载」的一切副作用都了结掉,后面读到的头就是我们写下的那一份。
    const firstRead = await fx.request('GET', `/api/sessions/${oldId}`);
    ok(Boolean(firstRead && firstRead.json && firstRead.json.session && firstRead.json.session.id === oldId), 'S0 改盘前先读一次老会话');
    const sessionsDir = path.join(fx.home, 'sessions');
    const headFile = path.join(sessionsDir, `${oldId}.json`);
    const head = JSON.parse(fs.readFileSync(headFile, 'utf8'));
    fs.writeFileSync(path.join(sessionsDir, `${oldId}.messages.ndjson`), rows.map(m => JSON.stringify({ ...m, createdAt: head.createdAt, turnSeq: 1 })).join('\n') + '\n');
    fs.writeFileSync(headFile, JSON.stringify({ ...head, messageCount: rows.length }, null, 2));
    // Index the committed body while the library is small. This scenario tests the rail's
    // page boundary and snippet rendering independently of a full background library rebuild.
    // 一发有时限:机器忙时它先交出手上有的,后台接着读。所以还没读完就再问,读完了还没有才算没有。
    let indexed = null, held = false;
    for (let n = 0; n < 60 && !held && (!indexed || indexed.partial || indexed.coverage?.complete !== true); n++) {
      if (n) await sleep(1000);
      indexed = (await fx.request('GET', '/api/sessions/search?q=' + encodeURIComponent('项目分三层')))?.json || null;
      held = Boolean(indexed?.results?.some(row => row.id === oldId && row.snippet.includes('项目分三层')));
    }
    ok(held, 'S0 老会话正文已进入索引' + (held ? '' : ' ' + JSON.stringify(indexed).slice(0, 900)));
    const fillerIds = [];
    for (let i = 0; i < 205; i++) fillerIds.push(await create(`填充会话 ${i}`));
    const titled = await create('断点续传方案评审');   // S3:标题里就有查询词
    const missing = fillerIds.filter(id => !id).length + (titled ? 0 : 1);
    ok(missing === 0, `S0 206 条填充/标题会话都建出来了(建失败 ${missing} 条)`);
    seedOldSession(fx, OLDEST, '窗外暗号', -1);
    fs.rmSync(path.join(sessionsDir, 'index.json'), { force: true });   // 让 listSessions 重扫,读到老会话的新 messageCount
    // 前提先在接口上核一遍:老会话在列表里的位置必须在前 200 之外(左栏只取最新 200 条),否则 S1 验不到它要验的东西。
    const listed = await fx.request('GET', '/api/sessions');
    const listedIds = listed && listed.json && Array.isArray(listed.json.sessions) ? listed.json.sessions.map(row => row.id) : [];
    const oldPos = listedIds.indexOf(oldId);
    ok(oldPos >= 200, `S0 前提:GET /api/sessions 里老会话排在前 200 之外(第 ${oldPos} 位,共 ${listedIds.length} 条)`);

    await fx.reload();
    await fx.setLens('classic');
    await fx.waitForEval(`(() => document.querySelectorAll('#railList [data-session-id]').length >= 150 ? 1 : null)()`, 1500);
    const before = await fx.evaluate(`(() => ({
      count: new Set([...document.querySelectorAll('#railList [data-session-id]')].map(n => n.dataset.sessionId)).size,
      hasOld: Boolean(document.querySelector('#railList [data-session-id="${oldId}"]')),
    }))()`);
    ok(before && !before.hasOld, `S1 前提:老会话不在左栏已取到的那一页里(当前 ${before && before.count} 行)`);

    await fx.evaluate(`(() => {
      const original = window.fetch; window.__searchReceipts = [];
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (String(args[0]).includes('/api/sessions/search?') && !String(args[0]).includes('part=related')) {
          const json = response.json.bind(response);
          response.json = async () => {
            const value = await json();
            window.__searchCount = (window.__searchCount || 0) + 1;
            window.__searchReceipts.push({ status: response.status, first: !String(args[0]).includes('&from='), halfway: Boolean(value.next), preview: value.lexicalPreview === true, code: value.code || (value.error && value.error.code) || undefined, partial: value.partial, reason: value.reason, coverage: value.coverage, count: value.results?.length });
            return value;
          };
        }
        return response;
      };
      const s = document.getElementById('sessionSearch'); s.value = '断点续传'; s.dispatchEvent(new Event('input', { bubbles: true })); return true;
    })()`);
    // 机器满载时,整个库读一遍要好几分钟(空闲时几秒)。等的是要看的那样东西;服务端一分钟没有新的回包,或者一直有回包却十分钟都等不到,才算等不到了。
    const whileAnswering = async expression => {
      for (let count = -1, since = Date.now(), end = since + 600000; Date.now() < end;) {
        const got = await fx.waitForEval(expression, 25); if (got) return got;
        const now = await fx.evaluate('window.__searchCount || 0');
        if (now !== count) { count = now; since = Date.now(); } else if (Date.now() - since > 60000) return null;
      }
      return null;
    };
    const found = await whileAnswering(`(() => {
      const row = document.querySelector('#railList [data-session-id="${oldId}"]');
      if (!row) return null;
      const snip = row.querySelector('.rail-search-snippet');
      return { snippet: snip ? snip.textContent : '' };
    })()`);
    console.log('RAIL-DIAG 最近搜索回包 ' + JSON.stringify(await fx.evaluate('window.__searchReceipts.slice(-3)')));
    ok(Boolean(found), 'S1 老会话中间那句搜得到,并且画进了左栏(按 id 补取了它的行)');
    ok(found && /断点续传/.test(found.snippet), `S2 命中行下挂着摘录(${found && found.snippet})`);
    const titledShown = await fx.evaluate(`Boolean(document.querySelector('#railList [data-session-id="${titled}"]'))`);
    ok(titledShown, 'S3 标题含查询词的会话留在左栏');
    const filler = await fx.evaluate(`new Set([...document.querySelectorAll('#railList [data-group="searchWords"] [data-session-id]')].map(n => n.dataset.sessionId)).size`);
    ok(filler === 2, `S4 「包含这些词」里只有命中的两条会话(${filler} 条)`);
    ok(fx.exceptions.length === 0, `S5 页面无未捕获异常(${JSON.stringify(fx.exceptions.slice(0, 2))})`);
    // 首屏之后还有完整的一发；它回来以后这一句才写到了哪一步。
    await whileAnswering(`/\\d+\\D+\\d+/.test(document.getElementById('sessionSearchCoverage').textContent) ? 1 : null`);
    const { coverageProbe, lastReceipt } = await fx.evaluate(`(() => {
      const node = document.querySelector('#sessionSearchCoverage');
      return {
        coverageProbe: { shown: Boolean(node && !node.hidden && node.getAttribute('role') === 'status'), text: node ? node.textContent : null, hidden: node ? node.hidden : null },
        lastReceipt: window.__searchReceipts.at(-1) || null,
      };
    })()`);
    const coverage = coverageProbe && coverageProbe.shown ? coverageProbe.text : '';
    // 搜索框下这一句只说索引到了哪一步;「可能相关」准备得怎样写在它自己的标题下(S15、S16)。
    ok(/\d+\D+\d+/.test(coverage), `S6 左栏显示可访问的索引覆盖率(实 ${JSON.stringify(coverageProbe)},索引已建完 ${Boolean(lastReceipt?.coverage?.complete)})`);
    // ── S7b–S7f:命中的线程删掉了。手上那份回包还带着它,修前左栏一直写「找到了 1 个，还没取到它们的内容」。
    // 排在万条记录之前:「没有」只在整个库都读过之后才说,而那一条长的在忙的机器上一发读不完,左栏会如实说还有 1 个没读完。
    const words = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales', 'zh-CN.json'), 'utf8'));
    const doomed = { mine: await create('只此暗号'), other: await create('别窗暗号'), three: [await create('成组暗号 一'), await create('成组暗号 二'), await create('成组暗号 三')] };
    const firstGroup = `(() => { const box = document.querySelector('#railList [data-group="searchWords"]'); return { head: box?.querySelector('.rail-gh')?.textContent.replace(/\\D/g, '') || '0', count: document.getElementById('railCount').textContent || '0',
      note: box?.querySelector('.rail-search-note')?.textContent || '', ids: [...(box?.querySelectorAll('li.steward-board-thread[data-session-id]') || [])].map(n => n.dataset.sessionId) }; })()`;
    // 搜到了、行画出来了、整个库也都读过了(「没有」只在都读过之后才说)。库可能分几段搜完:从不带 from 的那一发起算一轮,命中相加。
    // 有一条没来得及读完(cut)就重新搜;停在「继续搜索」就按它。
    const type = word => fx.evaluate(`(() => { window.confirm = () => true; window.__searchReceipts.length = 0; const s = document.getElementById('sessionSearch'); s.value = ${JSON.stringify(word)}; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const seek = async (word, ids, read = 'last.coverage?.complete && !last.coverage.pendingSessions') => {
      await type(word);
      const seen = await whileAnswering(`(() => { const got = ${firstGroup}, all = window.__searchReceipts, start = all.map(row => row.first && row.preview === false).lastIndexOf(true), part = start < 0 ? [] : all.slice(start), last = part.at(-1);
        const more = document.getElementById('sessionSearchContinue'); if (more && !more.hidden) { more.click(); return null; }
        if (!last || last.halfway || !(${read})) return null;
        if (part.some(row => row.coverage?.cutShort)) { all.length = 0; document.getElementById('sessionSearch').dispatchEvent(new Event('input', { bubbles: true })); return null; }
        return got.ids.length === ${ids.length} && ${JSON.stringify(ids)}.every(id => got.ids.includes(id)) && part.reduce((sum, row) => sum + row.count, 0) === ${ids.length} ? got : null; })()`);
      if (!seen) console.log('DIAG 没等到「都读过了」 ' + JSON.stringify(await fx.evaluate(`({ got: ${firstGroup}, receipts: window.__searchReceipts.slice(-4) })`)));
      return seen;
    };
    const erase = id => fx.evaluate(`(document.querySelector('#railList [data-session-action="delete"][data-session-id="${id}"]').click(), true)`);
    const says = (want, n = 1500) => fx.waitForEval(`(() => { const got = ${firstGroup}; return (${want})(got) ? got : null; })()`, n);
    const none = `got => got.ids.length === 0 && got.head === '0' && got.count === '0' && got.note === ${JSON.stringify(words['session.searchWordsNone'])}`;
    ok(Boolean(await seek('只此暗号', [doomed.mine])), 'S7b 前提:搜到那一条');
    await erase(doomed.mine);
    let after = await says(none); await sleep(2500);
    ok(Boolean(after) && Boolean(await says(none, 1)), `S7b 删掉唯一的命中:「没有线程包含这些词」,标题上的数是 0(实 ${JSON.stringify(await fx.evaluate(firstGroup))})`);
    ok(Boolean(await seek('别窗暗号', [doomed.other])), 'S7c 前提:搜到那一条');
    await fx.request('DELETE', '/api/sessions/' + doomed.other);
    after = await says(none); await sleep(1500);
    ok(Boolean(after) && Boolean(await says(none, 1)), `S7c 在别的窗口里删掉,一样(实 ${JSON.stringify(await fx.evaluate(firstGroup))})`);
    ok(Boolean(await seek('成组暗号', doomed.three)), 'S7d 前提:搜到三条');
    await erase(doomed.three[1]);
    after = await says(`got => got.ids.length === 2`); await sleep(1500); after = await fx.evaluate(firstGroup);
    ok(after.ids.length === 2 && after.head === '2' && after.count === '2', `S7d 三条里删一条:还剩两行,标题上的数是 2(实 ${JSON.stringify(after)})`);
    ok(Boolean(await seek('窗外暗号', [OLDEST])), 'S7e 前提:搜到左栏那 200 行之外的一条');
    await erase(OLDEST);
    after = await says(none); await sleep(2500);
    ok(Boolean(after) && Boolean(await says(none, 1)), `S7e 200 行之外的那一条删掉后也不再回来(实 ${JSON.stringify(await fx.evaluate(firstGroup))})`);
    // 刚建的、正文还没读过的一条:按标题搜得到,也算在「还没读完」里。索引暂停着,没有人再去读,左栏也不会再问 —— 删掉它,那个数就得少一。
    await fx.request('POST', '/api/config', { sessionSearchIndexPausedV1: true });
    const late = await create('停着暗号');
    ok(Boolean(await seek('停着暗号', [late], `last.coverage?.phase === 'paused' && last.coverage.pendingSessions === 1`)), 'S7f 前提:索引停着,搜到刚建的那一条,整个库只有它没读过');
    await erase(late);
    after = await says(none); await sleep(1500);
    ok(Boolean(after) && Boolean(await says(none, 1)), `S7f 删掉没读过的那一条:不说「另有 1 个线程没读完」(实 ${JSON.stringify(await fx.evaluate(firstGroup))})`);
    await fx.request('POST', '/api/config', { sessionSearchIndexPausedV1: false });
    ok(Boolean(await seek('断点续传', [oldId, titled])), 'S7g 换回原来的词:两条命中都在,整个库也读过了');
    // Append real committed rows after the reference was issued. The old text remains at its original coordinates.
    const extra = Array.from({ length: 10000 - rows.length }, (_, i) =>
      JSON.stringify({ id: 'tail_' + i, role: 'user', content: '跟进 ' + i, createdAt: head.createdAt, turnSeq: i + 2 }));
    fs.appendFileSync(path.join(sessionsDir, oldId + '.messages.ndjson'), extra.join('\n') + '\n');
    fs.writeFileSync(headFile, JSON.stringify({ ...head, messageCount: 10000 }));
    await fx.evaluate(`document.querySelector('#railList [data-session-id="${oldId}"] .steward-board-thread-title').focus()`);
    await fx.enter();
    // 等的是「这条线程打开了」,不是一段时间:万条记录在忙的机器上要读好几秒。打开之后原文应当已经在视口里。
    ok(Boolean(await fx.waitForEval(`window.state.currentSession?.id === '${oldId}' && window.state.currentSession.messages.length === 10000 ? 1 : null`)),
      `S6a 回车打开了那条线程(视角 ${await fx.evaluate("document.documentElement.getAttribute('data-shell-mode')")})`);
    const located = await fx.waitForEval(`(() => {
      const box = document.getElementById('messages');
      const row = [...box.querySelectorAll('[data-message-key]')].find(node =>
        node.dataset.messageKey.startsWith(${JSON.stringify(oldId + ':')}) && node.textContent.includes('下载器要支持断点续传'));
      if (!row) return false;
      const bounds = row.getBoundingClientRect(), viewport = box.getBoundingClientRect();
      if (!(bounds.height > 0 && bounds.top >= viewport.top - 1 && bounds.bottom <= viewport.bottom + 1)) return null;
      return { mounted: box.querySelectorAll('[data-message-key]').length, total: window.state.currentSession.messages.length };
    })()`, 100);
    ok(located?.total === 10000 && located.mounted <= 123,
      'S6b 键盘打开万条记录的旧命中，原文滚进视口且挂载有界 ' + JSON.stringify(located));
    const paging = await fx.evaluate(`(() => {
      const box = document.getElementById('messages'), gap = () => [...box.querySelectorAll('.load-earlier-wrap')].find(wrap => wrap.textContent.includes('回到最新'));
      if (!gap()) return null;
      gap().querySelector('button').click();
      const afterPage = box.querySelectorAll('[data-message-key]').length;
      gap()?.lastElementChild.click();
      return { afterPage, latest: box.querySelectorAll('[data-message-key]').length, atBottom: box.scrollHeight - box.scrollTop - box.clientHeight < 2 };
    })()`);
    ok(paging?.afterPage === located?.mounted + 120 && paging.latest <= 120 && paging.atBottom,
      'S6c 命中后逐页读较新消息，回到最新恢复原窗口 ' + JSON.stringify(paging));
    await fx.evaluate(`(() => { const s = document.getElementById('sessionSearch'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    ok(await fx.evaluate(`document.getElementById('sessionSearchCoverage').hidden`), 'S7 清空搜索同步隐藏旧覆盖率');

    // ── S8–S13(150 号文 U1／U2／U11):后端命中 N 条 → 左栏 N 行;之后连发超时空回包也不清空、退避后停在「继续搜索」──
    // 搜索回包由页内桩控制(只桩 /api/sessions/search;/api/missions?sessionIds= 的补取走真服务端):第一发命中全部 15 条
    // 较早线程(其中窗口外的 5 条没有卡片),之后每一发都是 deadline 超时的空回包(带 preparedThisRequest,修前会一直续搜)。
    const earlyIds = Array.from({ length: EARLY_COUNT }, (_, i) => earlyId(i));
    // 主列表要翻完所有页再判(200 多条今天的会话会把较早线程挤到第二页去,只看第一页会把「在第二页」误当成「没卡片」)。
    const pageIds = new Set();
    for (let page = 0, cursor = ''; page < 10; page++) {
      const listed = await fx.request('GET', '/api/missions?limit=200' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      for (const row of (listed && listed.json && listed.json.missions) || []) pageIds.add(row.sessionId);
      cursor = String((listed && listed.json && listed.json.nextCursor) || '');
      if (!cursor) break;
    }
    const outside = earlyIds.filter(id => !pageIds.has(id));
    ok(outside.length === EARLY_COUNT - EARLY_WINDOW, `S8 前提:窗口外的较早线程不在 /api/missions 主列表里(${outside.length} 条:${outside.join(',')})`);
    const zh = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales', 'zh-CN.json'), 'utf8'));
    await fx.evaluate(`(() => {
      const ids = ${JSON.stringify(earlyIds)};
      const inner = window.fetch; window.__u2Calls = 0; window.__u2Mode = 'hit';
      const reply = body => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      window.fetch = async (...args) => {
        if (!String(args[0]).includes('/api/sessions/search?')) return inner(...args);
        if (String(args[0]).includes('part=related')) return reply({ ok: true, query: new URL(String(args[0]), location.href).searchParams.get('q'), results: [], state: 'unavailable', ...window.__related });
        window.__u2Calls += 1;
        const q = new URL(String(args[0]), location.href).searchParams.get('q');
        if (window.__u2Mode === 'changed') {
          if (++window.__changedCalls === 1) return reply({ ok:true, query:q, lexicalPreview:true,
            results:ids.map(id => ({ id, title:'续搜', snippet:'正文命中', score:1 })), coverage:{ complete:true } });
          return new Response(JSON.stringify({ ok:false, error:{ code:'session_search.destination_changed' } }), { status:409 });
        }
        if (window.__u2Mode === 'words') {
          return reply({ ok: true, query: q, results: ids.slice(0, 2).map(id => ({ id, title: '较早的线程', snippet: '命中的正文 ' + id, match: 'words', score: 1 })), total: 2,
            coverage: { phase: 'idle', complete: true, sessions: 300, indexedSessions: 300, pendingSessions: 0 }, ...window.__words });
        }
        if (window.__u2Mode === 'unread') {
          const row = id => ({ id, title: '较早的线程', snippet: '命中的正文 ' + id, match: 'words', score: 1 }), call = ++window.__unreadCalls, coverage = { phase: 'idle', complete: false, sessions: 300, indexedSessions: 100 + call, pendingSessions: 200 - call };
          if (call === 1) return reply({ ok: true, query: q, lexicalPreview: true, results: ids.slice(3, 6).map(row), total: 3, coverage });
          if (call === 2) await new Promise(resolve => { window.__giveUnread = resolve; });
          return reply(call < 4 ? { ok: true, query: q, results: ids.slice(4, 6).map(row), total: 2, coverage, rereading: [ids[3]] } : { ok: true, query: q, results: ids.slice(3, 6).map(row), total: 3, coverage: { ...coverage, complete: true, indexedSessions: 300, pendingSessions: 0 } });
        }
        if (window.__u2Mode === 'hit') {
          window.__u2Mode = 'timeout';
          return reply({ ok: true, query: q, results: ids.map(id => ({ id, title: '较早的线程', snippet: '命中的正文 ' + id, score: 1 })), indexed: 10,
            coverage: { phase: 'idle', complete: false, sessions: 300, indexedSessions: 10, pendingSessions: 290 } });
        }
        return reply({ ok: true, query: q, results: [], indexed: null, partial: true, reason: 'deadline',
          coverage: { phase: 'timeout', sessions: null, indexedSessions: null, pendingSessions: null, complete: false, preparedThisRequest: 1 } });
      };
      const s = document.getElementById('sessionSearch'); s.value = '灰度发布甲乙'; s.dispatchEvent(new Event('input', { bubbles: true })); return true;
    })()`);
    const railIds = `[...new Set([...document.querySelectorAll('#railList li.steward-board-thread[data-session-id]')].map(n => n.dataset.sessionId))]`;
    const drawn = await fx.waitForEval(`(() => { const got = ${railIds}; return got.length >= ${EARLY_COUNT} ? got : null; })()`, 400);
    const drawnIds = drawn || await fx.evaluate(railIds);
    ok(Boolean(drawn) && earlyIds.every(id => drawnIds.includes(id)) && drawnIds.length === EARLY_COUNT,
      `S9 后端命中 ${EARLY_COUNT} 条 → 左栏画 ${EARLY_COUNT} 行(含窗口外 ${outside.length} 条;实画 ${drawnIds.length}:缺 ${earlyIds.filter(id => !drawnIds.includes(id)).join(',') || '无'})`);
    const visible = await fx.evaluate(`[...document.querySelectorAll('#railList li.steward-board-thread[data-session-id]')].filter(n => n.getClientRects().length > 0).length`);
    ok(visible === EARLY_COUNT, `S9b 这些行看得见(一年前的线程在「更早」里,那一组平时关着;修前搜到了也只剩一个组名;实 ${visible} 行)`);
    const afterTimeouts = await fx.waitForEval(`(() => window.__u2Calls >= 3 ? { calls: window.__u2Calls, ids: ${railIds}, notice: document.getElementById('sessionSearchCoverage').textContent } : null)()`, 400);
    ok(Boolean(afterTimeouts) && afterTimeouts.ids.length === EARLY_COUNT,
      `S10 连着两发超时空回包之后左栏仍是 ${EARLY_COUNT} 行(修前被空结果覆盖成「没有匹配」;实 ${afterTimeouts && afterTimeouts.ids.length} 行,${afterTimeouts && afterTimeouts.calls} 发)`);
    const stopped = await fx.waitForEval(`(() => { const b = document.getElementById('sessionSearchContinue'); return b && !b.hidden ? { calls: window.__u2Calls, notice: document.getElementById('sessionSearchCoverage').textContent, ids: ${railIds} } : null; })()`, 500);
    await sleep(1500);
    const callsLater = await fx.evaluate('window.__u2Calls');
    ok(Boolean(stopped) && stopped.calls === 6 && callsLater === 6,
      `S11 连续超时退避后停下、露出「继续搜索」:1 发命中 + 5 发超时后不再请求(实 ${stopped && stopped.calls} → ${callsLater} 发;修前每 0.5 s 一发,上限 127)`);
    const pausedText = String(zh['session.searchTimeoutPaused'] || '').replace('{{indexed}}', '10').replace('{{total}}', '300');
    ok(Boolean(stopped) && stopped.notice === pausedText && stopped.ids.length === EARLY_COUNT,
      `S12 停下时说明只有一句「超时已暂停」且结果仍在(实「${stopped && stopped.notice}」,${stopped && stopped.ids.length} 行)`);
    const target = outside[0];
    await fx.evaluate(`(() => { const btn = document.querySelector('#railList li.steward-board-thread[data-session-id="${target}"] .steward-board-thread-title'); if (btn) btn.click(); return Boolean(btn); })()`);
    const opened = await fx.waitForEval(`(() => Boolean(document.querySelector('#railList li.steward-board-thread.is-sel[data-session-id="${target}"]')))()`, 300);
    ok(Boolean(opened), `S13 点窗口外那一行能打开对应线程(${target} 成为选中行)`);
    ok(fx.exceptions.length === 0, `S14 页面无未捕获异常(${JSON.stringify(fx.exceptions.slice(0, 2))})`);

    await fx.evaluate("(() => {window.__u2Mode='changed';window.__changedCalls=0;const s=document.getElementById('sessionSearch');s.value='续搜测试';s.dispatchEvent(new Event('input',{bubbles:true}));return true;})()");
    // 窗口外那几条的行要另取一趟(/api/missions?sessionIds=):等它们也画上了再数,不在第三发一回来就数。
    const retained = await fx.waitForEval(`window.__changedCalls===3 && !document.getElementById('sessionSearchContinue').hidden && ${railIds}.length>=${EARLY_COUNT} ? ${railIds} : null`, 400);
    ok(retained?.length === EARLY_COUNT, 'S14b 续搜 409 静默重试一次，第二次冲突后仍保留所有正文命中并可继续');
    // 两组:「包含这些词」不等模型;「可能相关」说清自己的状态,补上来时不动前一组的行。
    const groups = `(() => { const ids = key => [...document.querySelectorAll('#railList [data-group="' + key + '"] li.steward-board-thread[data-session-id]')].map(n => n.dataset.sessionId);
      const box = document.querySelector('#railList [data-group="searchRelated"]'); return { words: ids('searchWords'), related: ids('searchRelated'), note: (box?.querySelector('.rail-search-note') || {}).textContent || '' }; })()`;
    const typeWord = (word, related) => fx.evaluate(`(() => { window.__u2Mode = 'words'; window.__related = ${JSON.stringify(related)};
      const s = document.getElementById('sessionSearch'); s.value = ${JSON.stringify(word)}; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await typeWord('两组探针甲', { state: 'loading' });
    // 这几条较早线程的行要按 id 另取一次，可能比第二组的说明晚到：两样都在了再判。
    const loading = await fx.waitForEval(`(() => { const got = ${groups}; return got.note === ${JSON.stringify(zh['session.relatedLoading'])} && got.words.length ? got : null; })()`, 200);
    ok(loading && loading.words.length === 2 && loading.related.length === 0, `S15 模型还在加载:字面命中已经在,第二组说明原因(实 ${JSON.stringify(loading)})`);
    await fx.evaluate(`(() => { window.__kept = document.querySelector('#railList [data-group="searchWords"] li[data-session-id="${earlyIds[0]}"]'); return true; })()`);
    await fx.evaluate(`(() => { window.__related = ${JSON.stringify({ state: 'ready', count: { sessions: 300, prepared: 120, unsearched: 0, passages: 900 },
      results: [earlyIds[1], ...earlyIds.slice(4, 6)].map(id => ({ id, title: '较早的线程', snippet: '意思相近的一段 ' + id, match: 'related', near: 0.8 })) })}; return true; })()`);
    const partial = zh['session.relatedPartial'].replace('{{prepared}}', '120').replace('{{total}}', '300');
    const filled = await fx.waitForEval(`(() => { const got = ${groups}; return got.related.length ? { ...got, same: window.__kept === document.querySelector('#railList [data-group="searchWords"] li[data-session-id="${earlyIds[0]}"]') } : null; })()`, 200);
    ok(filled && filled.same && filled.words.join() === earlyIds.slice(0, 2).join() && filled.related.join() === earlyIds.slice(4, 6).join() && filled.note === partial,
      `S16 第二组自己补上,不重复字面命中,也不动前一组的行(实 ${JSON.stringify(filled)})`);
    // 编号:那几行是因为写着编号才在,不能说「意思相近」;太多而没列的,说有多少个。整句问话:意思不近的那条不列。
    const hint = id => ({ id, title: '较早的线程', snippet: '写着这个编号 ' + id, match: 'some' }), give = words => fx.evaluate(`(() => { window.__words = ${JSON.stringify(words)}; return true; })()`);
    await fx.evaluate(`(() => { window.__relatedBefore = window.__related; return true; })()`);
    await give({ results: [], total: 0, some: [hint(earlyIds[2])] }); await typeWord('ZX-7194 为什么出事', { state: 'code', results: [], count: undefined });
    const coded = await fx.waitForEval(`(() => { const got = ${groups}; return got.note === ${JSON.stringify(zh['session.relatedCodeRows'])} && got.related.length ? got : null; })()`, 200);
    ok(coded && coded.related.join() === earlyIds[2] && !coded.words.length, `S16b 搜编号:列出写着它的线程,那一句说的是编号(实 ${JSON.stringify(coded)})`);
    await give({ results: [], total: 0, codeOnly: 400 }); await typeWord('UTF-8 为什么出事', { state: 'code', results: [] });
    const many = zh['session.relatedCodeMany'].replace('{{count}}', '400');
    ok(Boolean(await fx.waitForEval(`(() => { const got = ${groups}; return got.note === ${JSON.stringify(many)} && !got.related.length ? 1 : null; })()`, 200)), 'S16c 只写着编号的线程太多:不列,但说有多少个、怎么看到');
    // 列出了几行、别的太多没列：那一句两样都说。
    await give({ results: [], total: 0, some: [hint(earlyIds[2])], codeOnly: 31 }); await typeWord('PAY-3312 为什么退了两次', { state: 'code', results: [] });
    const more = zh['session.relatedCodeRowsMore'].replace('{{count}}', '31');
    const both = await fx.waitForEval(`(() => { const got = ${groups}; return got.note === ${JSON.stringify(more)} && got.related.length ? got : null; })()`, 200);
    ok(both && both.related.join() === earlyIds[2], `S16e 列出了几行时,也说还有多少个写着编号的没列(实 ${JSON.stringify(both)})`);
    await give({ results: [], total: 0, asks: true, some: [hint(earlyIds[2]), hint(earlyIds[3])] }); await typeWord('篱笆是谁决定要刷漆的', { state: 'ready', results: [], count: { sessions: 300, prepared: 300 }, far: [earlyIds[2]] });
    const near = await fx.waitForEval(`(() => { const got = ${groups}; return got.related.length ? got : null; })()`, 200);
    ok(near && near.related.join() === earlyIds[3], `S16d 整句问话:只沾几个词、意思不近的那条不列(实 ${JSON.stringify(near)})`);
    await give({}); await fx.evaluate(`(() => { window.__related = window.__relatedBefore; return true; })()`);
    // 索引还没建完时,刚被写过的那条要等重读,服务端这一发里没有它,只点了它的名。人正停在那一行上:行和焦点都得在,回车要打得开。
    await fx.evaluate(`(() => { window.__u2Mode = 'unread'; window.__unreadCalls = 0; const s = document.getElementById('sessionSearch'); s.value = '停在这一行'; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const lostId = earlyIds[3], lostRow = `document.querySelector('#railList [data-group="searchWords"] li[data-session-id="${lostId}"]')`;
    ok(Boolean(await fx.waitForEval(`window.__giveUnread && ${lostRow} ? 1 : null`)), 'S18 第一发命中三条,下一发在路上');
    await fx.evaluate(`(() => { window.__stay = ${lostRow}; window.__stay.querySelector('.steward-board-thread-title').focus(); window.__giveUnread(); return true; })()`);
    ok(Boolean(await fx.waitForEval(`window.__unreadCalls >= 3 ? 1 : null`)), 'S18b 没有它的那一发已经画上了(页面在问再下一发)');
    const stayed = await fx.evaluate(`({ same: ${lostRow} === window.__stay, focus: Boolean(document.activeElement?.closest('li[data-session-id="${lostId}"]')), listed: ${groups}.words })`);
    ok(stayed.same && stayed.focus && stayed.listed.join() === earlyIds.slice(3, 6).join(), `S18c 那一行还在原处,焦点没丢(实 ${JSON.stringify(stayed)})`);
    await fx.enter();
    ok(Boolean(await fx.waitForEval(`window.state.currentSession?.id === '${lostId}' ? 1 : null`, 200)), 'S18d 这时按回车打得开它');
    await fx.evaluate(`window.__u2Mode = 'words'; true`);
    // 900 宽的窗口:左栏只剩点,搜索从 Ctrl+K 来。组名和说明都不印,猜的那几条画成空心点,提示说的话对两种点都成立。
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    await fx.waitForEval(`document.getElementById('sessionSearch').getClientRects().length ? null : 1`, 200);
    await fx.evaluate(`(() => { document.querySelectorAll('#toastTray .toast').forEach(n => n.remove());
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })); return true; })()`);
    await fx.waitForEval(`document.getElementById('paletteModal').classList.contains('hidden') ? null : 1`, 200);
    await fx.evaluate(`(() => { const box = document.getElementById('paletteInput'); box.value = '窄窗探针'; box.dispatchEvent(new Event('input', { bubbles: true }));
      [...document.querySelectorAll('#paletteList .palette-item')].find(n => n.textContent.includes('窄窗探针')).click(); return true; })()`);
    const narrow = await fx.waitForEval(`(() => {
      const dots = key => [...document.querySelectorAll('#railList [data-group="' + key + '"] li.steward-board-thread[data-session-id]')].filter(n => n.getClientRects().length).map(n => ({ id: n.dataset.sessionId,
        hollow: getComputedStyle(n.querySelector('.steward-board-thread-head'), '::after').backgroundColor === 'rgba(0, 0, 0, 0)' }));
      const words = dots('searchWords'), related = dots('searchRelated'), toast = document.querySelector('#toastTray .toast.has-action span');
      return words.length && related.length && toast ? { words, related, toast: toast.textContent, notes: [...document.querySelectorAll('#railList .rail-search-note, #railList .rail-search-more')].filter(n => n.getClientRects().length).length } : null;
    })()`, 200);
    ok(narrow && narrow.words.map(row => row.id).join() === earlyIds.slice(0, 2).join() && narrow.words.every(row => !row.hollow)
      && narrow.related.map(row => row.id).join() === earlyIds.slice(4, 6).join() && narrow.related.every(row => row.hollow) && narrow.notes === 0,
    `S20 900 宽:含这些词的是实心点,猜的是空心点,没有竖着折的说明(实 ${JSON.stringify(narrow)})`);
    ok(narrow && narrow.toast === zh['palette.searchShown'].replace('{{query}}', '窄窗探针') && /空心点/.test(narrow.toast), `S21 900 宽的提示说得出空心点是什么(实「${narrow && narrow.toast}」)`);
    ok(fx.exceptions.length === 0, `S17 页面无未捕获异常(${JSON.stringify(fx.exceptions.slice(0, 2))})`);
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    if (fx) await fx.close({ keepRoot: t.failures > 0 });
  }
  t.done({ exit: true });
})();
