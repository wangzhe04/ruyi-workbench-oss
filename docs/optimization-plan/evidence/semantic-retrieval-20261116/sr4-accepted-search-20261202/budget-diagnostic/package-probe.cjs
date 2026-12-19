'use strict';
// Reuses the checked-in provider compact/recovery scenario. The service under test is the extracted executable.
const harnessRequire = require('node:module').createRequire(require('node:path').join(require('node:path').resolve(process.argv[2]), 'dev-harness/provider-compact-recall.e2e.js'));
const artifact = require('node:path').resolve(process.argv[4]);
const crypto = require('node:crypto');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const details = { checks: {}, model: {}, history: {} };
const USER_FACT = 'The ledger for the amber suitcase records exactly 6417.35 CNY.';
let messageRef = '', originalRawRef = '', userMessageQuery, meaningQuery='';
let repeat=0, issuedAt=0;
function issueMeaningQuery(){
  repeat++;
  issuedAt=Date.now();
  return toolCallFrames('observation_recall',{query:meaningQuery,maxChars:8000},'sr4_meaning_locate_'+meaningAttempt+'_'+repeat,FRAME_ID);
}
const meaningResults=[]; let meaningAttempt=0, currentIndexRefs=[], nextIndex=0;
function resultOf(m) {try {return JSON.parse(textOf(m));} catch {return {raw:textOf(m)};}}
harnessRequire('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E:服务商会话的手动压缩(POST /api/provider/compact)先 L1 后 L2,以及 L2 之后被摘要掉的工具原文仍够得着。
// 2026-10 用户报「手动触发似乎直接触发 L2」+ 本机 agent 的评估(「既没写进摘要、又够不着」那段洞)。离线,lib/fake-openai-provider。
//
//  M1 缺省(mode 省略):旧工具结果先被 L1 折成带 rawRef 的缩减视图,估算已在低水位以下 → level:1,不发摘要请求;
//     原文不在模型视图里(NEEDLE 被省略),会话写了快照(recoverable:true)。
//  M2 mode:'summary':走 L2 —— 历史塌成 [摘要, 收到](手动压缩的既有语义),摘要后附「已执行的工具调用」机器索引,
//     两次 file_read 都在索引里且带 rawRef。
//  M3 下一回合:最新 user 消息旁的恢复索引(105a)不再为空(含摘要索引里的 rawRef);模型凭它调 observation_recall,
//     取回的原文里有 NEEDLE —— 摘要没写的确切值仍能捞回来。
//  M4 摘要过之后立刻再点「压缩」:不调摘要(level:0),历史一字不动 —— 修前把 [摘要, 收到] 又摘一遍,转半天、前后一样大;
//  M5 摘要后只聊了一句再压:新增太少,同样 level:0;
//  M6 明确 mode:'summary' 照旧重摘要(强制的路还在)。
const { killOwnTree } = harnessRequire('./lib/kill-own-tree');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { createRunner } = harnessRequire('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = harnessRequire('./lib/fake-openai-provider');
const { getFreePort } = harnessRequire('./free-port.js');

const WB = fs.realpathSync(process.argv[3]);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'sr4-packaged-'));
Object.assign(process.env, harnessRequire('./lib/release-checks').releaseEnvironment(path.join(scratch,'profile'),path.join(scratch,'data')));
for (const key of ['RUYI_SEMANTIC_BACKEND','RUYI_SEMANTIC_GEMMA2_ROOT','RUYI_SEMANTIC_GEMMA2_LOCK_SHA256']) delete process.env[key];
process.env.RUYI_DISABLE_SEMANTIC='0';
const HOME = path.join(os.tmpdir(), 'ruyi-provider-compact-recall');
const WS = path.join(HOME, 'ws');
const NEEDLE = 'NEEDLE-4711-紫藤';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t = createRunner('PROVIDER COMPACT RECALL');
const ok = (cond,label) => { details.checks[label]=!!cond; t.ok(cond,label); };
const FRAME_ID = { id: 'chatcmpl-compact-recall' };
const textOf = m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
const RAWREF = /history:v2:[a-f0-9]{32}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

