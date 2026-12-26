'use strict';

// The record of what was done, as a person reads it: when, who, what, in which thread. The server (src/10c-activity-record.js) gives
// facts out of a fixed table and no words; every sentence is put together here. A kind without a sentence says so instead of vanishing.
import { el } from './util.js';
import { getLocale, hasTranslation, t, tCount } from './i18n.js';

const USES = ['command', 'desktop', 'connector', 'file', 'helper', 'other'];
const counted = (key, count) => (count ? [tCount(key, count)] : []);
// One helper or a crew: the plural rule of Chinese knows no difference, the words do.
const crew = (key, steps) => t(`acts.crew.${key}.${steps === 1 ? 'one' : 'other'}`, { count: steps });
const list = parts => parts.join(t('acts.comma'));
const say = parts => parts.filter(Boolean).join(getLocale().startsWith('zh') ? '' : ' ');
const modeName = mode => t(mode === 'global' ? 'acts.mode.global' : `stewardShell.permission.${mode}.label`);
const clock = value => new Date(value).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
const day = value => new Date(value).toLocaleDateString(getLocale());
// A name is only missing where it was none (a path, a sentence): then the line does without.
const named = (key, name) => t(`${key}${name ? '' : '.unnamed'}`, { name });

export function actWho(entry) {
  const who = t(`acts.by.${entry.by}`);
  return entry.via === 'steward' ? t('acts.by.viaSteward', { who }) : who;
}

const TELL = {
  turn_began: e => t(e.running ? 'acts.turn.running' : 'acts.turn.cutOff', { time: clock(e.ts) }),
  turn(e) {
    const used = USES.flatMap(use => counted(`acts.use.${use}`, e[use]));
    return say([t(`acts.turn.${e.how}`), e.stop && t(`acts.turn.stop.${e.stop}`), e.mode && t('acts.turn.mode', { mode: modeName(e.mode) }),
      e.how === 'broken' ? '' : used.length ? t('acts.turn.used', { list: list(used) }) : t(`acts.turn.${/^(?:done|incomplete)$/.test(e.how) ? 'onlyRead' : 'nothingYet'}`), ...counted('acts.turn.files', e.files)]);
  },
  settled: e => say([t(`acts.settled.${e.how}`, { what: t(`acts.about.${e.about || 'question'}`, { kind: t(`acts.kind.${e.use || 'other'}`) }) }), e.kept && t('acts.settled.kept')]),
  thread_mode: e => t('acts.threadMode', { mode: modeName(e.mode) }),
  thread_desktop: e => t(`acts.threadDesktop.${e.to}`),
  thread_watch: e => t(`acts.threadWatch.${e.on ? 'on' : 'off'}`),
  thread_folder: () => t('acts.threadFolder'),
  second_folder: e => t(`acts.secondFolder.${e.did || 'added'}`),
  thread_skills: () => t('acts.threadSkills'),
  default_mode: e => t('acts.defaultMode', { mode: modeName(e.mode) }),
  tool_always: (e, tool) => t(`acts.toolAlways.${e.on ? 'on' : 'off'}`, { name: tool(e.name) }),
  tool_level: (e, tool) => t(`acts.toolLevel.${e.to}`, { name: tool(e.name) }),
  switch: e => t(`acts.switch.${typeof e.on === 'boolean' ? (e.on ? 'on' : 'off') : 'changed'}`, { name: t(`acts.switchName.${e.name}`) }),
  folders: e => t('acts.folders', { list: list(['added', 'removed', 'changed'].flatMap(did => counted(`acts.folders.${did}`, e[did]))) }),
  keep: e => tCount('acts.keep', e.days),
  pass: e => (e.did === 'taken' ? tCount(e.by === 'ruyi' ? 'acts.pass.ended' : 'acts.pass.taken', e.count) : say([t('acts.pass.given', { kind: t(`acts.kind.${e.use || 'other'}`), until: `${day(e.until)} ${clock(e.until)}` }),
    ...counted('acts.pass.times', e.count), e.turnOnly && t('acts.pass.run')])),
  schedule: e => t(`acts.schedule.${e.by === 'ruyi' && e.did === 'off' ? 'gaveUp' : e.did}`),
  program: e => t(`acts.program.${e.did}`),
  service: e => t(`acts.service.${e.did}`),
  connector: e => named(`acts.connector.${e.did}`, e.name),
  component: e => named(`acts.component.${e.did}`, e.name),
  skill: e => (['added', 'taken_out'].includes(e.did) ? tCount(`acts.skill.${e.did}`, e.count || 1) : named(`acts.skill.${e.did}`, e.name)),
  update: e => t(`acts.update.${e.did}`),
  other_programs: e => say([t(`acts.otherPrograms.${e.did}`), ...counted('acts.otherPrograms.files', e.files)]),
  old_version: () => t('acts.oldVersion'),
  data: e => say([t(`acts.data.${e.did}`), e.how !== 'done' && t(`acts.data.${e.how}`)]),
  files_back: e => say([tCount('acts.filesBack', e.files || 0), ...counted('acts.filesFailed', e.failed)]),
  rewound: e => say([tCount('acts.rewound', e.turns || 0), ...counted('acts.filesBack.also', e.files), ...counted('acts.filesFailed', e.failed)]),
  threads_deleted: e => tCount('acts.threadsDeleted', e.count),
  helper_work: e => t(`acts.helperWork.${e.did}`),
  crew_began: e => say([crew('began', e.steps), t(e.running ? 'acts.crew.running' : 'acts.crew.noEnd')]),
  crew: e => say([crew(e.how, e.steps), e.how === 'stopped' && e.stop && t('acts.crew.stoppedBy', { who: t(`acts.by.${e.stop}`) })]),
  steward_did(e) {
    if (e.tool === 'steward_thread_permission') return list([e.mode && t('acts.threadMode', { mode: modeName(e.mode) }),
      typeof e.desktop === 'boolean' && t(`acts.threadDesktop.${e.desktop ? 'on' : 'off'}`), typeof e.watch === 'boolean' && t(`acts.threadWatch.${e.watch ? 'on' : 'off'}`)].filter(Boolean));
    const key = `acts.steward.${e.action || e.tool}`;
    return hasTranslation(key) ? t(key) : t('acts.steward.other');
  },
  unreadable: e => t('acts.unreadable', { day: e.day }),
};
export const ACT_KINDS = Object.freeze(Object.keys(TELL));

