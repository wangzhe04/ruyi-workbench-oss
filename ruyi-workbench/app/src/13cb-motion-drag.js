// Dragging a motion on its page with the solvers of the Motion Engine.
//
// The page names a thread, a reference and a digest. Folder, rights and component come from the saved thread, as for the other doors of the
// HyperLink window (13bq); the thread has to be allowed to use the component. The file is found through its record.
//   open, move, check   one small helper (resources/motion/drag-standin.py) reads the motion and answers in milliseconds. It writes nothing.
//   keep                the click of the person. The same list goes to the ordinary tools of the engine over the ordinary connection, so the
//                       new version, its checks and its record come from there. No model takes part, and no thread is woken for it.
//   kept                what became of a [Keep], for a page that was left meanwhile.
// The helper is a STAND-IN for an entry point that the engine does not have yet; it uses the Python and the modules of the installed engine.
const MotionDrag = (() => {
  const component = 'kimodo', server = 'toolbox-' + component, needed = ['compose.py', 'motion_edit.py', 'motion_keys.py', 'motion_keys_solve.py'];
  const shoulder = { raiseDegrees: [-15, 35], forwardDegrees: [-25, 30] }, swivel = { swivelDegrees: [-120, 120] };
  const angles = { head: { yawDegrees: [-80, 80], pitchDegrees: [-60, 60] }, chest: { leanDegrees: [-40, 80], sideDegrees: [-45, 45], twistDegrees: [-60, 60] },
    'left-shoulder': shoulder, 'right-shoulder': shoulder, 'left-elbow': swivel, 'right-elbow': swivel, 'left-knee': swivel, 'right-knee': swivel };
  const parts = new Set(['left-hand', 'right-hand', 'left-foot', 'right-foot', 'hips', 'body', ...Object.keys(angles)]);
  const most = 24, mostSteps = most * 11, mostHelpers = 2, lineBytes = 48 * 1024 * 1024;
  const idPattern = /^[a-f0-9]{32}$/, whole = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
  const host = { start: startHelper, startMs: 60000, answerMs: 20000, idleMs: 3 * 60 * 1000, lookAgainMs: 3000 };
  // What the helper refuses, in the codes that the page has words for. Anything else is a fault, and its text stays here.
  const refusals = { changed: 'rlink.stale', robot: 'rlink.drag_robot', long: 'rlink.drag_long', list: 'rlink.drag_list', large: 'rlink.drag_long', unsupported: 'rlink.drag_engine' };
  const visits = new Map();   // number of a visit -> {drag, thread, ref, sha256, engine, helper, opened, users, used, looked, keeping}
  const lines = new Map(), versions = new Map();   // thread and key of a [Keep] -> its answer while the request runs

  function startHelper({ command, cwd }) {
    const env = {};
    for (const key of ['SystemRoot', 'SystemDrive', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'LANG']) if (process.env[key]) env[key] = process.env[key];
    return cp.spawn(programToStart(command, { cwd }), ['-I', '-B', '-X', 'utf8', path.join(externalRoot(), 'resources', 'motion', 'drag-standin.py'), cwd],
      { cwd, env: { ...env, MPLCONFIGDIR: path.join(os.tmpdir(), 'ruyi-motion-drag') }, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
  }
  // One process, one question after the other. Whoever gets no answer in time ends it.
  function helperOf(child) {
    const waiting = new Map(), text = new (require('node:string_decoder').StringDecoder)('utf8');
    let buffer = '', number = 0, over = false;
    const heard = (id, ms) => new Promise(resolve => { waiting.set(id, { resolve, timer: setTimeout(() => end(), ms) }); });
    function end() {
      if (over) return;
      over = true;
      for (const { resolve, timer } of waiting.values()) { clearTimeout(timer); resolve(null); }
      waiting.clear();
      try { child.stdin.end(); } catch { /* it is gone already */ }
      try { child.kill(); } catch { /* the same */ }
    }
    child.stdout.on('data', part => {
      if (over) return;
      buffer += text.write(part);
      if (buffer.length > lineBytes) { end(); return; }
      for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
        let row; try { row = JSON.parse(buffer.slice(0, at)); } catch { continue; }
        const one = waiting.get(row?.id);
        if (one && waiting.delete(row.id)) { clearTimeout(one.timer); one.resolve(row); }
      }
    });
    child.on('error', end); child.on('exit', end); child.stdin.on('error', end);
    if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.trackChild) WorkDataMaintenanceHooks.trackChild(child);
    const ready = heard(0, host.startMs);
    return { end, get over() { return over; },
      async ask(message) {
        if (!await ready || over) return null;
        const id = ++number, answer = heard(id, host.answerMs);
        child.stdin.write(JSON.stringify({ id, ...message }) + '\n');
        return await answer;
      } };
  }
  const waitingForSlot = [];
  function leave(visit) {
    if (!visits.delete(visit.drag)) return;
    clearTimeout(visit.timer);
    visit.helper.end();
    waitingForSlot.shift()?.();
  }
  // Nobody asks for a while: it ends. The page opens it again when somebody goes on.
  function touch(visit) {
    visit.used = Date.now();
    clearTimeout(visit.timer);
    visit.timer = setTimeout(() => { if (visit.keeping) touch(visit); else leave(visit); }, host.idleMs);
    visit.timer.unref?.();
  }

  // Known fields in known ranges, or nothing. What fits the motion is judged by the helper.
  function listOf(rows) {
    if (!Array.isArray(rows) || rows.length > most) return null;
    const out = [];
    for (const row of rows) {
      const { part, frame, reach, position, scope = 'local', angles: turn } = row || {};
      if (!parts.has(part) || !whole(frame, 0, 9599) || !whole(reach, 1, 120) || !['local', 'onward', 'whole', 'until'].includes(scope)) return null;
      const drag = { part, frame, reach };
      if (row.bezier !== undefined) {
        const shape = row.bezier;
        if (!shape || typeof shape !== 'object' || Array.isArray(shape) || Object.keys(shape).length !== 2) return null;
        drag.bezier = {};
        for (const side of ['in', 'out']) {
          const p = shape[side];
          if (!Object.hasOwn(shape, side) || !Array.isArray(p) || p.length !== 4 || p[0] > p[2] ||
              ![0, 1, 2, 3].every(i => Number.isFinite(p[i]) && p[i] >= 0 && p[i] <= 1)) return null;
          drag.bezier[side] = [...p];
        }
      }
      if (turn !== undefined) {
        const limits = angles[part];
        if (!limits || position !== undefined || !turn || typeof turn !== 'object' || Array.isArray(turn) || !Object.keys(turn).length) return null;
        drag.angles = {};
        for (const k of Object.keys(turn).sort()) {
          if (!Object.hasOwn(limits, k) || typeof turn[k] !== 'number' || !(turn[k] >= limits[k][0] && turn[k] <= limits[k][1])) return null;
          drag.angles[k] = turn[k];
        }
      } else {
        if (part === 'chest' || !Array.isArray(position) || position.length !== 3 || !position.every(v => typeof v === 'number' && Math.abs(v) < 1000)) return null;
        drag.position = [...position];
      }
      if (scope !== 'local') drag.scope = scope;
      out.push(drag);
    }
    return out;
  }
  const failure = code => ({ code });
  // The click of the person is the answer where the thread would ask. A thread that may only look stays one that only looks.
  const mayKeep = now => nativeToolGate(resolvePermissionMode(now), 'edit', 'hyperlink_select', {}) !== 'block';
  async function standing(id) {
    const now = await HyperLinkPage.standing(id, { action: 'drag' }, true, false);
    if (!now) return { code: 'session.not_found' };
    if (!enabledToolboxComponents(now.config).some(c => c.id === component)) return failure('rlink.drag_none');
    if (!now.stamp) return failure('rlink.disabled');
    return now;
  }
  // Only a new edit needs the source to still be there.
  async function look(id, asked) {
    const now = await standing(id);
    if (now.code) return now;
    const found = await RuyiHyperLink.masterOf(asked, now.ctx, now.config);
    if (!found) return failure('rlink.stale');
    if (found.limited) return failure('rlink.limited');
    const { entry, row, a } = found;
    if (entry._toolbox !== component) return failure('rlink.stale');
    if (a.performer || row.artifacts.some(other => other.characters > 1)) return failure('rlink.drag_person');
    if (a.fps !== 30) return failure('rlink.drag_rate');
    if (a.joints === 34) return failure('rlink.drag_robot');
    for (const name of needed) if (!(await fsp.lstat(path.join(entry.cwd || '', name)).catch(() => null))?.isFile()) return failure('rlink.drag_engine');
    return { ...now, entry, row, a, engine: mcpEntryFingerprint(entry), mayKeep: mayKeep(now) };
  }

  async function open(id, body) {
    const now = await look(id, body);
    if (now.code) return now;
    if (WorkDataMaintenanceHooks.accepting?.() === false) return failure('rlink.drag_gone');
    let visit = [...visits.values()].find(v => v.thread === id && v.sha256 === body.sha256 && v.ref === body.ref && v.engine === now.engine && !v.ending && !v.helper.over);
    if (!visit) {
      for (const old of [...visits.values()].filter(v => !v.keeping).sort((a, b) => a.used - b.used)) if (visits.size >= mostHelpers) leave(old);
      if (visits.size >= mostHelpers) {
        const ended = await new Promise(resolve => waitingForSlot.push(resolve));
        return ended ? failure('rlink.drag_gone') : open(id, body);
      }
      let child; try { child = host.start({ command: now.entry.command, cwd: now.entry.cwd }); } catch { return failure('rlink.drag_failed'); }
      visit = { drag: crypto.randomBytes(16).toString('hex'), thread: id, ref: body.ref, sha256: body.sha256, engine: now.engine, helper: helperOf(child), looked: Date.now(), users: 0, keeping: 0 };
      visit.opened = visit.helper.ask({ do: 'open', source: now.a.path, sha256: now.a.sha256 });
      visits.set(visit.drag, visit);
    }
    touch(visit);
    const said = await visit.opened;
    if (!said?.ok) { leave(visit); return failure(refusals[said?.code] || 'rlink.drag_failed'); }
    visit.users++;
    const { id: number, ok, ms, ...motion } = said;
    return { ok: true, ...motion, drag: visit.drag, mayKeep: now.mayKeep };
  }
  // A move is answered at once. Whether the thread may still do this is looked up beside it, every few seconds.
  function lookAgain(visit) {
    if (Date.now() - visit.looked < host.lookAgainMs) return;
    visit.looked = Date.now();
    void look(visit.thread, visit).then(now => { if (now.code || now.engine !== visit.engine) leave(visit); }, () => leave(visit));
  }
  async function ask(visit, action, drags) {
    if (action === 'move') lookAgain(visit);
    const said = await visit.helper.ask({ do: action, drags });
    if (!said) { leave(visit); return failure('rlink.drag_failed'); }
    if (!said.ok && said.code === 'swivel_budget') return { code: 'rlink.drag_list', reason: said.code };
    if (!said.ok) return failure(refusals[said.code] || 'rlink.drag_failed');
    const { id, ...answer } = said;
    if (action === 'check') {
      const now = await look(visit.thread, visit);
      if (now.code || now.engine !== visit.engine) return failure(now.code || 'rlink.stale');
      answer.mayKeep = now.mayKeep;
    }
    return answer;
  }

  // ---- keep ----
  // Says what the thread did not do: no turn waits for this job, and none is woken by its end.
  function callerOf(now) {
    return { session: now.session, config: now.config, workingDir: now.ctx.workingDir, byPerson: true, canPoll: () => true,
      recheck: async () => { const later = await HyperLinkPage.standing(now.session.id, { action: 'drag' }, true, false); if (later?.stamp !== now.stamp || later.real !== now.real || !mayKeep(later)) throw new Error('access changed'); } };
  }
  const uncertain = (pending = false) => ({ ok: true, state: pending ? 'pending' : 'unknown' });
  // Record the expected job before sending it. Only a definite non-submission frees the same key.
  async function finished(client, ctx, step, store, record, name, args) {
    const status = () => RuyiHyperLink.call(client, { serverId: server, toolName: 'kimodo_status' }, { id: step.id, rlinkWait: 300 }, ctx);
    const missing = row => row?.ok === false && !row.pending && !row.state && row.executed !== false &&
      (row.error || row.text) === 'No job has this ID. Nothing was submitted under it.';
    const wrong = row => row?.rlink?.jobId && row.rlink.jobId !== step.id || row?.id && row.id !== step.id;
    let said, send = !step.id || step.unsent;
    if (!send) {
      said = await status();
      if (wrong(said)) return uncertain();
      send = !step.ref && missing(said);
    }
    if (send) {
      if (!args) return { over: true };
      const id = RuyiHyperLinkModules.builtin('motion').keyed(args.idempotencyKey);
      if (step.id && step.id !== id) return uncertain();
      step.id = id;
      delete step.unsent;
      await store.write(record);
      said = await RuyiHyperLink.call(client, { serverId: server, toolName: name }, { ...args, rlinkWait: 300 }, ctx);
      if (wrong(said)) return uncertain();
      if (said?.ok === false && !said.pending && (said.executed === false ||
          said.code === 'rlink.changed' && /Nothing was (sent|submitted)\.$/.test(said.error))) {
        step.unsent = true;
        await store.write(record);
        return { over: true };
      }
    }
    for (let i = 0; i < 5 && said?.pending; i++) {
      said = await status();
      if (wrong(said)) return uncertain();
      if (!step.ref && missing(said)) return { over: true };
    }
    const master = said?.ok && !said.pending && said.rlink?.artifacts?.find(a => a.role === 'master' && a.type === 'motion.clip');
    if (master && (!step.ref || step.ref === master.ref && step.sha256 === master.sha256)) {
      Object.assign(step, { ref: master.ref, sha256: master.sha256 });
      await store.write(record);
      return { ...master, run: said.rlink.run };
    }
    if (!step.ref && ['failed', 'cancelled'].includes(said?.state)) {
      step.failed = true;
      await store.write(record);
      return { over: true };
    }
    return uncertain(!!said?.pending);
  }
  const stampOf = ({ ref, sha256 }, engine, drags) => HyperLinkReceipts.short(JSON.stringify([ref, sha256, engine, drags]));
  const failedStep = i => failure(i ? 'rlink.drag_half' : 'rlink.drag_unkept');
  const version = (last, record) => ({ ok: true, ref: last.ref, run: last.run, sha256: last.sha256, steps: record.steps, ...(record.ordinary ? { ordinary: true } : {}) });
  async function recovery(now, name, stamp) {
    const file = path.join(await HyperLinkReceipts.project(now.ctx), 'drag-' + HyperLinkReceipts.short(name) + '.json');
    const store = DurableJsonStore.create({ id: 'motion-drag', file, schemaVersion: 1, strictRead: true, cache: false,
      defaultValue: { schema: 1, stamp: stamp || HyperLinkReceipts.short(name), jobs: [] }, validate: r => idPattern.test(r.stamp) && Array.isArray(r.jobs) && r.jobs.length <= mostSteps &&
        (r.engine === undefined || idPattern.test(r.engine)) && (r.steps === undefined || whole(r.steps, 1, mostSteps)) &&
        r.jobs.every(j => idPattern.test(j?.id) && whole(j.attempt, 0, Number.MAX_SAFE_INTEGER)) });
    return { store, record: await store.read() };
  }
  // A status request never opens a helper or submits a missing step. The last job can outlive both the visit and the source.
  async function inquire(id, body) {
    const name = id + ' ' + body.key, active = versions.get(name), visit = visits.get(body.drag);
    const drags = body.drags === undefined ? null : listOf(body.drags);
    if (!idPattern.test(body.key) || body.drags !== undefined && !drags?.length) return failure('rlink.drag_list');
    if (visit && visit.thread !== id) return failure('rlink.drag_gone');
    const now = await standing(id);
    if (now.code) return now;
    if (!mayKeep(now)) return failure('rlink.drag_look');
    const entry = RuyiHyperLink.entryFor(RuyiHyperLinkModules.builtin('motion'), now.config, now.ctx);
    if (!entry || !mcpToolAllowed(entry, 'kimodo_status')) return failure('rlink.limited');
    const engine = mcpEntryFingerprint(entry), identity = HyperLinkReceipts.short(engine);
    if (visit && visit.engine !== engine) return failure('rlink.stale');
    const stamp = drags && stampOf(visit || body, engine, drags);
    const join = saving => saving.engine !== identity ? failure('rlink.stale') :
      stamp && stamp !== saving.stamp ? failure('rlink.drag_list') : saving.work;
    if (active) return join(active);
    const result = await runKeyedChain(lines, name, async () => {
      const { store, record } = await recovery(now, name, stamp);
      if (!record.jobs.length) return { ok: true, none: true };
      if (record.engine && record.engine !== identity) return failure('rlink.stale');
      if (stamp && record.stamp !== stamp) return failure('rlink.drag_list');
      if (!stamp && !record.engine) return uncertain();
      // Older records only have the list digest and the jobs already sent.
      record.steps ??= drags?.some(d => d.part === 'hips') && drags.some(d => d.part !== 'hips') ? 2 : record.jobs.length;
      const i = record.jobs.length - 1, step = record.jobs[i];
      if (step.failed) return failedStep(i);
      const client = await getBridgedClient(server, now.config);
      if (!client) return failure('rlink.drag_failed');
      const last = await finished(client, { ...callerOf(now), dragIntermediate: i < record.steps - 1 }, step, store, record);
      if (!last.path) return last.over ? failedStep(i) : last;
      return record.jobs.length < record.steps ? failedStep(1) : version(last, record);
    });
    // A Keep may have reserved this key during the disk read. Join outside the chain it needs.
    const saving = versions.get(name);
    return result.none && saving ? join(saving) : result;
  }
  async function make(visit, now, drags, key, stamp) {
    const { store, record } = await recovery(now, visit.thread + ' ' + key, stamp);
    if (record.stamp !== stamp) return failure('rlink.drag_list');
    const plan = await ask(visit, 'plan', drags);
    if (plan.code) return plan;
    const steps = (plan.steps || [plan]).flatMap(step => [['motion_keyframe', step.keyframe], ['motion_compose', step.compose]].filter(([, args]) => args));
    if (!steps.length || steps.length > mostSteps || record.steps && record.steps !== steps.length) return failure('rlink.drag_list');
    if (![...steps.map(([name]) => name), 'kimodo_status'].every(name => mcpToolAllowed(now.entry, name))) return failure('rlink.limited');
    const client = await getBridgedClient(server, now.config);
    if (!client) return failure('rlink.drag_failed');
    // The formats that lie beside the source are made again, with the same setting for Unreal, so the new version can go where the old one could.
    const has = type => now.row.artifacts.some(a => a.type === type), unreal = has('unreal.bundle'), root = unreal && ['travel', 'inPlace', 'pelvis'].includes(plan.rootMotion) && plan.rootMotion;
    const formats = { unreal, blender: has('blender'), ...(has('glb') ? { glb: true } : {}), ...(root ? { rootMotion: root } : {}) };
    Object.assign(record, { engine: HyperLinkReceipts.short(now.engine), steps: steps.length, ordinary: unreal && !root });
    let from = now.a, last = null;
    for (const [i, [name, args]] of steps.entries()) {
      const source = { source: from.path }, input = name === 'motion_compose' ? { clips: [source], targets: args.targets } :
        { base: { ...source, blendFrames: args.base.blendFrames, ...(args.base.degrees === 'added' ? { degrees: 'added' } : {}) }, poses: args.poses };
      const previous = record.jobs[i];
      const step = previous && !previous.failed ? previous : (record.jobs[i] = { attempt: previous ? previous.attempt + 1 : 0 });
      const job = JSON.stringify(['drag', key, i, from.sha256, ...(step.attempt ? [step.attempt] : [])]);
      // Only the final job is a version, and its visible parent is the original work.
      const dragIntermediate = i < steps.length - 1;
      const submission = { ...input, ...formats, ...(!dragIntermediate && { rlinkWork: { from: now.a.ref } }),
        expectedSources: { [from.path]: from.sha256 }, idempotencyKey: HyperLinkReceipts.short(job) };
      last = await finished(client, { ...callerOf(now), dragIntermediate }, step, store, record, name, submission);
      if (!last.path) return last.over ? failedStep(i) : last;
      from = last;
    }
    return version(last, record);
  }
  async function keep(visit, body, drags) {
    if (!drags?.length || !idPattern.test(body.key)) return failure('rlink.drag_list');
    // Pressed twice it is one version. Another window with a list of its own waits for its turn.
    const name = visit.thread + ' ' + body.key, before = versions.get(name);
    const stamp = stampOf(visit, visit.engine, drags);
    if (before && before.stamp !== stamp) return failure('rlink.drag_list');
    if (before) return await before.work;
    const mine = { stamp, engine: HyperLinkReceipts.short(visit.engine) };
    visit.keeping++;
    mine.work = runKeyedChain(lines, visit.drag, async () => {
      const now = await look(visit.thread, visit);
      if (now.code) return now;
      if (!now.mayKeep) return failure('rlink.drag_look');
      if (visit.engine !== now.engine) return failure('rlink.stale');
      return runKeyedChain(lines, name, () => make(visit, now, drags, body.key, stamp));
    }).catch(() => uncertain());
    versions.set(name, mine);
    try { return await mine.work; }
    finally {
      versions.delete(name);
      visit.keeping--;
      if ((visit.users < 1 || visit.ending) && !visit.keeping) leave(visit);
      else {
        touch(visit);
        if (!visit.keeping) waitingForSlot.shift()?.();
      }
    }
  }

  async function answer(id, body) {
    if (body.action === 'open') return await open(id, body);
    if (body.action === 'kept') return inquire(id, body).catch(() => uncertain());
    const visit = idPattern.test(body.drag) && visits.get(body.drag);
    if (!visit || visit.thread !== id) return failure('rlink.drag_gone');
    // Another window may still use the same helper.
    if (body.action === 'close') { if (--visit.users < 1 && !visit.keeping) leave(visit); return { ok: true }; }
    touch(visit);
    const drags = listOf(body.drags);
    if (!drags) return failure('rlink.drag_list');
    return body.action === 'keep' ? await keep(visit, body, drags) : await ask(visit, body.action, drags);
  }
  function endAll() {
    for (const resolve of waitingForSlot.splice(0)) resolve(true);
    for (const visit of visits.values()) {
      if (visit.keeping) visit.ending = true;
      else leave(visit);
    }
  }
  WorkDataMaintenanceHooks.endMotionDrags = endAll;
  return Object.freeze({ actions: new Set(['open', 'move', 'check', 'keep', 'kept', 'close']), answer, setHost: given => { Object.assign(host, given); }, endAll });
})();