function bigText(tag) {
  const filler = n => Array.from({ length: n }, (_, i) => `${tag} 第 ${i} 行:普通的填充内容,用来把工具结果撑大到会被缩减的程度。`).join('\n');
  return filler(60) + '\n' + (tag === 'BIG1' ? `关键值是 ${NEEDLE}\n` : '') + filler(60);
}

let summaryRequests = 0;
let recallRef = '';
function handleChat(req) {
  const messages = req.messages || [];
  if (req.body && req.body.stream === false) {
    summaryRequests += 1;
    return textFrames('【目标】读两个文件\n【已确认的决定】无\n【未完成事项】无\n【当前执行状态】已完成:读了 big1 与 big2;正在进行:无;阻塞:无;下一步:无\n【关键文件与上下文】big1.txt、big2.txt', FRAME_ID);
  }
  const last = messages[messages.length - 1] || {};
  const lastUser = [...messages].reverse().find(m => m.role === 'user') || {};
  const userText = textOf(lastUser);
  if(userText.includes('SR4_INDEX')){
    if(last.role!=='tool'){
      const at=userText.indexOf('[Ruyi recovery index');
      currentIndexRefs=at<0?[]:[...new Set(userText.slice(at).match(new RegExp(RAWREF.source,'g'))||[])];
      nextIndex=0;details.history.freshRecoveryIndex={references:currentIndexRefs.length,pagesRead:0,exact:false};
    }else if(last.tool_call_id?.startsWith('sr4_index_')){
      const page=resultOf(last);details.history.freshRecoveryIndex.pagesRead++;
      if(page.ok && textOf(last).includes(NEEDLE)){details.history.freshRecoveryIndex.exact=true;return textFrames('index probe finished',FRAME_ID);}
    }
    if(nextIndex<Math.min(6,currentIndexRefs.length)){
      const i=nextIndex++;
      return toolCallFrames('observation_recall',{rawRef:currentIndexRefs[i],maxChars:60000},'sr4_index_'+i,FRAME_ID);
    }
    return textFrames('index probe finished',FRAME_ID);
  }
  if (/SR4_(MESSAGE|MEANING|RAW|DENY)/.test(userText)) {
    if (last.role === 'tool') {
      const value=resultOf(last);
      if(last.tool_call_id?.startsWith('sr4_meaning_locate_')){
        const target=(value.candidates||[]).find(row=>row.kind==='message' && row.role==='user' && row.snippet.includes(USER_FACT));
        const record={query:meaningQuery,attemptInSameTurn:repeat,toolRoundTripMs:Date.now()-issuedAt,eligibleMessages:value.messageCoverage?.eligibleMessages,scannedFragments:value.messageCoverage?.scannedFragments,toolOk:value.ok===true,toolError:typeof value.error==='string'?value.error:value.error?.code||null,displayStatus:value.messageSemantic?.status||null,displayComplete:value.messageCoverage?.complete||false,
          found:!!target,semanticScore:target?.semanticScore??null,lexicalScore:target?.lexicalScore??null};
        meaningResults.push(record);
        if(target?.semanticScore>0&&!target.lexicalScore)return toolCallFrames('observation_recall',{messageRef:target.messageRef,offset:target.offset,maxChars:1000},'sr4_meaning_page_'+meaningAttempt+'_'+repeat,FRAME_ID);
        if(repeat<3)return issueMeaningQuery();
      }
      if(last.tool_call_id?.startsWith('sr4_meaning_page_')){
        const record=meaningResults.at(-1);record.exact=value.ok===true && value.content?.includes(USER_FACT)===true;
        record.referenceSha256=value.messageRef?hash(value.messageRef):null;
        if(repeat<3)return issueMeaningQuery();
      }
      if(last.tool_call_id === 'sr4_locate') {
        userMessageQuery=value;
        const hit=(value.candidates||[]).find(row=>row.kind==='message' && row.role==='user' && row.snippet.includes(USER_FACT));
        details.model={snapshot:value.semantic||null,display:value.messageSemantic||null,index:value.messageIndexCoverage?.semantic||null,coverage:value.messageCoverage||null,queryError:value.error||null};
        if(hit){details.model.hit={role:hit.role,kind:hit.kind,rankScore:hit.rankScore,lexicalScore:hit.lexicalScore,semanticScore:hit.semanticScore}; messageRef=hit.messageRef;return toolCallFrames('observation_recall',{messageRef,offset:hit.offset,maxChars:1000},'sr4_page',FRAME_ID);}
      }
      if (last.tool_call_id==='sr4_page') details.history.messagePage={ok:value.ok,exact:value.content?.includes(USER_FACT)===true,coordinate:value.coordinate};
      if (last.tool_call_id==='sr4_raw') details.history.rawPage={ok:value.ok,exact:textOf(last).includes(NEEDLE),refKind:'history:v2'};
      if (last.tool_call_id.startsWith('sr4_deny_')) {
        const forbidden=textOf(last).includes(NEEDLE)||textOf(last).includes(USER_FACT);
        details.history[last.tool_call_id]={denied:!value.ok&&!forbidden,error:typeof value.error==='string'?value.error:String(value.error?.code||value.code||''),returnedOriginal:forbidden};
      }
      return textFrames('probe finished', FRAME_ID);
    }
    if(userText.includes('SR4_MEANING')) return issueMeaningQuery();
    if(userText.includes('SR4_MESSAGE')) return toolCallFrames('observation_recall',{query:'amber suitcase ledger',maxChars:8000},'sr4_locate',FRAME_ID);
    if(userText.includes('SR4_DENY_MESSAGE')) return toolCallFrames('observation_recall',{messageRef,maxChars:1000},'sr4_deny_message',FRAME_ID);
    if(userText.includes('SR4_DENY_RAW')) return toolCallFrames('observation_recall',{rawRef:originalRawRef,maxChars:60000},'sr4_deny_raw',FRAME_ID);
    if(userText.includes('SR4_RAW')) return toolCallFrames('observation_recall',{rawRef:originalRawRef,maxChars:60000},'sr4_raw',FRAME_ID);
  }
  if (last.role === 'tool') {
    if (last.tool_call_id === 'call_recall') return textFrames('RECALLED', FRAME_ID);
    return textFrames('读完了。', FRAME_ID);
  }
  if (userText.includes('CMD_READ1')) return toolCallFrames('file_read', { path: path.join(WS, 'big1.txt') }, 'call_read1', FRAME_ID);
  if (userText.includes('CMD_READ2')) return toolCallFrames('file_read', { path: path.join(WS, 'big2.txt') }, 'call_read2', FRAME_ID);
  if (userText.includes('CMD_RECALL')) {
    const idx = userText.indexOf('[Ruyi recovery index');
    const refs = idx >= 0 ? (userText.slice(idx).match(new RegExp(RAWREF.source, 'g')) || []) : [];
    recallRef = refs[0] || '';
    if (recallRef) return toolCallFrames('observation_recall', { rawRef: recallRef, maxChars: 60000 }, 'call_recall', FRAME_ID);
    return textFrames('NO_INDEX', FRAME_ID);
  }
  return textFrames('好的。', FRAME_ID);
}

