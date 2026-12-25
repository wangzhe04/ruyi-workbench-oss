// A thread waits for its folder and the person does not want to wait (3.4): the same sentence, with its attachments, goes to
// work in another folder at once.
//
//   POST /api/steward/arbiter/elsewhere  { sessionId, uncommitted?, empty? }
//
//   The folder is a repository    a worktree on a branch of its own, from the last commit. Files that are not committed yet are
//                                 not in it: refused once with their number (thread.copy_uncommitted), `uncommitted` goes on.
//                                 Nothing is merged back and nothing deletes it. If git cannot do it, the answer says why
//                                 (thread.copy_failed), and `empty` takes an empty folder instead.
//   It is not                     a new empty folder where the steward puts its own (13k stewardDeriveThreadCwd)
//
//   The thread has not begun      it moves itself: the turn that waits goes on in the new folder.
//   It has been talking           a new thread with the conversation so far, named after the old one. Claude Code loses its own
//                                 memory of a conversation when the folder changes, so the old thread is not moved.
//
// Engine and permission are those of the thread. A folder with something switched off (reading, writing, commands) is not
// left this way: in the new one it would be allowed. While the folder is made the turn keeps its place and does not start, so
// it runs once, here or there. If it was its turn already, nothing happens: { moved: false }.
const threadFolderFail = (code, params = {}, message = '') => Object.assign(new Error(message), { apiCode: code, params, statusCode: 409 });
const threadFolderWhy = said => redact(String(said.stderr || said.error?.message || '')).trim().slice(0, 300);

async function threadFolderCopy(top, dir, slug) {
  // `add` runs the filters of the person's git (files in git-lfs need them), but no hooks: nobody expects them from this button.
  const git = (args, options) => runGit(['-c', 'core.hooksPath=' + process.execPath, '-C', top, ...args], top, 10 * 60 * 1000, options);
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
  let top = '';
  if (!empty) {
    const guard = await gitReadOnlyGuard(from, 15000);
    if (guard.ok) {
      top = guard.top;
      const git = args => runGit([...guard.flags, '-C', top, ...args], top, 30000);
      if (!(await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])).ok) throw threadFolderFail('thread.copy_no_commit', {});
      const open = await git(['status', '--porcelain=v1', '-z', '--no-renames', '--ignore-submodules=dirty']);
      const count = String(open.stdout || '').split('\0').filter(Boolean).length;
      if (!open.ok) throw threadFolderFail('thread.copy_failed', {}, threadFolderWhy(open));
      if (count && !uncommitted) throw threadFolderFail('thread.copy_uncommitted', { count });
    } else if (guard.redirected || guard.top) throw threadFolderFail('thread.copy_failed');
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
  try { branch = await threadFolderCopy(top, dir, path.basename(dir)); } catch (error) { await drop(); throw error; }
  const below = path.join(dir, path.relative(top, await realpathForContainment(from)));   // the thread worked in a folder of the repository
  return { cwd: fs.existsSync(below) ? below : dir, kind: 'copy', branch, async undo() {
    await runGit(['-C', top, 'worktree', 'remove', '--force', dir], top, 60000); await runGit(['-C', top, 'branch', '-D', branch], top, 15000); await drop();
  } };
}
function threadFolderLimited(cwd, config) {
  const here = workspaceBaselinePathKey(cwd);
  return (config.workspaces || []).some(row => row?.path && [row.read, row.write, row.execute].includes(false) && pathWithinRoot(here, workspaceBaselinePathKey(row.path)));
}
// The thread that goes on in the new folder: the same conversation, engine and rights, and the words that waited.
async function threadFolderContinue(entry, folder, config) {
  const { body, session } = entry.turn, owner = entry.executionOwner, words = owner.userWords;
  if (owner.source !== 'http' || !words.length) throw threadFolderFail('thread.cannot_move', {});
  let old = await loadSession(session.id);
  if (!old) throw sessionGoneError();
  if (old.privacyHistoryV1) old = { ...old, messages: (await PrivacyGateway.restoreHistory(old.id, { messages: old.messages, providerHistory: [] })).messages };
  const title = (stewardSpeaksEnglish(config) ? 'Continues: ' : '接着：') + sessionDisplayTitle(old);
  const next = await openThread({ by: old.createdBy === 'steward' ? 'steward' : 'user', title, cwd: folder.cwd, messages: old.messages, engineRoute: old.engineRoute, shape(made) {
    for (const key of ['engineRouteScope', 'permissionMode', 'desktopTools', 'skills', 'memories', 'memoriesExplicit', 'memoryExclusions', 'stewardTaint']) if (old[key] !== undefined) made[key] = structuredClone(old[key]);
    made.relatedSessionId = old.id;
  } });
  owner.userWords = [];   // from here on they belong to the new thread: the old turn, when it ends, keeps nothing (13br keepWords)
  const launched = stewardLaunchTurn({ sessionId: next.id, message: words.map(said => said.content).filter(Boolean).join('\n\n'), attachments: words.flatMap(said => said.attachments || []), expectedCwd: folder.cwd,
    source: 'http', byUser: true, permissionMode: body.permissionMode, engineRoute: body.engineRoute, agentTeam: body.agentTeam }, 'thread_elsewhere');
  if (!await launched.registration) {
    owner.userWords = words;
    const failed = await launched.catch(error => ({ error: error?.message || error }));
    await deleteSession(next.id).catch(() => {});
    throw threadFolderFail('thread.not_started', {}, stewardSanitizeText(redact(String(failed?.error || ''))).slice(0, 200));
  }
  try { entry.onEvent?.({ type: 'agent_resource', state: 'released', resources: [entry.lastResource], movedTo: next.id }); } catch { /* the page is gone */ }
  stewardArbiterCancel(entry, 'moved');
  return next.id;
}

ThreadHooks.elsewhere = async function elsewhere(req, res) {
  const body = await readJsonBody(req), sessionId = safeSessionId(body.sessionId);
  if (!sessionId) return send(res, apiSessionIdInvalid());
  const entry = stewardArbiterHold(sessionId), stays = () => send(res, json({ ok: true, moved: false }));
  if (!entry) return stays();
  let folder;
  try {
    const config = await readConfig(), { session } = entry.turn, from = normalizeCwd(entry.turn.body.cwd || session.cwd, config.defaultWorkspace);
    if (!['http', 'steward'].includes(entry.executionOwner?.source)) throw threadFolderFail('thread.cannot_move', {});
    if (threadFolderLimited(from, config)) throw threadFolderFail('thread.folder_limited', {});
    const fresh = !Number(session.turnSeq) && !session.messages.length, said = String(entry.turn.body.message || '');
    const title = isUntitledSessionTitle(session.title) ? sessionAutoTitle(said) || said.slice(0, 40) : session.title;
    folder = await threadFolderMake({ title, from, sessionId, config, empty: body.empty === true, uncommitted: body.uncommitted === true });
    if (!stewardArbiterWaits(entry)) { await folder.undo(); return stays(); }   // stopped meanwhile, or let in because the limits were switched off
    const { cwd, kind, branch } = folder, goesOn = fresh ? sessionId : await threadFolderContinue(entry, folder, config);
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
  } finally { stewardArbiterHold(sessionId, false); }
};
