'use strict';
// Development control: query two different facts about the same saved conversation.
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {getFreePort} = require('../free-port');
const {killOwnTree} = require('../lib/kill-own-tree');
const delay = ms => new Promise(r => setTimeout(r,ms));
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// Each question names its supporting message and the exact public value it must disclose.
const mixedCases = [
  { notes:['市集摊位的地址还没确定。布置时间已经敲定为周六清晨。','市集摊位的地点已经敲定在北面草坪。撤场时间尚未确认。'],
    questions:[['市集摊位的布置时间定在什么时候？',0,'周六清晨'],['市集摊位的地点定在哪里？',1,'北面草坪']] },
  { notes:['胶片展的票价确定为十八元，开幕地点尚未确认。','胶片展的开幕地点定为松木大厅，团体票价尚未确认。'],
    questions:[['胶片展的普通票价是多少？',0,'十八元'],['胶片展的开幕地点在哪里？',1,'松木大厅']] },
  { notes:['展柜交接记录：底板用桦木，柜门的材料没有记录。','展柜交接记录：门板已确定用亚克力，顶板材料待定。'],
    questions:[['展柜的门板用什么材料？',1,'亚克力'],['展柜的底板用什么材料？',0,'桦木']] },
  { notes:['工作坊的接驳车在榆树桥停靠，返程时间待定。','工作坊的返程车定在傍晚六点，司机姓名待确认。'],
    questions:[['工作坊接驳车在哪里停靠？',0,'榆树桥'],['工作坊的返程时间是什么时候？',1,'傍晚六点']] },
  { notes:['The venue for the supper is confirmed as Amber Hall. The menu is still pending.','The main course for the supper is mushroom pie. The price is unconfirmed.'],
    questions:[['Where is the supper being held?',0,'Amber Hall'],['What is the main course for the supper?',1,'mushroom pie']] },
  { notes:['The garden delivery contains twelve chairs. The bench count is unknown.','The garden delivery contains four benches. Table delivery is unconfirmed.'],
    questions:[['How many benches are in the garden delivery?',1,'four benches'],['How many chairs are in the garden delivery?',0,'twelve chairs']] },
  { notes:['The archive reading room opens on Thursday. Its floor number is not recorded.','The archive reading room is on the third floor. Weekend hours are still pending.'],
    questions:[['Which floor is the archive reading room on?',1,'third floor'],['When does the archive reading room open?',0,'Thursday']] },
  { notes:['The bicycle clinic meets at the stone fountain. The start time is unknown.','The bicycle clinic starts at noon. The instructor is not yet confirmed.'],
    questions:[['Where does the bicycle clinic meet?',0,'stone fountain'],['When does the bicycle clinic start?',1,'noon']] }
];

