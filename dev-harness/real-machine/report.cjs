'use strict';
// The only place that writes the record of a real computer. It takes an allow-list, not a list of forbidden things: every field
// is declared below as a number, yes/no, one of fixed words, a code out of the table made at packing time, a version, a check
// sum, a time, or one of the two names (graphics card, processor). A field that is not declared, or a value of another shape,
// throws, and nothing is written. Every scalar may also be the word "unknown".
const fs = require('node:fs'), path = require('node:path');

const UNKNOWN = 'unknown', NAME_SHAPE = /^[A-Za-z0-9 ()-]{1,60}$/;
const int = (max = 1e13) => ({ t: 'int', max }), bool = { t: 'bool' }, word = (...w) => ({ t: 'word', w }), code = { t: 'code' };
const version = { t: 'version' }, sha = { t: 'sha' }, stamp = { t: 'stamp' }, name = { t: 'name' }, locale = { t: 'locale' };
const list = (of, max) => ({ t: 'list', of, max }), obj = f => ({ t: 'obj', f });

const STEP_IDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11',
  ...Array.from({ length: 9 }, (_, i) => 'A' + (i + 1)), ...Array.from({ length: 10 }, (_, i) => 'B' + (i + 1)), ...Array.from({ length: 9 }, (_, i) => 'C' + (i + 1))];
const VC = ['msvcp140', 'msvcp140_1', 'msvcp140_atomic_wait', 'vcruntime140', 'vcruntime140_1'];
const read = word('read', 'told', 'silent');
const JOB = word('done', 'failed', 'cancelled', 'running', 'none');
const count = int(1e7);

const MEASURE = obj({
  files: count, missing: count, wrongSize: count, zipSha256: sha, zipBytes: int(), serverSha256: sha, pathLength: int(4000),
  windowSeconds: int(86400), answerSeconds: int(86400), shell: word('window', 'browser', 'none'), packageFound: bool, packageKind: word('full', 'slim', 'previous'), scalePercent: int(1000), desktopControl: word('ready', 'probing', 'missing', 'off'),
  modelRequests: count, dedicatedInDocuments: bool, toolOk: bool, fileBytesRight: bool,
  wordRead: read, excelRead: read, pdfRead: read, screenRead: read, toolCount: count,
  semanticState: word('off', 'loading', 'ready', 'cooldown', 'unavailable'), semanticReason: word('runtime_missing', 'assets_missing', 'assets_mismatch', 'none'),
  semanticMissing: list(word(...VC), 5), readySeconds: int(86400), stateBefore: word('off', 'loading', 'ready', 'cooldown', 'unavailable'),
  processesLeft: count, secondStartSeconds: int(86400), threadsBefore: count, threadsAfter: count, providersBefore: count, providersAfter: count,
  versionBefore: version, versionAfter: version,
  backupState: JOB, backupBytes: int(), backupSeconds: int(86400), backupGaps: count, restoreState: JOB, restoreSeconds: int(86400),
  startErrorKind: word('port-unavailable', 'data-dir-unwritable', 'startup-failed', 'none'),
  health: list(obj({ id: code, ok: bool }), 40), components: list(obj({ id: code, version, state: code }), 20),
  cloudRead: read, cloud2Read: read, deepRead: read, deepFound: read,
  asked: bool, zipSeen: bool, runsThere: bool, askedAt: stamp, restarted: bool,
  refused: bool,
});
const SAMPLE = obj({ freeMemoryMb: count, processes: count, memoryMb: count, gpuMemoryMb: count, gone: count });

const RECORD = obj({
  format: word('ruyi-check'), formatVersion: int(9), computer: word('A', 'B', 'C'), language: word('zh', 'en'),
  startedAt: stamp, finishedAt: stamp, finished: bool,
  check: obj({ version }), factsAvailable: bool, abandoned: bool,
  packages: list(obj({ kind: word('full', 'slim', 'previous'), version, zipSha256: sha, zipBytes: int(), serverSha256: sha }), 8),
  ruyi: obj({ version, serverSha256: sha, zipSha256: sha, zipBytes: int() }),
  system: obj({ major: int(99), build: int(1e6), revision: int(1e6), language: locale, scalePercent: int(1000), screenWidth: int(100000), screenHeight: int(100000) }),
  hardware: obj({ memoryMb: count, cores: int(1024), cpuName: name, gpus: list(obj({ name, driver: version, memoryMb: count }), 4), diskFreeMb: int() }),
  runtime: obj({ ...Object.fromEntries(VC.map(n => [n, bool])), vcVersion: version, webview2: version, dotnet: count, python: bool, voicesZh: int(999), voicesEn: int(999), ocrZh: bool, ocrEn: bool }),
  places: obj({ userNameHasChinese: bool, userNameHasSpace: bool, profilePathLength: int(1000), desktopInOneDrive: bool, documentsInOneDrive: bool, tempIsShortName: bool, fileSystem: word('NTFS', 'FAT32', 'exFAT', 'ReFS', 'other') }),
  rights: obj({ elevated: bool, administratorAccount: bool, executionPolicy: word('Restricted', 'AllSigned', 'RemoteSigned', 'Unrestricted', 'Bypass', 'Default', 'Undefined'), longPaths: bool }),
  network: obj({ online: bool }),
  steps: list(obj({
    id: word(...STEP_IDS), result: word('open', 'right', 'wrong', 'skip'), reason: word('none', 'nothing', 'error', 'slow', 'unreadable', 'other'),
    seconds: int(1e6), online: bool, contradicted: bool, answers: list(obj({ q: word('protected', 'mic', 'sound', 'drag', 'cloud', 'long_read', 'long_edit', 'long_undo', 'long_search', 'long_reveal', 'said', 'appeared'), a: int(9) }), 12),
    measure: MEASURE, samples: list(SAMPLE, 400),
  }), STEP_IDS.length),
  totals: obj({ right: int(99), wrong: int(99), skip: int(99), contradicted: int(99), silent: int(99) }),
});

