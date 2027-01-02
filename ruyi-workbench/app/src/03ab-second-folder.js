// 03ab-second-folder.js - additional folders for a thread, beside the one it works in.
//
// Only a person can give it: the path comes from the folder window of Windows that Ruyi opens itself (13ca), never from a request, a model,
// the steward, an import or a copy of a thread. As given it may be changed; one press makes it read only. One case takes it along: the person
// presses for another folder or an own copy, and the conversation goes on in a new thread (13bt).
//
// What it opens    the file tools read and write there as in the thread's own folder (03 fileAllowedRoots, workspaceWriteRoots) and do not
//                  ask each time (03 covers); Claude Code gets it with --add-dir (05).
// What it never    a whole drive, a home folder, folders of Windows, of programs and of Ruyi, a network folder. What is switched off in the
// opens            settings stays off. Inside it the floors of the file tools hold as everywhere (.git/hooks, startup files, ...).
// Read only        holds the file tools in every permission mode, those of the desktop component, and Claude Code's own file tools: through its deny
//                  rules, which compare text, and through a question to Ruyi before each change (05a claudeWriteCheck, 03 cliHeldWrite).
//                  It does not hold a command or a connector: none is held inside a folder, and the page says so.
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
  // threads: { <thread>: { folders: [{ path, real, edit, at }], earlier: [real], path, real, edit, at } }. path: as it was picked. earlier: only for taking back
  // changes there. The four beside the list are one of the folders again, for Ruyi 3.5: it knows one only. It gets a read only one if there is any, or
  // it would not hold it any more. So it never has more than was given. What it writes has no list, and then that one is all there is.
  const LIMIT = 200;
  const whole = p => typeof p === 'string' && p.length <= 32767 && path.isAbsolute(p) && !/^[\\/]{2}/.test(p);
  function clean(value) {
    const threads = {};
    for (const [id, row] of Object.entries(value.threads && typeof value.threads === 'object' ? value.threads : {})) {
      if (safeSessionId(id) !== id || !row || typeof row !== 'object') continue;
      const earlier = (Array.isArray(row.earlier) ? row.earlier : []).filter(whole).slice(-LIMIT);
      const folders = (Array.isArray(row.folders) ? row.folders : [row]).slice(0, LIMIT)
        .filter(item => whole(item?.path) && whole(item.real))
        .map(item => ({ path: item.path, real: item.real, edit: item.edit === true, at: String(item.at || '') }));
      if (folders.length || earlier.length) threads[id] = { ...(folders.find(item => !item.edit) || folders[0]), folders, earlier };
    }
    return { schema: 1, threads };
  }
  const store = DurableJsonStore.create({ id: 'second-folders', file: () => path.join(paths.sessions, '_second-folders-v1.json'), schemaVersion: 1,
    defaultValue: { schema: 1, threads: {} }, sanitize: clean, capacity: [{ path: 'threads', max: 5000 }] });
  const chains = new Map(), key = workspaceBaselinePathKey;
  const rowOf = id => (safeSessionId(id) && Object.hasOwn(store.readSync().threads, id) ? store.readSync().threads[id] : null);
  // An unsent task has no id or durable row. Only the picker can fill these rows.
  const drafts = new WeakMap();
  const rowsOf = session => drafts.get(session)?.folders || rowOf(session?.id)?.folders || [];
  function preview(head, previous) {
    drafts.set(head, { folders: rowsOf(previous).map(row => ({ ...row })), earlier: [] });
    return head;
  }
  function acceptDraft(head, session, config) {
    return change(session.id, row => {
      for (const item of rowsOf(head)) {
        const at = real(item.path), no = objection(item.path, session, config, at);
        if (no || at !== item.real) throw apiFailure('second_folder.' + (no?.code || 'changed'), { path: item.path, folder: no?.folder || item.path }, 'Choose the folder again', 409);
        row.folders.push({ ...item });
      }
      return row;
    });
  }
  // Everything here looks at the disk through these two, and waits for it. link: where it leads, '' if it is none, null if that cannot be read.
  const onDisk = { real: p => { try { return fs.realpathSync.native(p); } catch { return ''; } },
    link: p => { try { if (!fs.lstatSync(p).isSymbolicLink()) return ''; } catch { return ''; } try { return fs.readlinkSync(p); } catch { return null; } } };
  let disk = onDisk;
  const real = p => disk.real(p);
  // The same answer without a call that all of Ruyi waits for (03 cliHeldPlace): what is not known yet is fetched beside, then it is worked out once more.
  // look: { real(p), link(p) }, promises of the same. Whatever they throw (too late) goes through.
  async function beside(work, look) {
    await store.read();
    const known = new Map(), from = kind => p => { const name = kind + '|' + p; if (!known.has(name)) throw { name, kind, p, unknown: known }; return known.get(name); };
    const noted = { real: from('real'), link: from('link') };
    for (;;) {
      let want;
      disk = noted;
      try { return work(); } catch (no) { if (no?.unknown !== known) throw no; want = no; } finally { disk = onDisk; }
      known.set(want.name, await look[want.kind](want.p));
    }
  }
  // Every call of a tool asks about every folder of its thread, and there can be 200: names are compared first, and only a folder that has to do with it is looked at.
  const lies = (at, root) => at === root || at.startsWith(root.endsWith(path.sep) ? root : root + path.sep);   // two keys
  const inside = (p, root) => lies(key(p), key(root));
  const keys = new WeakMap(), keyOf = row => { if (!keys.has(row)) keys.set(row, key(row.real)); return keys.get(row); };
  const around = (session, row) => rowsOf(session).filter(other => other !== row && lies(keyOf(row), keyOf(other)));
  const network = p => /^[\\/]{2}/.test(p);
  // Where another folder really is: the thread's own one, a row of the settings. near: the second folder, which is always on this computer.
  // A folder on another computer is not looked for, nor one on a drive that may lead there, nor through a link that does: if it does not answer, all of
  // Ruyi waits for it (21 seconds were measured). It counts as it is written. Sure are the drives of the second folder, of the data and of Windows.
  // seen: what one question has found out so far, for all folders of the thread. The next question looks again.
  const drive = p => path.parse(String(p || '')).root.toLowerCase(), plain = p => normalizeGuardPath(stripWin32VerbatimPrefix(path.resolve(String(p))));
  const sure = (p, near) => !network(p) && [near, dataRoot(), (process.env.SystemDrive || '') + path.sep].some(at => drive(at) === drive(p));
  function where(written, near, seen = new Map()) {
    const name = drive(near) + '|' + written;
    if (!seen.has(name)) seen.set(name, follow(written, near));
    return seen.get(name);
  }
  function follow(written, near) {
    const said = plain(written);
    let at = said;
    for (let links = 0; links < 32 && sure(at, near); links++) {
      const parts = at.split(path.sep), link = parts.map((_, i) => parts.slice(0, i + 1).join(path.sep)).slice(1).find(place => disk.link(place) !== '');
      if (!link) return real(at) || said;
      const to = disk.link(link);
      if (to === null) return said;
      at = path.resolve(path.dirname(link), plain(path.resolve(path.dirname(link), to)), path.relative(link, at));
    }
    return said;
  }
  const mainOf = (session, config, near, seen) => where(session?.cwd || config?.defaultWorkspace || '.', near, seen);

  // Rows of the settings with something off.
  const switchedOff = (config, what, near, seen) => (Array.isArray(config?.workspaces) ? config.workspaces : [])
    .filter(row => row && typeof row.path === 'string' && row.path.trim()).map(row => ({ name: row.path.trim(), at: where(row.path.trim(), near, seen), off: row[what] === false }));
  // The nearest folder of the settings decides; the one that is off if two rows name the same.
  function offAt(target, config, what, seen) {
    if (!(config?.workspaces || []).some?.(row => row?.[what] === false)) return '';
    const rows = switchedOff(config, what, target, seen).filter(row => inside(target, row.at)).sort((a, b) => b.at.length - a.at.length || Number(b.off) - Number(a.off));
    return rows[0]?.off ? rows[0].name : '';
  }
  // Reading is off for a folder around it or in it: then all of it stays closed. A search would read the inner one as well.
  const readingOff = (folder, config, seen) => offAt(folder, config, 'read', seen)
    || ((config?.workspaces || []).some?.(row => row?.read === false) ? switchedOff(config, 'read', folder, seen).find(row => row.off && inside(row.at, folder))?.name || '' : '');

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
  // Those are many questions, and the answer for a folder that was given hardly ever changes: asked again after a few seconds. The file tools ask them anew
  // for every file they change (03), and so does the window (objection).
  const lately = new Map();
  function closedNow(at, config) {
    const now = performance.now(), known = lately.get(at);
    if (known?.until > now || disk !== onDisk) return known?.no || '';   // beside: it was asked when the program got the folder
    if (lately.size > 1000) lately.clear();
    const no = closed(at, config);
    lately.set(at, { no, until: now + 5000 });
    return no;
  }

  // What this thread has now, or null. state: 'ok', 'gone' (not there any more), 'moved' (the path leads somewhere else), 'own' (it is the thread's own
  // folder now), 'inside' (the own folder lies in it), 'closed' (reading is off in the settings, or it is a place that is never opened).
  // edit: may be changed now. held: the own folder lies in it, and nothing else in it may be changed. chosen: what the person chose. off: the folder
  // of the settings that says no. When it lies in another one of the thread, or a file in both, the stricter right counts.
  function inspect(row, session, config, seen = new Map()) {
    const now = real(row.path), base = { path: row.path, chosen: row.edit ? 'edit' : 'read', edit: false, off: '' };
    if (!now) return { ...base, state: 'gone' };
    if (key(now) !== key(row.real)) return { ...base, state: 'moved' };
    const main = mainOf(session, config, now, seen);
    if (key(main) === key(now)) return { ...base, state: 'own' };
    if (inside(main, now)) { const off = offAt(now, config, 'write', seen); return { ...base, state: 'inside', off, held: !row.edit || !!off }; }
    const unread = readingOff(now, config, seen);
    if (unread || closedNow(now, config)) return { ...base, state: 'closed', off: unread };
    const off = offAt(now, config, 'write', seen);
    return { ...base, state: 'ok', edit: row.edit && !off && !around(session, row).some(other => refusal(other, now, session, config, false, seen)), off, real: now };
  }

  function namesOf(session) {
    const rows = rowsOf(session), seen = new Set(), twins = new Set();
    for (const p of [...rows.map(row => row.path), session?.cwd].filter(Boolean)) {
      const name = path.basename(p).toLowerCase();
      if (seen.has(name)) twins.add(name);
      seen.add(name);
    }
    const result = new Map(), labels = new Map();
    for (const row of rows) {
      const name = path.basename(row.path), label = twins.has(name.toLowerCase()) ? path.join(path.basename(path.dirname(row.path)), name) : name;
      const other = labels.get(label.toLowerCase());
      if (other) result.set(other.real, other.path);
      labels.set(label.toLowerCase(), row);
      result.set(row.real, other ? row.path : label);
    }
    return result;
  }
  const inspectAll = (session, config, rows = rowsOf(session), seen = new Map()) => rows.map(row => inspect(row, session, config, seen));
  // For the page. within: the nearest one of the thread around it.
  function views(session, config) {
    const rows = rowsOf(session), names = namesOf(session);
    return inspectAll(session, config).map((now, i) => {
      const [outer] = around(session, rows[i]).sort((a, b) => b.real.length - a.real.length);
      return { ...now, name: names.get(rows[i].real), ...(outer ? { within: outer.path } : {}), ...(now.held && open.has(session?.id) ? { open: true } : {}) };
    });
  }
  const view = (session, config) => views(session, config)[0] || null;
  // Threads whose last Claude Code did not take up the question before its changes (05a): what only that question held is open to it. -> true if this is new.
  const open = new Set();
  const unchecked = (id, yes) => (yes ? !open.has(id) && !!open.add(id) : open.delete(id));
  // target: a real path. Then only the folders around it.
  function roots(session, config, toWrite, target) {
    const at = target === undefined ? '' : key(target), rows = rowsOf(session).filter(row => !at || lies(at, keyOf(row)));
    return inspectAll(session, config, rows).filter(now => now.state === 'ok' && (!toWrite || now.edit)).map(now => now.real);
  }
  const root = (session, config, toWrite) => roots(session, config, toWrite)[0] || '';
  // Folders where a change of this thread may be taken back, although the thread has them no longer, or a command has deleted all of one.
  const earlier = (session, target) => [...(rowOf(session?.id)?.earlier || []), ...rowsOf(session).map(row => row.real)]
    .filter(at => (target === undefined || inside(target, at)) && key(real(at) || at) === key(at));
  // This place counts like the thread's own folder: no question each time.
  const covers = (target, session, config) => roots(session, config, true, target).length > 0 && !refuses(target, session, config);
  // Why nothing is written, moved or deleted at this place (a real path), '' if this folder has nothing against it. whole: the call takes along what lies
  // in a folder. The thread's own folder is never held, also when it lies in here; what lies beside it still is. While the folder is not there, nobody
  // makes a new one in its place either.
  // A reason is the same wherever it is given; code names it. Said in both languages, for most of those who are told do not know which one the page has.
  const WRITE_OFF = name => ({ code: 'write_off', zh: `「${name}」的「写」在设置里关着，这里不写入、移动或删除。要改，请用户到「设置 › 基础 › 工作区权限」打开它；不要换命令或连接器绕过去。`,
    en: `Write is off for "${name}" in Settings, so nothing is written, moved or deleted there. To allow it, the user turns it on; do not go around it with a command or a connector.` });
  const READ_ONLY = name => ({ code: 'read_only', zh: `「${name}」是这条对话加的文件夹，用户设成了只看：这里不写入、移动或删除。要改，请用户在输入框下方改；不要换命令或连接器绕过去。`,
    en: `"${name}" is an additional folder of this conversation, and the user made it read only: nothing is written, moved or deleted there. To allow it, the user changes it below the input box; do not go around it with a command or a connector.` });
  const NOT_HERE = name => ({ code: 'folder_taken', zh: `「${name}」已经不是这条对话的文件夹了，这里不写入。要用它，请用户在输入框下方重新加上。`,
    en: `"${name}" is no longer a folder of this conversation, so nothing is written there. To use it, the user adds it again below the input box.` });
  const says = reason => (reason ? reason.zh + ' / ' + reason.en : '');
  const refuses = (target, session, config, whole) => says(reasonAt(target, session, config, whole));
  function reasonAt(target, session, config, whole) {
    const at = key(target), seen = new Map();
    for (const row of rowsOf(session)) {
      const reason = (lies(at, keyOf(row)) || whole && lies(keyOf(row), at)) && refusal(row, target, session, config, whole, seen);
      if (reason) return reason;
    }
    return null;
  }
  function refusal(row, target, session, config, whole, seen) {
    const below = lies(key(target), keyOf(row));
    if (!below && !(whole && lies(keyOf(row), key(target)))) return null;
    const now = real(row.real);
    if (now ? key(now) !== key(row.real) : !below) return null;
    const off = offAt(below ? target : row.real, config, 'write', seen)
      || (whole && config?.workspaces?.some?.(w => w?.write === false) && switchedOff(config, 'write', row.real, seen).find(w => w.off && inside(w.at, target) && inside(w.at, row.real))?.name);
    if (row.edit && !off) return null;
    const main = mainOf(session, config, row.real, seen);
    if (inside(main, row.real) && inside(target, main)) return null;
    return off ? WRITE_OFF(off) : READ_ONLY(row.path);
  }

  // ── for Claude Code (05, 07) ──
  // One rule for its own file tools. Tried with Claude Code 2.1.201 on Windows: it knows a full path only as //c/..., not as //C:/... As a rule it refuses in every mode, also through a junction. In full auto it does not know
  // the folder again under a short name (READON~1), behind \\?\ or as \\localhost\C$\... (2.1.358 does, but not behind a subst drive). So with any rule it also asks Ruyi
  // before each change (hold): that holds under every name.
  // The rule says exactly this folder: brackets stand behind a \\ in it, all other signs of a file name on Windows as they are (tried with 2.1.201 and 2.1.358, one by one, on the
  // command line, in a file and over the channel). What is left is for other systems and becomes ? (any one sign). loose: for cmd.exe, which changes some of them on the way (01 claudeFolderRules).
  const rule = (tool, at) => `${tool}(${('//' + at.replace(/^([A-Za-z]):/, (_, drive) => drive.toLowerCase()).replace(/\\/g, '/').replace(/^\/+/, '')).replace(/[()[\]]/g, '\\$&').replace(/(?!\\[()[\]])[^\p{L}\p{M}\p{N} _./\-()[\]!#$%&'+,;=@^`{}~\u0080-\u{10ffff}]/gu, '?')}/**)`;
  const loose = line => line.replace(/^(\w+\()(.*)(\)$)/s, (_, head, body, tail) => head + body.replace(/\\[()[\]]|[!#$%&'+,;=@^`{}~]/g, '?') + tail);
  // Nor does it follow a drive letter that stands for a folder (subst). The note for the model calls a folder by the name it was picked under, so that name is
  // held as well, and what lies in the folder under it. named: the folders that have another name than their real one.
  const names = (at, named) => [at, ...named.filter(row => lies(key(at), keyOf(row))).map(row => path.join(row.path, path.relative(row.real, at)))], edits = (at, named) => names(at, named).map(name => rule('Edit', name));
  // No rule can leave out a folder in the folder: when the own one lies in here, Claude Code is not given the second one, and there is no rule. Its question to Ruyi
  // holds the rest of it (hold).
  // Read only stays a rule also while the folder is not there or cannot be used.
  // { dirs, deny, hold }: what is given to a program that starts now. hold: it asks Ruyi before it changes a file (05a). bare: for some of it there is only that question. given, before: the dirs and named a running one
  // was started with; what it should not have any more is denied.
  function forClaude(session, config, given = [], before = []) {
    const dirs = [], deny = [], rows = rowsOf(session), seen = new Map();
    const all = inspectAll(session, config, rows, seen), named = rows.filter((row, i) => all[i].state !== 'moved' && key(row.path) !== keyOf(row));
    for (const [i, now] of all.entries()) {
      const at = rows[i].real;
      if (now.state === 'ok') {
        dirs.push(at);
        if (!now.edit) deny.push(...edits(at, named));
        else if (config?.workspaces?.some?.(one => one?.write === false)) {
          for (const row of switchedOff(config, 'write', at, seen)) if (row.off && inside(row.at, at)) deny.push(...edits(row.at, named));
        }
      } else if (['gone', 'closed', 'moved'].includes(now.state) && refuses(at, session, config)) deny.push(...edits(at, named));
    }
    for (const dir of given) if (!dirs.includes(dir) && !inside(mainOf(session, config, dir, seen), dir)) for (const name of names(dir, before)) deny.push(rule('Edit', name), rule('Read', name));
    // The own folder lies in one that may be changed, but a part of that one is switched off in the settings.
    const shut = (now, at) => now.state === 'inside' && config?.workspaces?.some?.(one => one?.write === false) && switchedOff(config, 'write', at, seen).some(row => row.off && inside(row.at, at));
    const bare = all.some((now, i) => now.held || shut(now, rows[i].real));
    return { dirs, deny: [...new Set(deny)], ...(deny.length || bare ? { hold: true } : {}), ...(bare ? { bare } : {}), ...(named.length ? { named } : {}) };
  }
  // The same for one place (a real path): a folder that a running Claude Code was given and the thread has no longer. null if it is none.
  function taken(target, session, config, given = []) {
    const dir = given.find(at => inside(target, at) && !roots(session, config, false, at).some(now => key(now) === key(at)) && !inside(mainOf(session, config, at), at));
    return dir ? NOT_HERE(dir) : null;
  }

  // A further folder of the settings (Claude Code gets those as well, 05) that must not be given: it lies where nothing may be changed, or,
  // with the own folder in the second one, it takes that whole one along.
  function bars(dir, session, config) {
    const seen = new Map();
    return rowsOf(session).some(row => {
      const at = where(dir, row.real, seen);
      return !!refusal(row, at, session, config, false, seen) || inside(row.real, at) && !!inspect(row, session, config, seen).held;
    });
  }

  // A command can name a folder by its full path, its Git Bash path or a relative path (..\more, part/a.js, ./part/a.js), from the own folder or from cwd,
  // where it begins. Another folder of the thread can lie beside it under a name that begins the same way ("app - Copy" beside "app"): then "app" is not
  // named, however that one is written.
  function namedRoots(session, config, text, cwd = '') {
    const rows = rowsOf(session), said = flat(text), seen = new Map();
    if (!rows.length) return [];
    const near = rows[0].real, begins = [...new Set([mainOf(session, config, near, seen), ...(cwd ? [where(cwd, near, seen)] : [])])], all = [...begins, ...rows.flatMap(row => [row.real, row.path])].map(flat);
    return inspectAll(session, config, rows.filter(row => isNamed(row, said, begins, all)), seen).filter(now => now.state === 'ok').map(now => now.real);
  }
  const flat = p => String(p || '').replace(/\//g, '\\').replace(/\\{2,}/g, '\\').toLowerCase(), word = rest => /^[\p{L}\p{N}_-]/u.test(rest);
  function isNamed(row, said, begins, all) {
    const names = [row.real, row.path, row.real.replace(/^([a-z]):/i, '\\$1')];
    for (const begin of begins) {
      const from = path.relative(begin, row.real);
      if (from.startsWith('..')) names.push(from);
      else if (from && inside(row.real, begin) && said.split(flat(from) + '\\').slice(0, -1).some(prefix => /(?:^|[\s"'`(=])(?:\.\\)?$/.test(prefix))) return true;
    }
    let longer;
    const others = () => (longer ||= [row.real, row.path].map(flat).flatMap(own => all.filter(at => at.startsWith(own)).map(at => at.slice(own.length).split('\\')[0]).filter(Boolean)));
    return names.map(flat).some(p => said.includes(p) && said.split(p).slice(1).some(rest => !word(rest) && !others().some(end => rest.startsWith(end) && !word(rest.slice(end.length)))));
  }
  const named = (session, config, text) => namedRoots(session, config, text)[0] || '';
  // The lines for the model, one for each folder, '' without any.
  function note(session, config, words) {
    return inspectAll(session, config).filter(now => now.state === 'ok' || now.held)
      .map(now => words.secondFolder(now.path, now.edit, now.held)).join('\n');
  }

  // ── the person's hand (13ca) ──
  const change = (id, work) => drafts.has(id) ? work(drafts.get(id)) : runKeyedChain(chains, 'all', async () => {
    // Read anew: a file that cannot be read just now is not written over (this throws), a damaged one is kept beside.
    const kept = await readJsonForUpdate(store.filePath(), value => value.schema === 1), threads = kept ? clean(kept).threads : {};
    const after = work(threads[id] || { folders: [], earlier: [] });
    delete threads[id];
    if (after && (after.folders.length || after.earlier.length)) threads[id] = after;
    try { await store.write({ schema: 1, threads }); } catch (error) { store.invalidate(); throw error; }   // not stored: it does not count either
    RUYI_EVENTS.emit('session.second_folder', { sessionId: id });
  });
  // Why a picked folder is not taken: { code, folder }, or null. session: head of the thread.
  function objection(picked, session, config, at = network(picked) ? '' : real(picked), asMain = false) {
    const no = (code, folder = picked) => ({ code, folder });
    if (network(picked)) return no('network');
    if (!whole(picked) || !at) return no('gone');
    if (network(at)) return no('network');
    if (asMain && (offAt(at, config, 'write') || refuses(at, session, config))) return no('protected');
    const main = mainOf(session, config, at);
    let stat = null; try { stat = at && fs.statSync(at); } catch { /* gone in between */ }
    if (!stat || !stat.isDirectory()) return no('gone');
    const never = closed(at, config);
    if (never) return no(never);
    if (!asMain && inside(at, main)) return no('own');
    if (!asMain && inside(main, at)) return no('around');
    const unread = readingOff(at, config);
    return unread ? no('read_off', unread) : null;
  }
  // Only picker results reach this operation. Check and save the very same physical path in one serial change.
  async function add(id, picked, session, config) {
    const refused = [], added = [];
    await change(id, row => {
      for (const name of [picked].flat()) {
        const at = network(name) ? '' : real(name), no = session && objection(name, session, config, at);
        if (no) { refused.push({ path: name, ...no }); continue; }
        if (!at) continue;
        const same = row.folders.find(item => key(item.real) === key(at));
        const stale = row.folders.find(item => key(item.path) === key(name) && item !== same);
        if (stale) drop(row, stale);
        if (!same && row.folders.length >= LIMIT) { refused.push({ path: name, code: 'limit' }); continue; }
        const folder = { path: path.resolve(name), real: at, edit: true, at: nowIso() };
        if (same) Object.assign(same, folder);
        else row.folders.push(folder);
        row.earlier = row.earlier.filter(p => key(p) !== key(at));
        added.push(folder.path);
      }
      return row;
    });
    return { added, refused };
  }
  // One that was read only goes: what lies in it and in another one stays closed, so that one is read only from now on. More rights always go through the window.
  function closes(gone, folders) {
    if (!gone.edit) for (const other of folders) if (inside(other.real, gone.real) || inside(gone.real, other.real)) other.edit = false;
  }
  function drop(row, folder) {
    closes(folder, row.folders);
    row.earlier = [...row.earlier.filter(at => at !== folder.real), folder.real].slice(-LIMIT);
    row.folders.splice(row.folders.indexOf(folder), 1);
  }
  const select = (row, name) => name === undefined && row.folders.length === 1 ? row.folders[0] : row.folders.find(item => item.path === name);
  const readOnly = (id, name) => change(id, row => {
    const folder = select(row, name);
    if (folder) folder.edit = false;
    return row;
  });
  const remove = (id, name) => change(id, row => {
    const folder = select(row, name);
    if (folder) drop(row, folder);
    return row;
  });
  // The conversation goes on in a new thread because the person pressed for another folder or an own copy (13bt): that thread keeps the folders, each checked
  // like a new one, with at most the right it had: one that did not count, because the old own folder was it or lay in it, goes along read only.
  // -> the names of those that stay behind, '' if there are none.
  async function carry(old, next, config) {
    const rows = rowsOf(old);
    if (!rows.length) return '';
    const before = views(old, config), folders = [], lost = [], left = [];
    try {
      for (const [i, row] of rows.entries()) {
        const at = real(row.path);
        if (objection(row.path, next, config, at) || key(at) !== keyOf(row)) { lost.push(before[i].name); left.push(row); continue; }
        folders.push({ ...row, edit: row.edit && before[i].state === 'ok', at: nowIso() });
      }
      for (const row of left) closes(row, folders);
      if (folders.length) await change(next.id, () => ({ folders, earlier: [] }));
      return lost.join(', ');
    } catch { return before.map(now => now.name).join(', '); }   // the list cannot be written: said, and the move goes on
  }
  // A thread that has not talked yet moves into its own copy with its own id (13bt), so carry does not run. Once it stands outside of one that its old own
  // folder was or lay in, that one would open for changes again: it stays read only, as with carry.
  async function carryOwn(session, config) {
    if (!rowsOf(session).length) return;
    await change(session.id, row => {
      for (const item of row.folders) if (inside(mainOf(session, config, item.real), item.real)) item.edit = false;
      return row;
    });
  }
  RUYI_EVENTS.subscribe((name, payload) => { if (name === 'thread.removed' && rowOf(payload?.sessionId)) change(payload.sessionId, () => null).catch(() => {}); });
  // The modules between 03 and 13 reach it through the hooks: a call by name would pull this file into their ring.
  Object.assign(SecondFolderHooks, { has: session => rowsOf(session).length > 0, roots, earlier, covers, refuses, reasonAt, writeOff: WRITE_OFF, taken, beside, unchecked, places: session => rowsOf(session).map(row => row.real), forClaude, rule, loose, bars, namedRoots, note, carry, carryOwn,
    namesOf });
  return Object.freeze({ views, view, roots, root, forClaude, named, note, objection, preview, acceptDraft, add, readOnly, remove, store });
})();
