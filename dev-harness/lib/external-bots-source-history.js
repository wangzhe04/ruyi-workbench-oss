'use strict';
// Exact historical source is test data, never a runtime downgrade or a service import.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'../..'),src=()=>fs.readFileSync(path.join(repo,'ruyi-workbench/app/src/13w-external-bots.js'),'utf8'),hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const replyRetryContracts=require('../fixtures/external-bots-retry/contracts.json');
// 151 phase 4 (4B, 150 P17): the reply clip that keeps privacy references whole is the newest layer.
function beforePrivacyReplyClip(value) {
  const history=require('../fixtures/external-bots-privacy/reply-clip-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeHumanDecisions(value) {
  value=beforePrivacyReplyClip(value);
  const history=require('../fixtures/external-bots-remote-actions/human-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeReadonlyIngress(value) {
  value=beforeHumanDecisions(value);
  const history=require('../fixtures/external-bots-remote-actions/readonly-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeRemoteViews(value) {
  value=beforeReadonlyIngress(value);
  const history=require('../fixtures/external-bots-remote-actions/views-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeRemoteActionClosure(value) {
  value=beforeRemoteViews(value);
  const history=require('../fixtures/external-bots-remote-actions/closure-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeRemoteActions(value) {
  value=beforeRemoteActionClosure(value);
  const history=require('../fixtures/external-bots-remote-actions/history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeFeedbackWake(value) {
  const history=require('../fixtures/external-bots-progress/deferred-wake-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeProgressDelivery(value) {
  const history=require('../fixtures/external-bots-progress/delivery-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeProgress(value) {
  value=beforeRemoteActions(value);
  value=beforeFeedbackWake(value);
  const history=require('../fixtures/external-bots-progress/history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeRetention(value) {
  value=beforeProgress(value);
  const history=require('../fixtures/external-bots-retention/history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeCollaborationAuth(value) {
  // 3.2.1: the clean-up of many threads at once needs the token from every caller. One row with its comment, before the prefix.
  if (hash(value)==='9d6a84f3e1caedeba136af18d342cc2c5d6341b9473dae12c879dbddcc5f9ceb') {
    const rows=value.match(/  \/\/ Clears many threads at once[^\n]*\n  \{ m: 'POST', p: '\/api\/sessions\/bulk-delete', auth: 'token' \},\n/);
    assert.ok(rows);value=value.replace(rows[0],()=>'');
    assert.equal(hash(value),'4595fe78a025dcbffebac5efe2338d59a1c32af15dfdf00b671788949ede7fc1');
  }
  // 3.2 added one row for the words of a person to a thread. The row of 3.1 for the same (/api/steward/relay) stays for one version.
  if (hash(value)==='4595fe78a025dcbffebac5efe2338d59a1c32af15dfdf00b671788949ede7fc1') {
    const rows=value.match(/  \/\/ 3\.2:两个视角发话[^\n]*\n  \{ m: 'POST', p: '\/api\/chat\/say', auth: 'token' \},\n/);
    assert.ok(rows);value=value.replace(rows[0],()=>'');
    assert.equal(hash(value),'2d298c6b088e8c5626c64acdddecfd0670ef6a1eaee4315da28d438739db1d16');
  }
  // 3.2 added its seven token rows for backup and restore together, at the head of the table.
  if (hash(value)==='2d298c6b088e8c5626c64acdddecfd0670ef6a1eaee4315da28d438739db1d16') {
    const rows=value.match(/  \/\/ 3\.2:备份[^\n]*\n(?:  \{ m: '[A-Z]+', p: '\/api\/data-backup\/[a-z-]+', auth: 'token' \},\n){7}/);
    assert.ok(rows);value=value.replace(rows[0],()=>'');
    assert.equal(hash(value),'3eb52560e73c6547a02e805a3eeee621ea050bf8173720cbdebb6dcf2cb5a238');
  }
  // Historical fixture only: undo the removal of the single retired GET before replaying older changes.
  if (hash(value)==='3eb52560e73c6547a02e805a3eeee621ea050bf8173720cbdebb6dcf2cb5a238') {
    const anchor="  // 116h(27 号文 §3.1 116h 行 / §8.10):线程间仲裁的只读状态与插队。";
    assert.equal(value.split(anchor).length,2);
    value=value.replace(anchor,"  // 第116波116-pre(27号文§8.12/§11.1第3项/§11.3): 递话预判 — 只读、零模型、不写盘,内容敏感度同上\n  // (透出线程标题/最后一句原话),一律 token 级(不给 token-browser)。\n  { m: 'GET', p: '/api/steward/preroute', auth: 'token' },\n"+anchor);
    assert.equal(hash(value),'17d6124deabf2c3529dca81f0a56eaff2dcc7041864aaa2313f92d28355235e1');
  }
  // HyperLink project queries and media reads were added together after
  // collaboration. Reduce only the complete reviewed token-only registry.
  if (hash(value)==='17d6124deabf2c3529dca81f0a56eaff2dcc7041864aaa2313f92d28355235e1') {
    const rows=["  { m: 'POST', p: '/api/hyperlink/project', auth: 'token' },",
      "  { m: 'POST', p: '/api/hyperlink/preview', auth: 'token' },",
      "  { m: 'POST', p: '/api/hyperlink/master', auth: 'token' },"].join('\n')+'\n';
    assert.equal(value.split(rows).length,2);
    value=value.replace(rows,'');
    assert.equal(hash(value),'a564b5e33330bf7b5035162e455127c307a7080055c5c4165e45b0797c24c571');
  }
  // Both collaboration POSTs entered the same registry together. Only that
  // complete revision can be reduced to the preceding image-auth registry.
  if (hash(value) !== 'a564b5e33330bf7b5035162e455127c307a7080055c5c4165e45b0797c24c571') return value;
  const routes = ["  { m: 'POST', p: '/api/session/thread-batch', auth: 'token' },",
    "  { m: 'POST', p: '/api/session/workspace-group', auth: 'token' },"].join('\n') + '\n';
  assert.equal(value.split(routes).length,2);
  const previous = value.replace(routes,'');
  assert.equal(hash(previous),'58f3366cf7caad7257058c6d00a99da6b6acc41e8b657ddd4cd4c1717a349d4e');
  return previous;
}
function beforeMediaImageAuth(value) {
  value=beforeCollaborationAuth(value);
  const history=require('../fixtures/media-image-auth/history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeThreadRelayAuth(value) {
  const history=require('../fixtures/thread-relay/auth-history.json');
  if(hash(value)!==history.sha256)return value;
  for(const row of [...history.inverseSpans].reverse()){assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);}
  assert.equal(hash(value),history.baseSha256);return value;
}
function beforeRetentionAuth(value) {
  value=beforeMediaImageAuth(value);
  value=beforeThreadRelayAuth(value);
  const {auth}=require('../fixtures/external-bots-retention/history.json');
  assert.equal(hash(value),auth.sha256);assert.equal(value.split(auth.rows).length,2);value=value.replace(auth.rows,'');
  assert.equal(hash(value),auth.baseSha256);return value;
}
function historicalSource(version) {
  const history=require('../fixtures/external-bots-cancel/history.json');
  let value=beforeRetention(src());
  if (hash(value) === history.v5?.sha256) {
    for (const row of [...history.v5.inverseSpans].reverse()) {
      assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);
    }
  }
  if (hash(value) === history.v4?.sha256) {
    for (const row of [...history.v4.inverseSpans].reverse()) {
      assert.equal(value.split(row.before).length,2); value=value.replace(row.before,row.after);
    }
  }
  assert.equal(hash(value),history.v3Sha256);
  if (version==='v3') return value;
  for(const row of [...history.v2.inverseSpans].reverse()) {
    assert.equal(value.split(row.before).length,2);value=value.replace(row.before,row.after);
  }
  assert.equal(crypto.createHash('sha256').update(value).digest('hex'),history.v2.sha256);
  if(version==='v2')return value;
  assert.equal(version,'v1');const lines=value.split('\n');
  for(const row of [...history.v1.inverseHunks].reverse()) {
    assert.equal(lines.slice(row.start,row.start+row.before.length).join('\n'),row.before.join('\n'));
    lines.splice(row.start,row.before.length,...row.after);
  }
  value=lines.join('\n');assert.equal(crypto.createHash('sha256').update(value).digest('hex'),history.v1.sha256);return value;
}
function replyRetrySourceV2(value) {
  value=beforeRetention(value);
  if(hash(value)===replyRetryContracts.hint.sha256)for(const row of [...replyRetryContracts.hint.spans].reverse()){assert.equal(value.split(row.after).length,2);value=value.replace(row.after,row.before);}
  assert.equal(hash(value),replyRetryContracts.product.sha256);return value;
}
function retryCoreSource(value=src()) {
  value=replyRetrySourceV2(value);
  for(const row of [...replyRetryContracts.apiSpans].reverse()) {assert.equal(value.split(row.after).length,2);value=value.replace(row.after,row.before);}
  assert.equal(hash(value),replyRetryContracts.product.coreSha256);return value;
}
module.exports={beforePrivacyReplyClip,beforeHumanDecisions,historicalSource,retryCoreSource,replyRetryContracts,replyRetrySourceV2,beforeReadonlyIngress,beforeRemoteViews,beforeRemoteActionClosure,beforeRemoteActions,beforeProgress,beforeProgressDelivery,beforeRetention,beforeRetentionAuth,beforeMediaImageAuth,beforeCollaborationAuth};
