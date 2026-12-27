// 03ab-second-folder.js - 3.4 (plan 171, 多1): one more folder for a thread, beside the one it works in.
//
// Only a person can give it: the path comes from the folder window of Windows that Ruyi opens itself (13ca), never from a request, a model,
// the steward, an import or a copy of a thread. As given it may be changed; one press makes it read only. One case takes it along: the person
// presses for another folder or an own copy, and the conversation goes on in a new thread (13bt).
//
// What it opens    the file tools read and write there as in the thread's own folder (03 fileAllowedRoots, workspaceWriteRoots) and do not
//                  ask each time (03 covers); Claude Code gets it with --add-dir (05).
// What it never    a whole drive, a home folder, folders of Windows, of programs and of Ruyi, a network folder. What is switched off in the
// opens            settings stays off. Inside it the floors of the file tools hold as everywhere (.git/hooks, startup files, ...).
// Read only        holds the file tools in every permission mode, those of the desktop component, and Claude Code's own file tools through
//                  its deny rules. It does not hold a command or a connector: none is held inside a folder, and the page says so.
//
// Kept in <data>/sessions/_second-folders-v1.json, not in the thread: a copied or imported thread cannot bring it along. Ruyi 3.3 does not
// know the file and leaves it alone (names with _ are no threads), and its file tools do not write in sessions/ either.
//
// The folder counts by the real path it had when it was given. If that path leads somewhere else now (a junction was put in its place) or
// nowhere, it counts for nothing until a person gives it again.
//
// The thread's own folder can be moved into the second one later. Then the second one opens nothing any more, but what the person or the settings
// closed stays closed: only the own folder may be changed. A model cannot bring this about, the steward has to ask the person (13k).
const SecondFolder = (() => {
  // threads: { <thread>: { path, real, edit, at, earlier: [real] } }. path: as it was picked. earlier: only for taking back changes there.
  function clean(value) {
    const threads = {}, whole = p => typeof p === 'string' && p.length <= 2000 && path.isAbsolute(p);
    for (const [id, row] of Object.entries(value.threads && typeof value.threads === 'object' ? value.threads : {})) {
      if (safeSessionId(id) !== id || !row || typeof row !== 'object') continue;
      const earlier = (Array.isArray(row.earlier) ? row.earlier : []).filter(whole).slice(-8), given = whole(row.path) && whole(row.real);
      if (given || earlier.length) threads[id] = { ...(given ? { path: row.path, real: row.real, edit: row.edit === true, at: String(row.at || '') } : {}), earlier };
    }
    return { schema: 1, threads };
  }
  const store = DurableJsonStore.create({ id: 'second-folders', file: () => path.join(paths.sessions, '_second-folders-v1.json'), schemaVersion: 1,
    defaultValue: { schema: 1, threads: {} }, sanitize: clean, capacity: [{ path: 'threads', max: 5000 }] });
  const chains = new Map(), key = workspaceBaselinePathKey;
  const rowOf = id => (safeSessionId(id) && Object.hasOwn(store.readSync().threads, id) ? store.readSync().threads[id] : null);
  const real = p => { try { return fs.realpathSync.native(p); } catch { return ''; } };
  const inside = (p, root) => pathWithinRoot(key(p), key(root));
  const network = p => /^[\\/]{2}/.test(p);
  // Where another folder really is: the thread's own one, a row of the settings. near: the second folder, which is always on this computer.
  // A folder on another computer is not looked for, nor one on a drive that may lead there, nor through a link that does: if it does not answer, all of
  // Ruyi waits for it (21 seconds were measured). It counts as it is written. Sure are the drives of the second folder, of the data and of Windows.
  const drive = p => path.parse(String(p || '')).root.toLowerCase(), plain = p => normalizeGuardPath(stripWin32VerbatimPrefix(path.resolve(String(p))));
  const sure = (p, near) => !network(p) && [near, dataRoot(), (process.env.SystemDrive || '') + path.sep].some(at => drive(at) === drive(p));
  function where(written, near) {
    const said = plain(written);
    let at = said;
    for (let links = 0; links < 32 && sure(at, near); links++) {
      const parts = at.split(path.sep), link = parts.map((_, i) => parts.slice(0, i + 1).join(path.sep)).slice(1).find(place => { try { return fs.lstatSync(place).isSymbolicLink(); } catch { return false; } });
      if (!link) return real(at) || said;
      let to = '';
      try { to = fs.readlinkSync(link); } catch { return said; }
      at = path.resolve(path.dirname(link), plain(path.resolve(path.dirname(link), to)), path.relative(link, at));
    }
    return said;
  }
  const mainOf = (session, config, near) => where(session?.cwd || config?.defaultWorkspace || '.', near);

  // Rows of the settings with something off.
  const switchedOff = (config, what, near) => (Array.isArray(config?.workspaces) ? config.workspaces : [])
    .filter(row => row && typeof row.path === 'string' && row.path.trim()).map(row => ({ name: row.path.trim(), at: where(row.path.trim(), near), off: row[what] === false }));
  // The nearest folder of the settings decides; the one that is off if two rows name the same.
  function offAt(target, config, what) {
    if (!(config?.workspaces || []).some?.(row => row?.[what] === false)) return '';
    const rows = switchedOff(config, what, target).filter(row => inside(target, row.at)).sort((a, b) => b.at.length - a.at.length || Number(b.off) - Number(a.off));
    return rows[0]?.off ? rows[0].name : '';
  }
  // Reading is off for a folder around it or in it: then all of it stays closed. A search would read the inner one as well.
  const readingOff = (folder, config) => offAt(folder, config, 'read')
    || ((config?.workspaces || []).some?.(row => row?.read === false) ? switchedOff(config, 'read', folder).find(row => row.off && inside(row.at, folder))?.name || '' : '');

  // Why this folder can never be one, whatever the settings say; '' if it can. at: a real path.
  function closed(at, config) {
    if (network(at)) return 'network';
    if (key(path.parse(at).root) === key(at)) return 'drive';
    for (const home of userHomeFolders()) {
      if (inside(home, at)) return 'home';
      const all = path.dirname(home);
      if (/^(?:users|home)$/i.test(path.basename(all)) && key(path.dirname(at)) === key(all)) return 'home';   // of somebody else
      if (inside(at, home) && /^(?:\.|appdata$)/.test(normalizeAutoexecPath(path.relative(home, at)).split('/')[0])) return 'protected';
    }
    const own = [dataRoot(), _dataRootReal, real(dataRoot()), ...dataRootAliases()].filter(Boolean);
    if (own.some(root => inside(at, root) || inside(root, at) || inside(at, root + '-components'))) return 'protected';
    const held = p => isOsCriticalPath(p) || isProgramFilePath(p) || isAutoLoadedLaunchConfigPath(p) || userHomePersistenceHit(p)
      || !!componentProgramOf(p, null, config) || AUTOEXEC_DENYLIST.some(rule => rule.test(normalizeAutoexecPath(p)));
    if (held(at) || held(path.join(at, 'x')) || !isSourceCheckout() && inside(externalRoot(), at)) return 'protected';
    return '';
  }

  // What this thread has now, or null. state: 'ok', 'gone' (not there any more), 'moved' (the path leads somewhere else), 'own' (it is the thread's own
  // folder now), 'inside' (the own folder lies in it), 'closed' (reading is off in the settings, or it is a place that is never opened).
  // edit: may be changed now. held: the own folder lies in it, and nothing else in it may be changed. chosen: what the person chose. off: the folder
  // of the settings that says no.
  function view(session, config) {
    const row = rowOf(session?.id);
    if (!row?.real) return null;
    const now = real(row.real), base = { path: row.path, name: path.basename(row.path) || row.path, chosen: row.edit ? 'edit' : 'read', edit: false, off: '' };
    if (!now) return { ...base, state: 'gone' };
    if (key(now) !== key(row.real)) return { ...base, state: 'moved' };
    const main = mainOf(session, config, now);
    if (key(main) === key(now)) return { ...base, state: 'own' };
    if (inside(main, now)) { const off = offAt(now, config, 'write'); return { ...base, state: 'inside', off, held: !row.edit || !!off }; }
    const unread = readingOff(now, config);
    if (unread || closed(now, config)) return { ...base, state: 'closed', off: unread };
    const off = offAt(now, config, 'write');
    return { ...base, state: 'ok', edit: row.edit && !off, off, real: now };
  }

  // ── for the guard of the file tools (03) ──
  const root = (session, config, toWrite) => { const now = view(session, config); return now?.state === 'ok' && (!toWrite || now.edit) ? now.real : ''; };
  // Folders where a change of this thread may be taken back, although the thread has them no longer.
  const earlier = session => [...(rowOf(session?.id)?.earlier || []), rowOf(session?.id)?.real].filter(at => at && key(real(at) || at) === key(at));   // or a command has deleted all of it
  // This place counts like the thread's own folder: no question each time.
  const covers = (target, session, config) => { const at = root(session, config, true); return !!at && inside(target, at) && !offAt(target, config, 'write'); };
  // Why nothing is written, moved or deleted at this place (a real path), '' if this folder has nothing against it. whole: the call takes along what lies
  // in a folder. The thread's own folder is never held, also when it lies in here; what lies beside it still is. While the folder is not there, nobody
  // makes a new one in its place either.
  function refuses(target, session, config, whole) {
    const row = rowOf(session?.id), now = row?.real ? real(row.real) : '';
    if (!row?.real || now && key(now) !== key(row.real)) return '';
    if (!inside(target, row.real) && !(whole && now && inside(row.real, target))) return '';
    const off = offAt(inside(target, row.real) ? target : row.real, config, 'write');
    if (row.edit && !off) return '';
    const main = mainOf(session, config, row.real);
    if (inside(main, row.real) && inside(target, main)) return '';
    return off ? `「${off}」的「写」在设置里关着，这里不写入、移动或删除。要改，请用户到「设置 › 基础 › 工作区权限」打开它；不要换命令或连接器绕过去。 / Write is off for "${off}" in Settings, so nothing is written, moved or deleted there. To allow it, the user turns it on; do not go around it with a command or a connector.`
      : `「${row.path}」是这条对话的第二个文件夹，用户设成了只看：这里不写入、移动或删除。要改，请用户在输入框上方改；不要换命令或连接器绕过去。 / "${row.path}" is the second folder of this conversation, and the user made it read only: nothing is written, moved or deleted there. To allow it, the user changes it above the input box; do not go around it with a command or a connector.`;
  }

  // ── for Claude Code (05, 07) ──
  // One rule for its own file tools. Tried with Claude Code 2.1.201 on Windows: it knows a full path only as //c/..., not as //C:/...; signs that
  // mean something in a rule or on the command line become ? (any one sign). It then refuses in every mode, also through a junction.
  const rule = (tool, at) => `${tool}(${('//' + at.replace(/^([A-Za-z]):/, (_, drive) => drive.toLowerCase()).replace(/\\/g, '/').replace(/^\/+/, '')).replace(/[^\p{L}\p{M}\p{N} _./\-\u0080-\u{10ffff}]/gu, '?')}/**)`;
  // No rule can leave out a folder in the folder: when the own one lies in here, Claude Code is not given the second one, and only its questions to Ruyi are
  // refused (03 cliWriteTarget). Where it asks nothing, it can change the rest. The page says so.
  // Read only stays a rule also while the folder is not there or cannot be used.
  // { dirs, deny }: what is given to a program that starts now. given: the dirs a running one was started with; what it should not have any more is denied.
  function forClaude(session, config, given = []) {
    const now = view(session, config), at = now?.state === 'ok' ? now.real : '', deny = [];
    if (at && !now.edit) deny.push(rule('Edit', at));
    else if (at) for (const row of (config?.workspaces || []).some?.(one => one?.write === false) ? switchedOff(config, 'write', at) : []) if (row.off && inside(row.at, at)) deny.push(rule('Edit', row.at));
    if ((now?.state === 'gone' || now?.state === 'closed') && refuses(rowOf(session.id).real, session, config)) deny.push(rule('Edit', rowOf(session.id).real));
    for (const dir of given) if (dir !== at && !inside(mainOf(session, config, dir), dir)) deny.push(rule('Edit', dir), rule('Read', dir));
    return { dirs: at ? [at] : [], deny: [...new Set(deny)] };
  }

  // A further folder of the settings (Claude Code gets those as well, 05) that must not be given: it lies where nothing may be changed, or,
  // with the own folder in the second one, it takes that whole one along.
  function bars(dir, session, config) {
    const row = rowOf(session?.id);
    if (!row?.real) return false;
    const at = where(dir, row.real);
    return !!refuses(at, session, config) || !!view(session, config)?.held && inside(row.real, at);
  }

  // A command can name the second folder by its full path, its Git Bash path or a relative path (..\more, part/a.js, ./part/a.js).
  // The own folder can lie beside it under a name that begins the same way ("app - Copy" beside "app"): that one is not named then, however it is written.
  function named(session, config, text) {
    const now = view(session, config);
    if (now?.state !== 'ok') return '';
    const flat = p => String(p || '').replace(/\//g, '\\').replace(/\\{2,}/g, '\\').toLowerCase(), said = flat(text);
    const main = mainOf(session, config, now.real), own = flat(main).startsWith(flat(now.real)) ? flat(main).slice(flat(now.real).length).split('\\')[0] : '';
    const word = rest => /^[\p{L}\p{N}_-]/u.test(rest), from = path.relative(main, now.real), names = [now.real, now.path, now.real.replace(/^([a-z]):/i, '\\$1'), ...(from.startsWith('..') ? [from] : [])];
    if (from && inside(now.real, main) && said.split(flat(from) + '\\').slice(0, -1).some(prefix => /(?:^|[\s"'`(=])(?:\.\\)?$/.test(prefix))) return now.real;
    const at = names.map(flat).some(p => said.split(p).slice(1).some(rest => !word(rest) && !(own && rest.startsWith(own) && !word(rest.slice(own.length)))));
    return at ? now.real : '';
  }
  // The line for the model, '' without a second folder.
  function note(session, config, words) { const now = view(session, config); return now?.state === 'ok' || now?.held ? words.secondFolder(now.path, now.edit, now.held) : ''; }

  // ── the person's hand (13ca) ──
  const change = (id, work) => runKeyedChain(chains, 'all', async () => {
    // Read anew: a file that cannot be read just now is not written over (this throws), a damaged one is kept beside.
    const kept = await readJsonForUpdate(store.filePath(), value => value.schema === 1), threads = kept ? clean(kept).threads : {};
    const after = work(threads[id] || { earlier: [] });
    delete threads[id];
    if (after) threads[id] = after;
    try { await store.write({ schema: 1, threads }); } catch (error) { store.invalidate(); throw error; }   // not stored: it does not count either
    RUYI_EVENTS.emit('session.second_folder', { sessionId: id });
  });
  const past = (row, now = '') => [...new Set([...(row.earlier || []), row.real].filter(at => at && at !== now))].slice(-8);
  // Why a picked folder is not taken: { code, folder }, or null. session: head of the thread.
  function objection(picked, session, config) {
    const no = (code, folder = picked) => ({ code, folder });
    if (network(picked)) return no('network');
    const at = real(picked), main = mainOf(session, config, at);
    let stat = null; try { stat = at && fs.statSync(at); } catch { /* gone in between */ }
    if (!stat || !stat.isDirectory()) return no('gone');
    const never = closed(at, config);
    if (never) return no(never);
    if (inside(at, main)) return no('own');
    if (inside(main, at)) return no('around');
    const unread = readingOff(at, config);
    return unread ? no('read_off', unread) : null;
  }
  const add = (id, picked) => change(id, row => ({ path: path.resolve(picked), real: real(picked), edit: true, at: nowIso(), earlier: past(row, real(picked)) }));
  const readOnly = id => change(id, row => (row.real ? { ...row, edit: false } : row.earlier.length ? row : null));
  const remove = id => change(id, row => { const earlier = past(row); return earlier.length ? { earlier } : null; });
  // The conversation goes on in a new thread because the person pressed for another folder or an own copy (13bt): that thread keeps the second
  // folder, checked like a new one. With the same right, except: where it did not count because the old own folder was it or lay in it, it goes
  // along read only, or it would open what the old thread never had. -> '' if it goes along or there is none, else the name of the one that stays behind.
  async function carry(old, next, config) {
    const row = rowOf(old?.id);
    if (!row?.real) return '';
    const name = path.basename(row.path) || row.path;
    try {
      if (objection(row.path, next, config) || key(real(row.path)) !== key(row.real)) return name;
      const edit = row.edit && !inside(mainOf(old, config, row.real), row.real);
      await change(next.id, () => ({ path: row.path, real: row.real, edit, at: nowIso(), earlier: [] }));
      return '';
    } catch { return name; }   // the list cannot be written: said, and the move goes on
  }
  // A thread that has not talked yet moves into its own copy with its own id (13bt), so carry does not run. Once it stands outside here,
  // its old row would open it for changes again: keep it read only, as carry does, when the old own folder was this one or lay in it.
  async function carryOwn(session, config) {
    const row = rowOf(session?.id);
    if (!row?.real || !row.edit || !inside(mainOf(session, config, row.real), row.real)) return;
    await change(session.id, now => (now.real && now.edit ? { ...now, edit: false } : now));
  }
  RUYI_EVENTS.subscribe((name, payload) => { if (name === 'thread.removed' && rowOf(payload?.sessionId)) change(payload.sessionId, () => null).catch(() => {}); });
  // The modules between 03 and 13 reach it through the hooks: a call by name would pull this file into their ring.
  Object.assign(SecondFolderHooks, { has: session => !!rowOf(session?.id)?.real, root, earlier, covers, refuses, forClaude, bars, named, note, carry, carryOwn,
    nameOf: session => path.basename(rowOf(session?.id)?.path || '') });
  return Object.freeze({ view, root, forClaude, named, note, objection, add, readOnly, remove, store });
})();
