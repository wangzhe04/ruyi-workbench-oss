// Ruyi HyperLink: the ledger of one project and the shape of a receipt.
// It holds bounded receipts only. No prompts, recordings, transcript text, arbitrary paths or credentials. Where a work was
// made is told by two numbers, the thread and its round. What was said there stays in the thread.
const HyperLinkReceipts=(()=>{
  const {schema,token,kindOf}=RuyiHyperLinkModules, {sentence,causeOf}=HyperLinkFindings;
  const idPattern = /^[a-f0-9]{32}$/;
  const digestPattern = /^[a-f0-9]{64}$/;
  const sha = value => crypto.createHash('sha256').update(value).digest('hex');
  const short = value => sha(value).slice(0, 32);
  const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const problem = (code, error, extra) => ({ ok: false, code: 'rlink.' + code, error, ...extra });
  const maxMs = 86400000;

  async function project(ctx) {
    const home = ctx?.projectDir || ctx?.workingDir || ctx?.session?.cwd;   // projectDir:子代理在自己的文件夹里干活时,账仍按项目算(12b route)
    if (!home || !path.isAbsolute(home)) throw Error('missing project');
    // realpath already returns the on-disk spelling (8.3, \\?\ and junction
    // forms resolve to it). Case folding would only merge distinct folders of
    // a case-sensitive directory, or names that only Unicode folding equates.
    const real = await fsp.realpath(home);
    const parent = path.join(paths.data, 'hyperlink');
    const dir = path.join(parent, sha(real));
    for (const p of [parent, dir]) {
      if (p === dir) await adoptFolded(parent, dir, real);
      try { await fsp.mkdir(p, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      const st = await fsp.lstat(p);
      if (st.isSymbolicLink() || !st.isDirectory()) throw Error('invalid project');
    }
    return dir;
  }
  // Pre-release builds keyed Windows projects by the lower-cased real path.
  // Adopt such a directory only while this project has none and both folded
  // spellings resolve to this very folder: the path is case-insensitive, so
  // the old key named this workspace alone. Under a case-sensitive folder it
  // may mix two workspaces' histories, so it is left untouched.
  async function adoptFolded(parent, dir, real) {
    if (process.platform !== 'win32' || real.toLowerCase() === real) return;
    try {
      await fsp.lstat(dir);
      return;
    } catch (e) { if (e.code !== 'ENOENT') return; }
    try {
      for (const spelling of [real.toLowerCase(), real.toUpperCase()]) if (await fsp.realpath(spelling) !== real) return;
      const legacy = path.join(parent, sha(real.toLowerCase()));
      const st = await fsp.lstat(legacy);
      if (st.isDirectory() && !st.isSymbolicLink()) await fsp.rename(legacy, dir);
    } catch { /* absent, adopted concurrently or no longer resolvable */ }
  }
  // Settled damage is a miss for that file only, as in DurableJsonStore: one
  // bad receipt never disables the project. Bad JSON within the size limit is
  // copied once to <name>.corrupt (a data-root hygiene leftover). Links,
  // non-files, oversized files and empty revision claims are never copied.
  // Transient I/O errors still propagate.
  const damaged = Object.freeze({ damaged: true });
  // A record is replaced as a whole, by another file under its name. When that happens between the look at the file and
  // its last byte, nothing is damaged: it is looked at again. A file that is itself changed meanwhile counts as damaged.
  const moved = Symbol();
  async function read(dir, name, known) {
    let value = await readOnce(dir, name, known);
    for (let again = 0; value === moved && again < 4; again++) value = await readOnce(dir, name);
    return value === moved ? damaged : value;
  }
  async function readOnce(dir, name, known) {
    const file = path.join(dir, name);
    let text;
    let handle;
    try {
      const st=known||await fsp.lstat(file,{bigint:true});
      if (!st.isFile() || st.nlink!==1n || st.size<1n || st.size>131072n) return damaged;
      handle=await fsp.open(file,'r');
      const compare=s=>s.isFile() && s.nlink===1n && s.dev===st.dev && s.ino===st.ino && s.size===st.size &&
        s.mtimeNs===st.mtimeNs && s.ctimeNs===st.ctimeNs;
      const judge=s=>compare(s)?null:s.dev!==st.dev || s.ino!==st.ino || s.nlink===0n?moved:damaged;
      let fault=judge(await handle.stat({bigint:true}));
      if (fault) return fault;
      const buf=Buffer.alloc(Number(st.size));
      let pos=0;
      while (pos<buf.length) {
        const count=(await handle.read(buf,pos,buf.length-pos,pos)).bytesRead;
        if (!count) return damaged;
        pos+=count;
      }
      fault=judge(await handle.stat({bigint:true}));
      if (fault) return fault;
      text=buf.toString('utf8');
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    finally { if (handle) await handle.close(); }
    let value = null;
    try { value = JSON.parse(text); } catch { /* settled damage */ }
    if (value?.schema === schema && idPattern.test(value.run)) return value;
    await fsp.writeFile(file+'.corrupt',text,{flag:'wx',mode:0o600}).catch(()=>{});
    return damaged;
  }
  // Serialize writes in this process. A terminal receipt always wins over a
  // late progress response. A changed content digest invalidates the run.
  const writers = new Map();
  // The reader, index and writer share one byte limit. Write the checked
  // representation verbatim, including on a later integrity refresh.
  const limit = 131072;
  async function saveReceipt(file,item) {
    const payload=JSON.stringify(item);
    if (Buffer.byteLength(payload)>limit) throw Error('receipt too large');
    await atomicWriteJson(file,payload);
    HyperLinkIndex.forget(file);
  }
  // A result that says more than a receipt may hold keeps its files and its outcome and loses measured detail: first the
  // long lists beside the files, then what was measured on each file, then where its sources came from, and in the last
  // resort the files that did not fit. `reduced` names the step. One step always leaves the same bytes of the same report, so a repeated answer is still the same delivery.
  const plainValue = v => v === null || typeof v !== 'object';
  const scalars = o => Object.fromEntries(Object.entries(o).filter(([, v]) => plainValue(v)));
  function shrink(module, item, step) {
    const out = { ...item, reduced: step };
    for (const [key, value] of Object.entries(item)) {
      if (['artifacts','checks','sources','sourceHashes'].includes(key) || plainValue(value) || JSON.stringify(value).length <= 4096) continue;
      if (['timeline','quality'].includes(key)) out[key] = { ...scalars(value), ...(Array.isArray(value.segments) ? { segments: [] } : {}) };
      else delete out[key];
    }
    if (step > 1 && item.artifacts?.length) {
      out.artifacts = item.artifacts.map(scalars);
      if (step > 3) out.artifacts = out.artifacts.map(({ name, ...a }) => a);
      // Every file counts, also one that is cut below.
      out.digest = sha(JSON.stringify(module.words ? out.artifacts.map(({ name, ...a }) => a) : out.artifacts));
      if (step > 3) out.artifacts = fewer(module, out.artifacts);
    }
    if (step > 2) { delete out.sources; delete out.sourceHashes; }
    if (step > 3) out.checks = (item.checks || []).map(({ name, status }) => ({ name, status }));
    return out;
  }
  // The last step, for very many files with very long names: no display names, and main files first until the space is
  // used up. The rest keeps its place in the list, because a reference counts places, and its digest. Without a path it
  // can no longer be opened.
  const withoutPath = a => ({ ref: a.ref, role: a.role, type: a.type, bytes: a.bytes, sha256: a.sha256, cut: true });
  function fewer(module, artifacts) {
    // More than 128 files need room for the rows without a path.
    let room = 80 * 1024 - Math.max(0, artifacts.length - 128) * 200;
    const kept = new Set();
    for (const mainFiles of [true, false]) for (const [i, a] of artifacts.entries()) {
      if (module.isMain(a) !== mainFiles) continue;
      room -= Buffer.byteLength(JSON.stringify(a));
      if (room >= 0) kept.add(i);
    }
    return artifacts.map((a, i) => kept.has(i) ? a : withoutPath(a));
  }
  // Some room is left for what a later check adds to the record.
  function fitting(module, item) {
    const fits = row => Buffer.byteLength(JSON.stringify(row)) <= limit - 1024;
    if (item.reduced || fits(item)) return item;
    for (const step of [1, 2, 3]) { const smaller = shrink(module, item, step); if (fits(smaller)) return smaller; }
    return shrink(module, item, 4);
  }
  const moduleOf = profile => RuyiHyperLinkModules.builtin(profile) || general;
  const delivered = row => row?.state==='done' || row?.state==='partial' && !!moduleOf(row.profile).partial(row);
  // Whether an answer describes other files, or another request, than the recorded delivery.
  // An invalid receipt keeps what it recorded before.
  // `module.words`: a component that is known by its declaration. After an update it may describe the same files in more
  // detail or name more of them. Its delivery is the bytes: every recorded file has to be there again with the same name,
  // size and digest. The record stays as it was written.
  const bytesOf = (a, path) => JSON.stringify([a.role,a.type,path ? a.path : '',a.bytes,a.sha256]);
  // A file that was cut from a shortened record has no path any more. Then the bytes alone decide.
  const again = (rows, now) => {
    const path = ![...(rows||[]), ...(now||[])].some(a => a.cut), all = new Set((now||[]).map(a => bytesOf(a, path)));
    return !!rows?.length && rows.every(a => all.has(bytesOf(a, path)));
  };
  // `module.byFiles`: a component whose reports are read in detail. A new version of it, or of the workbench, finds other
  // details in the same finished job. Only another job, another file or another source ends such a record. For the rest the
  // module has three words: `unclear` for a reading that had to leave something out, `stands` for a failure that no later
  // reading makes better, and `doubted`, which makes a record that a later reading contradicts out of a record.
  const recorded = row => (row.state === 'invalid' ? row.invalidated : null) || row.artifacts || [];
  // The same file in another list. A component so old that it sends no digests has only names.
  const twin = (a, rows, names) => {
    if (names) return rows.find(b => !!a.path && a.path === b.path);
    const same = rows.filter(b => !!a.sha256 && a.sha256 === b.sha256 && a.bytes === b.bytes);
    return same.find(b => a.path === b.path) || same.find(b => a.cut || b.cut);
  };
  // Another source is a digest that was not there, in the place of one that was. One more or one fewer in the list is none.
  function sameSources(old, item) {
    const digests = row => [...new Set([...Object.values(row.sourceHashes||{}), ...(row.sources||[])].filter(v => digestPattern.test(v)))];
    const before = digests(old), now = digests(item), within = (few, many) => few.every(h => many.includes(h));
    return Object.entries(old.sourceHashes||{}).every(([p, h]) => (item.sourceHashes?.[p]??h) === h) && (within(before, now) || within(now, before));
  }
  const sameJob = (old, item) => (old.jobId ?? item.jobId) === item.jobId && sameSources(old, item) && (item.digest === old.digest ||
    recorded(old).length > 0 && recorded(old).every(a => twin(a, item.artifacts, old.legacy || item.legacy)));
  // Whether a later reading says again what was recorded. It may say more, and what it leaves out contradicts nothing.
  const repeats = (a, b) => a === b || !!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) &&
    (!Array.isArray(a) || a.length === b.length) && Object.keys(a).every(k => b[k] === undefined || repeats(a[k], b[k]));
  const sameAccount = (module, old, item) => (old.state === 'invalid' ? old.execution_state || item.state : old.state) === item.state &&
    ['operation','timeline','replaceRange','originDigest','scope'].every(k => old[k] === undefined || item[k] === undefined || repeats(old[k], item[k])) &&
    recorded(old).every(a => { const b = twin(a, item.artifacts); return !b || Object.keys(a).every(k => ['ref','path','cut'].includes(k) || b[k] === undefined || repeats(a[k], b[k])); }) &&
    Object.keys(old.settings||{}).every(k => k === 'incomplete' || item.settings?.[k] === undefined || repeats(old.settings[k], item.settings[k]));
  // The recorded files, each with what a later reading knows about it. A choice names the place in the list and the
  // digest, so both stay as they were.
  const reread = (old, item) => ({ artifacts: recorded(old).map(a => { const b = twin(a, item.artifacts); return !b || b.cut ? a : { ...b, ...(a.cut ? { ref: a.ref } : a) }; }), digest: old.digest });
  // What the caller gets of a shortened record: everything that was measured, for the files in the places of the record.
  // Its references count places, and the answer may name the files in another order.
  const inFull = (row, kept) => ({ ...row, ...reread(kept, row), created: kept.created, updated: kept.updated, reduced: kept.reduced, findings: kept.findings, findingsLeft: kept.findingsLeft,
    ...(kept.differs ? { differs: kept.differs, warnings: kept.warnings, quality_gate: kept.quality_gate } : {}) });
  // What a finished record becomes after another reading of the same files.
  function retold(module, old, item) {
    if (item.legacy) return old;
    const kept = { created: old.created, updated: old.updated };
    if (old.legacy) return { ...item, ...kept };
    if (!sameAccount(module, old, item)) return old.contradicted ? old :
      // Two clear accounts of the same files are never settled by repeating one of them.
      { ...module.doubted(old), ...(module.unclear(item) ? {} : { contradicted: true }) };
    // Made with more than was recorded, and nobody here knows with what.
    if (item.settings?.incomplete && old.settings && !old.settings.incomplete) return { ...old, settings: { ...old.settings, incomplete: true } };
    if (module.unclear(item) || old.contradicted) return old;
    // Everything is understood now. A record that lacks something gets it, and one that carried a mark loses it.
    const {differs:mark, ...known} = old, {differs:doubt, ...now} = item, better = module.unclear(old) || mark?.length && !doubt?.length;
    // A failure that was understood when it was recorded stays one.
    const failed = module.stands(old) ? { execution_state: old.execution_state, quality_gate: 'fail', conflicts: old.conflicts, warnings: old.warnings } : {};
    const settings = old.settings && item.settings ? { settings: { ...item.settings, ...old.settings } } : {};
    if (!item.settings?.incomplete) delete settings.settings?.incomplete;
    return { ...known, ...now, ...(better ? doubt && { differs: doubt } : old), ...settings, ...failed, ...reread(old, item), ...kept };
  }
  // The files of a record that had ended are back.
  function returned(module, old, item) {
    if (!old.digest || !old.invalidated || old.legacy) return item;
    const own = module.unclear(old) ? reread(old, item) : { artifacts: old.invalidated, digest: old.digest };
    if (!old.contradicted && sameAccount(module, old, item)) return { ...item, ...own };
    return { ...module.doubted(item), ...own, ...(old.contradicted || !module.unclear(item) ? { contradicted: true } : {}) };
  }
  const sameFiles = (module, old, item) => item.digest === old.digest || !!old.digest &&
    !!module.words && again(old.state === 'invalid' ? old.invalidated : old.artifacts, item.artifacts);
  const differs = (module, old, item) => module.byFiles ? !delivered(item) || !sameJob(old, item) : !delivered(item) || !sameFiles(module, old, item) ||
    (old.state === 'invalid' ? old.execution_state || item.state : old.state) !== item.state || !module.words &&
    ['operation','sources','sourceHashes','timeline','replaceRange','originDigest','scope'].some(k=>
      old[k]!==undefined && JSON.stringify(old[k])!==JSON.stringify(item[k])) ||
    !!old.settings && !moduleOf(old.profile).agrees(old.settings,item.settings);
  // Whether a record that ended as unusable can come back at all. Two different accounts of the same files are never settled
  // by repeating one of them.
  const mayReturn = (module, old) => old?.state === 'invalid' && !(old.contradicted && (!module.byFiles || old.contradicted !== true));
  // Conclusions take no part in what is decided about a record. They are laid aside first and come back last, so they get the
  // room that the rest leaves, and one more of them is no other delivery. An answer without a list takes none away.
  function concluded(row, old, before, told, said) {
    const files = told.artifacts, names = row.legacy, now = row.sources||[], handed = sources => i => now.indexOf(sources?.[i]), find = i => {
      const a = files[i], here = row.artifacts[i], at = b => !!b && (names ? b.path === a.path : !!a.sha256 && b.sha256 === a.sha256 && b.bytes === a.bytes);
      return at(here) ? i : row.artifacts.indexOf(twin(a, row.artifacts, names));
    };
    const last = said && delivered(row) && !row.contradicted ? HyperLinkFindings.placed(said, find, handed(told.sources)) :
      before && HyperLinkFindings.placed(before, i => i, handed(old.sources));
    return HyperLinkFindings.beside(row, last, limit - 960);
  }
  async function put(module, dir, item, masterFailure=false, asked=0, present=false) {
    const file = path.join(dir, item.run + '.json'), [told, said] = HyperLinkFindings.apart(item);
    item = told;
    return runKeyedChain(writers, file, async () => {
      let whole = await read(dir, item.run + '.json'), digest;
      if (whole === damaged) whole = null;
      // A half-way result that was recorded as a work of its own learns what it is, also when nothing else about it is new.
      if (whole && item.dragIntermediate && !whole.dragIntermediate && whole.identity === item.identity && whole.profile === item.profile)
        await saveReceipt(file, whole = { ...whole, dragIntermediate: true });
      const [old, before] = HyperLinkFindings.apart(whole);
      if (old && (old.identity !== item.identity || old.profile !== item.profile)) throw Error('receipt identity changed');
      // A shortened record is compared with, and replaced by, an answer shortened in the same way.
      if (old?.reduced && delivered(item)) item = shrink(module, item, old.reduced);
      // A master-only probe of an editor report or a review has no masters to
      // verify and must not revoke the independent delivery.
      if (masterFailure && (!delivered(old) || !old.artifacts?.some(a=>module.isMain(a)))) return whole;
      if (old?.state === 'invalid') {
        // The component compares every file with its own seal before it answers. An answer requested after the damage
        // was seen that names the recorded files again shows that they are back. A late answer shows nothing, unless
        // the files were looked at since then (`present`).
        if (!item.verifiedAt && !present || asked < old.updated || !mayReturn(module, old) ||
            old.digest && differs(module, old, item)) return whole;
        // Choices name the recorded digest, so the recorded list comes back as it was.
        if (module.byFiles) { item = returned(module, old, item); if (item.digest === old.digest) digest = old.digest; }
        else if (old.digest && item.digest !== old.digest && old.invalidated) Object.assign(item, { artifacts: old.invalidated, digest: old.digest });
      } else if (delivered(old) && (['invalid','failed','cancelled'].includes(item.state) || delivered(item) && differs(module, old, item))) {
        item = { ...old, state: 'invalid', invalidated: old.artifacts, artifacts: [], checks: [{ name: 'artifact_integrity', status: 'failed' }],
          ...(delivered(item) && item.digest === old.digest ? { contradicted: module.byFiles ? 'sources' : true } : {}) };
      } else if (old && ['done', 'partial', 'failed', 'cancelled'].includes(old.state)) {
        // A plan may only rely on a cached side branch after the component
        // rehashed it. Never advance the watermark for a late progress packet.
        if (delivered(old) && delivered(item)) {
          let next = item.quality_gate && (!old.quality_gate || old.quality_gate!=='fail' && item.quality_gate==='fail') ?
            { ...old, execution_state:item.state, quality_gate:item.quality_gate, conflicts:item.conflicts, warnings:item.warnings, ...(item.differs ? { differs:item.differs } : {}) } : old;
          if (module.byFiles) {
            // Another assessment does not take the warning about a contradiction away.
            if (next !== old && old.contradicted) next = module.doubted(next);
            const now = retold(module, next, item), size = row => Buffer.byteLength(JSON.stringify(row));
            // Room for a later mark is kept, as in `fitting`. A record that would be longer keeps what it says, one that was
            // not understood is worth shortening.
            const small = row => size(row) <= limit - 1024 || size(row) <= Math.min(limit - 64, size(next) + 256);
            const placed = small(now) || !module.unclear(next) ? now : { ...fitting(module, now), digest: now.digest };
            if (small(placed)) next = placed;
          }
          if (item.verifiedAt>(old.verifiedAt||0)) next = { ...next, verifiedAt:item.verifiedAt };
          next = concluded(next, old, before, told, said);
          if (JSON.stringify(next) !== JSON.stringify(whole)) await saveReceipt(file,next);
          return next;
        }
        // It failed as it did. An older record may learn why.
        if (old.state !== 'failed' || item.state !== 'failed' || !item.cause || old.cause) return whole;
        await saveReceipt(file, { ...whole, cause: item.cause });
        return { ...whole, cause: item.cause };
      }
      if (old && old.state === item.state && old.stage === item.stage && old.jobId === item.jobId && old.progress === item.progress &&
          old.queue?.lane === item.queue?.lane && old.queue?.ahead === item.queue?.ahead) return whole;
      // Only the submission names the operation. A later answer about the same unfinished job does not.
      if (old?.operation && !item.operation) item.operation = old.operation;
      if (old?.ownJob) item.ownJob = true;   // nor whether it was submitted from this project, and where
      if (old?.dragIntermediate) item.dragIntermediate = true;  // status can arrive outside the Keep that submitted it
      if (old?.thread) Object.assign(item, { thread: old.thread, round: old.round });
      item.created = old?.created || Date.now();
      item.updated = Date.now();
      item = concluded({ ...fitting(module, item), ...(digest ? { digest } : {}) }, old, before, told, said);
      await saveReceipt(file,item);
      return item;
    });
  }
  // Crash leftovers only: atomicWriteJson stages (<name>.<pid>.<8hex>.tmp) and
  // the hard-link stages of pre-release selection writers (<32hex>.tmp).
  const staging = /^(?:(?:(?:plan-)?[a-f0-9]{32}|track-[a-f0-9]{64}-\d{1,9})\.json\.\d{1,10}\.[a-f0-9]{8}|[a-f0-9]{32})\.tmp$/;
  async function sweep(dir, names) {
    for (const name of names) {
      if (!staging.test(name)) continue;
      try {
        const st = await fsp.lstat(path.join(dir, name));
        if (st.isFile() && Date.now() - st.mtimeMs > 600000) await fsp.unlink(path.join(dir, name));
      } catch { /* in use, already gone or replaced */ }
    }
  }

  // ---- the shape of a receipt ----
  // Order matters: the digest of a receipt covers its artifacts as they are written here.
  function baseArtifact(a, i, run) {
    return { ref: 'rlink:' + run + ':' + i, type: typeof a?.type === 'string' && token.test(a.type) ? a.type : 'file',
      role: typeof a?.role === 'string' && token.test(a.role) ? a.role : 'unknown' };
  }
  function fileFields(module, row, a) {
    if (module.path(a?.path)) row.path = a.path;
    if (digestPattern.test(a?.sha256)) row.sha256 = a.sha256;
    return row;
  }
  function sizes(row, a, names) {
    for (const name of names) if (bounded(a?.[name], 2 ** 40)) row[name] = a[name];
    return row;
  }
  function compact(module, link, run, identity) {
    const files = Array.isArray(link.artifacts) ? link.artifacts : [], said = Array.isArray(link.checks) ? link.checks : [];
    const readable = c => typeof c?.name === 'string' && token.test(c.name) && typeof c.status === 'string' && token.test(c.status);
    // Every file counts and every check is looked at. What finds no place in the record, or lies where this build does not
    // look, keeps its size and digest. Without a path it can never be opened. Main files have their place first.
    const main = a => Number(module.isMain(a||{}));
    const placed = new Set((module.byFiles && files.length > 128 ? [...files.keys()].sort((a, b) => main(files[b]) - main(files[a])) : [...files.keys()]).slice(0, 128));
    const listed = i => placed.has(i) && (!module.byFiles || module.path(files[i]?.path));
    const artifacts = (module.byFiles ? files : files.slice(0, 128)).map((a, i) => {
      const row = baseArtifact(a, i, run);
      return listed(i) ? module.artifact(row, a, link) : withoutPath({ ...row, bytes: a.bytes, sha256: a.sha256 });
    });
    // A proof of the files is never the one that finds no place, and then whatever did not pass.
    const weight = c => module.proof(c) ? failing(c) ? 3 : 2 : Number(c.status !== 'passed');
    const chosen = module.byFiles && said.length > 24 ? new Set([...said].filter(readable).sort((a, b) => weight(b) - weight(a)).slice(0, 24)) : new Set(said.slice(0, 24));
    const checks = said.filter(c => chosen.has(c)).filter(readable)
      .map(c => ({ name: c.name, status: c.status, ...(module.words && c.status !== 'passed' && sentence(c.reason, 300) ? { reason: sentence(c.reason, 300) } : {}) }));
    // The digest is about files. Another title for the same file is not another delivery.
    const item = { schema, run, identity, profile: link.profile, state: 'done', artifacts, checks,
      digest: sha(JSON.stringify(module.words ? artifacts.map(({ name, ...a }) => a) : artifacts)) };
    if (Array.isArray(link.sources)) item.sources = link.sources.slice(0, 128)
      .map(s => module.path(s) ? s : digestPattern.test(s?.sha256) ? s.sha256 : null).filter(Boolean);
    if (module.byFiles && (said.length > 24 || files.some((_, i) => !listed(i)))) item.unlisted = true;
    module.receipt(item, link);
    // A negative result is valid diagnostic evidence. Keep the measured
    // issue, never turn a failed constraint into a positive delivery check.
    if (module.broken(module.byFiles ? said.filter(readable) : checks, link.operation, link).length) item.state = 'invalid';
    return item;
  }
  // A timeline in milliseconds, as a component reports it. Text and speakers are not kept.
  function spans(t, precisions) {
    const durationMs = bounded(t?.durationMs, maxMs) ? t.durationMs : null;
    const segments = (Array.isArray(t?.segments) ? t.segments : []).slice(0, 1024)
      .filter(s => bounded(s?.startMs, maxMs) && bounded(s?.endMs, maxMs) && s.startMs < s.endMs && (durationMs === null || s.endMs <= durationMs))
      .map(s => ({ startMs: s.startMs, endMs: s.endMs }));
    return { unit: 'ms', precision: precisions.includes(t?.precision) ? t.precision : segments.length ? precisions[0] : 'unavailable', durationMs, segments };
  }
  // A component says in words what a check found and what to try. That goes out with this answer only.
  function advice(link) {
    const notes=new Map();
    for (const c of Array.isArray(link?.checks)?link.checks.slice(0,24):[]) {
      const text=typeof c?.reason==='string' && c.status!=='passed' ? c.reason.replace(/[\u0000-\u001f\u007f\s]+/g,' ').trim() : '';
      if (text && !notes.has(c.name)) notes.set(c.name,text.length>300?text.slice(0,299)+'\u2026':text);
    }
    return notes;
  }
  function view({ identity, invalidated, contradicted, thread, round, ...row }) { return row; }

  // ---- what every module does unless it says otherwise ----
  const failing = c => ['failed','invalid'].includes(c?.status);
  const jobName = /^[A-Za-z0-9](?:[A-Za-z0-9_-]|\.(?=[A-Za-z0-9_-])){0,63}$/;
  const fileName = /^[\p{L}\p{N}_-](?:[\p{L}\p{N}_-]|\.(?=[\p{L}\p{N}_-])){0,79}$/u;
  const cuePrecisions = ['segment','word','cue','chunk'];
  const general = {
    jobId: id => typeof id === 'string' && jobName.test(id),
    // The id of the job that a component starts for this request key.
    keyed(key) { return short(schema + '/' + this.id + '/' + key); },
    keyOf(tool, properties) { return tool?.key && properties?.[tool.key] ? tool.key : ''; },
    // <root>/<job id>/…/<file>, as the component writes it in its own studio.
    path(p) {
      if (!this.files || typeof p !== 'string' || p.length > 240) return false;
      const parts = p.split('/');
      return parts.length > 2 && parts.length < 8 && this.files.roots.includes(parts[0]) && this.jobId(parts[1]) &&
        parts.slice(2).every(part => fileName.test(part));
    },
    isMain(a) { return a?.role === 'master' && (!this.files?.master?.length || this.files.master.includes(a.type)); },
    // Whether a job of this kind can leave a file to open. Without knowing better: yes.
    makes: () => true,
    // What a list shows of a job. Usually that is what the job was for.
    onShelf(a) { return this.isMain(a); },
    partial: row => row.artifacts?.some(a => a.role === 'master'),
    agrees: (old, now) => JSON.stringify(old) === JSON.stringify(now),
    // The digest of a receipt covers these fields. In a module that is neither `words` nor `byFiles`, one more field here
    // turns every recorded job into a changed one at its next status call.
    artifact(row, a) {
      fileFields(this, row, a);
      sizes(row, a, ['bytes','fps','frames','startMs','durationMs','width','height']);
      row.kind = kindOf(this, a);
      const name = this.words && sentence(a?.name, 80);
      if (name) row.name = name;
      return row;
    },
    // Why a job ended without a result: a code, and the words of the component.
    failed(row, result) {
      if (row.state !== 'failed') return;
      const reason = this.words && sentence(result.error, 300), cause = causeOf(result.cause);
      if (reason) row.reason = reason;
      if (cause) row.cause = cause;
    },
    receipt(item, link) {
      if (this.clock?.unit === 'ms' && link.timeline) item.timeline = spans(link.timeline, cuePrecisions);
    },
    // Names of the checks that end a receipt. Any other failed check stays a finding for the user.
    broken(checks) { return checks.filter(c => failing(c) && (!this.integrity || this.integrity.includes(c.name))).map(c => c.name); },
    // The report of a finished job, or a sentence that says what is wrong with it.
    manifest(status) {
      const link = status.rlink;
      if (link === undefined && !this.files) return { profile: this.id, artifacts: [], checks: [] };
      if (link?.schema !== schema || link.profile !== this.id) return 'rlink needs schema ' + schema + ' and profile ' + this.id + '.';
      if (!Array.isArray(link.artifacts) || link.artifacts.length > 128) return 'rlink.artifacts must be a list of at most 128 files.';
      if (!Array.isArray(link.checks) || link.checks.length > 24 || !link.checks.every(c => typeof c?.name === 'string' && token.test(c.name) &&
          typeof c.status === 'string' && token.test(c.status))) return 'rlink.checks must be a list of at most 24 entries with name and status.';
      const seen = new Set();
      for (const [i, a] of link.artifacts.entries()) {
        const at = 'rlink.artifacts[' + i + ']';
        if (!this.path(a?.path) || a.path.split('/')[1] !== status.id || seen.has(a.path)) return at + '.path must be one file under ' +
          (this.files ? this.files.roots.map(r => r + '/' + status.id + '/').join(' or ') : 'a declared folder') + '.';
        seen.add(a.path);
        if (!bounded(a.bytes, 2 ** 40) || !a.bytes || typeof a.sha256 !== 'string' || !digestPattern.test(a.sha256)) return at + ' needs bytes and a lower-case sha256.';
        if (typeof a.type !== 'string' || !token.test(a.type) || typeof a.role !== 'string' || !token.test(a.role)) return at + ' needs a type and a role.';
      }
      if (link.artifacts.length && !link.checks.some(c => this.integrity.includes(c.name) && c.status === 'passed'))
        return 'rlink.checks needs a passed check called ' + this.integrity.join(' or ') + '.';
      return link;
    },
    // Facts about the finished job beside its files. `about` is {name,args,id,result}.
    finish(row, link) {
      if (link.sourceHashes && typeof link.sourceHashes === 'object') {
        const hashes = Object.entries(link.sourceHashes).slice(0, 128).filter(([, h]) => typeof h === 'string' && digestPattern.test(h));
        const own = hashes.filter(([p]) => this.path(p));
        if (own.length) row.sourceHashes = Object.fromEntries(own);
        const sources = [...new Set([...(row.sources||[]), ...own.map(([p]) => p), ...hashes.filter(([p]) => !this.path(p)).map(([, h]) => h)])].slice(0, 128);
        if (sources.length) row.sources = sources;
      }
    },
    // A short status text without file names, or nothing.
    stage: text => typeof text === 'string' && /^[a-z][a-z0-9 _-]{0,47}$/i.test(text) ? text : undefined,
    queue: () => undefined,
    refused: result => result?.ok === false && result.executed === false,
    // Another request for part of a job, such as a check of the main files alone.
    scoped: () => null,
    verdict(row) {
      const checks = row.checks || [];
      const conflicts = checks.filter(failing).map(c => ({ kind: c.name }));
      const warnings = checks.filter(c => ['inconclusive','not_verified'].includes(c.status)).map(c => ({ kind: c.name }));
      const judged = checks.some(c => c.status === 'passed' && !this.integrity?.includes(c.name));
      return { execution_state: row.state, quality_gate: conflicts.length ? 'fail' : row.state === 'done' && judged && !warnings.length ? 'pass' : 'not_evaluated',
        conflicts: conflicts.slice(0, 32), warnings: warnings.slice(0, 24) };
    },
    outcome(answer, row, notes = new Map()) {
      if (!row || !this.tools?.size || this.source !== 'declared') return answer;
      const fields = row.quality_gate ? { execution_state: row.state, quality_gate: row.quality_gate, conflicts: row.conflicts||[], warnings: row.warnings||[] } : this.verdict(row);
      for (const key of ['conflicts','warnings']) fields[key] = fields[key].map(x => notes.has(x.kind) ? { ...x, reason: notes.get(x.kind) } : x);
      // What the component itself wants to say, such as a voice that was replaced. For this answer only, records never hold it.
      const said = (Array.isArray(answer.warnings) ? answer.warnings : []).map(w => sentence(w, 300)).filter(Boolean);
      fields.warnings = [...fields.warnings, ...said.slice(0, 24).map(reason => ({ kind: 'component', reason })),
        ...(said.length > 24 ? [{ kind: 'component', reason: 'And ' + (said.length - 24) + ' more.' }] : [])];
      return { ...answer, ...fields };
    },
    // The part of an answer that its receipt does not already repeat.
    unrepeated: result => { const { files, ...rest } = result; return rest; },
    // The answer to a model. The receipt keeps every time and every file. Long lists of them are read when they are needed.
    enrich(rlink) {
      // A shortened record has no times to look up later. Then they go out with this answer.
      const segments = rlink.timeline?.segments;
      if (segments?.length > 24 && !rlink.reduced) rlink.timeline = { ...rlink.timeline, segments: [], segmentCount: segments.length };
      if (rlink.artifacts?.length > 8) {
        const full = new Set([...rlink.artifacts].sort((a, b) => Number(this.isMain(b)) - Number(this.isMain(a))).slice(0, 8));
        rlink.artifacts = rlink.artifacts.map(a => full.has(a) ? a : { ref: a.ref, role: a.role, type: a.type });
      }
    },
    // Why this file may no longer be placed or chosen.
    retired: () => '',
    // Whether the file can be laid beside another layer: sound, pictures or timed text.
    media: (row, a) => ['audio','video','image','text'].includes(a.kind || kindOf(moduleOf(row.profile), a)),
    // How exact the times inside this file are, or nothing when it has none.
    precision: row => row.timeline?.segments?.length && cuePrecisions.includes(row.timeline.precision) ? row.timeline.precision : undefined,
    // Places in a layer worth a closer look, on the clock of the layer.
    marks: () => null,
    layerFields: () => null,
    // A film that shows one main file. It counts only together with that file.
    isFilm: () => false,
    shows: () => false,
    filmSource: () => undefined,
    // Moving a choice to another project: which files can go, and what identifies them there.
    portable(row, a) { return this.isMain(a) || this.media(row, a); },
    portableFields: ['durationMs','width','height'],
    portableValid(a) { return this.portableFields.every(k => a[k] === undefined || bounded(a[k], 2 ** 40)); },
    portableTiming: (row, stamp) => row.timeline?.segments ? { timingSha256: stamp(row.timeline) } : {},
    // Whether one main file can take the place of another without a change to what was built from it.
    interchangeable: () => false,
    replacementHint: 'Select two matching files of one component.',
    provenEdit: () => null,
    influence: row => row.timeline?.ranges,
    untouched: () => false,
    reusable: row => row?.state === 'done' && row.quality_gate !== 'fail' && row.artifacts?.length > 0,
    viewable(parts) { return this.path(parts.join('/')); },
    leases: () => [],
    detail(receipt, row, args) {
      const topic = typeof args.query === 'string' ? args.query.split(':')[0] : '';
      if (RuyiHyperLinkModules.ids().includes(topic)) return problem('unavailable','Only delivered '+topic+' evidence has a summary.');
    },
  };
  return Object.freeze({schema,token,idPattern,digestPattern,sha,short,bounded,problem,maxMs,project,read,put,mayReturn,inFull,sweep,damaged,delivered,
    fileFields,sizes,compact,advice,view,general});
})();
