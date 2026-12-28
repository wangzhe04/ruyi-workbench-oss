'use strict';
import { fmtBytes } from './util.js';

// Only the request envelope carries the result. Paths named by a connector are not a disk inventory.
export function fileCountLine(impact, t) {
  if (!impact) return '';
  const n = impact.paths.length;
  if (!n) return t(impact.kind === 'delete' && !impact.partial ? 'look.ask.emptyFolders' : 'look.ask.blind');
  const count = impact.partial ? t('look.ask.atLeast', { n }) : n;
  return t('look.ask.files.' + impact.kind, { count });
}

export function fileNote(impact, t, inTitle, kept) {
  if (!impact) return '';
  if (impact.kind !== 'delete' || impact.partial) return fileCountLine(impact, t);
  const old = impact.unmodifiedTwoYears === true;
  const size = (!kept || old) && impact.paths.length && Number.isFinite(impact.bytes) ? t(old ? 'look.ask.oldFiles' : 'look.ask.total', { size: fmtBytes(impact.bytes) }) : '';
  return [inTitle ? '' : fileCountLine(impact, t), size].filter(Boolean).join(' ');
}

export function fileWarning(payload, t) {
  if (payload?.fileImpact?.kind === 'send') return t('look.ask.lost.outbound');
  if (payload?.carriesData) return t('look.ask.lost.sent');
  if (!payload?.fileImpact || payload.revertible && !payload.fileImpact.partial) return '';
  return t(payload.fileImpact.kind === 'delete' ? 'look.ask.lost.deleted' : 'look.ask.lost.changed');
}
