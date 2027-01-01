// Display facts only. For a connector the names are arguments, never a reason to probe the local disk.
PermissionWaitHooks.namedFiles = permissionNamedFiles;
PermissionWaitHooks.fileReview = permissionFileReview;
function permissionNamedFiles(name, input, reasons) {
  const args = input || {}, bare = stewardExemptBareName(name);
  const command = ['powershell_run', 'script_run', 'shell_start', 'shell_send', 'Bash', 'PowerShell'].includes(bare);
  const send = reasons.exemptCategories?.includes('outbound_send') || /^(?:send|upload|post|publish)(?:_|$)/i.test(bare) && bare !== 'send_to_agent';
  const cli = CLI_WRITE_TOOLS.includes(name), deleting = stewardExemptStructuredDelete(name);
  const spec = Object.hasOwn(BRIDGED_WRITE_PATH_ARGS, bare) && BRIDGED_WRITE_PATH_ARGS[bare];
  if (!send && !cli && !deleting && !spec) return {};
  const keys = command ? [] : send ? ['attachments', 'attachment', 'files', 'file_paths', 'filePaths', 'file', 'file_path', 'filePath', 'paths', 'path']
    : cli ? [name === 'NotebookEdit' ? 'notebook_path' : 'file_path']
    : spec && !deleting ? (spec.multi || [spec]).map(place => place.field) : ['file_path', 'paths', 'path', 'files'];
  const names = new Set(); let partial = false, length = 0;
  for (const key of keys) {
    if (args[key] == null) continue;
    const values = Array.isArray(args[key]) ? args[key] : [args[key]];
    if (values.length > 100) partial = true;
    for (const v of values.slice(0, 100)) {
      const p = typeof v === 'string' ? v : v?.path || v?.file_path || v?.filePath;
      if (typeof p !== 'string' || p.length > 1024 || !p.trim() || (length += p.length) > 32768 || names.size >= 100) partial = true;
      else names.add(p);
    }
  }
  return { fileImpact: { kind: send ? 'send' : 'named', paths: [...names], partial: partial || !names.size } };
}