let WP = 0;
function request(method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const raw = body == null ? '' : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: WP, path: route, method, timeout: 30000, headers: { ...headers, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(b); } });
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('request timeout')); });
    if (raw) req.write(raw); req.end();
  });
}
function streamChat(body) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body); const events = []; let buf = '';
    const req = http.request({ host: '127.0.0.1', port: WP, path: '/api/chat/stream', method: 'POST', timeout: 30000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
      res.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) try { events.push(JSON.parse(line)); } catch {} } });
      res.on('end', () => resolve(events));
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('chat timeout')); }); req.write(raw); req.end();
  });
}

(async () => {
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(WS, { recursive: true });
  fs.writeFileSync(path.join(WS, 'big1.txt'), bigText('BIG1'), 'utf8');
  fs.writeFileSync(path.join(WS, 'big2.txt'), bigText('BIG2'), 'utf8');
  const fake = await startFakeProvider({ handler: handleChat });
  WP = await getFreePort();
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 9, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: WS,
    semanticRetrievalV1: true, runtimeObservationReducerV1: true, runtimeObservationRecallV1: true,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }], activeProvider: 'fake',
  }));
  const wb = cp.spawn(path.join(WB,'Ruyi.exe'), ['serve', '--port', String(WP)], { cwd: WB, windowsHide: true, env: { ...process.env, RUYI_HOME: HOME,WIN_CLAUDE_WORKBENCH_HOME:HOME } });
  wb.stderr.on('data', d => String(d).trim() && console.log('[wb!] ' + String(d).trim()));
  try {
    let healthy = false; for (let i = 0; i < 300 && !healthy; i++) { await sleep(120); healthy = !!(await request('GET', '/health').catch(() => null)); }
    ok(healthy, 'workbench starts');
    const html = await request('GET', '/');
    const token = (String(html).match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1];
    const auth = { 'x-wcw-token': token };
    const created = await request('POST', '/api/sessions', { title: 'compact recall', cwd: WS }, auth);
    const sid = created && created.session && created.session.id;
    ok(!!sid, 'session created');
    for (const msg of ['CMD_READ1 读第一个文件。 '+USER_FACT, 'CMD_READ2 读第二个文件', 'CMD_CHAT 随便聊一句']) {
      const ev = await streamChat({ sessionId: sid, message: msg, cwd: WS });
      ok(ev.some(e => e.type === 'result' && e.ok === true), `turn ok: ${msg.split(' ')[0]}`);
    }
    const loadHistory = async () => { const r = await request('GET', `/api/sessions/${encodeURIComponent(sid)}`, null, auth); return (r && r.session && r.session.providerHistory) || []; };
    const before = await loadHistory();
    ok(before.some(m => m.role === 'tool' && textOf(m).includes(NEEDLE)), 'precondition: the raw file_read result (with the needle) is in providerHistory');

    // ── M1 缺省:L1 够了就停 ──
    const r1 = await request('POST', '/api/provider/compact', { sessionId: sid });
    ok(r1 && r1.ok === true && r1.level === 1, `M1 manual compact stops at L1 when it is enough (got level=${r1 && r1.level}, err=${r1 && JSON.stringify(r1.error)})`);
    ok(r1 && r1.evaporated >= 1 && r1.afterTokens < r1.beforeTokens, 'M1 L1 really shrank the estimate');
    ok(r1 && r1.recoverable === true, 'M1 a snapshot was written, the folded outputs are recoverable');
    ok(summaryRequests === 0, 'M1 no summary request was sent to the provider');
    const h1 = await loadHistory();
    // 缩减视图两种形状:文本工具结果是 `[Ruyi observation reduced …]` 头,JSON 工具结果是带 `_ruyiObservation` 键的对象。
    const reduced = h1.filter(m => m.role === 'tool' && (textOf(m).includes('[Ruyi observation reduced') || textOf(m).includes('"_ruyiObservation"')));
    ok(reduced.length >= 1 && reduced.every(m => RAWREF.test(textOf(m))), 'M1 old tool results became reduced views carrying a rawRef');
    ok(!h1.some(m => m.role === 'tool' && textOf(m).includes(NEEDLE)), 'M1 the needle is no longer in the model-visible history');

    // ── M2 mode:'summary':L2 + 工具索引 ──
    const r2 = await request('POST', '/api/provider/compact', { sessionId: sid, mode: 'summary' });
    ok(r2 && r2.ok === true && r2.level === 2, `M2 mode:summary runs the L2 summary (got level=${r2 && r2.level})`);
    ok(summaryRequests >= 1, 'M2 the summary model was called');
    const h2 = await loadHistory();
    ok(h2.length === 2 && h2[0].role === 'user' && h2[1].role === 'assistant', 'M2 manual L2 still collapses to [summary, ack]');
    const head = textOf(h2[0] || {});
    const indexAt = head.indexOf('【已执行的工具调用');
    ok(indexAt >= 0, 'M2 the summary carries the machine-built tool-call index');
    const indexLines = indexAt >= 0 ? head.slice(indexAt).split('\n').filter(l => l.startsWith('- ')) : [];
    ok(indexLines.filter(l => l.includes('file_read') && RAWREF.test(l)).length === 2, 'M2 both file_read calls are indexed with a rawRef');
    ok(indexLines.some(l => l.includes('big1.txt')), 'M2 index lines name the call arguments (path)');
    ok(/observation_recall/.test(head.slice(indexAt)) && /scratchpad_write/.test(head.slice(indexAt)), 'M2 index footer tells the model how to recall and to pin facts in the scratchpad');

    // ── M4 / M5 摘要过之后再点「压缩」:新增太少就不调摘要(2026-10 用户报「压完再压,转半天、结果没压」——
    //    修前把 [摘要, 收到] 又交给摘要模型摘一遍,前后一样大)──
    const s4 = summaryRequests;
    const r4 = await request('POST', '/api/provider/compact', { sessionId: sid });
    ok(r4 && r4.ok === true && r4.level === 0 && r4.nothingToCompact === true, `M4 compacting again right after a summary is a no-op (got ${JSON.stringify(r4)})`);
    ok(summaryRequests === s4, 'M4 no summary request was sent');
    ok(JSON.stringify(await loadHistory()) === JSON.stringify(h2), 'M4 the history is untouched');
    ok(r4 && r4.beforeTokens === r4.afterTokens && Number.isFinite(r4.freshTokens), 'M4 the reply carries the numbers the toast shows (fresh / before = after)');
    const ev5 = await streamChat({ sessionId: sid, message: 'CMD_CHAT 随便再聊一句', cwd: WS });
    ok(ev5.some(e => e.type === 'result' && e.ok === true), 'M5 one more chat turn ok');
    const r5 = await request('POST', '/api/provider/compact', { sessionId: sid });
    ok(r5 && r5.ok === true && r5.level === 0 && summaryRequests === s4, `M5 a short chat after the summary still is not worth a summary call (got level=${r5 && r5.level})`);
    const h5 = await loadHistory();
    ok(h5.length === 4 && textOf(h5[0]) === textOf(h2[0]), 'M5 the summary and the new turn are kept as they are');

    // ── M3 下一回合:恢复索引不空,模型捞回原文 ──
    const ev3 = await streamChat({ sessionId: sid, message: 'CMD_RECALL 刚才第一个文件里的关键值是多少?', cwd: WS });
    ok(ev3.some(e => e.type === 'result' && e.ok === true), 'M3 recall turn ok');
    ok(RAWREF.test(recallRef), 'M3 the recovery index next to the newest user message lists a rawRef after L2');
    const recallResult = fake.requests.map(r => (r.messages || []).find(m => m.role === 'tool' && m.tool_call_id === 'call_recall')).filter(Boolean).pop();
    ok(!!recallResult && textOf(recallResult).includes(NEEDLE), 'M3 observation_recall returned the original output with the needle');

    // ── M6 明确要重摘要(mode:'summary')不受上面那道门管 ──
    originalRawRef=recallRef;
    const s6 = summaryRequests;
    const r6 = await request('POST', '/api/provider/compact', { sessionId: sid, mode: 'summary' });
    ok(r6 && r6.ok === true && r6.level === 2 && summaryRequests > s6, `M6 mode:summary still re-summarizes on request (got level=${r6 && r6.level})`);
    // Force two adjacent L2 summaries and preserve the response from each actual HTTP call.
    const newOriginal=await streamChat({sessionId:sid,message:'CMD_READ2 read the second file again.',cwd:WS});
    ok(newOriginal.some(e=>e.type==='result'&&e.ok),'new committed tool output between the two full summaries');
    const summariesBefore = summaryRequests;
    const r7 = await request('POST','/api/provider/compact',{sessionId:sid,mode:'summary'},auth);
    details.history.compactions = [r1,r2,r6,r7].map(r=>({level:r?.level,ok:r?.ok,recoverable:r?.recoverable,beforeTokens:r?.beforeTokens,afterTokens:r?.afterTokens}));
    details.history.summaryCalls = summaryRequests;
    ok(r6?.level===2 && r7?.level===2 && r7.ok && summaryRequests>summariesBefore && r6.afterTokens<r6.beforeTokens && r7.afterTokens<r7.beforeTokens,'both successive full L2 compactions reduce committed history');
    const compacted=await loadHistory();
    ok(compacted.length===2 && !JSON.stringify(compacted).includes(USER_FACT) && !JSON.stringify(compacted).includes(NEEDLE),'neither test fact is in the model-facing summary');
    const turn = async (sid,cmd) => {const ev=await streamChat({sessionId:sid,message:cmd,cwd:WS});ok(ev.some(e=>e.type==='result'&&e.ok),cmd+' turn completed');};
    const warmStart=Date.now();
    for(let i=0;i<55&&Date.now()-warmStart<150000;i++) {
      const warm=await request('GET','/api/sessions/search?q='+encodeURIComponent('amber suitcase ledger')+'&limit=4',null,auth);
      details.warm={attempts:i+1,elapsedMs:Date.now()-warmStart,status:warm?.semantic?.status,coverage:warm?.semantic?.coverage,policy:warm?.semantic?.admission?.policyId};
      if(details.warm.status==='ready'&&details.warm.coverage==='complete') break;
      await sleep(350);
    }
    ok(details.warm.status==='ready'&&details.warm.coverage==='complete','bundled model ready with complete retrieval before SR4 recall');
    await turn(sid,'SR4_INDEX');
    await turn(sid,'SR4_RAW');
    ok(details.history.rawPage?.ok && details.history.rawPage.exact,'the original tool snapshot can still be read after consecutive L2 summaries');
    for(let attempt=0;attempt<5;attempt++) {
      await turn(sid,'SR4_MESSAGE');
      if(messageRef&&details.model.display?.status==='ready')break;
      await sleep(500);
    }
    ok(details.model.display?.status==='ready','real model completed the same-session display message search');
    ok(!!userMessageQuery?.ok && /^message:v2:/.test(messageRef) && details.history.messagePage?.ok && details.history.messagePage.exact,'locate and reopen the original user message by its typed reference after consecutive L2 summaries');
    const specBytes=fs.readFileSync(process.argv[5]||path.join(path.dirname(artifact),'meaning-fixtures.json'));
    const spec=JSON.parse(specBytes);
    if(hash(specBytes)!=='591b11b595a7c614ef775e0119018a3497eb9c0f6c521d90e8d9bc1c0f1ee32a'||spec.source!==USER_FACT)throw Error('unrecognized fixed fixture');
    details.fixedFixtureSha256=hash(specBytes);
    for (const query of spec.queries) {
      meaningQuery=query;
      meaningAttempt++; repeat=0; await turn(sid,'SR4_MEANING_'+meaningAttempt);
      const result=meaningResults.at(-1);
      if(!result||result.query!==query)meaningResults.push({query,found:false,status:'missing the tool result'});
    }
    details.meaningResults=meaningResults;
    ok(meaningResults.length===3*spec.queries.length && meaningResults.every((row,i)=>row.query===spec.queries[Math.floor(i/3)] && row.toolOk===true),'complete prespecified natural question matrix executed in order');
    details.history.referenceDigests={raw:originalRawRef?hash(originalRawRef):null,message:messageRef?hash(messageRef):null};
    const other=await request('POST','/api/sessions',{title:'second synthetic session',cwd:WS},auth);
    if(messageRef) await turn(other.session.id,'SR4_DENY_MESSAGE');
    if(originalRawRef) await turn(other.session.id,'SR4_DENY_RAW');
    ok(details.history.sr4_deny_message?.denied===true && details.history.sr4_deny_raw?.denied===true,'second real provider session is refused both authenticated reference types');
  } catch (e) {
    t.fail('fatal: ' + (e && e.stack || e));
  } finally {
    details.executableSha256=hash(fs.readFileSync(path.join(WB,'Ruyi.exe')));
    details.serverSha256=hash(fs.readFileSync(path.join(WB,'app/server.js')));
    details.portableLockSha256=hash(fs.readFileSync(path.join(WB,'resources/gemma2/portable-lock.json')));
    fs.writeFileSync(artifact,JSON.stringify(details,null,2)+'\n');
    try { killOwnTree(wb); } catch {}
    await fake.close();
  }
  t.done({ exit: true });
})().catch(e => { console.error(e); process.exit(2); });
