'use strict';

// What a request for permission and a question say in the new look (3.5 面4). No page in here: js/ask-card.js draws it, js/look-knock.js takes the short form.
// A request says what will happen, what cannot be brought back (red), what else is known and the names. Commands stay open.
// Every sentence was held against the program (07 toolCallCanUndo, 12 file_delete, 13l stewardDecide); unit/asks.test.js asks it again.
import { isCommandTool, permissionFolder, permissionPlainSummary, permissionPreviewText, permissionTier, permissionVerb, stewardExemptCategoryLabel, visibleText } from './permission-summary.js';
import { levelOf, shortName } from './quiet-choices.js';
import { fileNote, reviewedFiles } from './permission-files.js';

const KIND = Object.freeze({
  file_delete: 'delete', file_write: 'write', Write: 'write', file_edit: 'edit', Edit: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', file_move: 'move', file_copy: 'copy',
  powershell_run: 'run', Bash: 'run', PowerShell: 'run', script_run: 'script', shell_start: 'shell', shell_send: 'type', Read: 'read', Glob: 'read', Grep: 'read', LS: 'read',
});
const BLIND = ['run', 'script', 'shell', 'type'];   // nobody can count what they touch
export const askKind = (name, input = {}) => (Object.hasOwn(KIND, name) ? (KIND[name] === 'shell' && !input.command ? 'other' : KIND[name]) : isCommandTool(name) ? 'web' : 'other');

const parts = place => String(place || '').trim().replace(/[\\/]+$/, '').split(/[\\/]+/);
const leaf = place => visibleText(parts(place).at(-1) || String(place || ''));
const line = value => visibleText(String(value ?? '')).replace(/\s+/g, ' ').trim();
// The places as the call names them. All in one folder: the names alone. Otherwise each as it is written in the call, so that two of the same name can be told apart.
const from = place => String((place && typeof place === 'object' ? place.from : place) || ''), folderPath = place => parts(place).slice(0, -1).join('\\');
const together = places => places.length > 0 && places.every(place => folderPath(from(place)) === folderPath(from(places[0])));
export function namesOf(places) {
  const all = places.filter(from), one = together(all);
  return all.map(place => {
    const source = one ? leaf(from(place)) : visibleText(parts(from(place)).join('\\')), to = place.to ? ' → ' + visibleText(place.to) : '';
    return { name: source + to, title: visibleText(from(place)) + to };
  });
}