// The names of graphics card and processor are the only free words. A card or a processor names its maker or its kind: a text
// that does neither is something else and is not taken. What the list does not let through is taken out of the rest.
const PRODUCT = /(intel|amd|nvidia|geforce|quadro|radeon|ryzen|athlon|epyc|xeon|celeron|pentium|qualcomm|snapdragon|microsoft|apple|hygon|zhaoxin|moore|matrox|vmware|virtualbox|graphics|processor|display adapter|cpu|gpu)/i;
const holds = (value, never) => never.some(w => String(w || '').length >= 3 && value.toLowerCase().includes(String(w).toLowerCase()));
function cleanName(text, never = []) {
  const raw = String(text || ''), out = raw.replace(/[^A-Za-z0-9 ()-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return PRODUCT.test(out) && !/[\\\u3400-\u9fff]|:\/\//.test(raw) && !holds(out, never) ? out : UNKNOWN;
}

function fail(where, why) { throw Object.assign(Error(`not declared for the record: ${where} (${why})`), { code: 'report.refused' }); }

// codes: the Set of the table. never: words that a name may not hold (computer name, user name).
function validate(value, spec = RECORD, { codes = new Set(), never = [] } = {}, where = 'record') {
  if (spec.t === 'obj') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(where, 'object');
    for (const [key, part] of Object.entries(value)) {
      if (!Object.hasOwn(spec.f, key)) fail(where + '.?', 'field');   // the name of the field is not repeated: it could be anything
      validate(part, spec.f[key], { codes, never }, where + '.' + key);
    }
    return value;
  }
  if (spec.t === 'list') {
    if (!Array.isArray(value) || value.length > spec.max) fail(where, 'list');
    value.forEach((part, i) => validate(part, spec.of, { codes, never }, `${where}[${i}]`));
    return value;
  }
  if (value === UNKNOWN) return value;
  const text = typeof value === 'string';
  const good = spec.t === 'int' ? Number.isSafeInteger(value) && value >= 0 && value <= spec.max
    : spec.t === 'bool' ? typeof value === 'boolean'
      : spec.t === 'word' ? text && spec.w.includes(value)
        : spec.t === 'code' ? text && (value === 'other' || codes.has(value))
          : spec.t === 'version' ? text && /^\d{1,10}(\.\d{1,10}){0,3}$/.test(value)
            : spec.t === 'sha' ? text && /^[0-9a-f]{64}$/.test(value)
              : spec.t === 'stamp' ? text && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value)
                : spec.t === 'locale' ? text && /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/.test(value)
                  : spec.t === 'name' ? text && NAME_SHAPE.test(value) && PRODUCT.test(value) && !holds(value, never)
                    : false;
  if (!good) fail(where, spec.t);
  return value;
}

const MAX_BYTES = 200 * 1024;
// One sample on one line: with a number on each line nobody could read the record through.
function layout(record) {
  const lines = [];
  const text = JSON.stringify(record, (key, value) => (key === 'samples' && Array.isArray(value) ? value.map(s => `\u0001${lines.push(JSON.stringify(s)) - 1}`) : value), 1);
  return text.replace(/"\\u0001(\d+)"/g, (_, i) => lines[i]) + '\n';
}
function textOfRecord(record, options) {
  validate(record, RECORD, options);
  let text = layout(record);
  // Over the size the samples of every step are thinned, never anything else.
  for (let copy = record; Buffer.byteLength(text) > MAX_BYTES && copy.steps.some(s => s.samples?.length > 1); text = layout(copy))
    copy = { ...copy, steps: copy.steps.map(s => (s.samples ? { ...s, samples: s.samples.filter((_, i) => i % 2 === 0) } : s)) };
  return text;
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

module.exports = { RECORD, MEASURE, SAMPLE, STEP_IDS, VC, UNKNOWN, HELD, cleanName, validate, textOfRecord, writeRecord, readRecord };
