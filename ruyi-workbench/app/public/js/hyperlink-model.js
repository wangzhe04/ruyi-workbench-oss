// Bounded receipt projections. No tool arguments, paths or untrusted text become actions.
export const runId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
export const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const refRun = ref => typeof ref === 'string' && /^rlink:([a-f0-9]{32}):\d{1,3}$/.exec(ref)?.[1];
export const count = n => Number.isSafeInteger(n) && n >= 0;
export const positive = n => count(n) && n > 0;
export const trackName = name => typeof name === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(name);
export const rows = (items, limit = 40) => Array.isArray(items) ? items.slice(0, limit) : [];

export function validClip(item) {
  return runId(item?.run) && refRun(item.ref) === item.run && digest(item.sha256)
    && item.type === 'motion.clip' && item.role === 'master' && ['done','partial'].includes(item.state)
    && positive(item.frames) && positive(item.fps) && positive(item.joints)
    && (item.candidate == null || positive(item.candidate));
}

// The proxy can come from another review job. Its own artifact hash is distinct
// from the identity of the master it depicts. Old unbound MP4s cannot be guessed.
export function matchingPreviews(item) {
  if (!validClip(item)) return [];
  return rows(item.previews, 128).filter(p => p?.type === 'video' && p.role === 'preview'
    && refRun(p.ref) && digest(p.sha256) && p.sourceSha256 === item.sha256
    && p.sourceFps === item.fps && count(p.sourceStart) && positive(p.sourceEnd)
    && p.sourceEnd <= item.frames && p.sourceEnd > p.sourceStart
    && positive(p.fps) && positive(p.frames)
    && (p.candidate == null || (positive(p.candidate) && p.candidate === item.candidate)))
    .sort((a,b) => (b.sourceEnd - b.sourceStart) - (a.sourceEnd - a.sourceStart));
}

// Numerical gates only cover configured checks. Never project missing data as zero,
// or present a batch average as the selected sample's measurement.
export function candidateMetrics(item) {
  const m = item?.metrics;
  if (!m || typeof m !== 'object') return [];
  const output = [];
  for (const key of ['maxContactDriftMetres', 'maxPenetrationMetres', 'maxContactStepMetres', 'maxRootStepMetres', 'peakRotationDegrees']) {
    const v = m[key];
    if (!Number.isFinite(v) || v < 0) continue;
    const angle = key.endsWith('Degrees');
    const limit = item.quality?.limits?.[key];
    output.push({ key, value: Math.round(v * (angle ? 10 : 10000)) / 10,
      unit: angle ? '°' : 'mm', exceeds: Number.isFinite(limit) && v > limit });
  }
  if (count(m.contactChannelPairs) && count(m.contactPairs)) {
    // The old producer used the same key for two different counters.
    output.push({ key:'contactPairs', value:m.contactPairs }, { key:'contactChannelPairs', value:m.contactChannelPairs });
  }
  return output;
}

export function editorVerified(receipt) {
  return receipt?.state === 'done' && receipt.delivery === 'editor_asset_reloaded'
    && receipt.editor?.reloaded === true && positive(receipt.editor.tracks)
    && rows(receipt.checks).some(check => check?.name === 'editor_asset_reload' && check.status === 'passed');
}

export function frameRange(start, end, frames) {
  return count(start) && positive(end) && start < end && end <= frames;
}

// Source intervals are zero-based and half-open. Preview fps can differ from
// source fps. Limit playback to the actual media span as well as declared coverage.
export function coverage(p) {
  if (!positive(p?.fps) || !positive(p.sourceFps) || !positive(p.frames)
      || !count(p.sourceStart) || !positive(p.sourceEnd)) return null;
  const end = Math.min(p.sourceEnd, p.sourceStart + Math.ceil(p.frames * p.sourceFps / p.fps));
  return end > p.sourceStart ? { start:p.sourceStart, end, fps:p.sourceFps } : null;
}

export function sharedRange(previews) {
  const spans = previews.map(coverage);
  if (!spans.length || spans.some(s => !s || s.fps !== spans[0].fps)) return null;
  const start = Math.max(...spans.map(s => s.start));
  const end = Math.min(...spans.map(s => s.end));
  return start < end ? {start, end, fps:spans[0].fps} : null;
}

export function videoSeconds(p, frame) {
  return (frame - p.sourceStart) / p.sourceFps;
}