// payload: the request as it came. view: describePermission of js/permission-summary.js (the folder, a motion job). → {
//   kind, title, names: [{ name, title }],
//   lost: a red sentence | '', lostShort: the same behind the title in one line | '', notes: [sentence],
//   command: what will be run, to the letter | '', sent: what is written or sent | '', bare: nothing here says what is in the call, so the call itself stands there open,
//   no, yes: the two answers, hold: what happens while nobody chooses }
export function requestWords(payload, { t, view = {}, humanizeToolName = name => String(name || ''), nobodyElse = false, threadFolder = '' } = {}) {
  const target = payload?.displayTarget || { name: payload?.toolName || '', input: payload?.input }, name = String(target.name || ''), input = target.input && typeof target.input === 'object' ? target.input : {};
  const tier = permissionTier(payload?.tier), own = payload?.ownFolder === true, plain = view.title ? null : permissionPlainSummary(name, input, { t, humanizeToolName, ownFolder: own });
  const kind = view.title ? 'job' : own || input.valuesUnknown ? 'other' : askKind(name, input), say = (key, params) => t('look.ask.' + key, params);
  const path = name === 'NotebookEdit' ? input.notebook_path : ['Read', 'Write', 'Edit', 'MultiEdit'].includes(name) ? input.file_path : input.path, file = shortName(leaf(path), 40);
  const impact = !own && kind !== 'job' && reviewedFiles(payload), checked = impact?.paths || [];
  const partial = Boolean(impact?.partial), outbound = impact?.kind === 'send', kept = payload?.revertible === true && !partial;
  const list = kind === 'delete' ? (!input.recursive && impact ? checked : Array.isArray(input.paths) ? input.paths : [input.path]) : ['move', 'copy'].includes(kind) ? (Array.isArray(input.items) ? input.items : [{ from: input.from, to: input.to }]) : [];
  const names = namesOf(list), many = names.length > 1, n = names.length, place = together(list) ? folderPath(from(list[0])) : '', folder = place ? shortName(leaf(place), 24) : '', deep = Boolean(input.recursive);
  const source = place ? from(list[0]) : n ? '' : path, outside = permissionFolder('file_delete', { path: source }, threadFolder);
  const location = outside && (!many || deep || kind !== 'delete' || outside !== folder) ? t('permission.plain.folder', { folder: outside }) : '';

  let title = '', rest = '';
  if (kind === 'job') { title = say('job', { what: view.title }); rest = view.text; }
  else if (kind === 'delete' && partial && !deep) title = say('delete.some');
  else if (n && kind === 'delete') title = many ? (deep ? say('delete.deep', { n }) : folder ? say('delete.in', { n, folder }) : say('delete.many', { n })) : say(deep ? 'delete.whole' : 'delete.one', { file: shortName(names[0].name, 40) });
  else if (n) title = many ? say(kind + '.many', { n }) : say(kind + '.one', { file: shortName(leaf(from(list[0])), 32), to: shortName(line(list[0]?.to), 40) });
  else if (kind === 'write' && file) title = say('write', { file, lines: input.content ? String(input.content).replace(/\r?\n$/, '').split(/\r\n|\n/).length : 0 });
  else if (kind === 'edit' && file) title = say('edit', { file });
  else if (kind === 'read' && file) title = say('read', { file });
  else if (BLIND.includes(kind)) title = say(kind, { shell: line(input.shellId) }) + (kind === 'script' && input.language ? ' (' + line(input.language) + ')' : '');
  else {
    // A sentence of the page of today: its first part says what happens, what follows stands below.
    const verb = shortName(line(permissionVerb(name, { humanizeToolName, ownFolder: own }) || name), 60), [, first, more = ''] = /^(.*?(?:。|\.(?=\s)|$))([^]*)$/.exec(line(plain?.text)) || [];
    title = say('other', { what: String(first || verb).replace(/[。.:：]$/, '') }); rest = more.trim();
  }

  // A local checkpoint cannot recall data sent with a download.
  const seen = [...new Set(payload?.exemptCategories || [])], removes = seen.includes('delete_data'), sends = payload?.carriesData === true || outbound;
  const lost = outbound ? 'outbound' : sends ? 'sent' : view.harmless || own || kept || tier === 'read' ? '' : kind === 'delete' ? 'deleted' : removes ? 'removed' : tier === 'edit' ? 'changed' : BLIND.includes(kind) ? 'run' : 'done';
  const about = seen.filter(key => key !== 'delete_data' || lost !== 'removed' && lost !== 'deleted').map(key => stewardExemptCategoryLabel(key, t));   // what the red sentence says is not said twice
  const notes = [rest, ...(view.facts || []), (kind === 'copy' || kind === 'move') && input.overwrite ? say('overwrite') : '',
    kept && !sends && !own && !view.harmless ? say('kept') : '', kind === 'read' && !sends ? say('looks') : '',
    BLIND.includes(kind) ? say('blind') : fileNote(impact, t, kind === 'delete' && !deep, kept),
    about.length ? say('about', { what: about.join(t('common.listSeparator')) }) : '', view.title && view.warning, n || file && ['read', 'edit', 'write'].includes(kind) ? location : view.folder].filter(Boolean).map(text => visibleText(text));

  // Extra arguments must not replace the command, script, terminal input or address in the preview.
  const command = kind === 'run' ? String(input.command ?? '') : BLIND.includes(kind) || kind === 'web' ? String(plain?.preview || '') : '';
  const edit = name === 'file_edit' ? input.newText : name === 'Edit' ? input.new_string : '';
  const sent = view.words?.length ? view.words.join('\n') : kind === 'write' ? String(input.content ?? '') : kind === 'edit' ? String(edit ?? '') : kind === 'other' ? String(plain?.preview || '') : '';
  const pair = kind === 'web' ? 'send' : ['script', 'shell', 'type'].includes(kind) ? 'run' : kind === 'job' ? 'other' : kind;
  const shortened = checked.length === 1 && leaf(checked[0]) !== shortName(leaf(checked[0]), 40);
  const showChecked = checked.length > 0 && (partial || deep || shortened || impact.kind !== 'delete' && !['write', 'edit'].includes(kind));
  const rows = showChecked ? checked.map(path => ({ name: visibleText(path), title: visibleText(path) })) : names;
  const bare = (partial || outbound) && !command || showChecked && many || !command && !sent && !own && !n && kind !== 'job' && Object.keys(input).length > 0;
  return {
    kind, title, names: rows, showChecked, partial, lost: lost && say('lost.' + lost), lostShort: lost && say('short.' + (lost === 'deleted' || lost === 'removed' ? 'deleted' : 'done')), notes,
    command: command && permissionPreviewText(command, t, { whole: true }), sent: sent && permissionPreviewText(sent, t), bare,
    no: say('no.' + pair), yes: many && kind === 'delete' && !deep && !partial ? say('yes.deleteMany', { n }) : say('yes.' + pair),
    hold: !nobodyElse && payload?.onlyPerson !== true ? say('hold.steward') : kind === 'delete' ? say(many ? 'hold.deleteMany' : 'hold.delete') : say('hold.other'),
  };
}
// Until when it waits. After that the answer is no (07 requestNativePermission, 13ae); a question is closed without an answer (04).
export const untilWords = (left, t, question = false) => t(question ? 'look.ask.untilQuestion' : 'look.ask.until', { time: left < 60000 ? t('look.ask.seconds', { n: Math.max(0, Math.ceil(left / 1000)) }) : t('look.ask.minutes', { n: Math.round(left / 60000) }) });
// "Until you choose it does nothing" is true only when nobody else may say yes: the steward does where a thread asks little (13l stewardMayAct), and for a scheduled one he goes by the level of its run.
export const onlyYou = (session, config) => config?.stewardEnabledV1 !== true || Boolean(session) && !['auto', 'acceptEdits', 'bypass'].includes(levelOf(session, config)) && session.origin !== 'schedule';