export function actWhat(entry, toolName = name => name) {
  return Object.hasOwn(TELL, entry.what) ? TELL[entry.what](entry, toolName) : t('acts.unknown');
}

// The server gives whole days. What was fetched with "Older" stays when the newest days are read again after a turn.
const dayOf = entry => entry.day || String(entry.ts).slice(0, 10);
export function addDays(shown, { entries = [], threads, older = '', keepDays }, before) {
  const behind = !before && shown.loaded && older ? shown.entries.filter(entry => dayOf(entry) < older) : [];
  return { entries: before ? [...shown.entries, ...entries] : [...entries, ...behind], threads: { ...(before || behind.length ? shown.threads : {}), ...threads },
    older: behind.length ? shown.older : older, keepDays };
}

export const recordRows = ({ entries, older }) => (entries.length ? entries : [{ note: 'audit-empty', text: t(older ? 'acts.emptyDays' : 'acts.empty') }]);
export const recordKey = threads => entry => JSON.stringify([getLocale(), entry, threads[entry.sessionId]]);

export function actRow(entry, { threads = {}, openThread, toolName, when }) {
  const row = el('div', 'act-row');
  if (entry.ts) row.appendChild(el('span', 'audit-time', when(entry.ts)));
  if (entry.by && entry.by !== 'nobody') row.appendChild(el('span', 'act-who', actWho(entry)));
  if (entry.sessionId) {
    const title = threads[entry.sessionId], where = el(title === undefined ? 'span' : 'button', title === undefined ? 'act-thread muted' : 'act-thread link-mini', title === undefined ? t('acts.threadGone') : title || t('session.untitled'));
    if (title !== undefined) { where.type = 'button'; where.title = t('acts.openThread'); where.onclick = () => openThread(entry.sessionId); }
    row.appendChild(where);
  }
  row.appendChild(el('div', 'act-what', actWhat(entry, toolName)));
  return row;
}
