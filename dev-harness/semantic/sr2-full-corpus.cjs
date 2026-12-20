'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const corpusHash = 'd9a7f65997772cc247edcbc5e43538282b3ceace044dca289c2cbce2f7e175c4';
const auditHash = '096f3b54990b2d97f2a9c8d20bccb58c01d72f7a60a012a36cc9e9926622ab55';
const expected = {'zh-zh':32, 'en-en':32, 'zh-en':32, 'en-zh':32, 'negative-ood':96};

function readFrozen(file, hash) {
  const bytes = fs.readFileSync(file);
  assert.equal(sha(bytes), hash, 'frozen input digest');
  return JSON.parse(bytes);
}

// The product fixture reads repository source slices as well as the packaged server.
function sourceDigest(directory) {
  const entries = fs.readdirSync(directory,{withFileTypes:true}).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const hashes = [];
  for (const entry of entries) {
    const file = path.join(directory,entry.name);
    if (entry.isDirectory()) hashes.push([entry.name,sourceDigest(file)]);
    else if (/\.(?:js|cjs)$/.test(entry.name)) hashes.push([entry.name,sha(fs.readFileSync(file))]);
  }
  return sha(JSON.stringify(hashes));
}

function prepare(corpus, audit) {
  const {documents, queries} = corpus;
  assert.equal(documents.length, 1000);
  const ids = new Set(documents.map(doc => doc.id));
  assert.equal(ids.size, documents.length);
  assert.ok(documents.every(doc => typeof doc.id === 'string' && doc.id && typeof doc.text === 'string' && doc.text));
  assert.equal(queries.length, 224);
  assert.equal(audit.queryAudit.length, queries.length);
  assert.equal(new Set(queries.map(q => q.text)).size, queries.length);
  const counts = {};
  const labeled = queries.map((q, index) => {
    const entry = audit.queryAudit[index];
    const querySha256 = sha(q.text);
    assert.equal(entry.querySha256, querySha256);
    assert.ok(Object.hasOwn(expected, q.group));
    counts[q.group] = (counts[q.group] || 0) + 1;
    if (q.group === 'negative-ood') {
      assert.equal(q.kind, 'ood');
      assert.deepEqual(q.relevant, []);
    } else {
      assert.equal(q.kind, 'positive');
      assert.equal(q.relevant.length, 1);
      assert.ok(ids.has(q.relevant[0]));
    }
    return {...q, querySha256, category:entry.category};
  });
  assert.deepEqual(counts, expected);
  return {documents, queries:labeled};
}

// Pack forty messages per session. Only the exact message reference earns credit.
function sessions(documents) {
  const batches = [];
  for (let i = 0; i < documents.length; i += 40) {
    const sid = 'S' + String(i / 40).padStart(3, '0');
    const batch = documents.slice(i, i + 40);
    const messages = batch.map((doc, j) => ({role:'user', id:'m'+j, turnSeq:j+1, content:doc.text}));
    batches.push({sid, messages, ids:new Map(messages.map((m, j) => [m.id, batch[j].id]))});
  }
  return batches;
}

function resolveHit(map, result) {
  const ref = result.reference;
  const id = map.get(ref?.sessionId)?.get(ref?.messageId);
  assert.ok(id, 'result missing an exact source message');
  return id;
}

module.exports = {corpusHash, auditHash, readFrozen, sourceDigest, prepare, sessions, resolveHit};
