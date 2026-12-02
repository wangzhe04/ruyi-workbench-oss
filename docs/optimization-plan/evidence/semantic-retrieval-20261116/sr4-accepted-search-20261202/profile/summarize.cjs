'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

// First-run receipts are immutable. Print recomputed JSON to stdout for both first-run and replay directories.
const dir = path.resolve(process.argv[2] || __dirname);
const read = name => fs.readFileSync(path.join(dir, name));
const digest = value => createHash('sha256').update(value).digest('hex');
const telemetry = read('profile.ndjson');
const scenarioBytes = read('package-observations.json');
const scenario = JSON.parse(scenarioBytes);
const events = telemetry.toString('utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
const questions = new Set(scenario.meaningResults.map(row => row.query));
const messages = events.filter(row => row.scope.startsWith('observation-message:') && questions.has(row.q));
// In the frozen fixture the complete pool has 19+ fragments and ordinal followups have exactly one.
const full = messages.filter(row => row.fragments > 1);
assert.equal(full.length, scenario.meaningResults.length);
const sum = values => values.reduce((total, value) => total + value, 0);
const rows = full.map((event, i) => {
  const answer = scenario.meaningResults[i];
  assert.equal(event.q, answer.query);
  assert.equal(event.fragments, answer.scannedFragments);
  assert.equal(event.status, answer.displayStatus);
  const docs = event.encodes.filter(call => call.role === 'document');
  return {
    question: event.q, attempt: answer.attemptInSameTurn, fragments: event.fragments,
    queryCached: event.queryCached, documentCacheHitsAtStart: event.docsCachedAtScoreStart,
    querySubmitted: event.querySubmitted, documentsSubmitted: event.documentSubmitted,
    newDocumentVectors: event.coverage?.encoded ?? null, sourceChecks: event.guardCalls,
    sourceCheckMs: event.guardMs, leaseWaitMs: event.leaseWaitMs,
    reportedDocumentWorkerMs: sum(docs.filter(call => Number.isFinite(call.workerMs)).map(call => call.workerMs)),
    documentCallsWithoutWorkerTiming: docs.filter(call => !Number.isFinite(call.workerMs)).length,
    scoreMs: event.scoreMs, windowMs: event.windowMs, toolRoundTripMs: answer.toolRoundTripMs,
    displayStatus: event.status, exactReopened: answer.exact === true,
  };
});
const ready = rows.filter(row => row.displayStatus === 'ready').length;
const exact = rows.filter(row => row.exactReopened).length;
const focused = messages.filter(event => event.fragments === 1).map(event => ({
  question: event.q, cacheHits: event.docsCachedAtScoreStart, documentsSubmitted: event.documentSubmitted, windowMs: event.windowMs,
}));
const result = {
  serverSha256: scenario.serverSha256, portableLockSha256: scenario.portableLockSha256,
  fixtureSha256: scenario.fixedFixtureSha256, sourceSha256: { 'profile.ndjson': digest(telemetry), 'package-observations.json': digest(scenarioBytes) },
  questions: questions.size, attempts: rows.length, ready, timeouts: rows.filter(row => row.displayStatus === 'timeout').length,
  exactReopens: exact, questionsWithExactReopen: new Set(rows.filter(row => row.exactReopened).map(row => row.question)).size,
  documentSubmissions: sum(rows.map(row => row.documentsSubmitted)), rows, focused,
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
