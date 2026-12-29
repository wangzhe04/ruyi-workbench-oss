'use strict';
const fs = require('fs');
const path = require('path');
const inventory = require('./durable-state-inventory.js');

const ROOT = path.resolve(__dirname, '..');
let failures = 0;
function ok(value, label) { if (value) console.log('PASS ' + label); else { failures++; console.error('FAIL ' + label); } }

try {
  const data = inventory.check();
  ok(data.count === inventory.entries.length && data.count >= 35, 'inventory artifact is fresh and covers every declared surface');
  ok(data.entries.every(entry => entry.owner && entry.schema && entry.writePrimitive && entry.corruption && entry.capacity && entry.cache && entry.recovery),
    'every surface declares owner/schema/write/corruption/capacity/cache/recovery');
  ok(data.entries.every(entry => entry.lifecycle === 'shared-lifecycle' || entry.exemptionReason), 'every private lifecycle is migrated or has an auditable exemption');
  const context = data.entries.find(entry => entry.id === 'context-calibration');
  ok(context && /DurableJsonStore/.test(context.writePrimitive) && context.lifecycle === 'shared-lifecycle', 'context calibration is the representative full-lifecycle migration');
  const source = fs.readFileSync(path.join(ROOT, 'ruyi-workbench', 'app', 'src', '10-context-governance.js'), 'utf8');
  ok(/DurableJsonStore\.create/.test(source) && !/const tmp = file \+ '\.tmp'/.test(source), 'context calibration no longer carries a private tmp/quarantine/write chain');
  // 架构还债批 2 B3:06d 的两个「坏了就当空」小存储迁到 DurableJsonStore(quarantine:false + cache:false),
  // 不再各自手写 read/parse/schema/mkdir/atomicWriteJson;清册里记的写原语跟着改。
  const src06d = fs.readFileSync(path.join(ROOT, 'ruyi-workbench', 'app', 'src', '06d-memory-domain.js'), 'utf8');
  for (const [id, storeName, fileFn, creator] of [['memory-import-marker', 'accMemoryImportStore', 'accMemoryImportMarker', 'DurableJsonStore.create'], ['agent-instructions-import', 'agentInstructionImportStore', 'agentInstructionImportFile', 'WorkDataStore.createJson']]) {
    const entry = data.entries.find(item => item.id === id);
    ok(entry && entry.writePrimitive.includes(creator.split('.')[0]) && entry.lifecycle === 'shared-lifecycle', `${id} is recorded on its managed lifecycle`);
    ok(src06d.includes('const ' + storeName + ' = ' + creator + '(') && !new RegExp('atomicWriteJson\\(' + fileFn + '\\(').test(src06d),
      `${id}: 06d writes it only through ${storeName} (no private atomicWriteJson on that file)`);
  }
  const server = fs.readFileSync(path.join(ROOT, 'ruyi-workbench', 'app', 'server.js'), 'utf8');
  // Compare individual writers: a UUID staging path cannot mask a new fixed name.
  const stages = server.split(/\r?\n/).filter(line => /\+\s*(['"])\.tmp\1/.test(line))
    .map(line => line.trim().split(';')[0]).sort();
  const randomFinal = "const tmpPath = finalPath + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp'";
  // 3.5: the name comes from the random id of the entry ('.rollback-' + 24 hex digits, journalHeldPath), and is checked when undo takes it up again.
  ok(/fsp\.open\(tmpRestore,\s*'wx'\)/.test(server) && server.includes("path.join(path.dirname(file), '.rollback-' + id, 'file')"), 'checkpoint restore stages exclusively under a random sibling name');
  const declared = [randomFinal, randomFinal,
    "const tmpRestore = path.dirname(held) + '.tmp'",
    // no writer: the check of that name
    "if (!/^[a-f0-9]{24}$/.test(id) || held !== journalHeldPath(row.path, id) || staged && staged !== dir + '.tmp') throw Error('path-denied')",
    // 3.3: a damaged file is kept beside itself (01 keepDamagedCopy), under a random name first.
    "const temp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp'",
    "const temp = file + '.' + crypto.randomBytes(8).toString('hex') + '.tmp'",
    "const tmp = nodePath.join(dir, '.ruyi.' + process.pid + '.' + nodeCrypto.randomBytes(8).toString('hex') + '.tmp')",
    "const staging = path.join(profile, crypto.randomUUID() + '.tmp')",
    // 3.4: no writer. An empty file, made and removed at once, tells the time of its drive (06g driveTime): random name, exclusive.
    "const file = path.join(folder, '.ruyi.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp')",
    // 3.2: the one durable small-file writer of backup and moving (13bl), random name, exclusive, renamed after fsync.
    "const stage = file + '.' + process.pid + '.' + cryptoApi.randomBytes(4).toString('hex') + '.tmp', handle = await io.open(stage, 'wx', 0o600)",
    // 3.2: a finished work that is taken along after a move (13bo catchUp), random name, renamed when it is complete.
    "const stage = target + '.' + process.pid + '.' + cryptoApi.randomBytes(4).toString('hex') + '.tmp'"].sort();
  ok(JSON.stringify(stages) === JSON.stringify(declared), 'no undeclared fixed-tmp JSON writer remains');
} catch (error) { console.error(error.stack || error); failures++; }

if (failures) process.exitCode = 1;
