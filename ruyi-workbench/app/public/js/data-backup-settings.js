// Settings → Permissions and safety → "Backup and restore" (3.2). Talks to /api/data-backup/* (13bp).
import { api, apiErrorInfo } from './net.js';
import { t, getLocale } from './i18n.js';
import { apiErrorCopyKey } from './api-error-i18n.js';
import { fmtBytes, fmtTime } from './util.js';

const panels = new WeakMap();
const number = value => Number(value || 0).toLocaleString(getLocale());
// What could not be taken along whole: the reasons of the converter (converter/lib/engine.cjs WHY).
export const GAPS = Object.freeze(['cut-row', 'last-row', 'rows', 'place', 'remains', 'record_not_opened', 'record_damaged', 'record_incomplete', 'key_other', 'record_misplaced', 'still_sealed', 'catalog_lost', 'name_invalid', 'link_away', 'link_lost', 'works_away', 'skill_half']);
const missingText = row => t('dataBackup.missingRow', { path: row.path, why: t('dataBackup.gap.' + (GAPS.includes(row.reason) ? row.reason : 'other')) });
// What went wrong, in words. Pure, so that a test can go through every code.
export function dataBackupErrorText(error) {
  const code = String(error?.code || ''), key = apiErrorCopyKey(code), params = error?.params && typeof error.params === 'object' ? error.params : {};
  const files = Array.isArray(params.files) ? params.files.map(row => typeof row === 'string' ? row : row?.reason ? missingText(row) : row?.path).filter(Boolean).slice(0, 5).join(t('dataBackup.comma')) : '';
  const blockers = Array.isArray(params.blockers) ? params.blockers.map(row => t('workData.blocker.' + row.kind, { count: row.count })).join(t('dataBackup.comma')) : '';
  if (!key) return t('dataBackup.failed', { code: code || 'net.disconnected' });
  const text = t(key, { files, blockers, count: number(params.count), limit: number(params.limit), path: params.path || '', name: params.name || '', required: fmtBytes(params.required || 0), available: fmtBytes(params.available || 0) });
  // Moving is offered in the plain case only; there is always another way, and it is named with the reason.
  if (/^data_backup\.move_(?!unfinished)/.test(code)) return text + ' ' + t(params.encrypted ? 'dataBackup.way.encrypted' : 'dataBackup.way.plain');
  return code === 'data_backup.failed' && params.reason ? text + ' (' + params.reason + ')' : text;
}
export function dataBackupProgress(job) {
  if (!job) return null;
  const { files = 0, bytes = 0, totalFiles = 0, totalBytes = 0 } = job.progress || {}, share = totalBytes ? bytes / totalBytes : totalFiles ? files / totalFiles : null;
  const blockers = (job.blockers || []).map(row => t('workData.blocker.' + row.kind, { count: row.count })).join(t('dataBackup.comma'));
  return { text: t('dataBackup.phase.' + job.phase, { blockers }), detail: totalFiles ? t('dataBackup.progress', { files: number(files), totalFiles: number(totalFiles), bytes: fmtBytes(bytes), totalBytes: fmtBytes(totalBytes) }) : totalBytes ? fmtBytes(bytes) + ' / ' + fmtBytes(totalBytes) : '', share: share === null ? null : Math.max(0, Math.min(1, share)) };
}
const NEEDS_PACKAGE = /^converter\.(?:key_locked|key_file_damaged|key_missing|key_other|package_other_folder|password_or_package|password_needed)$/;

