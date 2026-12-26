// A thread waits for its folder and the person does not want to wait (3.4): the same sentence, with its attachments, goes to
// work in another folder at once.
//
//   POST /api/steward/arbiter/elsewhere  { sessionId, uncommitted?, empty? }
//
//   The folder is a repository    a worktree on a branch of its own, from the last commit. Files that are not committed yet are
//                                 not in it: refused once with their number (thread.copy_uncommitted), `uncommitted` goes on.
//                                 Nothing is merged back and nothing deletes it. If git cannot do it, the answer says why
//                                 (thread.copy_failed), and `empty` takes an empty folder instead.
//                                 The copy has all folders of the repository. If something is switched off for one of them, it is
//                                 refused with its name (thread.folder_limited_inside); `empty` is still possible.
//   It is not                     a new empty folder where the steward puts its own (13k stewardDeriveThreadCwd)
//
//   The thread has not begun      it moves itself: the turn that waits goes on in the new folder.
//   It has been talking           a new thread with the conversation so far, named after the old one. Claude Code loses its own
//                                 memory of a conversation when the folder changes, so the old thread is not moved.
//
// Engine and permission are those of the thread. A folder with something switched off (reading, writing, commands) is not
// left this way: in the new one it would be allowed. While the folder is made the turn keeps its place and does not start, so
// it runs once, here or there. Nothing happens, { moved: false }, if it was its turn already, if the person stopped it or said
// something else meanwhile (reason 'stopped'), and if the folder is being made already (reason 'being_made').
//
// The same choice before anything is sent (plan 171), while another thread is at work in the repository of an idle one:
//
//   POST /api/steward/arbiter/elsewhere  { sessionId, before: true, look: true }        -> { offer, place }
//   POST /api/steward/arbiter/elsewhere  { sessionId, before: true, message?, uncommitted? }  -> { moved, ... }
//
//   offer   who is at work there, or null: nothing is shown without a repository, without somebody else at work, while the
//           thread itself runs, or with a limit on its folder. A look makes nothing and starts no program.
//   place   the branch and folder of a thread that works in a copy (read from its .git file, nothing is stored), or null;
//           idle: the thread does not run, so a page may take the folder over.
//
// It moves only, it sends nothing: the person's sentence goes out afterwards, once, to the thread that then has the copy. A
// sentence sent while the copy is made runs where it was sent, and the copy is taken away again (reason 'began'). If nobody
// else is at work any more, nothing is made (reason 'alone').
const threadFolderFail = (code, params = {}, message = '') => Object.assign(new Error(message), { apiCode: code, params, statusCode: 409 });
const threadFolderWhy = said => redact(said?.timedOut ? 'git: timeout' : String(said?.stderr || said?.error?.message || '')).trim().slice(0, 300);

