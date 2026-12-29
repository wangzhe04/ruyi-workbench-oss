'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {fixture} = require('../lib/composer-race-fixture');

const publicRoot = path.resolve(__dirname,'../../ruyi-workbench/app/public');

for (const locale of ['zh-CN','en-US']) {
  test(locale+' chat meta distinguishes preparation, fallback and ready counts',()=>{
    const strings = JSON.parse(fs.readFileSync(path.join(publicRoot,'locales',locale+'.json'),'utf8'));
    const t = (key,params={})=>strings[key].replace(/\{\{(\w+)\}\}/g,(_,name)=>params[name]);
    const memoryCheck = {enabled:true,checked:true,candidateCount:4,matchCount:2,projectMatches:2,globalMatches:0,coreActiveCount:1,ruleFillCount:1};
    // 回合开头那条 meta：写进调试面板的几行里，最后是记忆这一行。
    const said = [], {runtime} = fixture({t,appendToolOutput:text=>said.push(text)});
    const hear = (check,live) => runtime.followed.handleStreamLine(JSON.stringify({type:'meta',engine:'openai',command:'c',cwd:'d',model:'m',permissionMode:'p',memoryCheck:check}),live,null,'A');
    const render = semantic => { hear({...memoryCheck,semantic},null); return said.at(-1).split(t('chat.meta.modelPermission',{model:'m',permission:'p'}))[1]; };
    // 151 阶段 1D：memoryCheck 还挂到本回合 live 上（消息尾标的数据源）；无 live 时不挂。
    const live = {};
    hear(memoryCheck,live);
    assert.deepEqual({...live.memoryCheck}, memoryCheck, 'the live turn keeps the memory check for the message badge');
    const expectedCounts = t('memory.check.done',{candidates:4,matches:2,project:2,global:0})
      + t('memory.check.core',{core:1}) + t('memory.check.fill',{fill:1});
    assert.equal(render({status:'ready'}),'\n'+expectedCounts);
    assert.equal(render({status:'loading',fallback:{reason:'loading'}}),'\n'+expectedCounts+'\n'+t('memory.check.semanticPreparing'));
    for (const reason of ['timeout','overloaded','partial','truncated']) {
      assert.equal(render({status:reason,fallback:{reason}}),'\n'+expectedCounts+'\n'+t('memory.check.semanticFallback'));
    }
    // 150 号文 S1/S11:语义运行时不可用与 stale 重算各有自己的回执,不再混进「重排未完成」。
    assert.equal(render({status:'unavailable',fallback:{reason:'unavailable'}}),'\n'+expectedCounts+'\n'+t('memory.check.semanticUnavailable'));
    assert.equal(render({status:'stale',fallback:{reason:'stale'}}),'\n'+expectedCounts+'\n'+t('memory.check.staleRecovered'));
    assert.notEqual(t('memory.check.semanticUnavailable'),t('memory.check.semanticFallback'));
  });
}
