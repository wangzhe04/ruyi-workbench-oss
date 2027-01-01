'use strict';

// Times in the new look, short enough to stand at the end of a line (4.0). No page in here; unit/look-time.test.js.
//   clockOf   when it was: 14:21 today, 12/30 this year and in the half year before today, 2025/12/3 before
//   momentOf  the same with the clock, whatever day it was
//   spanOf    how long: 42 秒, 12 分, 3 小时, 2 天. The smaller unit is left out: nobody plans by it
//   sinceOf   how long it has been going on. The first minute has no number: it would only tick
const two = n => String(n).padStart(2, '0');
export function clockOf(iso, now = Date.now()) {
  const at = new Date(iso || NaN), today = new Date(now);
  if (Number.isNaN(at.getTime())) return '';
  if (at.toDateString() === today.toDateString()) return `${at.getHours()}:${two(at.getMinutes())}`;
  const day = `${at.getMonth() + 1}/${at.getDate()}`;
  return at.getFullYear() === today.getFullYear() || Math.abs(now - at) < 183 * 86400000 ? day : `${at.getFullYear()}/${day}`;
}
export function momentOf(iso, now = Date.now()) {
  const at = new Date(iso || NaN), day = clockOf(iso, now);
  return !day || day.includes(':') ? day : `${day} ${at.getHours()}:${two(at.getMinutes())}`;
}
export function spanOf(ms, t) {
  const seconds = Math.max(0, Math.round(ms / 1000)), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  return seconds < 60 ? t('look.time.s', { n: seconds }) : minutes < 60 ? t('look.time.m', { n: minutes }) : hours < 48 ? t('look.time.h', { n: hours }) : t('look.time.d', { n: Math.floor(hours / 24) });
}
export function sinceOf(iso, t, now = Date.now()) {
  const gone = now - Date.parse(iso || '');
  return gone >= 60000 ? spanOf(gone, t) : '';
}