// git may be missing, too slow, or refuse the folder of another user. Surely no repository is only a folder without .git, there and above.
// -> the folder that has the .git, '' if surely none does.
async function threadFolderGitTop(from) {
  for (let dir = await realpathForContainment(from), up; ; dir = up) {
    if (await fsp.lstat(path.join(dir, '.git')).then(() => true, error => !['ENOENT', 'ENOTDIR'].includes(error.code))) return dir;
    if ((up = path.dirname(dir)) === dir) return '';
  }
}
async function threadFolderCopy({ top, hookFlags }, dir, slug) {
  // `add` runs the filters of the person's git (files in git-lfs need them), but no hooks: nobody expects them from this button.
  const git = (args, options) => runGit(['-c', 'core.hooksPath=' + process.execPath, ...hookFlags, '-C', top, ...args], top, 10 * 60 * 1000, options);
  const name = 'ruyi/' + (slug.replace(/[\s~^:?*[\]\\{}@'"`$&|;<>()!#%]+/g, '-').replace(/\.{2,}/g, '.').replace(/(\.lock)+$/i, '').replace(/^[-.]+|[-.]+$/g, '') || 'thread');
  let branch = name;
  for (let i = 2; (await git(['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch])).ok; i++) branch = name + '-' + i;
  const added = await git(['worktree', 'add', '-q', '-b', branch, dir, 'HEAD'], { commits: true });
  if (added.ok) return branch;
  await git(['worktree', 'remove', '--force', dir]); await git(['worktree', 'prune']); await git(['branch', '-D', branch]);
  throw threadFolderFail('thread.copy_failed', {}, threadFolderWhy(added));
}
// -> { cwd, kind: 'copy' | 'empty', branch, undo }
async function threadFolderMake({ title, from, sessionId, config, empty, uncommitted }) {
  let top = '', guard;
  if (!empty) {
    guard = await gitReadOnlyGuard(from, 15000);
    if (guard.ok) {
      top = guard.top;
      const limited = await threadFolderLimited(top, config, true);
      if (limited) throw threadFolderFail('thread.folder_limited_inside', { folder: limited });
      const git = args => runGit([...guard.flags, '-C', top, ...args], top, 30000);
      if (!(await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])).ok) throw threadFolderFail('thread.copy_no_commit', {});
      const open = await git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignore-submodules=dirty']);
      const count = String(open.stdout || '').split('\0').filter(Boolean).length;
      if (!open.ok) throw threadFolderFail('thread.copy_failed', {}, threadFolderWhy(open));
      if (count && !uncommitted) throw threadFolderFail('thread.copy_uncommitted', { count });
    } else if (guard.redirected || guard.top || await threadFolderGitTop(from)) throw threadFolderFail('thread.copy_failed', {}, threadFolderWhy(guard.res));
  }
  const dir = await stewardDeriveThreadCwd(title, sessionId, config);
  if (!dir) throw threadFolderFail('thread.folder_failed', { folder: String(config.stewardWorkspaceRoot || '') });
  const key = stewardFoldWorkspacePath(stewardCanonWorkspacePath(dir));
  const drop = async () => {
    await stewardDiscardDerivedWorkspaceDir(dir);
    if (!fs.existsSync(dir)) await mutateConfig(async current => {
      current.stewardManagedWorkspaces = (current.stewardManagedWorkspaces || []).filter(row => stewardFoldWorkspacePath(stewardCanonWorkspacePath(row?.path)) !== key); return {};
    }).catch(() => {});
  };
  if (!top) return { cwd: dir, kind: 'empty', branch: '', undo: drop };
  let branch;
  try { branch = await threadFolderCopy(guard, dir, path.basename(dir)); } catch (error) { await drop(); throw error; }
  const below = path.join(dir, path.relative(top, await realpathForContainment(from)));   // the thread worked in a folder of the repository
  return { cwd: fs.existsSync(below) ? below : dir, kind: 'copy', branch, async undo() {
    await runGit(['-C', top, 'worktree', 'remove', '--force', dir], top, 60000); await runGit(['-C', top, 'branch', '-D', branch], top, 15000); await drop();
  } };
}
// The folder with something switched off that `dir` lies in, with `inside` also one that lies in `dir`; '' if there is none.
async function threadFolderLimited(dir, config, inside = false) {
  const real = async folder => workspaceBaselinePathKey(await realpathForContainment(folder)), here = await real(dir);
  for (const row of config.workspaces || []) {
    if (!row?.path || ![row.read, row.write, row.execute].includes(false)) continue;
    const at = await real(row.path);
    if (pathWithinRoot(here, at) || inside && pathWithinRoot(at, here)) return row.path;
  }
  return '';
}
// The name of the folder and the branch: the title of the thread, or what it is about to be asked.
const threadFolderTitle = (session, said) => isUntitledSessionTitle(session.title) ? sessionAutoTitle(said) || said.slice(0, 40) || session.title : session.title;
// The new thread that goes on in the new folder: the same conversation, engine and rights.
async function threadFolderSuccessor(sessionId, folder, config) {
  let old = await loadSession(sessionId);
  if (!old) throw sessionGoneError();
  if (old.privacyHistoryV1) old = { ...old, messages: (await PrivacyGateway.restoreHistory(old.id, { messages: old.messages, providerHistory: [] })).messages };
  const title = (stewardSpeaksEnglish(config) ? 'Continues: ' : '接着：') + sessionDisplayTitle(old);
  const next = await openThread({ by: old.createdBy === 'steward' ? 'steward' : 'user', title, cwd: folder.cwd, messages: old.messages, engineRoute: old.engineRoute, shape(made) {
    for (const key of ['engineRouteScope', 'permissionMode', 'desktopTools', 'skills', 'memories', 'memoriesExplicit', 'memoryExclusions', 'stewardTaint']) if (old[key] !== undefined) made[key] = structuredClone(old[key]);
    // An import forgets who said a sentence (02 sanitizeImportedSessionMessages). Here it stays known: what the steward or a notice said is not the person's word.
    made.messages = old.messages.map(({ unheard, heardIn, ...m }) => ({ ...m, meta: { ...m.meta, imported: true } }));
    made.relatedSessionId = old.id;
  } });
  return next;
}
// ... and the words that waited. '' if they do not wait any more.
async function threadFolderContinue(entry, folder, config) {
  const { body, session, runBasis } = entry.turn, owner = entry.executionOwner, words = owner.userWords, asked = permissionModeFrom(body.permissionMode);
  const next = await threadFolderSuccessor(session.id, folder, config);
  // No await from here to the launch: a stop or a newer sentence came before this line, or it finds the words in the new thread.
  if (!stewardArbiterWaits(entry)) { await deleteSession(next.id); return ''; }
  owner.userWords = [];   // from here on they belong to the new thread: the old turn, when it ends, keeps nothing (13br keepWords)
  const launched = stewardLaunchTurn({ sessionId: next.id, message: words.map(said => said.content).filter(Boolean).join('\n\n'), attachments: words.flatMap(said => said.attachments || []), expectedCwd: folder.cwd,
    source: 'http', byUser: true, permissionMode: asked ? permissionModeNow(session.id, { permissionMode: asked, permissionModeFromRequest: true }, runBasis) : '',   // made stricter while it waited: that holds
    engineRoute: body.engineRoute, agentTeam: body.agentTeam }, 'thread_elsewhere');
  if (!await launched.registration) {
    owner.userWords = words;
    const failed = await launched.catch(error => ({ error: error?.message || error }));
    await deleteSession(next.id).catch(() => {});
    throw threadFolderFail('thread.not_started', {}, stewardSanitizeText(redact(String(failed?.error || ''))).slice(0, 200));
  }
  if (entry.cancelled) requestSessionExecutionStop(next.id, sessionExecutionSnapshot(next.id), 'stopped');   // stopped while it was handed over
  try { entry.onEvent?.({ type: 'agent_resource', state: 'released', resources: [entry.lastResource], movedTo: next.id }); } catch { /* the page is gone */ }
  stewardArbiterCancel(entry, 'moved');
  return next.id;
}

// The branch of a copy the folder lies in, '' if it is none. Only files are read: a worktree has a .git *file* that points to its
// record in the repository, and the record says which branch is checked out.
async function threadCopyBranch(from) {
  const top = await threadFolderGitTop(from);
  if (!top) return '';
  try {
    const record = path.resolve(top, /^gitdir:\s*(.+?)\s*$/m.exec(await fsp.readFile(path.join(top, '.git'), 'utf8'))?.[1] || '.');
    if (path.basename(path.dirname(record)) !== 'worktrees' || /^[\\/]{2}/.test(record) && path.parse(record).root !== path.parse(top).root) return '';
    return /^ref: refs\/heads\/(ruyi\/.+?)\s*$/m.exec(await fsp.readFile(path.join(record, 'HEAD'), 'utf8'))?.[1] || '';
  } catch { return ''; }   // .git is a folder, or cannot be read
}
const threadCopyBusy = sessionId => turnSettlers.has(sessionId) || stewardLaunchingTurns.has(sessionId);
const threadFolderKey = async folder => workspaceBaselinePathKey(await realpathForContainment(folder));
// Another thread whose turn runs in the repository `top`, or in a folder that `from` lies in. One that waits for a folder is not at work.
async function threadCopyHolder(sessionId, from, top, config) {
  const root = await threadFolderKey(top), here = await threadFolderKey(from);
  for (const id of [...turnSettlers.keys()]) {
    if (id === sessionId || id === STEWARD_SESSION_ID || stewardArbiterWait(id)?.lock) continue;
    const head = await stewardReadSessionHead(id);
    if (!head?.cwd) continue;
    const at = await threadFolderKey(normalizeCwd(head.cwd, config.defaultWorkspace));
    if (pathWithinRoot(at, root) || pathWithinRoot(here, at)) return { sessionId: id, title: sessionDisplayTitle(head) };
  }
  return null;
}
// What there is to say and to choose for a thread, before anything is sent. null: no such thread.
async function threadCopyFacts(sessionId) {
  const config = await readConfig(), head = await stewardReadSessionHead(sessionId);
  if (!head || stewardRawKind(head) === 'steward') return null;
  const from = normalizeCwd(head.cwd, config.defaultWorkspace), branch = await threadCopyBranch(from);
  const facts = { config, head, from, place: branch ? { branch, folder: from } : null, offer: null };
  if (branch || threadCopyBusy(sessionId) || !turnSettlers.size) return facts;
  const top = await threadFolderGitTop(from), holder = top && await threadCopyHolder(sessionId, from, top, config);
  if (holder && !await threadFolderLimited(from, config)) facts.offer = { holder, talking: Number(head.turnSeq) > 0 || Number(head.messageCount) > 0 };
  return facts;
}
const threadCopyMaking = new Set();
// -> { moved: true, ... } or { moved: false, reason }. What was made for nothing is gone when this returns, not some time after the answer.
async function threadCopyMove(sessionId, said, uncommitted) {
  const stays = reason => ({ moved: false, reason });
  if (threadCopyMaking.has(sessionId)) return stays('being_made');
  threadCopyMaking.add(sessionId);
  let folder, next;
  try {
    if (threadCopyBusy(sessionId)) return stays('began');
    const facts = await threadCopyFacts(sessionId);
    if (!facts) throw threadFolderFail('session.not_found');
    if (!facts.offer) return stays(await threadFolderLimited(facts.from, facts.config) ? 'limited' : 'alone');
    const { config, from } = facts, session = await loadSession(sessionId);
    if (!session) throw sessionGoneError();
    const turns = Number(session.turnSeq) || 0, fresh = !turns && !session.messages.length;
    const began = async () => threadCopyBusy(sessionId) || (Number((await stewardReadSessionHead(sessionId))?.turnSeq) || 0) !== turns;
    folder = await threadFolderMake({ title: threadFolderTitle(session, said), from, sessionId, config, uncommitted });
    if (!fresh) next = await threadFolderSuccessor(sessionId, folder, config);
    if (await began()) return stays('began');
    const { cwd, branch } = folder, goesOn = next?.id || sessionId;
    if (!next && !await updateSessionMeta(sessionId, { cwd })) throw sessionGoneError();
    folder = next = null;   // from here on they stay
    logEvent({ kind: 'thread_own_copy', sessionId, to: goesOn });
    return { moved: true, sessionId: goesOn, cwd, kind: 'copy', branch };
  } finally {
    if (next) await deleteSession(next.id).catch(() => {});
    if (folder) await folder.undo().catch(() => {});
    threadCopyMaking.delete(sessionId);
  }
}
async function threadCopyBefore(res, sessionId, body) {
  try {
    if (body.look !== true) return send(res, json({ ok: true, ...await threadCopyMove(sessionId, String(body.message || ''), body.uncommitted === true) }));
    const facts = await threadCopyFacts(sessionId);
    const place = facts?.place && { ...facts.place, idle: !threadCopyBusy(sessionId) };   // only an idle one: a new folder is written when its turn has ended
    return send(res, json({ ok: true, offer: facts?.offer || null, place: place || null }));
  } catch (error) {
    if (error.apiCode === undefined || !error.params) throw error;
    return send(res, apiFailure(error.apiCode, error.params, error.message, error.statusCode));
  }
}

ThreadHooks.elsewhere = async function elsewhere(req, res) {
  const body = await readJsonBody(req), sessionId = safeSessionId(body.sessionId);
  if (!sessionId) return send(res, apiSessionIdInvalid());
  if (body.before === true) return threadCopyBefore(res, sessionId, body);
  const entry = stewardArbiterHold(sessionId), stays = reason => send(res, json({ ok: true, moved: false, reason }));
  if (!entry || entry.making) return stays(entry ? 'being_made' : undefined);
  let folder;
  try {
    const config = await readConfig(), { session } = entry.turn, from = normalizeCwd(entry.turn.body.cwd || session.cwd, config.defaultWorkspace);
    if (!stewardArbiterCanLeave(entry)) throw threadFolderFail('thread.cannot_move', {});
    if (await threadFolderLimited(from, config)) throw threadFolderFail('thread.folder_limited', {});
    const fresh = !Number(session.turnSeq) && !session.messages.length, said = String(entry.turn.body.message || '');
    folder = await threadFolderMake({ title: threadFolderTitle(session, said), from, sessionId, config, empty: body.empty === true, uncommitted: body.uncommitted === true });
    const { cwd, kind, branch } = folder, goesOn = !stewardArbiterWaits(entry) ? '' : fresh ? sessionId : await threadFolderContinue(entry, folder, config);
    if (!goesOn) { await folder.undo(); return stays('stopped'); }
    if (fresh) {
      session.cwd = entry.turn.body.cwd = cwd;
      void updateSessionMeta(sessionId, { cwd }).catch(() => {});   // written when the turn has ended, also if it never begins
      stewardArbiterMove(entry, cwd);
    }
    logEvent({ kind: 'thread_elsewhere', sessionId, to: goesOn, folder: kind });
    return send(res, json({ ok: true, moved: true, sessionId: goesOn, cwd, kind, branch }));
  } catch (error) {
    if (folder) await folder.undo().catch(() => {});
    if (error.apiCode === undefined || !error.params) throw error;
    return send(res, apiFailure(error.apiCode, error.params, error.message, error.statusCode));
  } finally { stewardArbiterLetGo(entry); }
};
