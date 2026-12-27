'use strict';
import { fmtBytes } from './util.js';

// Only the request envelope carries the result. Paths named by a connector are not a disk inventory.
export function fileCountLine(impact, t) {
  if (!impact) return '';
  const n = impact.paths.length;
  if (!n && (impact.partial || impact.kind !== 'delete')) return t('look.ask.blind');
  const count = impact.partial ? t('look.ask.atLeast', { n }) : n;
  return t('look.ask.files.' + impact.kind, { count });
}

export function fileNote(impact, t, inTitle, kept) {
  if (!impact) return '';
  if (impact.kind !== 'delete' || impact.partial) return fileCountLine(impact, t);
  const size = !kept && impact.bytes ? t('look.ask.total', { size: fmtBytes(impact.bytes) }) : '';
  return [inTitle ? '' : fileCountLine(impact, t), size].filter(Boolean).join(' ');
}
