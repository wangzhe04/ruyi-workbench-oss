'use strict';
// Where sealed records can be, and which identity belongs to each place. Only these places are ever opened; a file of
// the user that merely looks sealed is copied as it is. Same table as app/src/01x-work-data-migration-codecs.js.
const { sha } = require('./formats.cjs');
const low = value => value.toLowerCase();       // Windows names; the owners sealed the lower case form where it matters
const ID = '([A-Za-z0-9_-]{1,64})', project = '([a-f0-9]{16})';
const rows = [];
const add = (kind, purpose, pattern, scopeId, recordId) => rows.push({ kind, purpose, pattern: new RegExp('^' + pattern + '$', 'i'), scopeId, recordId });
const text = (...row) => add('text', ...row), scope = m => m[1];
text('session', 'sessions/index\\.json', 'sessions', 'session-index');
for (const kind of ['messages', 'provider', 'interventions', 'changes']) add('rows', 'session', `sessions/${ID}\\.${kind}\\.ndjson(?:\\.prevbody)?`, scope, (m, n) => kind + ':' + n);
text('session', `sessions/${ID}\\.scratchpad\\.json`, 'sessions', m => m[1]);
text('session', `sessions/${ID}\\.json\\.v1bak`, scope, 'session-v1-backup');
text('task', `sessions/background-jobs/${ID}\\.json`, scope, 'background-job-ledger');
text('session', `sessions/${ID}\\.json`, 'sessions', m => m[1]);
text('session', `checkpoints/${ID}/index\\.json`, scope, 'journal-index');
text('session', `checkpoints/${ID}/reverts\\.json`, scope, 'journal-reverts');
text('session', `checkpoints/${ID}/observation-owners-v1\\.json`, scope, 'journal-observation-owners-v1');
add('gzip', 'session', `checkpoints/${ID}/(\\d+-\\d+\\.gz|history-\\d+(?:-[a-f0-9]{16})?\\.json\\.gz)`, scope, m => m[2]);
text('task', `missions/${ID}\\.json`, scope, 'mission-container');
text('memory', 'memory/_usage-v1\\.json', 'global', 'memory-usage');
text('memory', 'memory/\\.agent-instructions-import-v1\\.json', 'global', 'agent-instructions-import');
text('memory', `memory/proposals/${ID}\\.json`, scope, 'memory-proposals');
text('memory', `memory/project/${project}/meta\\.json`, m => 'project:' + low(m[1]), 'memory-meta');
text('memory', 'memory/global/_relations\\.json', 'global', 'memory-relations');
text('memory', `memory/project/${project}/_relations\\.json`, m => 'project:' + low(m[1]), 'memory-relations');
text('memory', `memory/global/${ID}\\.md`, 'global', m => 'memory:' + m[1]);
text('memory', `memory/project/${project}/${ID}\\.md`, m => 'project:' + low(m[1]), m => 'memory:' + m[2]);
text('cache', 'engine-transcripts\\.json', 'global', 'engine-transcript-index');
text('user-config', 'voice-lexicon\\.json', 'global', 'voice-lexicon');
text('memory', 'steward/memory-v1\\.json', 'global', 'steward-memory');
text('queue', 'steward/cursor-v1\\.json', 'global', 'steward-cursor');
text('memory', 'steward/visits/([^/]+\\.json)', 'steward', m => 'visit:' + sha(low(m[1])));
text('task', 'scheduler/tasks-v1\\.json', 'scheduler', 'scheduler-tasks');
text('queue', 'external-bots/state-v1\\.json', 'global', 'external-bots:state-v1');
text('workflow', 'agent-workflows/([^/]+\\.json)', 'global', m => 'workflow:' + sha(low(m[1])));
text('workflow', 'playbooks/([^/]+\\.json)', 'user', m => 'playbook:' + sha(m[1]));
text('cache', 'media-derived-v1/([a-f0-9]{32})/(mimg_[a-f0-9]{32})\\.json', scope, m => m[2]);
text('migration', 'migrations/([0-9TZ-]+)\\.json', 'global', m => 'migration-log:' + m[1]);
text('backup', `skills/${ID}/\\.ruyi-import\\.json`, 'skills', m => 'skill-import:' + low(m[1]));
add('rows', 'queue', 'steward/inbox-v1\\.ndjson', 'steward', (m, n) => 'steward-inbox:' + n);
add('rows', 'queue', 'steward/decisions-v1\\.ndjson', 'steward', (m, n) => 'steward-decisions:' + n);
add('rows', 'task', 'scheduler/fires-v1\\.ndjson', 'scheduler-global', (m, n) => 'scheduler-fires:' + n);
add('rows', 'audit', 'logs/workbench-(\\d{4}-\\d{2}-\\d{2})\\.ndjson', scope, (m, n) => 'audit-log:' + n);
add('rows', 'task', `agent-runs/${ID}/${ID}\\.events\\.ndjson`, scope, (m, n) => 'agent-run-events:' + m[2] + ':' + n);
add('archive', 'task', `agent-runs/${ID}/${ID}\\.events\\.ndjson\\.gz`, scope, m => 'agent-run-events-archive:' + m[2]);
text('task', `agent-runs/${ID}/${ID}\\.json`, scope, m => 'agent-run:' + m[2]);

