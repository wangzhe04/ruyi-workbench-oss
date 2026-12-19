'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dir = path.resolve(process.argv[2]);
const read = file => fs.readFileSync(path.join(dir, file));
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const counts = read('counts.ndjson'), observations = read('observations.json');
const source = JSON.parse(observations), checks = source.meaningResults;
const events = counts.toString('utf8').trim().split(/\r?\n/).map(JSON.parse);
const full = events.filter(e => e.fragments > 1);
assert.equal(full.length, 9);
assert.equal(checks.length, 9);
const rows = full.map((e, i) => {
  const r = checks[i];
  assert.equal(e.question, 1 + Math.floor(i / 3));
  assert.equal(e.fragments, r.scannedFragments);
  assert.equal(e.status, r.displayStatus);
  return {
    question: e.question, attempt: r.attemptInSameTurn, eligibleFragments: e.fragments,
    scopeEpochChanged: e.epochChanged, scopeRevisionChanged: e.revisionChanged,
    stableWindowOverlap: e.stableWindowOverlap, proofBoundIdentityOverlap: e.identityOverlap,
    cachedDocuments: e.scores[0]?.cachedAtStart ?? null,
    queriesSubmitted: e.queriesSent, documentsSubmitted: e.documentsSent,
    status: e.status, totalAdmissionMs: e.wallMs, exactTypedReferenceRead: r.exact === true,
    semanticScore: r.semanticScore, lexicalScore: r.lexicalScore
  };
});
const sum = key => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
const fixed = JSON.parse(read('bindings.json'));
console.log(JSON.stringify({
  kind: 'sr4-observation-document-reuse-profile', serverSha256: source.serverSha256,
  modelLockSha256: source.portableLockSha256, fixedFixtureSha256: source.fixedFixtureSha256,
  counterSha256: fixed.counterSha256,
  evidence: {'counts.ndjson':digest(counts),'observations.json':digest(observations),'bindings.json':digest(read('bindings.json'))},
  fullPoolCalls: rows.length, fullyReady: rows.filter(r=>r.status==='ready').length,
  exactTypedReferenceReads: rows.filter(r=>r.exactTypedReferenceRead).length,
  representedQuestions: new Set(rows.filter(r=>r.exactTypedReferenceRead).map(r=>r.question)).size,
  documentSubmissions: sum('documentsSubmitted'), cachedDocumentUses: sum('cachedDocuments'),
  rows
}, null, 2));