async function main(pkgPath, output, mode = 'node', protocolPath) {
  assert.ok(pkgPath && output && ['node','exe'].includes(mode));
  let cases = mixedCases, fixtureSha256;
  if (protocolPath) {
    const protocol = JSON.parse(fs.readFileSync(protocolPath,'utf8'));
    const bytes = fs.readFileSync(path.join(path.dirname(protocolPath),protocol.fixtureFile));
    fixtureSha256 = sha(bytes);
    assert.equal(fixtureSha256,protocol.fixtureSha256);
    cases = JSON.parse(bytes);
    assert.equal(cases.length,protocol.sessions);
    assert.equal(cases.reduce((sum,entry)=>sum+entry.questions.length,0),protocol.queries);
  }
  const pkg = fs.realpathSync(pkgPath), home = fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-mixed-state-'));
  const sessions = path.join(home,'sessions');
  fs.mkdirSync(sessions);
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({configSchema:6,version:'1.0.0',autoImportClaudeCodeMcp:false}));
  const date = '2026-10-01T00:00:00Z';
  for (const [i,{notes}] of cases.entries()) {
    const id='probe-'+i;
    fs.writeFileSync(path.join(sessions,id+'.json'),JSON.stringify({id,storageVersion:2,title:'',summary:'',cwd:'',createdAt:date,updatedAt:date,turnSeq:2,messageCount:2,providerHistoryCount:0,messages:[],providerHistory:[]}));
    fs.writeFileSync(path.join(sessions,id+'.messages.ndjson'),notes.map((content,n) =>
      JSON.stringify({id:'m'+n,role:'user',content,turnSeq:n+1,createdAt:date})).join('\n')+'\n');
  }
  const port = await getFreePort(), url='http://127.0.0.1:'+port;
  const env = {...process.env, RUYI_HOME:home, WIN_CLAUDE_WORKBENCH_HOME:home, HOME:home, USERPROFILE:home,
    CLAUDE_CONFIG_DIR:path.join(home,'.claude'), KIMI_CODE_HOME:path.join(home,'.kimi'), WCW_NO_BROWSER:'1', PORT:String(port), RUYI_DISABLE_SEMANTIC:'0'};
  delete env.RUYI_SEMANTIC_GEMMA2_ROOT;
  delete env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
  const server = path.join(pkg,'app/server.js');
  const binary=path.join(pkg,mode==='node'?'runtime/node/node.exe':'Ruyi.exe');
  const child = spawn(binary,mode==='node'?[server]:['serve'],{cwd:pkg,env,windowsHide:true,stdio:'ignore'});
  const closed=once(child,'close');
  const fetchJson = async (route, options) => {
    const res=await fetch(url+route,{...options,signal:AbortSignal.timeout(15000)});
    assert.equal(res.status,200);return res.json();
  };
  try {
    let started=false;
    const deadline=Date.now()+60000;
    while(Date.now()<deadline && child.exitCode===null) {
      try {await fetchJson('/health'); started=true;break;} catch {await delay(150);}
    }
    assert.ok(started,'package service start');
    const {token}=await fetchJson('/api/bootstrap',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.ok(token);
    const search=q=>fetchJson('/api/sessions/search?q='+encodeURIComponent(q),{headers:{'x-wcw-token':token}});
    const until=Date.now()+90000;
    let ready;
    do {
      ready=await search('maintenance inspection notes');
      if(ready.semantic?.coverage==='complete' && ready.semantic.status==='ready') break;
      await delay(200);
    } while(Date.now()<until);
    assert.equal(ready.semantic?.coverage,'complete');
    const rows=[];
    for (const [i,entry] of cases.entries()) {
      for (const [q,n,term,status,direction] of entry.questions) {
        const start=performance.now(), r=await search(q), ms=performance.now()-start;
        assert.ok(r.ok && Array.isArray(r.results));
        const top=r.results.slice(0,5), hit=top.find(h=>h.id==='probe-'+i);
        assert.equal(new Set(top.map(h=>h.id)).size,top.length,'unexpected duplicate session');
        rows.push({case:i,expectedMessage:n,complete:r.semantic?.coverage==='complete',sessionFound:!!hit,
          messageId:hit?.reference?.messageId ?? null, valueFound:!!hit?.snippet?.includes(term),ms,
          ...(protocolPath ? {status,direction} : {})});
      }
    }
    const correct=row=>(!protocolPath || row.complete) && row.messageId==='m'+row.expectedMessage && row.valueFound;
    const summary={complete:rows.filter(r=>r.complete).length,sessions:rows.filter(r=>r.sessionFound).length,
      correctCitations:rows.filter(correct).length,bothAttributes:cases.filter((_,i)=>rows.filter(r=>r.case===i).every(correct)).length};
    if (protocolPath) {
      const by = key => Object.fromEntries([...new Set(rows.map(row=>row[key]))].map(value=>{
        const group=rows.filter(row=>row[key]===value);
        return [value,{total:group.length,correct:group.filter(correct).length}];
      }));
      summary.byStatus=by('status');
      summary.byDirection=by('direction');
      const intentKeys=new Set(rows.map(row=>row.case+'/'+row.expectedMessage));
      summary.bothLanguagesOfIntent=[...intentKeys].filter(key=>rows.filter(r=>r.case+'/'+r.expectedMessage===key).every(correct)).length;
    }
    fs.writeFileSync(output,JSON.stringify({mode,serverSha256:sha(fs.readFileSync(server)),binarySha256:sha(fs.readFileSync(binary)),casesSha256:sha(JSON.stringify(cases)),fixtureSha256,summary,rows},null,2)+'\n',{flag:'wx'});
    console.log(summary);
  } finally {
    if(child.exitCode===null && child.pid)killOwnTree(child);
    await closed;
    fs.rmSync(home,{recursive:true,force:true});
  }
}
main(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
