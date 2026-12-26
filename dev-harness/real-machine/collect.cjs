'use strict';
// From what Windows and Ruyi answer to the declared fields of the record. Pure: no file, no process. Whatever is not asked for
// by name here is not looked at. Every value passes one of the small gates, which give "unknown" (or "other") for another shape.
const report = require('./report.cjs');
const { UNKNOWN } = report;

const gates = {
  int: (v, max = 1e13) => { const n = typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : UNKNOWN; },
  bool: v => (typeof v === 'boolean' ? v : UNKNOWN),
  word: (v, words, other = UNKNOWN) => (words.includes(v) ? v : other),
  version: v => (typeof v === 'string' && /^\d{1,10}(\.\d{1,10}){0,3}$/.test(v.trim().replace(/^v/i, '')) ? v.trim().replace(/^v/i, '') : UNKNOWN),
  sha: v => (typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : UNKNOWN),
  name: (v, never) => report.cleanName(v, never),
};

function make(g = gates, never = []) {
  const of = v => (v && typeof v === 'object' ? v : {});
  const array = v => (Array.isArray(v) ? v : []);

  // The answer of facts.ps1. Its "private" part (folders of the user) is never read here.
  function facts(raw) {
    const f = of(raw), s = of(f.system), h = of(f.hardware), r = of(f.runtime), p = of(f.places), q = of(f.rights), n = of(f.network);
    const gpus = Array.isArray(h.gpus) ? h.gpus.slice(0, 4).map(c => ({ name: g.name(of(c).name, never), memoryMb: g.int(of(c).memoryMb, 1e7) })) : [];
    const bools = (from, names) => Object.fromEntries(names.map(k => [k, g.bool(from[k])]));
    return {
      system: { major: g.int(s.major, 99), build: g.int(s.build, 1e6), installedDays: g.int(s.installedDays, 100000) },
      hardware: { memoryMb: g.int(h.memoryMb, 1e7), gpus },
      runtime: { ...bools(r, report.VC), webview2: g.version(r.webview2), python: g.bool(r.python), voicesZh: g.int(r.voicesZh, 999), ocrZh: g.bool(r.ocrZh) },
      places: bools(p, ['userNameHasChinese', 'userNameHasSpace', 'desktopInOneDrive', 'documentsInOneDrive']),
      rights: bools(q, ['administratorAccount', 'longPaths']),
      network: { online: g.bool(n.online) },
    };
  }

  // The answer of GET /api/status.
  function status(raw) {
    const s = of(raw), sem = of(s.semanticRuntime);
    return {
      version: g.version(s.version),
      semanticState: g.word(sem.state, ['off', 'loading', 'ready', 'cooldown', 'unavailable']),
      semanticReason: sem.reason === undefined ? 'none' : g.word(sem.reason, ['runtime_missing', 'assets_missing', 'assets_mismatch']),
      semanticMissing: array(sem.missing).map(x => g.word(String(x).toLowerCase().replace(/\.dll$/, ''), report.VC)).filter(x => x !== UNKNOWN).slice(0, 5),
      components: array(of(s.toolbox).components).slice(0, 20).map(c => ({ id: g.word(of(c).id, report.COMPONENTS, 'other'), version: g.version(of(c).version), state: g.word(of(c).state || of(c).status, report.STATES, 'other') })),
    };
  }

  // The job of GET /api/data-backup/status.
  function job(raw) {
    const j = of(raw), r = of(of(j.result).report);
    const state = g.word(j.state, ['done', 'failed', 'cancelled', 'running'], 'none'), seconds = g.int(j.seconds, 86400);
    if (j.kind === 'restore') return { restoreState: state, restoreSeconds: seconds };
    if (j.kind === 'backup') return { backupState: state, backupSeconds: seconds, backupBytes: g.int(of(j.progress).bytes), backupGaps: g.int(r.missingCount ?? (Array.isArray(of(j.result).gaps) ? j.result.gaps.length : 0), 1e7) };
    return {};
  }

  return { facts, status, job, gates: g };
}

module.exports = { ...make(), make, gates };