/* ═════ a question ═════ */
export const questionsOf = payload => { const all = payload?.questions; return (Array.isArray(all) ? all : (all && all.questions) || [all]).filter(Boolean); };
export const optionsOf = question => (Array.isArray(question?.options) ? question.options : []).map((one, at) => ({
  id: String(one?.id || `option_${at + 1}`), label: String(typeof one === 'string' ? one : one?.label || one?.value || ''), description: String(one?.description || ''), image: String(one?.image || '') })).filter(one => one.label);
export function modeOfQuestion(question) {
  const asked = String(question?.answerMode || '').toLowerCase(), some = optionsOf(question).length > 0;
  return !some ? 'text' : ['single', 'multiple', 'text'].includes(asked) ? asked : question?.multiSelect ? 'multiple' : 'single';
}
// Drawn here, one after the other, each answered by one press. A form of a connected service and a control (a date, a number, a long list) keep the drawing they have (js/form-fields.js).
export const isPlain = questions => questions.length > 0 && questions.every(question => !question.from && !question.input);
// A malformed path must not let encodeURIComponent interrupt the whole queue.
export const inPictures = question => { const all = optionsOf(question); return modeOfQuestion(question) !== 'text' && all.length > 1 && all.every(one => one.image && !/[\uD800-\uDFFF]/u.test(one.image)); };