// Until a body arrives we cannot know which key it reserves.
let motionDragReading = 0;
RuyiHyperLink.drag = async function handleMotionDrag(req, res) {
  let body;
  motionDragReading++;
  try { body = await readJsonBody(req); } finally { motionDragReading--; }
  const id = typeof body.sessionId === 'string' && safeSessionId(body.sessionId);
  if (!id) return send(res, apiSessionIdInvalid());
  if (!MotionDrag.actions.has(body.action)) return send(res, apiFailure('rlink.action', {}, 'Unsupported project operation.'));
  let said; try { said = await MotionDrag.answer(id, body); } catch { said = { code: 'rlink.unavailable' }; }
  if (said.none && motionDragReading) said = { ok: true, state: 'pending' };
  if (said.code === 'session.not_found') return send(res, apiSessionNotFound());
  if (said.reason === 'swivel_budget') return send(res, apiFailure(said.code, { reason: said.reason },
    'Too many swivel corrections for this motion. Use fewer elbow or knee drags or shorten their scope.', 409));
  if (said.code) return send(res, apiFailure(said.code, {}, 'The motion cannot be dragged: ' + said.code + '.', ['rlink.limited', 'rlink.drag_look', 'rlink.disabled'].includes(said.code) ? 403 : 409));
  return send(res, json(said, 200, { 'cache-control': 'no-store' }));
};
