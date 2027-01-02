'use strict';
// The only place that writes the record of a real computer. It takes an allow-list, not a list of forbidden things: every field
// is declared below as a number, yes/no, one of fixed words, a version, a check sum, a time, or the name of a graphics card. A field that is not declared, or a value of another shape,
// throws, and nothing is written. Every scalar may also be the word "unknown".
const fs = require('node:fs'), path = require('node:path');

const UNKNOWN = 'unknown', NAME_SHAPE = /^[A-Za-z0-9 ()-]{1,60}$/;
const int = (max = 1e13) => ({ t: 'int', max }), bool = { t: 'bool' }, word = (...w) => ({ t: 'word', w });
// A version is numbers; of words only those of a preview: 4.0.0-preview.1, 3.1.0-rc.14.
const VERSION = /^\d{1,10}(\.\d{1,10}){0,3}(-(preview|rc)\.\d{1,3})?$/;
const version = { t: 'version' }, sha = { t: 'sha' }, stamp = { t: 'stamp' }, name = { t: 'name' };
const list = (of, max) => ({ t: 'list', of, max }), obj = f => ({ t: 'obj', f });

const STEP_IDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11',
  ...Array.from({ length: 9 }, (_, i) => 'A' + (i + 1)), ...Array.from({ length: 10 }, (_, i) => 'B' + (i + 1)), ...Array.from({ length: 9 }, (_, i) => 'C' + (i + 1))].filter(id => !['A8', 'B1', 'B10'].includes(id));   // those three were dropped, the others keep their names
const VC = ['msvcp140', 'msvcp140_1', 'msvcp140_atomic_wait', 'vcruntime140', 'vcruntime140_1'];
// The components and their states, as the toolbox, the motion engine and 04f name them; anything else is "other".
const COMPONENTS = ['asr-shim', 'asr-stream', 'audio-notes', 'scan-text', 'voice', 'ruyi-motion', 'motion-engine', 'kimodo', 'motion-reference', 'other'];
const STATES = ['disabled', 'withheld', 'registered', 'idle', 'starting', 'running', 'stopping', 'stopped', 'failed', 'exited', 'other'];
const read = word('read', 'told', 'silent');
const JOB = word('done', 'failed', 'cancelled', 'running', 'none');
const count = int(1e7);

const MEASURE = obj({
  files: count, missing: count, wrongSize: count, zipSha256: sha, pathLength: int(4000), leastFreeMemoryMb: count, mostMemoryMb: count,
  windowSeconds: int(86400), answerSeconds: int(86400), shell: word('window', 'browser', 'none'), packageFound: bool, packageKind: word('full', 'slim', 'previous'),
  modelRequests: count, dedicatedInDocuments: bool, toolOk: bool, fileBytesRight: bool,
  wordRead: read, excelRead: read, pdfRead: read, screenRead: read, notesDone: read,
  semanticState: word('off', 'loading', 'ready', 'cooldown', 'unavailable'), semanticReason: word('runtime_missing', 'assets_missing', 'assets_mismatch', 'none'),
  semanticMissing: list(word(...VC), 5), readySeconds: int(86400),
  processesLeft: count, secondStartSeconds: int(86400), threadsBefore: count, threadsAfter: count, providersBefore: count, providersAfter: count,
  versionBefore: version, versionAfter: version,
  backupState: JOB, backupBytes: int(), backupSeconds: int(86400), backupGaps: count, restoreState: JOB, restoreSeconds: int(86400),
  components: list(obj({ id: word(...COMPONENTS), version, state: word(...STATES) }), 20),
  cloudRead: read, cloud2Read: read, deepChosen: bool, deepRead: read, deepFound: read,
  asked: bool, runsThere: bool, askedAt: stamp, restarted: bool,
  refused: bool,
});