export function mountDataBackupSettings() {
  const host = document.getElementById('dataBackupSettings'); if (!host) return null;
  if (panels.has(host)) { const panel = panels.get(host); void panel.refresh(); return panel; }
  const node = (tag, key, className, params) => { const element = document.createElement(tag); if (key) { if (!params) element.dataset.i18n = 'dataBackup.' + key; element.textContent = t('dataBackup.' + key, params); } if (className) element.className = className; return element; };
  const line = (text, className = 'field-help') => { const element = node('p', null, className); element.textContent = text; return element; };
  const button = (key, id, handler) => { const element = node('button', key, 'btn btn-sm'); element.id = id; element.type = 'button'; element.addEventListener('click', handler); return element; };
  const input = (id, type = 'text') => { const element = node('input'); element.id = id; element.type = type; element.autocomplete = type === 'password' ? 'new-password' : 'off'; element.spellcheck = false; return element; };
  const field = (key, control, help, extra) => { const row = node('div', null, 'field-block'), label = node('label', key); label.htmlFor = control.id; row.append(label, control); if (extra) row.append(extra); if (help) { const note = node('p', help, 'field-help'); note.id = control.id + 'Help'; control.setAttribute('aria-describedby', note.id); row.append(note); } return row; };
  const check = (id, key, on = false) => { const box = input(id, 'checkbox'), row = node('label', null, 'check'); box.checked = on; row.append(box, node('span', key)); return { box, row }; };
  const actions = (...items) => { const row = node('div', null, 'work-data-actions'); row.append(...items); return row; };
  const card = (id, title) => { const box = node('section', null, 'data-backup-card'), head = node('h5', title, 'settings-subhead'); head.id = id + 'Title'; box.id = id; box.setAttribute('aria-labelledby', head.id); box.append(head); return box; };
  let status = null, picking = false, sending = false, timer = null, lastError = null, about = null, scanned = null, packageWanted = false, disposed = false;

  // Only the choosers of Windows know full paths; the fields can also be typed into.
  async function pick(control, route, body) { if (picking) return; picking = true; render(); try { const chosen = await api(route, { method: 'POST', body: JSON.stringify(body) }); if (chosen?.ok && chosen.path) { control.value = chosen.path; control.dispatchEvent(new Event('change')); } else if (chosen?.ok === false) say(chosen.hint || chosen.error, true); } catch (error) { report(error); } finally { picking = false; render(); } }
  const folder = (control, id) => button('chooseFolder', id, () => void pick(control, '/api/pick-folder', { initialDir: control.value }));

  host.classList.add('work-data-panel', 'data-backup-panel'); host.setAttribute('aria-labelledby', 'dataBackupHeading');
  const heading = node('h4', 'title', 'settings-subhead'); heading.id = 'dataBackupHeading';
  const place = node('div', null, 'work-data-summary'); place.id = 'dataBackupPlace';
  const banner = node('div', null, 'work-data-restart'); banner.id = 'dataBackupRestart'; banner.setAttribute('role', 'alert');
  const notice = node('p', null, 'work-data-notice'); notice.id = 'dataBackupNotice'; notice.tabIndex = -1; notice.setAttribute('role', 'status'); notice.setAttribute('aria-live', 'polite');
  const progress = node('div', null, 'work-data-progress'); progress.id = 'dataBackupProgress'; progress.setAttribute('role', 'status'); progress.setAttribute('aria-live', 'polite');
  const say = (text, bad = false) => { notice.textContent = text || ''; notice.dataset.state = bad ? 'error' : ''; };
  const report = error => { const info = apiErrorInfo(error); lastError = { code: info.code, params: info.params || {} }; if (NEEDS_PACKAGE.test(info.code)) packageWanted = true; say(dataBackupErrorText(lastError), true); };

  // ── move back, or turn encrypted data into normal data ──────────────────────────────────────────────────────────
  const home = card('dataBackupHome', 'homeTitle'), homeText = line(''), homeOld = line(''), keyPackage = input('dataBackupKeyPackage'), keyPassword = input('dataBackupKeyPassword', 'password'); keyPassword.autocomplete = 'off';
  const keyFields = node('div', null, 'field-row'); keyFields.append(field('keyPackage', keyPackage, 'keyPackageHelp', button('chooseFile', 'dataBackupPickKeyPackage', () => void pick(keyPackage, '/api/pick-file', { filter: 'Ruyi (*.ruyi-backup;*.ruyi)|*.ruyi-backup;*.ruyi|*.*|*.*' }))), field('keyPassword', keyPassword));
  const skipBad = check('dataBackupSkipBad', 'skipBad'), keyArgs = () => ({ keyPackage: keyPackage.value, password: keyPackage.value ? keyPassword.value : '', acceptUnreadable: skipBad.box.checked });
  const goHome = button('homeGo', 'dataBackupHomeGo', () => void submit('home', keyArgs())), goFolder = button('convertFolderGo', 'dataBackupFolderGo', () => void submit('convert', { target: status.suggested.plain, ...keyArgs() }));
  home.append(homeText, homeOld, keyFields, skipBad.row, actions(goHome, goFolder));

  // ── backup ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const make = card('dataBackupMake', 'makeTitle'), directory = input('dataBackupDirectory'), password = input('dataBackupPassword', 'password'), again = input('dataBackupPasswordAgain', 'password'), secrets = node('div', null, 'field-row work-data-passwords');
  secrets.append(field('password', password), field('passwordAgain', again)); const protect = check('dataBackupProtect', 'protect'), askAgain = node('p', 'passwordOnceMore', 'field-help'); askAgain.id = 'dataBackupPasswordOnceMore'; const warn = node('p', 'plainWarning', 'field-help'); warn.id = 'dataBackupPlainWarning';
  const cache = check('dataBackupCache', 'includeCache'), trees = check('dataBackupTrees', 'includeTrees'), skip = check('dataBackupSkip', 'skipUnreadable'), leftOut = node('div', null, 'field-help'); leftOut.id = 'dataBackupLeftOut';
  const include = () => [...(cache.box.checked ? ['webcache'] : []), ...(trees.box.checked ? ['agent-worktrees'] : [])];
  const look = button('look', 'dataBackupLook', () => void scan()), start = button('makeGo', 'dataBackupGo', () => void submit('backup', { directory: directory.value.trim(), password: protect.box.checked ? password.value : '', include: include(), skipUnreadable: skip.box.checked }));
  make.append(node('p', 'makeHelp', 'field-help'), field('directory', directory, null, folder(directory, 'dataBackupPickDirectory')), protect.row, secrets, askAgain, warn, cache.row, trees.row, skip.row, leftOut, actions(start, look));

  // ── restore ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const restore = card('dataBackupRestore', 'restoreTitle'), file = input('dataBackupFile'), filePassword = input('dataBackupFilePassword', 'password'), target = input('dataBackupTarget'), rest = check('dataBackupRest', 'pauseAutomation', true), facts = node('div', null, 'field-help'); filePassword.autocomplete = 'off'; facts.id = 'dataBackupFacts';
  const inspect = button('inspect', 'dataBackupInspect', () => void readAbout()), unpack = button('restoreGo', 'dataBackupRestoreGo', () => void submit('restore', { file: file.value.trim(), password: filePassword.value, target: target.value.trim(), pauseAutomation: rest.box.checked }));
  restore.append(node('p', 'restoreHelp', 'field-help'), field('file', file, null, button('chooseFile', 'dataBackupPickFile', () => void pick(file, '/api/pick-file', { filter: 'Ruyi (*.ruyi-backup;*.tar.gz)|*.ruyi-backup;*.tar.gz|*.*|*.*' }))), field('filePassword', filePassword, 'filePasswordHelp'), field('target', target, 'targetHelp', folder(target, 'dataBackupPickTarget')), rest.row, facts, actions(unpack, inspect));

  const copies = card('dataBackupCopies', 'copiesTitle'), copyList = node('ul', null, 'data-backup-list'), confirmBox = node('div', null, 'work-data-confirm'), removeGo = button('removeGo', 'dataBackupRemoveGo', () => { const paths = chosen(); confirmBox.hidden = true; void submit('remove', { paths }); });
  const removeAsk = button('remove', 'dataBackupRemove', () => { confirmText.textContent = t('dataBackup.removeConfirm', { count: number(chosen().length), bytes: fmtBytes(status.oldCopies.filter(row => chosen().includes(row.path)).reduce((sum, row) => sum + (row.bytes || 0), 0)) }); confirmBox.hidden = false; removeBack.focus(); }), removeBack = button('back', 'dataBackupRemoveBack', () => { confirmBox.hidden = true; removeAsk.focus(); });
  const confirmText = line('', ''); confirmBox.hidden = true; confirmBox.setAttribute('role', 'alertdialog'); confirmBox.append(confirmText, actions(removeGo, removeBack)); copies.append(node('p', 'copiesHelp', 'field-help'), copyList, actions(removeAsk), confirmBox);
  const chosen = () => [...copyList.querySelectorAll('input:checked')].map(box => box.value);
  const cancel = button('cancel', 'dataBackupCancel', () => void act('/api/data-backup/cancel', { id: status?.job?.id }));
  const runText = line('', ''), runBar = node('progress'), runDetail = line(''), runActions = actions(cancel);
  const typed = new Set();   // boxes a person has written in: the suggestion does not come back into them
  const retry = node('button', null, 'btn btn-sm');
  retry.type = 'button'; retry.hidden = true; retry.dataset.i18n = 'chat.retry'; retry.textContent = t('chat.retry');
  retry.onclick = () => { retry.hidden = true; notice.focus(); void refresh(); };
  host.append(heading, place, banner, progress, notice, retry, home, make, restore, copies);
  home.hidden = make.hidden = restore.hidden = copies.hidden = true;
  say(t('common.loading'));

  async function act(route, body) { try { await api(route, { method: 'POST', body: JSON.stringify(body || {}) }); } catch (error) { report(error); } await refresh(); }
  async function submit(kind, body) {
    if (sending) return; sending = true; lastError = null; say(''); render();
    for (const name of Object.keys(body)) if (body[name] === '') delete body[name];
    try { await api('/api/data-backup/jobs', { method: 'POST', body: JSON.stringify({ kind, ...body }) }); for (const control of [password, again, filePassword, keyPassword]) control.value = ''; progress.scrollIntoView?.({ block: 'nearest' }); }
    catch (error) { report(error); } finally { sending = false; } await refresh();
  }
  function drawFacts() {
    facts.textContent = !about ? '' : about.needsPassword ? t('dataBackup.factsLocked', { size: fmtBytes(about.size) }) : t('dataBackup.facts', { time: fmtTime(about.createdAt), app: about.app, files: number(about.files), bytes: fmtBytes(about.bytes), size: fmtBytes(about.size), source: about.source });
    leftOut.replaceChildren(); if (!scanned) return;
    leftOut.append(line(t('dataBackup.scanned', { files: number(scanned.files), bytes: fmtBytes(scanned.bytes) }), '')); if (scanned.omitted.length) listLeftOut(scanned.omitted);
    if (scanned.linkCount) leftOut.append(line(t('dataBackup.links', { count: number(scanned.linkCount), names: scanned.links.slice(0, 5).map(row => row.path).join(t('dataBackup.comma')) }), ''));
  }
  function listLeftOut(rows) { leftOut.append(line(t('dataBackup.leftOut'), '')); const list = node('ul', null, 'data-backup-list'); for (const row of rows) { const item = node('li'); item.textContent = t('dataBackup.leftOutRow', { path: row.path.replace(/^data\//, ''), why: t('dataBackup.why.' + row.reason), files: number(row.files), bytes: fmtBytes(row.bytes) }); list.append(item); } leftOut.append(list); }
  async function scan() { look.disabled = true; try { scanned = await api('/api/data-backup/scan', { method: 'POST', body: JSON.stringify({ include: include() }) }); drawFacts(); } catch (error) { report(error); } finally { look.disabled = false; } }
  async function readAbout() {
    try { about = await api('/api/data-backup/inspect', { method: 'POST', body: JSON.stringify({ file: file.value.trim(), ...(filePassword.value ? { password: filePassword.value } : {}) }) }); lastError = null; say(''); drawFacts(); }
    catch (error) { about = null; drawFacts(); report(error); }
  }

  function showResult(job) {
    if (!job) return; const out = job.result;
    if (job.state === 'failed' || job.state === 'cancelled') { if (NEEDS_PACKAGE.test(job.error?.code || '')) packageWanted = true; const text = line(dataBackupErrorText(job.error), 'work-data-notice'); text.dataset.state = job.state === 'failed' ? 'error' : ''; progress.append(text); return; }
    if (job.kind === 'backup') {
      progress.append(line(t(out.complete ? 'dataBackup.done.backup' : 'dataBackup.done.backupPartial', { file: out.file, size: fmtBytes(out.size), files: number(out.files), seconds: number(job.seconds) }) + ' ' + t(out.encrypted ? 'dataBackup.done.protected' : 'dataBackup.done.open'), '')); if (out.unreadable.length) progress.append(line(t('dataBackup.missing', { files: out.unreadable.slice(0, 5).map(row => row.path).join(t('dataBackup.comma')), count: number(out.unreadable.length) })));
      if (out.links.length) progress.append(line(t('dataBackup.links', { count: number(out.links.length), names: out.links.slice(0, 5).map(row => row.path).join(t('dataBackup.comma')) })));
      if (out.keysMissing?.length) progress.append(line(t('dataBackup.done.keysMissing'))); if (out.keysHere) progress.append(line(t('dataBackup.done.keysHere')));
    } else if (job.kind === 'restore') {
      progress.append(line(t(out.complete ? 'dataBackup.done.restore' : 'dataBackup.done.restorePartial', { target: out.target, files: number(out.files) }), ''));
      if (out.unreadable?.length) progress.append(line(t('dataBackup.missing', { files: out.unreadable.slice(0, 5).map(row => row.path).join(t('dataBackup.comma')), count: number(out.unreadable.length) })));
      if (out.links?.length) progress.append(line(t('dataBackup.links', { count: number(out.links.length), names: out.links.slice(0, 5).map(row => row.path).join(t('dataBackup.comma')) })));
      if (out.aside.length) progress.append(line(t('dataBackup.done.locked', { folder: out.lockedIn }))); if (out.paused.length) progress.append(line(t('dataBackup.done.paused'))); progress.append(line(t('dataBackup.done.outside')));
      if (status.place.variable) progress.append(line(t('dataBackup.setVariable', { variable: status.place.variable, target: out.target }))); else if (!status.restart) progress.append(actions(button('switch', 'dataBackupSwitch', () => void submit('switch', { target: out.target }))));
    } else if (job.kind === 'remove') progress.append(line(t('dataBackup.done.remove', { bytes: fmtBytes(out.bytes) }), ''));
    else if (out?.report) {
      const { files, complete, missing, missingCount, locked, lockedIn, purpose } = out.report; progress.append(line(t(complete ? 'dataBackup.done.move' : 'dataBackup.done.moveGaps', { files: number(files), target: out.target }), ''));
      if (missingCount) { progress.append(line(t('dataBackup.done.missing', { count: number(missingCount) }))); const list = node('ul', null, 'data-backup-list'); for (const row of missing.slice(0, 10)) { const item = node('li'); item.textContent = missingText(row); list.append(item); } progress.append(list); }
      if (locked?.length) progress.append(line(t('dataBackup.done.lockedHere', { folder: lockedIn }))); if (purpose === 'convert') { progress.append(line(t('dataBackup.done.limits'))); progress.append(line(t('dataBackup.done.reportFile', { file: out.target + (out.target.includes('\\') ? '\\' : '/') + 'conversion-report.txt' }))); } if (!complete) progress.append(line(t('dataBackup.done.keepOld')));
    }
  }
  function render() {
    if (!status) return; const { place: where, job, restart } = status, running = job?.state === 'running', busy = running || sending || picking || !!restart, encrypted = where.mode === 'encrypted';
    place.replaceChildren(node('span', 'placeLabel', 'work-data-eyebrow')); const path = node('strong'); path.textContent = where.start; place.append(path, line(t(encrypted ? 'dataBackup.place.encrypted' : where.atHome ? 'dataBackup.place.usual' : 'dataBackup.place.elsewhere', { usual: where.usual })));
    if (status.notice) place.append(line(t('dataBackup.notice.' + status.notice.kind, { path: status.notice.path || '' }), 'work-data-notice'));
    banner.hidden = !restart; banner.replaceChildren();
    if (restart) { banner.append(line(t('dataBackup.restart.' + restart.reason, { target: restart.target, variable: where.variable }), ''), line(t(where.desktop ? 'dataBackup.restartWindow' : 'dataBackup.restartBrowser'), '')); const items = []; if (!where.desktop) items.push(button('exit', 'dataBackupExit', () => void leave())); if (restart.reason === 'switched') items.push(button('undoSwitch', 'dataBackupUndoSwitch', () => void act('/api/data-backup/undo-switch'))); if (items.length) banner.append(actions(...items)); }
    progress.hidden = !job;
    if (running) {
      // Looked at anew every 0.7 seconds: only words and numbers change. Taken out and put back, Cancel would lose the focus and a click.
      const now = dataBackupProgress(job); if (runActions.parentNode !== progress) progress.replaceChildren(runText, runBar, runDetail, runActions);
      runText.textContent = t('dataBackup.job.' + job.kind) + ' · ' + now.text; if (now.share !== null) { runBar.max = 1; runBar.value = now.share; } else runBar.removeAttribute('value'); runBar.setAttribute('aria-label', t('dataBackup.job.' + job.kind));
      runDetail.textContent = now.detail; runDetail.hidden = !now.detail; cancel.disabled = !job.cancellable;
    } else { progress.replaceChildren(); showResult(job); }
    const needHome = !where.atHome || encrypted || where.leftovers; home.hidden = !needHome || !!restart; keyFields.hidden = !packageWanted; skipBad.row.hidden = job?.error?.code !== 'converter.unreadable' && !skipBad.box.checked;
    // Known before anybody tries (where.obstacle), or found by the try: then the button stays for another one.
    const sealed = encrypted || where.leftovers, tried = job?.kind === 'home' && /^data_backup\.(?:move_|folder_busy)/.test(job.error?.code || ''); goHome.hidden = !!where.obstacle; goFolder.hidden = !sealed || !where.obstacle && !tried;
    homeText.textContent = where.obstacle ? dataBackupErrorText(where.obstacle) + (sealed ? ' ' + t('dataBackup.convertFolderHelp', { target: status.suggested.plain }) : '') : t(sealed ? 'dataBackup.convertHelp' : 'dataBackup.homeHelp', { usual: where.usual }); homeOld.textContent = where.unfinished ? t('dataBackup.unfinished') : ''; homeOld.hidden = !where.unfinished;
    const title = home.querySelector('h5'); title.dataset.i18n = encrypted || where.leftovers ? 'dataBackup.convertTitle' : 'dataBackup.homeTitle'; title.textContent = t(title.dataset.i18n); goHome.dataset.i18n = encrypted || where.leftovers ? 'dataBackup.convertGo' : 'dataBackup.homeGo'; goHome.textContent = t(goHome.dataset.i18n);
    if (!directory.value && !typed.has(directory)) directory.value = status.suggested.directory; if (!target.value && !typed.has(target)) target.value = status.suggested.target;
    make.hidden = encrypted || !!restart; restore.hidden = !!restart; // The choice stays when the fields are emptied after a start: a second try must not become a backup without password.
    const open = protect.box.checked && (password.value.length < 8 || password.value !== again.value); secrets.hidden = !protect.box.checked; warn.hidden = protect.box.checked; askAgain.hidden = !protect.box.checked || !!password.value || job?.kind !== 'backup' || running; skip.row.hidden = job?.error?.code !== 'data_backup.unreadable' && !skip.box.checked;
    start.disabled = busy || !directory.value.trim() || open; start.title = !open ? '' : password.value.length < 8 ? t('error.code.dataBackupPasswordInvalid') : t('dataBackup.passwordsDiffer');
    unpack.disabled = busy || !file.value.trim() || !target.value.trim(); inspect.disabled = busy || !file.value.trim(); goHome.disabled = goFolder.disabled = busy || !status.converter; look.disabled = busy;
    const rows = status.oldCopies || [], ticked = new Set(chosen()); copies.hidden = !rows.length || !!restart;
    copyList.replaceChildren(...rows.map(row => { const item = node('li'), label = node('label', null, 'check'), box = input('', 'checkbox'); box.removeAttribute('id'); box.value = row.path; box.disabled = busy || !row.removable; box.checked = ticked.has(row.path); box.addEventListener('change', render); const text = node('span'); text.textContent = t(row.changed ? 'dataBackup.copyChanged' : row.createdAt ? 'dataBackup.copyRow' : 'dataBackup.copyPlain', { path: row.path, bytes: row.bytes === undefined ? '…' : fmtBytes(row.bytes), files: number(row.files), time: fmtTime(row.createdAt) }) + (row.why === 'held' ? ' ' + t('dataBackup.copyWhy.held') : row.why === 'only' || row.why === 'unread' ? ' ' + t('dataBackup.copyWhy.' + row.why, { name: row.only || '' }) : row.why === 'kind' ? ' ' + t('dataBackup.copyWhy.' + (['restored', 'unfinished', 'between', 'gaps', 'usual'].includes(row.reason) ? row.reason : 'unfinished')) : '') + (row.reason === 'rehearsal' ? ' ' + t('dataBackup.copyWhy.rehearsal') : ''); if (row.removable) { label.append(box, text); item.append(label); } else item.append(text); if (row.usable) { const use = button(row.reason === 'restored' ? 'switch' : 'use', '', () => void submit('switch', { target: row.path })); use.removeAttribute('id'); use.disabled = busy; item.append(use); } return item; }));
    removeAsk.disabled = busy || !chosen().length; if (removeAsk.disabled) confirmBox.hidden = true;
  }
  async function leave() { try { await api('/api/data-backup/exit', { method: 'POST', body: '{}' }); banner.replaceChildren(line(t('dataBackup.closed'), '')); disposed = true; clearTimeout(timer); } catch (error) { report(error); } }
  let measured = '', revision = 0;
  async function refresh() {
    clearTimeout(timer); if (disposed) return;
    const current = ++revision;
    function unavailable() {
      if (current !== revision || disposed) return;
      host.dataset.summary = 'look.settings.backupUnknown';
      retry.hidden = false;
      if (!status) say(t('look.settings.backupUnknown'), true);
    }
    const slow = setTimeout(unavailable, 15000);
    try {
      // Sizes of the old copies take a walk through them: once for each list, not with every look.
      const known = new Map((status?.oldCopies || []).map(row => [row.path, row]));
      let next = await api('/api/data-backup/status');
      if (current !== revision || disposed) return;
      const names = (next.oldCopies || []).map(row => row.path).join('\n');
      if (names && names !== measured && next.job?.state !== 'running') {
        next = await api('/api/data-backup/status?measure=1');
        if (current !== revision || disposed) return;
        measured = next.job?.state === 'running' ? '' : (next.oldCopies || []).map(row => row.path).join('\n');
      } else for (const row of next.oldCopies || []) { const last = known.get(row.path); Object.assign(row, { bytes: row.bytes ?? last?.bytes, files: row.files ?? last?.files }); if (row.why === 'unmeasured' && last && next.job?.state !== 'running') Object.assign(row, { why: last.why, removable: last.removable, only: last.only }); }
      if (!next.place || !next.suggested) throw new Error('Incomplete backup status');
      // The message box (work-data-maintenance-gate.js) is told at once that Ruyi has to be opened again, and that a switch was
      // taken back. It is not told of the few seconds at the end of a backup: somebody may be typing just then. The box finds
      // out by itself when a message is refused. After a reload this page is not there before the settings are opened: the box
      // then asks by itself.
      if (next.restart || status?.restart) window.dispatchEvent(new CustomEvent('workdata:status', { detail: { maintenance: next.maintenance, job: next.job, restart: next.restart } }));
      retry.hidden = true;
      if (!status) { lastError = null; say(''); }
      status = next; render();
      const summary = next.restart ? 'look.settings.restart' : next.job?.state === 'running' ? 'dataBackup.job.' + next.job.kind
        : next.place.mode === 'encrypted' ? 'dataBackup.place.encrypted' : next.job?.kind !== 'backup' ? 'look.settings.backup'
        : next.job.result?.complete ? 'look.settings.complete' : next.job.result ? 'look.settings.partial' : 'look.settings.incomplete';
      if (host.dataset.summary !== summary) host.dataset.summary = summary;
    } catch (error) {
      if (current !== revision || disposed) return;
      unavailable();
      if (!status) report(error);
    } finally { clearTimeout(slow); }
    if (status?.job?.state === 'running' || status?.restart) timer = setTimeout(() => void refresh(), status.restart ? 5000 : 700);
  }
  for (const control of [directory, target]) control.addEventListener('input', () => typed.add(control));
  for (const control of [directory, protect.box, password, again, file, filePassword, target, keyPackage, cache.box, trees.box, skip.box, skipBad.box]) for (const kind of ['input', 'change']) control.addEventListener(kind, render);
  file.addEventListener('change', () => { if (file.value.trim()) void readAbout(); });
  // Texts made when something happened are made again in the new language.
  window.addEventListener('i18n:change', () => {
    drawFacts();
    if (lastError) say(dataBackupErrorText(lastError), true);
    else if (!status) say(t(retry.hidden ? 'common.loading' : 'look.settings.backupUnknown'), !retry.hidden);
    else say('');
    render();
  });
  const panel = { refresh }; panels.set(host, panel); void refresh(); return panel;
}
