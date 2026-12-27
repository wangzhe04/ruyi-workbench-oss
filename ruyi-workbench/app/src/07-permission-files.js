// Display facts only. For a connector the names are arguments, never a reason to probe the local disk.
function permissionNamedFiles(name, input, reasons) {
  const args = input || {}, bare = stewardExemptBareName(name);
  const send = reasons.exemptCategories?.includes('outbound_send') || /^(?:send|upload|post|publish)(?:_|$)/i.test(bare) && !['shell_send', 'send_to_agent'].includes(name);
  const cli = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name);
  if (!send && !cli && !stewardExemptStructuredDelete(name) && !Object.hasOwn(BRIDGED_WRITE_PATH_ARGS, bare)) return {};
  const keys = send ? ['attachments', 'files', 'file_paths', 'file', 'file_path', 'path'] : ['file_path', 'notebook_path', 'paths', 'path', 'destination', 'output_path', 'save_path'];
  const names = new Set();
  for (const key of keys) {
    const values = Array.isArray(args[key]) ? args[key] : [args[key]];
    for (const v of values.slice(0, 100)) {
      const p = typeof v === 'string' ? v : v?.path || v?.file_path;
      if (typeof p === 'string' && p.trim() && p.length <= 1024 && names.size < 100) names.add(p);
    }
  }
  return { fileImpact: { kind: send ? 'send' : 'named', paths: [...names] } };
}

// Share the checkpoint inspection for individual files. A folder needs a walk, never a promise
// about recovery. A slow read can outlive the deadline but cannot add to the returned snapshot.
async function permissionFileReview(name, input, ctx, undo, bridge) {
  const args = input || {}, deleting = name === 'file_delete', moving = name === 'file_move', copying = name === 'file_copy';
  const tree = !bridge && args.recursive && (deleting || moving || copying);
  const count = !bridge && (deleting || (moving || copying) && args.overwrite || ['file_write', 'file_edit', 'archive_zip', 'http_download'].includes(name));
  const kind = deleting ? 'delete' : 'overwrite', found = new Map();
  let stopped = false, timer, bytes = 0, entries = 0, length = 0;
  const end = performance.now() + 240;
  const check = () => { if (stopped || performance.now() >= end) throw new Error('timeout'); };
  const record = (file, raw, stat, index) => {
    check();
    if (!count || moving && index % 2 === 0) return;
    if (!stat && !deleting) return;
    if (!stat?.isFile() || (length += raw.length) > 32768 || found.size >= 256) throw new Error('incomplete');
    const key = samePathKey(file);
    if (!found.has(key)) { found.set(key, raw); bytes += stat.size; }
  };
  const inspect = async (file, write, missing = false) => {
    check();
    const guard = await guardFileToolPath(file, ctx, { tool: name, write });
    if (!guard.ok || await outsideThreadFolder(guard.absPath || file, ctx.workingDir || ctx.session?.cwd)) throw new Error('outside');
    check();
    const stat = await privacyLocalIo(file, false, () => fsp.lstat(file)).catch(error => { if (!missing || error.code !== 'ENOENT') throw error; return null; });
    if (stat?.isSymbolicLink()) throw new Error('link');
    return stat;
  };
  async function walk(from, to, raw, depth) {
    if (++entries > 1000 || depth > 32) throw new Error('limit');
    const stat = await inspect(from, !copying);
    if (stat.isFile()) return record(to || from, raw, to ? await inspect(to, true, true) : stat, 1);
    if (!stat.isDirectory()) throw new Error('unsupported');
    check();
    const dir = await privacyLocalIo(from, false, () => fsp.opendir(from));
    for await (const entry of dir) {
      check();
      await walk(path.join(from, entry.name), to && path.join(to, entry.name), path.join(raw, entry.name), depth + 1);
    }
  }
  const run = async () => {
    if (!tree) return undo({ check, record });
    if (!count) return false;
    const roots = deleting ? args.paths || [args.path] : args.items || [args];
    if (!Array.isArray(roots) || roots.length > 100) throw new Error('batch');
    for (const root of roots) {
      check();
      const raw = deleting ? root : root?.to;
      if (typeof raw !== 'string' || !raw.trim() || !deleting && !root.from) throw new Error('path');
      await walk(await WriteBoundaryHooks.resolvePath(deleting ? raw : root.from, ctx), deleting ? null : await WriteBoundaryHooks.resolvePath(raw, ctx), raw, 0);
    }
    return false;
  };
  let canUndo = false, partial = true;
  try {
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, 240); });
    const result = await Promise.race([run(), timeout]);
    partial = result === undefined;
    canUndo = result === true && bytes <= JOURNAL_GLOBAL_MAX_BYTES;
  } catch { /* only report the files already verified */ }
  finally { stopped = true; clearTimeout(timer); }
  const fileImpact = count && (deleting || found.size || partial) ? { kind, paths: [...found.values()], bytes, partial }
    : name === 'archive_unzip' && args.overwrite ? { kind, paths: [], partial: true } : null;
  return { canUndo, ...(fileImpact ? { fileImpact } : {}) };
}