const RECORD = obj({
  format: word('ruyi-check'), formatVersion: int(9), computer: word('A', 'B', 'C'),
  startedAt: stamp, finishedAt: stamp, finished: bool,
  check: obj({ version }), factsAvailable: bool, abandoned: bool,
  packages: list(obj({ kind: word('full', 'slim', 'previous'), version, zipSha256: sha, serverSha256: sha }), 8),
  system: obj({ major: int(99), build: int(1e6), installedDays: int(100000) }),
  hardware: obj({ memoryMb: count, gpus: list(obj({ name, memoryMb: count }), 4) }),
  runtime: obj({ ...Object.fromEntries(VC.map(n => [n, bool])), webview2: version, python: bool, voicesZh: int(999), ocrZh: bool }),
  places: obj({ userNameHasChinese: bool, userNameHasSpace: bool, desktopInOneDrive: bool, documentsInOneDrive: bool }),
  rights: obj({ administratorAccount: bool, longPaths: bool }),
  network: obj({ online: bool }),
  steps: list(obj({
    id: word(...STEP_IDS), result: word('open', 'right', 'wrong', 'skip'), reason: word('none', 'nothing', 'error', 'slow', 'unreadable', 'other'),
    seconds: int(1e6), online: bool, contradicted: bool, answers: list(obj({ q: word('protected', 'mic', 'sound', 'drag', 'cloud', 'long_edit', 'long_undo', 'long_reveal', 'said', 'appeared'), a: int(9) }), 12),
    measure: MEASURE,
  }), STEP_IDS.length),
  totals: obj({ right: int(99), wrong: int(99), skip: int(99), contradicted: int(99), silent: int(99) }),
});

// The name of a graphics card is the only free word. A card names its maker or its kind: a text
// that does neither is something else and is not taken. What the list does not let through is taken out of the rest.
const PRODUCT = /(intel|amd|nvidia|geforce|quadro|radeon|ryzen|athlon|epyc|xeon|celeron|pentium|qualcomm|snapdragon|microsoft|apple|hygon|zhaoxin|moore|matrox|vmware|virtualbox|graphics|processor|display adapter|cpu|gpu)/i;
const holds = (value, never) => never.some(w => String(w || '').length >= 3 && value.toLowerCase().includes(String(w).toLowerCase()));
function cleanName(text, never = []) {
  const raw = String(text || ''), out = raw.replace(/[^A-Za-z0-9 ()-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return PRODUCT.test(out) && !/[\\\u3400-\u9fff]|:\/\//.test(raw) && !holds(out, never) ? out : UNKNOWN;
}

function fail(where, why) { throw Object.assign(Error(`not declared for the record: ${where} (${why})`), { code: 'report.refused' }); }

// never: words that a name may not hold (computer name, user name).
function validate(value, spec = RECORD, { never = [] } = {}, where = 'record') {
  if (spec.t === 'obj') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(where, 'object');
    for (const [key, part] of Object.entries(value)) {
      if (!Object.hasOwn(spec.f, key)) fail(where + '.?', 'field');   // the name of the field is not repeated: it could be anything
      validate(part, spec.f[key], { never }, where + '.' + key);
    }
    return value;
  }
  if (spec.t === 'list') {
    if (!Array.isArray(value) || value.length > spec.max) fail(where, 'list');
    value.forEach((part, i) => validate(part, spec.of, { never }, `${where}[${i}]`));
    return value;
  }
  if (value === UNKNOWN) return value;
  const text = typeof value === 'string';
  const good = spec.t === 'int' ? Number.isSafeInteger(value) && value >= 0 && value <= spec.max
    : spec.t === 'bool' ? typeof value === 'boolean'
      : spec.t === 'word' ? text && spec.w.includes(value)
          : spec.t === 'version' ? text && VERSION.test(value)
            : spec.t === 'sha' ? text && /^[0-9a-f]{64}$/.test(value)
              : spec.t === 'stamp' ? text && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value)
                : spec.t === 'name' ? text && NAME_SHAPE.test(value) && PRODUCT.test(value) && !holds(value, never)
                    : false;
  if (!good) fail(where, spec.t);
  return value;
}

function textOfRecord(record, options) {
  validate(record, RECORD, options);
  return JSON.stringify(record, null, 1) + '\n';
}
// Another program (OneDrive, a virus scanner) may hold the file open for a moment: the replacing is tried for about 2 seconds.
const HELD = ['EPERM', 'EBUSY', 'EACCES'];
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function writeRecord(file, record, options) {
  const text = textOfRecord(record, options), temp = file + '.tmp';
  try { if (fs.readFileSync(file, 'utf8') === text) return text; } catch { /* not there yet */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let tries = 0; ; tries++) {
    try { fs.writeFileSync(temp, text); fs.renameSync(temp, file); return text; } catch (error) {
      if (!HELD.includes(error.code) || tries >= 20) throw error;
      pause(100);
    }
  }
}
// A record from an earlier run is taken up again only if every part of it is still declared.
function readRecord(file, options) {
  try { return validate(JSON.parse(fs.readFileSync(file, 'utf8')), RECORD, options); } catch { return null; }
}

module.exports = { RECORD, MEASURE, STEP_IDS, VC, COMPONENTS, STATES, UNKNOWN, VERSION, HELD, cleanName, validate, textOfRecord, writeRecord, readRecord };