function placeOf(rel) {
  for (const row of rows) { const match = row.pattern.exec(rel); if (match) return { kind: row.kind, fits: (identity, ordinal) => identity.purpose === row.purpose
    && identity.scopeId === (typeof row.scopeId === 'function' ? row.scopeId(match) : row.scopeId) && identity.recordId === (typeof row.recordId === 'function' ? row.recordId(match, ordinal) : row.recordId) }; }
  return null;
}
// Rows of an archive carry the identity of the running journal.
const archiveRow = (rel, identity, ordinal) => placeOf(rel.replace(/\.gz$/i, '')).fits(identity, ordinal);

// Not converted at all: rebuilt by the program, or valid only for the old folder, the old process or the old key.
function leaveOut(rel) {
  const name = low(rel);
  if (/^(?:webcache|sessions\/_fulltext-index-v1|sessions\/\.pretender)(?:\/|$)|^(?:proxy-models-cache|sessions\/_search-index-v1)\.json$/.test(name)) return 'rebuilt';
  if (/^\.work-data(?:\/|$)|^migrations\/skill-backups(?:\/|$)|^migrations\/skill-backup-bindings-v2\.sealed/.test(name)) return 'control';     // skill versions are collected on their own
  if (/^work-data-key-v1\.json|^\.work-data-key-rewrap-|^key-rewrap-backups(?:\/|$)/.test(name)) return 'old-key';
  if (/^(?:runtime|mcp-host-v1|last-start-error)\.json$|^gemma2-resident-owners(?:\/|$)|^desktop\/ebwebview(?:\/|$)|^\.write-probe-|^generated\/workbench\.mcp[^/]*\.json$|^ruyi-incomplete\.json$/.test(name)) return 'runtime';
  return null;
}
// Normal remains of a crash or of a repair, in folders that the program writes.
const REMAINS = /\.corrupt(?:[-.]|$)|\.\d{1,10}\.[a-f0-9]{8}\.tmp$|\.sealed-stage-|\.migration-codec-|\.events\.ndjson\.gz\.tmp$|\.prevbody$/i;
const isRemains = rel => !/^(?:uploads|skills|generated)\//i.test(rel) && REMAINS.test(rel) && !placeOf(rel);
// Folders that only the program writes.
const managed = rel => /^(?:sessions|checkpoints|missions|memory|steward|scheduler|external-bots|agent-workflows|playbooks|agent-runs|migrations|logs|media-derived-v1)\//i.test(rel) || /^[^/]+\.(?:json|ndjson)(?:\.|$)/i.test(rel);
module.exports = { managed, placeOf, archiveRow, leaveOut, isRemains };
