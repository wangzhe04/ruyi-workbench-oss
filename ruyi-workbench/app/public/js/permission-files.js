'use strict';
import { el, fmtBytes } from './util.js';

// Only the request envelope carries the result. Paths named by a connector are not a disk inventory.
export function reviewedFiles(payload) {
  if (payload?.fileImpact) return payload.fileImpact;
  const name = payload?.displayTarget?.name || payload?.toolName, input = payload?.displayTarget?.input || payload?.input;
  if (name === 'file_delete' && (input?.paths || input?.recursive)) return { kind: 'delete', paths: [], partial: true };
}
export const needsFileDetails = files => files && (files.partial || files.kind === 'send' || files.paths.length > 1);

export function showFileArguments(payload) {
  const files = reviewedFiles(payload), input = payload.displayTarget?.input || payload.input;
  return Boolean(files?.partial || files?.kind === 'send' || input?.items || input?.recursive && input?.paths);
}

function fileCountLine(impact, t) {
  if (!impact) return '';
  const n = impact.paths.length;
  if (!n) return t(impact.kind === 'delete' && !impact.partial ? 'look.ask.emptyFolders' : 'look.ask.blind');
  if (impact.partial && ['delete', 'overwrite'].includes(impact.kind)) return t('look.ask.blind') + ' ' + t('look.ask.files.partial', { n });
  const count = impact.partial ? t('look.ask.atLeast', { n }) : n;
  const line = t('look.ask.files.' + impact.kind, { count });
  return impact.partial ? t('look.ask.blind') + ' ' + line : line;
}

export function fileNote(impact, t, inTitle, kept) {
  if (!impact) return '';
  if (impact.kind !== 'delete' || impact.partial) return fileCountLine(impact, t);
  const old = impact.unmodifiedTwoYears === true;
  const size = (!kept || old) && impact.paths.length && Number.isFinite(impact.bytes) ? t(old ? 'look.ask.oldFiles' : 'look.ask.total', { size: fmtBytes(impact.bytes) }) : '';
  return [inTitle ? '' : fileCountLine(impact, t), size].filter(Boolean).join(' ');
}

export function fileWarning(payload, impact, t) {
  if (impact?.kind === 'send') return t('look.ask.lost.outbound');
  if (payload?.carriesData) return t('look.ask.lost.sent');
  if (!impact || payload.revertible && !impact.partial) return '';
  return t(impact.kind === 'delete' ? 'look.ask.lost.deleted' : 'look.ask.lost.changed');
}

export function appendFileList(body, view, t) {
  if (!view.fileList) return;
  const details = el('details', 'perm-files'), list = el('pre', 'steward-decision-context', view.fileList.join('\n'));
  list.tabIndex = 0;
  details.append(el('summary', '', t(view.partial ? 'look.ask.checked' : 'look.ask.all', { n: view.fileList.length })), list);
  body.append(details);
}
