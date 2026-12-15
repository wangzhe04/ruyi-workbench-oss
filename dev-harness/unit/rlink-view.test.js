'use strict';
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { loadServerInternals } = require('../lib/server-internals');
const root = path.resolve(__dirname, '../../ruyi-workbench/app/public');
const schema = 'ruyi.hyperlink.v1';

test('summary uses localized labels, preserves uncertainty and does not render arbitrary component content', async () => {
  const { hyperlinkSummary } = await import(pathToFileURL(path.join(root,'js/chat-render-primitives.js')).href);
  for (const locale of ['zh-CN','en-US']) {
    const labels = JSON.parse(fs.readFileSync(path.join(root,'locales',locale+'.json'),'utf8'));
    const t = (id,args) => labels[id].replace(/{{(\w+)}}/g,(_,x)=>args[x]);
    const rlink={schema,profile:'motion',state:'done',artifacts:[{role:'master',type:'motion.clip',joints:77,frames:108,
      fidelity:'contains_estimated_pose'}],seams:[{startFrame:48,endExclusive:60}],delivery:'ue_package_only',
      checks:[{name:'seam_sliding',status:'inconclusive'}],untrusted:'<untrusted>'};
    const lines = hyperlinkSummary('toolbox_kimodo__motion_compose',{ok:true,rlink},t);
    assert(lines.includes(labels['hyperlink.package']));
    assert(lines.includes(labels['hyperlink.estimated']));
    assert(lines.includes(labels['hyperlink.contact']));
    assert(lines.some(l=>l.includes('48')&&l.includes('59')));
    assert(!lines.join('').includes('<untrusted>'));
    const revised=hyperlinkSummary('hyperlink',{ok:true,receipt:{...rlink,quality:{passed:true,attempts:[{},{}]},
      replaceRange:{generatedFrames:30,preservedFrames:78}}},t);
    assert(revised.some(s=>s.includes('30')&&s.includes('78')));
    assert(revised.some(s=>s.includes('2')));
    const editor=hyperlinkSummary('toolbox_kimodo__motion_editor_import',{ok:true,rlink:{...rlink,
      delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:85,asset:'<script>'}}},t);
    assert(editor.some(s=>s.includes('85'))&&!editor.join('').includes('<script>'));
    const graph=hyperlinkSummary('hyperlink',{ok:true,schema,nodeCount:6,edgeCount:9},t);
    assert(graph[0].includes('6')&&graph[0].includes('9'));
    assert.equal(hyperlinkSummary('unrelated',{ok:true,rlink},t).length,0);
    assert.equal(hyperlinkSummary('audio_transcribe',{ok:true,rlink:{schema,profile:'asr',timeline:{precision:'unavailable'}}},t)[0],labels['hyperlink.noTiming']);
  }
});
test('local compute is shared between heavy operations, never blocks status or cancel', () => {
  const {inferToolResources}=loadServerInternals(['inferToolResources']);
  const has=(name,bridge,config)=>inferToolResources(name,{},bridge,process.cwd(),'exec',config).some(s=>s.key==='toolbox-compute');
  const motion=toolName=>has('toolbox_kimodo__'+toolName,{toolName,serverId:'toolbox-kimodo'});
  assert(motion('kimodo_generate') && motion('motion_compose'));
  assert(!motion('kimodo_cancel') && !motion('kimodo_status'));
  assert(has('audio_transcribe',null,{asrProviderId:'toolbox-asr-shim'}));
  assert(!has('audio_transcribe',null,{asrProviderId:'other'}));
});
