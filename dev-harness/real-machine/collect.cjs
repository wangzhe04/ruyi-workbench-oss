'use strict';
// From what Windows and Ruyi answer to the declared fields of the record. Pure: no file, no process. Whatever is not asked for
// by name here is not looked at. Every value passes one of the small gates, which give "unknown" (or "other") for another shape.
const report = require('./report.cjs');
const { UNKNOWN } = report;

const gates = {
  int: (v, max = 1e13) => { const n = typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : UNKNOWN; },
  bool: v => (typeof v === 'boolean' ? v : UNKNOWN),
  word: (v, words, other = UNKNOWN) => (words.includes(v) ? v : other),
  code: (v, codes) => (typeof v === 'string' && codes.has(v) ? v : 'other'),
  version: v => (typeof v === 'string' && /^\d{1,10}(\.\d{1,10}){0,3}$/.test(v.trim().replace(/^v/i, '')) ? v.trim().replace(/^v/i, '') : UNKNOWN),
  sha: v => (typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : UNKNOWN),
  locale: v => (typeof v === 'string' && /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/.test(v) ? v : UNKNOWN),
  name: (v, never) => report.cleanName(v, never),
};

function make(g = gates, never = []) {
  const of = v => (v && typeof v === 'object' ? v : {});
  const array = v => (Array.isArray(v) ? v : []);

  // The answer of facts.ps1. Its "private" part (folders of the user) is never read here.
  function facts(raw) {
    const f = of(raw), s = of(f.system), h = of(f.hardware), r = of(f.runtime), p = of(f.places), q = of(f.rights), n = of(f.network);
    const gpus = Array.isArray(h.gpus) ? h.gpus.slice(0, 4).map(c => ({ name: g.name(of(c).name, never), driver: g.version(of(c).driver), memoryMb: g.int(of(c).memoryMb, 1e7) })) : [];
    const bools = (from, names) => Object.fromEntries(names.map(k => [k, g.bool(from[k])]));
    return {
      system: { major: g.int(s.major, 99), build: g.int(s.build, 1e6), revision: g.int(s.revision, 1e6), language: g.locale(s.language), scalePercent: g.int(s.scalePercent, 1000), screenWidth: g.int(s.screenWidth, 100000), screenHeight: g.int(s.screenHeight, 100000) },
      hardware: { memoryMb: g.int(h.memoryMb, 1e7), cores: g.int(h.cores, 1024), cpuName: g.name(h.cpuName, never), gpus, diskFreeMb: g.int(h.diskFreeMb) },
      runtime: { ...bools(r, report.VC), vcVersion: g.version(r.vcVersion), webview2: g.version(r.webview2), dotnet: g.int(r.dotnet, 1e7), python: g.bool(r.python), voicesZh: g.int(r.voicesZh, 999), voicesEn: g.int(r.voicesEn, 999), ocrZh: g.bool(r.ocrZh), ocrEn: g.bool(r.ocrEn) },
      places: { ...bools(p, ['userNameHasChinese', 'userNameHasSpace', 'desktopInOneDrive', 'documentsInOneDrive', 'tempIsShortName']), profilePathLength: g.int(p.profilePathLength, 1000), fileSystem: g.word(p.fileSystem, ['NTFS', 'FAT32', 'exFAT', 'ReFS'], p.fileSystem === 'unknown' || !p.fileSystem ? UNKNOWN : 'other') },
      rights: { elevated: g.bool(q.elevated), administratorAccount: g.bool(q.administratorAccount), executionPolicy: g.word(q.executionPolicy, ['Restricted', 'AllSigned', 'RemoteSigned', 'Unrestricted', 'Bypass', 'Default', 'Undefined']), longPaths: g.bool(q.longPaths) },
      network: { online: g.bool(n.online) },
    };
  }

  // The answer of GET /api/status. Of a health line only id and yes/no are taken, never its detail.
  function status(raw, codes) {
    const s = of(raw), sem = of(s.semanticRuntime), mcp = of(s.desktopMcp);
    return {
      version: g.version(s.version),
      health: array(s.health).slice(0, 40).map(line => ({ id: g.code(of(line).id, codes), ok: g.bool(of(line).ok) })),
      semanticState: g.word(sem.state, ['off', 'loading', 'ready', 'cooldown', 'unavailable']),
      semanticReason: sem.reason === undefined ? 'none' : g.word(sem.reason, ['runtime_missing', 'assets_missing', 'assets_mismatch']),
      semanticMissing: array(sem.missing).map(x => g.word(String(x).toLowerCase().replace(/\.dll$/, ''), report.VC)).filter(x => x !== UNKNOWN).slice(0, 5),
      desktopControl: mcp.probing ? 'probing' : mcp.enabled === false ? 'off' : mcp.enabled === true ? (mcp.resolved || mcp.detected ? 'ready' : 'missing') : UNKNOWN,
      components: array(of(s.toolbox).components).slice(0, 20).map(c => ({ id: g.code(of(c).id, codes), version: g.version(of(c).version), state: g.code(of(c).state || of(c).status, codes) })),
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

  // The kind of the last failed start; its message and time stay where they are.
  const startError = raw => ({ startErrorKind: raw ? g.word(of(raw).kind, ['port-unavailable', 'data-dir-unwritable', 'startup-failed']) : 'none' });

  return { facts, status, job, startError, gates: g };
}

module.exports = { ...make(), make, gates };