// Share the checkpoint inspection for individual files. A folder needs a walk, never a promise
// about recovery. A slow read can outlive the deadline but cannot add to the returned snapshot.
// What ends the look is standing still (a share that does not answer: after 240 to 480 ms), not being slow: on a busy computer 23 files
// take longer than the 240 ms that were the whole limit before, and the card named 8 of them and promised no recovery. Two seconds in all.
async function permissionFileReview(name, input, ctx, undo, bridge, reviewed) {
  const args = input || {}, deleting = name === 'file_delete', moving = name === 'file_move', copying = name === 'file_copy';
  const tree = !bridge && args.recursive && (deleting || moving || copying);
  const output = !bridge && (name === 'acceptance_report' ? args.path : name === 'desktop_screenshot' && args.outputPath);
  const count = !bridge && (output || deleting || (moving || copying) && args.overwrite || ['file_write', 'file_edit', 'archive_zip', 'http_download'].includes(name));
  const track = count || !bridge && moving;
  const kind = deleting ? 'delete' : 'overwrite', found = new Map(), stamps = new Map();
  let stopped = false, timer, bytes = 0, entries = 0, length = 0, skipped = false, aliases = false, newest = 0, steps = 0;
  const still = 240, end = performance.now() + 2000;
  const check = () => { if (stopped || ctx.stopped?.() || performance.now() >= end) throw new Error('stopped'); steps++; };
  const record = (file, raw, stat, source) => {
    check();
    const key = samePathKey(file);
    stamps.set(key, stat);
    if (!count || !stat && !deleting && name !== 'file_edit') return;
    if (source && stat?.isFile() && WriteBoundaryHooks.sameFileKind(source.file, file, source.stat, stat)) return;
    if (!stat?.isFile() || found.has(key)) { skipped = true; return; }
    // In-place writes affect other names too. Keep the stamp for the name we inspected.
    if (!moving && !deleting && stat.nlink > 1) aliases = true;
    if ((length += raw.length) > 32768 || found.size >= 256) throw new Error('incomplete');
    found.set(key, raw); bytes += stat.size; newest = Math.max(newest, stat.mtimeMs);
  };
  const inspect = async (file, write, missing = false) => {
    check();
    const guard = await guardFileToolPath(file, ctx, { tool: name, write, whole: write && !missing });
    if (!guard.ok) throw new Error('outside');
    check();
    const stat = await privacyLocalIo(file, false, () => fsp.lstat(file)).catch(error => { if (!missing || error.code !== 'ENOENT') throw error; return null; });
    if (stat?.isSymbolicLink()) throw new Error('link');
    return { file, stat, guarded: guard.absPath || file };
  };
  let moveSource; // Move targets arrive in source/destination pairs. Copies only supply the destination.
  function recordTarget(file, raw, stat, index, guarded) {
    check();
    if (!track) return;
    const from = moving && index % 2 === 0;
    if (deleting && args.paths || from && args.items) file = WriteBoundaryHooks.batchSource(file, guarded, stat);
    if (from) { moveSource = { file, stat }; stamps.set(samePathKey(file), stat); return; }
    if (copying && stat) return recordCopy(file, raw, stat, index);
    record(file, raw, stat, moveSource);
  }
  async function recordCopy(file, raw, stat, index) {
    const from = await WriteBoundaryHooks.resolveReadPath((args.items?.[index] || args).from, ctx);
    const same = from.toLowerCase() === file.toLowerCase();
    record(file, raw, stat, same && (from === file ? { file, stat } : await inspect(from, false)));
  }
  async function walk(from, to, raw, depth) {
    if (++entries > 1000 || depth > 32) throw new Error('limit');
    const source = await inspect(from, !copying), stat = source.stat, dest = to && (await inspect(to, true, true)).stat;
    if (!depth) from = WriteBoundaryHooks.batchSource(from, source.guarded, stat);
    if (!copying) stamps.set(samePathKey(from), stat);
    if (stat.isFile()) return record(to || from, raw, to ? dest : stat, to && source);
    if (!stat.isDirectory() || dest && !dest.isDirectory()) throw new Error('unsupported');
    check();
    const dir = await privacyLocalIo(from, false, () => fsp.opendir(from));
    for await (const entry of dir) {
      check();
      await walk(path.join(from, entry.name), to && path.join(to, entry.name), path.join(raw, entry.name), depth + 1);
    }
  }
  const run = async () => {
    check();
    if (output) {
      if (typeof output !== 'string') throw new Error('path');
      const file = await WriteBoundaryHooks.resolvePath(output, ctx);
      record(file, output, (await inspect(file, true, true)).stat);
      return false;
    }
    if (track && (deleting || moving || copying)) {
      const list = deleting ? args.paths : args.items;
      const valid = p => typeof p === 'string' && p.trim();
      if (list && (!Array.isArray(list) || !list.length || list.length > 100 || deleting && args.path)) throw new Error('batch');
      if (!(list || [deleting ? args.path : args]).every(p => deleting ? valid(p) : valid(p?.from) && valid(p.to))) throw new Error('path');
    }
    if (name === 'http_download' && /[\\/]$/.test(args.dest)) throw new Error('unknown name');
    if (!tree) return undo({ check, record: recordTarget });
    if (!track) return false;
    const roots = deleting ? args.paths || [args.path] : args.items || [args];
    for (const root of roots) {
      check();
      const raw = deleting ? root : root?.to;
      const from = await (copying ? WriteBoundaryHooks.resolveReadPath : WriteBoundaryHooks.resolvePath)(deleting ? raw : root.from, ctx);
      await walk(from, deleting ? null : await WriteBoundaryHooks.resolvePath(raw, ctx), raw, 0);
    }
    return false;
  };
  let canUndo = false, partial = true;
  try {
    const work = run();
    // setImmediate: after a pause of the whole process the answers that have come in meanwhile are heard first.
    const stuck = new Promise(resolve => {
      const late = () => stopped || performance.now() >= end;
      const wait = seen => { timer = setTimeout(() => setImmediate(() => { if (late() || steps === seen) resolve(); else wait(steps); }), Math.max(1, Math.min(still, end - performance.now()))); };
      wait(steps);
    });
    const result = await Promise.race([work, stuck]);
    partial = skipped || result === undefined;
    canUndo = result === true;
  } catch { /* only report the files already verified */ }
  finally { stopped = true; clearTimeout(timer); }
  // Only the execution of this exact call gets the stamps. They never enter the event or the registry.
  if (reviewed && track && !partial) reviewed.files = stamps;
  const fileImpact = count && (deleting || found.size || partial) ? { kind, paths: [...found.values()], bytes, partial: partial || aliases }
    : name === 'archive_unzip' && args.overwrite && args.list !== true ? { kind, paths: [], partial: true } : null;
  if (deleting && fileImpact && !partial && newest > 0) {
    const last = new Date(newest);
    if (last.setFullYear(last.getFullYear() + 2) <= Date.now()) fileImpact.unmodifiedTwoYears = true;
  }
  return { canUndo: canUndo && !fileImpact?.partial, ...(fileImpact ? { fileImpact } : {}) };
}
