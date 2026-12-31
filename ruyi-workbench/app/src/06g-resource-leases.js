// Resource-aware agent scheduling. A lease is scoped to an agent group: the node-level declaration and
// its individual tool calls may overlap each other, while other agents still see the resource as busy.
// Resource strings are intentionally portable/persistable: desktop, browser:<profile>, file:<path>,
// office:<path>, workspace:<path>, shared:<name> (06ga). Prefix a declaration with "read:" for a shared/read lease.
const resourceLeases = new Map(); // token -> { group, resources, acquiredAt, lifetime, hold?, stored? ... }; hold: kept between calls (06ga); stored and what goes with it: see letFilesPast
const resourceWaiters = [];
// v1.x (B1) deadlock backstop: a lease that cannot be acquired within this window is abandoned with a clear
// error instead of waiting forever. This bounds the nested-lease deadlock a DAG can hit — two concurrent
// nodes each hold their node-level lease, then each blocks on a tool-level lease over the other's resource;
// drainResourceWaiters can NEVER satisfy that cycle, so Promise.all (and the whole run) would hang. 0 = wait
// forever (the pre-fix semantics). WCW_RESOURCE_LEASE_TIMEOUT_MS is a test seam (fast deadlock e2e).
// v1.x (B1 hardening): the PRIMARY deadlock signal is now wait-for-graph cycle detection (wouldDeadlock),
// which rejects a real cycle instantly. This timeout is demoted to a LONG safety backstop that only guards the
// extreme "cycle detection missed it AND the holder never releases" case; the global idle watchdog is the final
// stop. 0 = wait forever. The old 60s default false-failed legitimate long holds (builds / large downloads /
// Office generation > 60s), so the default is now generous.
const DEFAULT_RESOURCE_LEASE_TIMEOUT_MS = 1800000; // 30min long backstop (was 60s)
// Blemish fix: `Number(env) || default` swallowed an explicit 0 (0 is falsy) into the default, contradicting
// the "0 = wait forever" contract the deadlock e2e seeds. Only fall back to the default when env is unset/blank;
// honor an explicit 0 (and any other finite >= 0 value, e.g. the test seam WCW_RESOURCE_LEASE_TIMEOUT_MS=1500).
const RESOURCE_LEASE_TIMEOUT_MS = (() => {
  const raw = process.env.WCW_RESOURCE_LEASE_TIMEOUT_MS;
  if (raw == null || String(raw).trim() === '') return DEFAULT_RESOURCE_LEASE_TIMEOUT_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_RESOURCE_LEASE_TIMEOUT_MS;
})();
function canonicalResourcePath(value, cwd) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return path.normalize(path.isAbsolute(raw) ? raw : path.resolve(cwd || process.cwd(), raw));
}
function normalizeAgentResource(value, cwd) {
  let raw = String(value || '').trim();
  if (!raw || raw.length > 2048) return null;
  let mode = 'write';
  if (raw.startsWith('read:')) { mode = 'read'; raw = raw.slice(5); }
  let type = '', target = '';
  const colon = raw.indexOf(':');
  if (colon < 0) { type = raw.toLowerCase(); }
  else { type = raw.slice(0, colon).toLowerCase(); target = raw.slice(colon + 1); }
  // A Motion Engine editor project alias granted on that machine (never a path).
  if (type === 'toolbox-editor' && /^[a-z][a-z0-9_-]{0,31}$/.test(target)) return { type, target, mode, key: 'toolbox-editor:' + target, label: 'toolbox-editor:' + target };
  if (type === 'shared') return SharedResources.spec(target, mode, cwd);
  if (type === 'desktop') return { type, target: 'global', mode, key: 'desktop', label: 'desktop' };
  if (type === 'browser') {
    target = String(target || 'default').trim().toLowerCase() || 'default';
    return { type, target, mode, key: `browser:${target}`, label: `browser:${target}` };
  }
  if (!['file', 'office', 'workspace'].includes(type)) return null;
  target = canonicalResourcePath(target || cwd, cwd);
  if (!target) return null;
  const folded = process.platform === 'win32' ? target.toLowerCase() : target;
  return { type, target, folded, mode, key: `${type}:${folded}`, label: `${type}:${target}` };
}
function normalizeAgentResources(values, cwd) {
  const out = [], seen = new Set();
  for (const value of (Array.isArray(values) ? values : [])) {
    const spec = normalizeAgentResource(value, cwd);
    if (!spec) continue;
    const id = `${spec.mode}:${spec.key}`;
    if (!seen.has(id)) { seen.add(id); out.push(spec); }
  }
  return out.slice(0, 32);
}
function remapAgentResources(values, sourceRoot, targetRoot) {
  const specs = normalizeAgentResources(values, sourceRoot);
  return specs.map(spec => {
    let label = spec.type === 'shared' ? spec.key : spec.label;   // the key keeps the project the name belongs to
    if (spec.target && ['file', 'office', 'workspace'].includes(spec.type) && pathWithinRoot(spec.target, sourceRoot)) {
      label = `${spec.type}:${path.resolve(targetRoot, path.relative(sourceRoot, spec.target))}`;
    }
    return (spec.mode === 'read' ? 'read:' : '') + label;
  });
}
function resourcePathContains(parent, child) {
  if (!parent || !child) return false;
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}
function agentResourcesConflict(a, b) {
  if (!a || !b || (a.mode === 'read' && b.mode === 'read')) return false;
  if (a.type === 'shared' || b.type === 'shared') return a.type === b.type && a.scope === b.scope
    && (a.target === b.target || a.target.startsWith(b.target + '/') || b.target.startsWith(a.target + '/'));
  if (a.type === 'desktop' || b.type === 'desktop') return a.type === 'desktop' && b.type === 'desktop';
  if (a.type === 'browser' || b.type === 'browser') return a.type === 'browser' && b.type === 'browser' && a.target === b.target;
  const pathTypes = new Set(['file', 'office', 'workspace']);
  if (!pathTypes.has(a.type) || !pathTypes.has(b.type)) return a.key === b.key;
  if (a.type === 'workspace' || b.type === 'workspace') {
    const workspace = a.type === 'workspace' ? a : b;
    const other = workspace === a ? b : a;
    return resourcePathContains(workspace.target, other.target) || resourcePathContains(other.target, workspace.target);
  }
  return a.folded === b.folded; // file and office aliases for the same document conflict
}
// An agent may reserve one document for its whole task. Looking into the folder around it (list, search) needs no such
// promise: every write takes a brief lease of its own as well, and that one the look still respects.
// The same goes for a subfolder another node reserved: a look costs nothing, and until 2026-12 two nodes with a small folder each
// kept everybody else from searching the project or asking git for its state until they ended.
// A command reserves the whole folder only because nobody can tell what it will touch (guess). That keeps writers and
// other commands apart. A read does not mind: it costs nothing to look, and what the command changed is reported to
// everybody who read the file before (12 toolCall, noteReadPastCommand), so a whole-file write from an old read is still refused.
// The same guess must not run into what another node merely reserved for its whole task: two helpers with a folder each would
// refuse every command of the other until one ends. That goes for commands whose changes are looked up afterwards (watched),
// so that an old read is still refused. It still counts when the command starts inside the reserved folder, and in the folder
// of a CLI member (unseen: it writes without leases and receipts, so nothing else would notice a lost update).
// A command that has run for a while (open, see letFilesPast) lets a file past that somebody stores by its name, and another command if both may
// run beside one (beside: no Git, no installing, no building, commandMayRunBeside). heldOff: somebody waits who needs the folder for himself.
function resourcesClash(request, held, heldForLife) {
  return agentResourcesConflict(request, held) && !(heldForLife && request.glance)
    && !(held.guess && !heldForLife && request.mode === 'read')
    && !(held.open && !heldForLife && (namedFiles.has(request) || held.beside && request.beside && !request.heldOff))
    && !(heldForLife && request.guess === 'watched' && !held.unseen && !(held.type === 'workspace' && resourcePathContains(held.target, request.target)));
}
// In the queue a look gives way only to a task that another task keeps waiting. One that waits for brief calls alone goes
// first: a stream of overlapping looks could otherwise hold it off for good.
// Kept waiting by a task also means queued behind one that is.
function waitsForTask(waiter) {
  if (waiter.lifetime !== true) return false;
  if (conflictsWithLifetimeLease(waiter.group, waiter.resources)) return true;
  const kept = [];
  for (const earlier of resourceWaiters) {
    if (earlier === waiter) break;
    if (earlier.lifetime === true && (conflictsWithLifetimeLease(earlier.group, earlier.resources) || behind(earlier, kept))) kept.push(earlier);
  }
  return behind(waiter, kept);
}
function behind(waiter, kept) {
  return kept.some(earlier => waiter.resources.some(a => earlier.resources.some(b => agentResourcesConflict(a, b))));
}
function queuedClash(request, waiter) {
  if (!waiter.resources.some(b => resourcesClash(request, b, false))) return false;
  const parked = waitsForTask(waiter);
  return waiter.resources.some(b => resourcesClash(request, b, parked));
}
// A shared resource with copies is taken once that many other agents are in it or queue for it first. What the agent
// holds already is never waited for.
function contendedResources(group, resources, ahead = []) {
  return resources.filter(spec => {
    if (spec.type !== 'shared') return true;
    const others = new Set();
    let copies = spec.copies;
    for (const entry of [...resourceLeases.values(), ...ahead]) {
      const hit = entry.resources.find(b => agentResourcesConflict(spec, b));
      if (!hit) continue;
      if (entry.group !== group) { others.add(entry.group); copies = Math.min(copies, hit.copies); }
      else if (entry.acquiredAt && (hit.mode === 'write' || spec.mode === 'read') && (spec.target + '/').startsWith(hit.target + '/')) return false;
    }
    return others.size >= copies;
  });
}
function resourceBlockers(group, resources) {
  const blockers = [];
  resources = contendedResources(group, resources);
  for (const [token, lease] of resourceLeases) {
    if (lease.group === group) continue;
    if (resources.some(a => lease.resources.some(b => resourcesClash(a, b, lease.lifetime)))) blockers.push({ token, group: lease.group, resources: lease.resources.map(r => r.label) });
  }
  return blockers;
}
// 这个组手里此刻是否已经握着任何租约。节点级声明与它名下的工具级请求用同一个组名(`${runId}:${node.id}`),
// 所以「握着租约的组又来要租约」就是嵌套请求:它的释放要等这次请求完成,别的组可能正等着它释放。
function groupHoldsLease(group) {
  for (const [, lease] of resourceLeases) if (lease.group === group) return true;
  return false;
}
// A workflow slot pays for active work. Parked promises retain their node id
// and must reacquire a slot atomically with a lease before resuming execution.
function createWorkflowResourcePool(concurrency) {
  const limit = Math.max(1, Math.floor(Number(concurrency) || 1));
  let active = 0, parked = 0, changed = false, listener;
  // Record every change, even when a listener is pending. The scheduler races next() against a poll
  // timer; a listener orphaned by that race would otherwise absorb the next wake-up (for example a park
  // during `await saveAgentRun`) and the following next() would sleep through it. At worst a consumed
  // wake-up costs one extra scheduler pass.
  function wake() {
    changed = true;
    if (!listener) return;
    const { resolve } = listener;
    listener = null;
    resolve();
  }
  function next() {
    if (changed) { changed = false; return Promise.resolve(); }
    if (!listener) {
      const entry = {};
      entry.promise = new Promise(resolve => { entry.resolve = resolve; });
      listener = entry;
    }
    return listener.promise;
  }
  function admit() {
    if (active >= limit) return null;
    active++;
    let state = 'active';
    return {
      park() {
        if (state !== 'active') return;
        state = 'parked'; active--; parked++; wake();
      },
      resume() {
        if (state === 'active') return true;
        if (state !== 'parked' || active >= limit) return false;
        state = 'active'; active++; parked--; wake();
        return true;
      },
      finish() {
        if (state === 'finished') return;
        if (state === 'active') active--; else parked--;
        state = 'finished';
        if (parked) drainResourceWaiters();
        wake();
      },
    };
  }
  return { admit, next, wake, available: () => limit - active, parked: () => parked };
}

// A parked workflow member whose resources are free but whose run has no free slot ("slot-only") does not
// reserve those resources against brief tool calls: another thread's file_read must not wait on an idle file
// until an unrelated crew member finishes. Lifetime leases (a node's declared resources, held while it parks)
// still queue behind it, so no long hold can slip in front of it. A request that nobody's lease blocks and
// that waits only behind slot-only members is slot-only too (see drainResourceWaiters).
function waiterYieldsTo(earlier, later) {
  return earlier.slotOnly === true && later.lifetime !== true;
}
function conflictsWithLifetimeLease(group, resources) {
  resources = contendedResources(group, resources);
  for (const [, lease] of resourceLeases) {
    if (lease.group !== group && lease.lifetime && resources.some(a => lease.resources.some(b => resourcesClash(a, b, true)))) return true;
  }
  return false;
}
// Who goes first. A group that holds something skips the line, because those in it may be waiting for exactly that. For a
// program it wants to keep for a stretch it queues like everybody else, only not behind somebody who waits for it.
function queuedBefore(request, earlier) {
  if (!request.hold && groupHoldsLease(request.group)) return [];
  const wanted = contendedResources(request.group, request.resources, earlier), passes = request.resources.every(spec => spec.mode === 'read' || namedFiles.has(spec));
  return earlier.filter(waiter => !waiterYieldsTo(waiter, request) && wanted.some(a => queuedClash(a, waiter)) && !(passes && waitsForOpenCommand(waiter))
    && !(request.hold && waitsForGroup(waiter.group, request.group)));
}
// Whoever waits for a command that is open cannot start before it ends. A file stored meanwhile takes a moment and nothing from him; once
// the command has ended the line is as strict as before.
function waitsForOpenCommand(waiter) {
  return [...resourceLeases.values()].some(lease => lease.group !== waiter.group && !lease.lifetime
    && lease.resources.some(held => held.open && waiter.resources.some(a => resourcesClash(a, held, false))));
}
// From here on it is reserved. Other conversations in the same folder learn that this call may write there (02): anywhere below a folder, or one
// file. The file tools say themselves what they store (12 withNativeFileChange), and a task that keeps a place writes with calls of its own.
// Whoever drives the desktop or a browser can store anywhere with it (storesAnywhere), also a moment after the call. That counts like a
// background shell until the turn ends. A command, too, can write in the second folder of its thread (03ab) without naming it: a script that knows the place.
// For the others that counts as work there; that it was this thread is only shown by a command that names the folder or begins in it (worksThere).
const worksThere = new WeakMap();   // reservation of such a command -> the second folder (inferToolResources)
function holdResources(group, resources, lifetime, hold) {
  const token = makeId('lease'), lease = { group, resources, acquiredAt: nowIso(), lifetime, ...(hold ? { hold: true } : {}) };
  const places = lifetime ? [] : resources.filter(spec => spec.mode === 'write' && ['file', 'office', 'workspace'].includes(spec.type) && !namedFiles.has(spec)).map(spec => ({ target: spec.target, oneFile: spec.type !== 'workspace' }));
  const id = threadOfGroup(group).id, anywhere = !lifetime && resources.some(spec => storesAnywhere.has(spec)), guess = !lifetime && resources.some(spec => spec.guess);
  if (guess) for (const target of new Set(secondRows(id).map(row => row.root))) places.push({ target, oneFile: false });
  const there = !lifetime && resources.map(spec => worksThere.get(spec)).find(Boolean), over = [...(places.length ? [writesInFolder(id, places)] : []), ...(there ? [worksInSecond(id, there.root, there)] : [])];
  if (over.length) lease.written = () => { for (const done of over) done(); };
  if (anywhere) worksInBackground(id, true);
  if (anywhere || guess) for (const owner of workspaceAttributionOwners) if (owner.sessionId === id) owner.wrote = true;
  if (!lifetime) runsBeside(lease);
  resourceLeases.set(token, lease);
  return token;
}
// Two commands of different conversations at the same time: what changes then can be the work of either, for both of them (letFilesPast unsure).
// A third and a fourth one count the same way. Two helpers of one conversation need no such note: the work of both is the work of that one.
//   mixed: { since, until, others }   from the first one that ran beside it to the end of the last one (performance.now)
function runsBeside(lease) {
  for (const other of resourceLeases.values()) {
    if (other.group === lease.group || other.lifetime || !other.resources.some(held => held.beside && lease.resources.some(spec => spec.beside && agentResourcesConflict(spec, held)))) continue;
    const id = threadOfGroup(lease.group).id;
    if (id && id === threadOfGroup(other.group).id) continue;
    for (const [one, two] of [[lease, other], [other, lease]]) { one.mixed ||= { since: performance.now(), others: new Set() }; one.mixed.others.add(two); one.mixed.until = Infinity; }
  }
}
function endsBeside(lease) {
  for (const { mixed } of lease.mixed?.others || []) if (mixed.others.delete(lease) && !mixed.others.size) mixed.until = performance.now();
}
// Git, an installation, a build and work on a whole folder start only when nobody else is at work there. As long as somebody waits for that, no
// further command begins beside a running one; otherwise a folder with several busy conversations would never be free for a commit.
const waitingAlone = new Set();   // { group, resources }
function waitAlone(group, resources) {
  if (!resources.some(spec => spec.type === 'workspace' && spec.mode === 'write' && !spec.beside)) return () => {};
  const row = { group, resources }; waitingAlone.add(row);
  return () => waitingAlone.delete(row);
}
const wantIt = (group, spec) => [...waitingAlone].filter(row => row.group !== group && row.resources.some(wanted => agentResourcesConflict(spec, wanted)));
function holdOff(group, resources) {
  for (const spec of resources) if (spec.beside) spec.heldOff = wantIt(group, spec).length > 0;
}
// The folder has just become free: whoever waited for that goes first, he asks again in a moment. Only for a request that asks again as well.
function goesFirst(group, resources) {
  return [...new Set(resources.flatMap(spec => spec.heldOff ? wantIt(group, spec) : []))].filter(row => !resourceBlockers(row.group, row.resources).length);
}
function drainResourceWaiters() {
  for (let i = 0; i < resourceWaiters.length;) {
    const waiter = resourceWaiters[i];
    if (waiter.signal && waiter.signal.aborted) { resourceWaiters.splice(i, 1); waiter.reject(Object.assign(new Error('resource wait aborted'), { name: 'AbortError' })); continue; }
    // 公平排队(写者不被后来的读者插队)只约束【手里没有租约】的组。握着租约的组不排在任何人后面,只看真正的持有者:
    // 更早的等待者若正等着这个组释放(典型:节点 A 持有 workspace 租约、节点 B 在等它,A 的某次工具调用再要 A 自己
    // workspace 下的文件),排在它后面就是 A 等 B、B 等 A 的死局 —— wouldDeadlock 只给「持有者」建边,看不见排队边。
    const ahead = queuedBefore(waiter, resourceWaiters.slice(0, i));
    const held = resourceBlockers(waiter.group, waiter.resources).length > 0;
    if (ahead.length || held) {
      // Queued only behind members that lack a slot (a lifetime request keeps its place behind them): nobody
      // holds what it needs, so it reserves nothing a brief call needs either. Otherwise a lifetime request
      // (a CLI member's whole-directory lease) would hand the slot shortage of one crew to every thread.
      waiter.slotOnly = !held && ahead.every(earlier => earlier.slotOnly === true);
      // Passed over once while it only lacked a slot: when the tool calls that passed it hold its resources,
      // take the next free slot now and keep the place in line, so a stream of brief calls cannot starve it.
      // Only tool leases can pass it, and their holders never wait for a workflow slot, so holding a slot
      // until they finish cannot close a wait cycle. A lifetime holder or a waiter ahead keeps it parked.
      if (held && !ahead.length && waiter.yielded && !conflictsWithLifetimeLease(waiter.group, waiter.resources)) waiter.slot.resume();
      i += 1; continue;
    }
    if (waiter.slot && !waiter.slot.resume()) { waiter.slotOnly = waiter.yielded = true; i += 1; continue; }
    resourceWaiters.splice(i, 1);
    if (waiter.expired) { waiter.reject(waiter.expired); continue; }
    waiter.resolve(holdResources(waiter.group, waiter.resources, waiter.lifetime === true, waiter.hold));
  }
}
// v1.x (B1 hardening): wait-for-graph cycle detection - the PRIMARY deadlock signal, replacing the crude
// timeout. Groups are graph nodes; a (waiting) group G that wants a resource currently HELD by a different
// group H implies an edge G->H. We add the tentative edge for THIS request (group wanting specs) plus the
// edges already implied by every parked waiter, then ask: starting from `group`, can we get back to `group`?
// Because the only NEW edges are outgoing from `group`, any newly-created cycle must pass through `group`, so
// reachability-back-to-self is sufficient. Complexity is O(V+E) over resourceLeases x resourceWaiters (a
// visited set prevents revisits / self-edge infinite recursion). A block that is NOT a cycle (a peer holding
// the resource for a legitimately long time) returns false and is left to wait for the eventual release.
// A program kept between calls (hold) is no such edge: its owner gives it back as soon as it stands still (06ga).
function wouldDeadlock(group, specs, withHolds = false) {
  return waitsForGroup(group, group, [{ group, resources: specs }], withHolds);
}
function waitsForGroup(start, target, requests = [], withHolds = true) {
  const edges = new Map(); // waiterGroup -> Set(holderGroup)
  const addEdges = (from, wanted) => {
    const resources = contendedResources(from, wanted);
    for (const [, lease] of resourceLeases) {
      if (lease.group === from || lease.hold && !withHolds) continue; // a group never waits on resources it already holds
      if (resources.some(a => lease.resources.some(b => resourcesClash(a, b, lease.lifetime)))) {
        if (!edges.has(from)) edges.set(from, new Set());
        edges.get(from).add(lease.group);
      }
    }
  };
  for (const r of requests) addEdges(r.group, r.resources); // the tentative new wait edge for this request
  for (const w of resourceWaiters) addEdges(w.group, w.resources); // edges implied by already-parked waiters
  const visited = new Set();
  const stack = [...(edges.get(start) || [])];
  while (stack.length) {
    const g = stack.pop();
    if (g === target) return true; // reached the start again -> the new edge closes a wait cycle -> real deadlock
    if (visited.has(g)) continue;
    visited.add(g);
    for (const next of (edges.get(g) || [])) stack.push(next);
  }
  return false;
}
// options.lifetime marks a lease held for a node's whole run, including while it parks (runSubAgent's declared
// resources). Such a request keeps strict FIFO order; every other request is a brief tool-call lease.
async function acquireResourceLease(group, resources, signal, onWait, timeoutMs, slot, options = {}) {
  if (signal?.aborted) throw Object.assign(new Error('resource wait aborted'), { name:'AbortError' });
  const specs = Array.isArray(resources) ? resources : [];
  if (!specs.length) return '';
  const lifetime = options?.lifetime === true, hold = options?.hold === true;
  const shared = specs.some(spec => spec.type === 'shared');
  if (shared) SharedResources.makeRoom(group, specs);
  holdOff(group, specs);
  const blockers = resourceBlockers(group, specs);
  // 握着租约的组不排队(理由见 groupHoldsLease / drainResourceWaiters):嵌套的工具级请求只会被真正的持有者挡住。
  const queuedAhead = [...queuedBefore({ group, resources: specs, lifetime, hold }, resourceWaiters), ...(options?.yieldOnBusy ? goesFirst(group, specs) : [])];
  if (!blockers.length && !queuedAhead.length) {
    return holdResources(group, specs, lifetime, hold);
  }
  // A model can do other work. Decide against the same snapshot used for admission, before
  // parking a workflow slot or adding a waiter that would block later unrelated operations.
  if (!lifetime && options?.yieldOnBusy) {
    const holder = blockers.length ? resourceLeases.get(blockers[0].token) : null;
    const ahead = queuedAhead[0];
    const resourcesInUse = holder?.resources || ahead?.resources || [];
    const conflict = specs.filter(a => holder ? resourcesInUse.some(b => resourcesClash(a, b, holder.lifetime)) : queuedClash(a, ahead));
    // No internal numbers, paths, session titles or tool inputs of somebody else cross this boundary.
    const busy = {
      ok:false, code:'resource_busy', executed:false, retryable:true,
      error:busyReason(conflict, holder, group),
      resourceTypes:[...new Set(conflict.map(r=>r.type))],
      holder:holder ? { who:holderForModel(holder.group, group), heldMs:Math.max(0, Date.now()-Date.parse(holder.acquiredAt)) } : null,
      queueAhead:queuedAhead.length, queuedBy:ahead ? holderForModel(ahead.group, group) : null, retryAfterMs:1500,
      // Asking three times is right for a command that ends in seconds, not for a task that ends in minutes.
      hint:holder?.lifetime ? 'It is freed when that task ends, not in a moment. Do everything that does not need it first, then try again; read the target again before you change it. If it is still busy then, say what is left and why. Do not end processes and do not work around it.'
        : 'Continue with a part of the task that does not need it. Reading files in the folder is still possible while a command runs. Then call this tool again with the same arguments; read the target again first if you are going to change it. If it is still busy after three tries, tell the user what is in the way. Do not end processes and do not work around it.'
          + (commandNames.get(specs[0]) === 'git diff' ? ' `git diff --stat` and `git status --short` usually answer without waiting.' : ''),   // 02g: a list of names alone cannot
    };
    throw Object.assign(new Error(busy.error), { code:busy.code, resourceBusy:busy, brief:holder ? !holder.lifetime : !!ahead && !waitsForTask(ahead) });
  }
  // v1.x (B1 hardening): before parking a BLOCKED waiter, detect a real wait-for cycle. A cycle can NEVER be
  // drained (drainResourceWaiters would loop forever), so reject at once instead of waiting out the long
  // backstop timeout. This is the primary mechanism; the timeout below is only the extreme-case backstop.
  if (wouldDeadlock(group, specs)) {
    throw Object.assign(new Error('资源死锁(检测到等待环)，已放弃该资源'), { name: 'ResourceDeadlockError', code: 'RESOURCE_DEADLOCK' });
  }
  if (typeof onWait === 'function') onWait(blockers.concat(queuedAhead.map(waiter => ({ group: waiter.group, resources: waiter.resources.map(r => r.label), queued: true }))));
  // v1.x (B1): arm a deadlock backstop timer unless the caller opts out (timeoutMs <= 0). resolve/reject are
  // wrapped so EVERY settle path (drainResourceWaiters, abort, timeout) clears the timer — no dangling timers.
  const limit = timeoutMs == null ? RESOURCE_LEASE_TIMEOUT_MS : Number(timeoutMs);
  return new Promise((resolve, reject) => {
    let timer = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    };
    const waiter = { group, resources: specs, signal, slot, lifetime, hold, resolve: token => { cleanup(); resolve(token); }, reject: err => { cleanup(); reject(err); } };
    const remove = error => {
      const i = resourceWaiters.indexOf(waiter);
      if (i < 0) return;
      resourceWaiters.splice(i, 1);
      waiter.reject(error);
      drainResourceWaiters();
    };
    const abort = () => remove(Object.assign(new Error('resource wait aborted'), { name: 'AbortError' }));
    resourceWaiters.push(waiter);
    slot?.park();
    if (Number.isFinite(limit) && limit > 0) {
      timer = setTimeout(() => {
        const error = Object.assign(new Error('资源等待超时(疑似死锁)，已放弃该资源'),
          { name: 'ResourceTimeoutError', code: 'RESOURCE_TIMEOUT' });
        if (!slot) return remove(error);
        // Unblock file users now. A caught tool error may lead to another
        // model call, so resume the error continuation under the cap.
        waiter.resources = [];
        waiter.expired = error;
        drainResourceWaiters();
      }, limit);
      if (timer && timer.unref) timer.unref();
    }
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    // A drain settles the newcomer's slotOnly mark at once. A lifetime request without a slot (a replan review
    // or a delegated agent declaring its directory) can queue only behind slot-only members; left unmarked
    // until some unrelated release, it would hold idle files against brief calls for that long. A brief
    // request without a slot is queued only behind a holder or a waiter that does not yield, so it is never
    // slot-only and needs no drain.
    else if (slot || lifetime) drainResourceWaiters();
    if (shared) SharedResources.arm();   // the holder keeps it only as long as it goes on using it
  });
}
// What the model is told: no paths, titles or commands of another conversation. The helpers of one run know each other by name.
const sameRunAgent = (holder, group) => { const [, run, node] = /^(run[^:]*):(.+)$/.exec(String(holder)) || []; return run && String(group).startsWith(run + ':') ? node.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 64) : ''; };
const holderForModel = (holder, group) => { const agent = sameRunAgent(holder, group); return agent ? `agent "${agent}"` : 'another conversation or agent'; };
function busyReason(conflict, holder, group) {
  const type = conflict[0]?.type, held = holder && holder.resources.find(b => conflict.some(a => agentResourcesConflict(a, b)));
  const command = held && sameRunAgent(holder.group, group) && commandNames.get(held);
  const what = type === 'desktop' ? 'is using the desktop' : type === 'browser' ? 'is using this browser profile'
    : holder?.lifetime ? 'has reserved this file or folder for its whole task'
    : held?.guess ? 'is running a command in this folder' + (command ? ` (${command})` : '') : held?.mode === 'read' ? 'is reading this file or folder' : 'is working on this file or folder';
  return `Resource busy: ${holder ? holderForModel(holder.group, group) : 'another conversation or agent'} ${what}. This tool did not run and nothing was changed.`;
}
// What a running command is called where somebody waits for it, never the text itself: it can hold a password, and what is shown goes into
// the events of another thread. So only the program, the script it was given, and for the programs below the word that says what they do
// ("dotnet build", "npm run build"). A word behind any other program can be anything ("login hunter2").
const commandNames = new WeakMap();   // reservation of a command (its resource) -> that name
const NAMED_BY_WORD = new Set('npm pnpm yarn bun npx git dotnet cargo go'.split(' ')), RUNS_SCRIPTS = new Set('node python python3 py deno bun powershell pwsh bash sh'.split(' '));
function commandName(tool, input) {
  if (tool === 'git_commit') return 'git commit';
  if (tool === 'script_run' && !/^(?:powershell|ps1|)$/i.test(String(input.language || ''))) return String(input.language).replace(/\W/g, '').slice(0, 20);
  const steps = SharedResources.statements(input.command ?? input.input ?? input.code ?? '');
  const words = steps.find(row => !/^(?:cd|chdir|pushd|popd|set-location|sl|echo|write-\w+|start-sleep|sleep|\$.*)$/i.test(row[0])) || steps[0];
  const program = words ? path.win32.basename(words[0]).replace(/\.(?:exe|cmd|bat|ps1|com|sh)$/i, '') : '', [first = '', second = ''] = words?.slice(1, 3) || [];
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.+-]{0,40}$/u.test(program)) return '';
  const known = program.toLowerCase(), plain = word => /^[\p{L}\p{N}][\p{L}\p{N}._:-]{0,30}$/u.test(word), script = path.win32.basename(first);
  if (RUNS_SCRIPTS.has(known)) {
    if (first === '--test' && known === 'node') return 'node --test';
    if (first === '-m' && plain(second)) return program + ' -m ' + second;
    if (/^[\p{L}\p{N}_][\p{L}\p{N} ._-]{0,40}\.(?:[cm]?[jt]s|py|ps1|sh)$/iu.test(script)) return program + ' ' + script;
  }
  if (!NAMED_BY_WORD.has(known) || !plain(first)) return program;
  return [program, first, ...(/^(?:npm|pnpm|yarn|bun)$/.test(known) && /^(?:run|run-script|exec|x|dlx)$/.test(first) && plain(second) ? [second] : [])].join(' ');
}
// Who is in the way, for the page of this computer: the thread by its name, the helper, and what is being done. Never for the model.
// null: nothing in a folder (a program, the desktop), or nobody is known.
const workingThreads = new Map();   // 'turn:<session id>' or run id -> { session, owners }, see joinAgentWorkspace
function threadOfGroup(group) {
  const [, turn] = /^(turn:.+):\d+$/.exec(String(group)) || [], [, run, agent] = turn ? [] : /^(run[^:]*):(.+)$/.exec(String(group)) || [];
  const session = workingThreads.get(turn || run)?.session;
  return { session, id: session?.id || turn?.slice(5) || '', agent: agent?.slice(0, 64) || '' };
}
function holderForPage(group, resources, blockers) {
  const inFolder = spec => ['file', 'office', 'workspace'].includes(spec.type);
  const row = blockers.find(one => one.token) || blockers[0], lease = row && resourceLeases.get(row.token);
  const held = lease?.resources.find(b => resources.some(a => agentResourcesConflict(a, b)));
  if (!row || !resources.some(inFolder) || held && !inFolder(held)) return null;
  const { session, id, agent } = threadOfGroup(row.group), same = !!id && id === threadOfGroup(group).id, command = held && commandNames.get(held);
  const live = session && sessionTitleOverrides.get(session.id);
  const title = session && !same ? sessionDisplayTitle(live ? { ...session, ...live } : session).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return { does: !lease ? 'queued' : lease.lifetime ? 'task' : command || held?.guess === 'watched' ? 'command' : 'works', ...(command ? { command } : {}),
    ...(agent ? { agent } : {}), ...(same ? { same } : id ? { sessionId: id, title } : {}) };
}
// Most calls hold a file for milliseconds, a command for seconds. Asking again costs less than handing the refusal to the
// model, which answers it with a whole round of its own. Nothing is parked or queued meanwhile, so nobody waits behind
// this, and two calls that want what the other one holds both get their answer when the time is up. A stop ends the wait
// at the next look. A holder that keeps the resource for its whole task is reported at once.
const BRIEF_LEASE_WAIT_MS = Number(process.env.WCW_BRIEF_LEASE_WAIT_MS) || 15000;
const BRIEF_LEASE_POLL_MS = 40;
const BRIEF_LEASE_QUIET_MS = 1200;   // a shorter wait is not worth a line on the screen
// The model asks for the same thing again right after a refusal: it has nothing else to do. Waiting here costs no tokens, one more
// refusal costs a whole round. So the second and later times it waits longer, also for a holder that keeps it for its whole task.
const BRIEF_LEASE_WAIT_MAX_MS = BRIEF_LEASE_WAIT_MS * 8;
const refusedLeases = new Map();   // group -> { key, times }
function noteRefusedLease(group, key) {
  const last = refusedLeases.get(group), times = last?.key === key ? last.times + 1 : 1;
  refusedLeases.delete(group); refusedLeases.set(group, { key, times });
  if (refusedLeases.size > 200) refusedLeases.delete(refusedLeases.keys().next().value);
}
// Whoever is in the way may end while somebody else takes the folder. The line on the screen then names the new one, but not every call that
// holds a file for a moment.
function longestHolder(blockers, shown) {
  const first = blockers.find(row => row.token === shown) || blockers.find(row => Date.now() - Date.parse(resourceLeases.get(row.token)?.acquiredAt) >= BRIEF_LEASE_QUIET_MS);
  return first ? first.token : shown;
}
async function acquireBriefLease(group, resources, signal, onWait, slot, yieldOnBusy) {
  const started = Date.now(), key = resources.map(r => r.mode + ':' + r.key).join('|'), refused = refusedLeases.get(group);
  const again = refused?.key === key ? refused.times : 0, patience = Math.min(BRIEF_LEASE_WAIT_MAX_MS, BRIEF_LEASE_WAIT_MS * 2 ** again);
  for (let shown = null;;) {   // the reservation that the screen names; '': none, only others who asked before
    try { const token = await acquireResourceLease(group, resources, signal, onWait, undefined, slot, { yieldOnBusy }); refusedLeases.delete(group); return token; }
    catch (error) {
      if (error?.code !== 'resource_busy') throw error;
      const waited = Date.now() - started;
      if (!error.brief && !again || waited >= patience) {
        noteRefusedLease(group, key);
        if (error.resourceBusy && waited >= 1000) Object.assign(error.resourceBusy, { waitedMs: waited, error: error.resourceBusy.error + ` Ruyi waited ${Math.round(waited / 1000)} s for it.` });
        throw error;
      }
      if (waited >= BRIEF_LEASE_QUIET_MS) {
        const blockers = resourceBlockers(group, resources), now = shown === null ? blockers[0]?.token || '' : longestHolder(blockers, shown);
        if (now !== shown) { shown = now; onWait?.([...blockers.filter(row => row.token === now), ...blockers.filter(row => row.token !== now)]); }
      }
    }
    await new Promise(resolve => setTimeout(resolve, shown === null ? BRIEF_LEASE_POLL_MS : BRIEF_LEASE_POLL_MS * 3));
  }
}
// A turn can have several parallel tool waits. Pair each wait with exactly one settlement.
async function acquireToolResourceLease(group, resources, signal, onEvent, actor = {}, slot, modelCall = false) {
  let waitId; const through = waitAlone(group, resources);
  const emit = (state, blockers) => {
    const holder = blockers ? holderForPage(group, resources, blockers) : null;
    try { onEvent?.({ type: 'agent_resource', state, waitId, ...actor, resources: contendedResources(group, resources).map(r => r.label), blockers, ...(holder ? { holder } : {}) }); }
    catch { /* A disconnected observer must not retain or lose a lease. */ }
  };
  try {
    const token = await acquireBriefLease(group, resources, signal, blockers => {
      waitId ||= makeId('wait');   // asked for again with the same number when somebody else is in the way now
      emit('waiting', blockers);
    }, slot, modelCall && process.env.WCW_TOOL_RESOURCE_POLICY !== 'wait');
    if (waitId) emit('acquired');
    return token;
  } catch (error) {
    if (waitId) emit('released');
    throw error;
  } finally { through(); }
}

// A node's declaration survives retries. The implicit CLI directory is added
// only for a spawn attempt, using its actual (possibly isolated) directory.
function workflowNodeResourceSpecs(node, cwd, cliAccess, servers) {
  const specs = normalizeAgentResources(node.resources, cwd);
  if (node.engine === 'claude' && cliAccess) {
    const root = normalizeAgentResource((cliAccess === 'read' ? 'read:' : '') + 'workspace:' + cwd, cwd);
    if (root && !specs.some(r => r.type === 'workspace' && (r.mode === 'write' || root.mode === 'read')
        && resourcePathContains(r.target, root.target))) specs.push(root);
    // Direct CLI calls bypass the per-tool lease. Reserve the desktop along with the directory.
    if (hasDesktopMcpServer(servers) && !specs.some(r => r.type === 'desktop' && r.mode === 'write')) specs.push(normalizeAgentResource('desktop', cwd));
    for (const spec of specs) spec.unseen = true;   // resourcesClash
  }
  return specs;
}

// Give scarce dispatch slots to ready nodes that can run together. The actual lease
// queue still decides ownership, including FIFO order among conflicting requests.
function preferWorkflowResource(runId, cwd) {
  const reserved = [];
  return node => {
    // The final role and permission ceiling are unknown until CLI preparation.
    // Forecast an exclusive attempt; the actual grant can narrow it to read.
    // auto：命令行助手会先开自己的文件夹(12b)，不预占项目；声明了路径资源的留在项目里，照旧预占。
    const own = node.isolationMode === 'worktree' || (node.isolationMode === 'auto' && !node.sharedReason && !(node.resources || []).length);
    const specs = workflowNodeResourceSpecs(node, cwd, 'write').filter(spec =>
      !own || !['file', 'office', 'workspace'].includes(spec.type) || !resourcePathContains(cwd, spec.target));
    if (!specs.length) return true;
    const overlaps = other => specs.some(a => other.some(b => agentResourcesConflict(a, b)));
    // Coalesce only requests covered by this run's existing wait. Unrelated
    // resources need their own waiter, otherwise an unlock in another run
    // would never wake this scheduler.
    const sameQueue = resourceWaiters.some(w => w.group.startsWith(runId + ':') && overlaps(w.resources));
    const busy = overlaps(reserved) || resourceBlockers(runId + ':' + node.id, specs).length > 0
      || resourceWaiters.some(waiter => overlaps(waiter.resources));
    // Reserve earlier declarations even when deferred so later readers do not pass a waiting writer.
    reserved.push(...specs);
    return sameQueue ? 'already-waiting' : !busy;
  };
}
function releaseResourceLease(token) {
  const lease = resourceLeases.get(token);
  if (!lease || lease.closing) return;
  const end = () => { if (resourceLeases.delete(token)) { lease.written?.(); endsBeside(lease); drainResourceWaiters(); } };
  if (!lease.reads) return end();
  lease.closing = true;   // whoever waits for the folder starts after the check
  void markReadsPastCommand(lease).then(end, end);
}
// A read goes past a command (resourcesClash), and nobody can tell which files a command or a connector changes. So the
// lease keeps what was read meanwhile. When it ends exactly those files are compared, and a reader whose file is another
// one now must read it again before replacing it.
const readStamp = file => answerInTime(fsp.stat(file, { bigint: true }).then(s => [s.size, s.mtimeNs, s.ino].join(':'), error => error.code || 'unreadable'), '');
// A share that does not answer: after two seconds it is `unknown`.
async function answerInTime(asked, unknown, ms = 2000) {
  let timer; const late = new Promise(resolve => { timer = setTimeout(resolve, ms, unknown); });
  try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
}
// Does the folder of a turn answer? Without it the model works without the rules of the project, and a disk that sleeps, here or in a NAS, needs 5 to 10
// seconds: so the first question waits longer than that. A folder that was silent the last time gets two seconds. While that question is still open nobody
// waits for it again and nobody asks a second one: a few that hang would block every other file of the program. A share that is gone fails after 20 to 50
// seconds, and for a while afterwards sooner, with UNKNOWN: neither is an answer. signal: whoever stops the turn does not wait either.
const FOLDER_WAIT_MS = { first: 12000, again: 2000 };
async function folderAnswers(dir, signal, wait = {}) {
  const key = workspaceBaselinePathKey(dir), began = Date.now();
  let asked = foldersAsked.get(key);
  const limit = asked?.silent ? FOLDER_WAIT_MS.again : FOLDER_WAIT_MS.first;
  if (wait.key !== key) Object.assign(wait, { key, until: began + limit, probe: asked });
  if (signal?.aborted || asked?.open && asked.late) return false;
  // After a long queue a junction may point elsewhere. Never claim its old target, even if admission succeeded.
  if (began >= wait.until) {
    if (asked?.silent || !(wait.probe?.physical || wait.probe?.missing)) return false;
    wait.until = began + FOLDER_WAIT_MS.again;
  }
  if (!asked?.open) {
    const now = { open: true, late: false, silent: !!asked };
    now.answer = fsp.realpath(dir).then(physical => { now.physical = physical; return true; }, error => {
      if (error?.code === 'UNKNOWN' || Date.now() - began >= FOLDER_WAIT_MS.again) return false;
      now.missing = error?.code === 'ENOENT';
      return true;
    }).then(ok => {
      Object.assign(now, { open: false, silent: !ok });
      if (ok) foldersAsked.delete(key);
      return ok;
    });
    foldersAsked.set(key, asked = now);
  }
  wait.probe = asked;
  const stopped = new Promise(resolve => signal?.addEventListener('abort', resolve, { once: true }));
  const ok = await Promise.race([answerInTime(asked.answer, 'late', Math.min(limit, wait.until - began)), stopped]);
  if (ok === 'late') asked.late = asked.silent = true;
  return ok === true;
}
// What a thread (or one of its helpers: ctx.fileReader) saw when it last read or wrote a file with the native tools. Receipts only know
// writes of these tools; an editor leaves none, and a whole-file write from an old read would take away what was saved in between.
// In memory only, across the turns of a thread: a file that was not read since the start is written as before.
const nativeReadStamps = new Map();   // reader -> Map(file -> stamp), the longest unused first
const NATIVE_READERS_MAX = 200, NATIVE_READ_FILES_MAX = 400;
const nativeReadKey = file => process.platform === 'win32' ? file.toLowerCase() : file;
// Only size and time: the file number of a network drive may change by itself.
const nativeReadStamp = async file => { const stamp = await readStamp(file); return stamp.includes(':') ? stamp.split(':').slice(0, 2).join(':') : stamp; };
const nativeReadStampOf = (reader, file) => nativeReadStamps.get(reader)?.get(nativeReadKey(file)) || '';
// A read of a part does not renew what an earlier complete one saw. After a refusal any new read counts: a long file can only be read in
// pages, and must not be refused for ever.
function rememberNativeRead(reader, file, stamp, complete) {
  if (!reader || !file || !stamp) return;
  const seen = nativeReadStamps.get(reader) || new Map(), key = nativeReadKey(file);
  if (!complete && seen.has(key) && ![stamp, 'refused'].includes(seen.get(key))) return;
  nativeReadStamps.delete(reader); nativeReadStamps.set(reader, seen); seen.delete(key); seen.set(key, stamp);
  for (const [map, most] of [[seen, NATIVE_READ_FILES_MAX], [nativeReadStamps, NATIVE_READERS_MAX]]) if (map.size > most) map.delete(map.keys().next().value);
}
// A share that does not answer, a file that is gone or cannot be asked: nothing that could be written over is known.
async function nativeReadChanged(reader, file) {
  const now = await nativeReadStamp(file), changed = now.includes(':') && now !== nativeReadStampOf(reader, file);
  if (changed) nativeReadStamps.get(reader).set(nativeReadKey(file), 'refused');
  return changed;
}
async function noteReadPastCommand(file, files, token) {
  const own = resourceLeases.get(token)?.group;
  const commands = () => [...resourceLeases.values()].filter(lease => lease.group !== own && !lease.lifetime
    && lease.resources.some(spec => spec.guess && resourcePathContains(spec.target, file)));
  if (!files.changedUnderRead || !commands().length) return null;
  const stamp = await readStamp(file);
  // An incomplete read does not renew what an earlier complete one saw.
  const note = complete => { for (const lease of commands()) {
    lease.reads ||= new Map();
    if (!lease.reads.has(files)) lease.reads.set(files, new Map());
    const seen = lease.reads.get(files);
    if (complete || !seen.has(file)) seen.set(file, stamp);
  } };
  note(false);
  return note;
}
async function markReadsPastCommand({ reads, stored }) {
  await Promise.all([...reads].flatMap(([files, seen]) => [...seen].map(async ([file, stamp]) => {
    if (stamp && await readStamp(file) === stamp) return;
    // Stored by name meanwhile and not changed after that: the receipt of that write answers for it. It can be the reader's own.
    const row = stored?.get(nativeReadKey(file));
    if (!row || await asStored(row, await nativeReadStamp(file)) !== true) files.changedUnderRead(file);
  })));
}

// ── A command that has run for a while (plan 171, slices 3 and 3b) ──
// After COMMAND_OPENS_MS a command lets others store files that they name: file_write, file_edit, and file_delete, file_move, file_copy
// without folders. It lets other commands begin as well, but not when one of the two uses Git, installs or builds (commandMayRunBeside); whoever
// began beside it does the same after his own first seconds. Everything else still waits for it: commits, whole folders, connectors. It stays
// registered until it ends, and what is stored meanwhile in its folder is noted, because
//   · a file that somebody else stored is not the work of this command (theirs), so it is not in its list,
//   · what the command itself has made or changed is not replaced, taken away or copied unseen while it runs (besideCommand), and
//   · where both wrote into one file, both are told at the end (overwritten). What a command has written over cannot be brought back.
// Nothing opens by itself: toolCall (12) asks for it, and only a caller that looks afterwards may. A command that ends without
// close() was never open to anybody, or is still registered.
const COMMAND_OPENS_MS = (() => { const asked = String(process.env.WCW_COMMAND_OPENS_MS ?? '').trim(), ms = Number(asked); return asked && Number.isFinite(ms) && ms >= 0 ? ms : 5000; })();   // 0: never
const COMMAND_STORED_MAX = 2000, COMMAND_CLOSE_MS = 2000, STORED_TEXT_MAX = 5 * 1024 * 1024;
const FILE_STORE_TOOLS = new Set(['file_write', 'file_edit', 'file_delete', 'file_move', 'file_copy']);
const namedFiles = new WeakSet();   // reservations of these tools: one file each, by its name (inferToolResources)
const storesAnywhere = new WeakSet();   // reservations of the desktop or a browser by a call that does more than look (inferToolResources, holdResources)
// Real paths on both sides: a thread can come to the same folder through a junction. A file elsewhere is no business of this command.
const inCommandFolder = (lease, file) => !!lease.roots?.some(root => pathWithinRoot(file, root));
// The text of a file in few signs; '' when it is long, gone, or changes just now.
async function textMark(file, stamp) {
  const left = await stamp;
  if (!left.includes(':') || Number(left.split(':')[0]) > STORED_TEXT_MAX) return '';
  const text = await fsp.readFile(file).catch(() => null);
  return text && await nativeReadStamp(file) === left ? crypto.createHash('sha256').update(text).digest('hex') : '';
}
// row: { file, there, writer, sessionId, folder, files }: who stored it and where that is told. there: it was not taken away. over: a command had
// written there before.
function storedRow(row) { const stamp = nativeReadStamp(row.file); return { ...row, stamp, text: row.there ? textMark(row.file, stamp) : '' }; }
// Is what is there `now` what was stored? null: nobody can say. A program that writes the same text back took nothing away.
async function asStored(row, now) {
  const left = await row.stamp;
  if (!left || !now) return null;
  if (left === now) return true;
  const text = left.split(':')[0] === now.split(':')[0] && await row.text;
  return !!text && text === await textMark(row.file, now);
}
// on: the setting. null: this call holds no folder as a command, or the setting is off. Then everything is as before.
// before: the listing of the folder from just before the command (02 watchTurnFiles), if there is one.
async function letFilesPast(token, on = true, before = null) {
  const lease = resourceLeases.get(token), own = lease && !lease.lifetime ? lease.resources.filter(spec => spec.guess === 'watched') : [];
  if (!on || !COMMAND_OPENS_MS || !own.length || lease.stored) return null;
  const stored = lease.stored = new Map();   // file -> storedRow, the last store of each
  const gone = lease.gone = [], copies = lease.copies = [];   // besideCommand
  lease.roots = await Promise.all(own.map(spec => realpathForContainment(spec.target).catch(() => spec.target)));
  lease.began = { wall: Date.now(), at: performance.now() };   // beganAt
  lease.listed = file => { for (const [i, root] of lease.roots.entries()) { const row = pathWithinRoot(file, root) && before?.get(workspaceBaselinePathKey(path.join(own[i].target, path.relative(root, file)))); if (row) return row; } return null; };
  const timer = setTimeout(() => { for (const spec of own) spec.open = true; drainResourceWaiters(); }, COMMAND_OPENS_MS);
  timer.unref?.();
  const storing = () => [...resourceLeases.values()].filter(other => other.group !== lease.group && !other.lifetime
    && other.resources.some(a => namedFiles.has(a) && own.some(b => agentResourcesConflict(a, b))));
  let clock;   // of this drive, asked once after the end
  return lease.past = {
    // The command has ended. Nobody new gets past; whoever is storing a file right now finishes first, so that the look at the folder sees it
    // done. A store that takes longer is noted as such: whose that file is stays open, and the command does not claim it.
    async close() {
      clearTimeout(timer);
      for (const spec of own) delete spec.open;
      for (const until = Date.now() + COMMAND_CLOSE_MS; storing().length && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 20));
      for (const other of storing()) for (const spec of other.resources) if (namedFiles.has(spec)) for (const file of [spec.target, await realpathForContainment(spec.target).catch(() => spec.target)]) stored.set(nativeReadKey(file), { file, stamp: '' });
    },
    // Is what is there now what somebody else stored? Also true when that cannot be said.
    async theirs(file) {
      const row = stored.get(nativeReadKey(await realpathForContainment(file).catch(() => file)));
      return row ? await asStored(row, await nativeReadStamp(row.file)) !== false : stored.size >= COMMAND_STORED_MAX;
    },
    // Can a command of another conversation have changed it that ran beside this one (runsBeside)? Also true when that cannot be said. What was last
    // changed before the other one began, or after it had ended, is the work of this one. 20 ms: the time of files moves in steps of up to 16.
    async unsure(file) {
      if (!lease.mixed) return false;
      const state = await fileState(file), now = state && await (clock ||= driveTime(path.dirname(file))), changed = now && now.at - (now.drive - state.changedAt);
      return !now || changed > now.at + 20 || changed >= lease.mixed.since - 20 && changed <= lease.mixed.until + 20;
    },
    ranBeside: () => !!lease.mixed,
    // Files in which this command and somebody else wrote, for the result of the command. Whoever stored one that was changed after that must read it
    // before replacing it, and is told here. undo: each of them was stored last by somebody else, whose undo brings back what was there.
    // Asked twice when the program closes meanwhile (tellBeforeClosing); each file is named once.
    async overwritten() {
      const both = new Map(), lost = gone.slice(), named = lease.named ||= new Set();
      for (const row of stored.values()) {
        const kept = await asStored(row, await nativeReadStamp(row.file));
        if (row.over) both.set(row.file, kept === true && row.over.undo);
        if (kept === false && row.there && String(await row.stamp).includes(':')) lost.push(row);
      }
      for (const row of lost) { both.set(row.file, false); row.files?.changedUnderRead(row.file); }
      for (const row of copies) { const now = await nativeReadStamp(row.from); if (now && now !== row.stamp) lost.push(row); }   // copied before it was complete
      await tellStored(lost, lease.group);
      const files = [...both.keys()].filter(file => !named.has(file) && named.add(file));
      return { files, undo: files.length > 0 && files.every(file => both.get(file)) };
    },
  };
}
// The program closes and is about to stop the commands. What was stored beside them is compared now, because nobody may be left to do it after their
// end, and each side has its line in the ledger before anything is stopped (13 exitAfterCleanup, 13ax desktopLifetimeStop). When the program ends
// without that (a crash, a power cut), nobody is told: what was stored beside a command is known only in memory.
async function tellBeforeClosing() {
  const met = [...resourceLeases.values()].filter(lease => lease.past && (lease.stored.size || lease.gone.length || lease.copies.length));
  const tell = async lease => { const { files, undo } = await lease.past.overwritten(); if (files.length) await EventStreamHooks.noteInFolder?.(threadOfGroup(lease.group).id, folderNote(files, lease.roots[0], true, undo)); };
  if (met.length) await answerInTime(Promise.all(met.map(lease => tell(lease).catch(() => {}))), null);
}
EventStreamHooks.tellBeforeClosing = tellBeforeClosing;   // 13
function noteStoredPast(who, files, result, paths) {
  if (result?.ok !== true || result.unchanged || result.op === 'skip') return;
  const [from, to] = paths, rows = result.op === 'copy' ? [[to, true]] : result.op === 'move' ? [[from, false], [to, true]] : [[from, result.op !== 'delete']];
  const once = {};   // two commands may run here: whoever stored it hears of a loss once
  for (const lease of resourceLeases.values()) {
    if (!lease.stored || lease.group === who.writer || who.writer.endsWith(':') && String(lease.group).startsWith(who.writer)) continue;
    for (const [file, there] of rows) {
      const old = file && lease.stored.get(nativeReadKey(file));
      if (file && inCommandFolder(lease, file) && (old || lease.stored.size < COMMAND_STORED_MAX)) lease.stored.set(nativeReadKey(file), storedRow({ ...who, once, files, file, there, over: old?.over }));
    }
  }
}
// The command of the one who stored it changed it once more, or an undo put it back (no writer): that is what is stored now, and nobody else did it.
function storedAgain(file, writer) {
  const key = nativeReadKey(file);
  for (const lease of resourceLeases.values()) {
    if (!lease.stored || !inCommandFolder(lease, file)) continue;
    const row = lease.stored.get(key);
    if (writer ? row?.writer === writer : row || lease.stored.size < COMMAND_STORED_MAX) lease.stored.set(key, storedRow({ writer: '', ...row, file, there: true }));
  }
}
// 02 journalRollbackContents. The other threads in the folder may have heard of the change that was taken back.
EventStreamHooks.filesPutBack = (file, sessionId, op) => { storedAgain(file, ''); ThreadWorkspace.noteFiles?.(sessionId, [{ file, op }]); };
// Size and time as in nativeReadStamp, and when the file was changed last. That moves also when a program keeps the old time of the text.
const fileState = file => answerInTime(fsp.stat(file, { bigint: true }).then(s => s.isFile() ? { stamp: s.size + ':' + s.mtimeNs, changedAt: Number([s.ctimeNs, s.mtimeNs, s.birthtimeNs].reduce((a, b) => a > b ? a : b) / 1000000n) } : null, () => null), null);
// What time it is on the drive of this folder. That can be another computer with a clock of its own, and the clock of this one can be set anew while a
// command runs. An empty file made there for a moment says it, like the one that every store makes beside its target.
// { drive, at }: its time and when that was here, counted by performance.now, which nobody sets. null: it does not say.
function driveTime(folder) {
  const file = path.join(folder, '.ruyi.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
  const ask = async () => { try { await fsp.writeFile(file, '', { flag: 'wx' }); const state = await fileState(file); return state && { drive: state.changedAt, at: performance.now() }; } finally { await fsp.rm(file, { force: true, maxRetries: 3, retryDelay: 50 }).catch(() => {}); } };
  return answerInTime(ask().catch(() => null), null);
}
// When the command began, in the time of that drive. 0: nobody can say, so everything there may be its work.
const beganAt = (lease, clock) => clock ? clock.drive - (clock.at - lease.began.at) : 0;
// Somebody stores files by name while a command of somebody else runs there. What that command has made or changed since it began is its work
// and may not be complete: refused until it was read, the same as after the end of the command. That goes for what is replaced, taken away and
// copied from. An edit goes on, it merges into the text that is there. Whoever has read it may store; the command is told (over).
// A file with the size and the time that it had in the listing before the command is the same one: then only its attributes were touched.
// Callers without a reservation were never held up by a command, so nothing changes for them.
async function besideCommand(ctx, reader, name, files) {
  const group = resourceLeases.get(ctx?.resourceLease)?.group, running = group ? [...resourceLeases.values()].filter(lease => lease.stored && lease.group !== group) : [], met = [], clocks = {};
  for (const file of running.length ? files : []) {
    const beside = running.filter(lease => inCommandFolder(lease, file)), state = beside.length && await fileState(file);
    if (state) clocks[path.parse(file).root] ??= driveTime(path.dirname(file));
    for (const lease of state ? beside : []) {
      const began = beganAt(lease, await clocks[path.parse(file).root]), listed = lease.listed(file);
      if (listed ? sameAsListed(listed, state.stamp) : state.changedAt <= Math.min(began, lease.began.wall)) continue;   // the earlier of both clocks: this one may have been set on
      const row = lease.stored.get(nativeReadKey(file));
      if (row && await asStored(row, state.stamp) === true) continue;   // stored by name: the receipts answer for it
      met.push({ lease, file, stamp: state.stamp, row, began });
    }
  }
  const seen = one => nativeReadStampOf(reader, one.file), again = one => Number(seen(one).split(':')[1]) / 1e6 > one.began;   // read since the command began
  // A log that grows all the time is never as it was read. It can be copied after one read, and whoever did that hears at the end that it went on.
  const unread = name !== 'file_edit' && met.find(one => seen(one) !== one.stamp && !(name === 'file_copy' && one.file === files[0] && again(one)));
  if (unread) {
    const waited = again(unread) ? await untilCommandEnds(unread.lease, ctx.signal) : 0;
    rememberNativeRead(reader, unread.file, 'refused', true);   // any read counts after this, also a part of a long file
    return { refused: { ok: false, code: 'workspace_file_changed', error: waited
      ? `另一条线程或代理的命令还在跑，你读过以后这个文件又变了，所以没有动它。如意等了 ${waited} 秒，那条命令还没结束。命令多半在一直写它，再读一遍也没用：先做不需要它的部分，等命令结束再来；非要现在动它，就告诉用户。 A command of another thread or agent is still running and this file has changed again since you read it, so nothing was done. Ruyi waited ${waited} s and the command has not ended. It probably goes on writing this file, so reading it again does not help. Do what does not need it and come back when the command has ended; if it cannot wait, tell the user.`
      : '另一条线程或代理的命令还在跑，这个文件在它开始以后可能变过，所以没有动它。先用 file_read 读一遍再做；它也许还没写完，不急就等那条命令跑完。 A command of another thread or agent is still running and this file may have changed since it began, so nothing was done. Read it with file_read first; it may not be complete yet.' } };
  }
  // Called after the store was noted (noteStoredPast).
  return { done(result) {
    if (!met.length || result?.ok !== true || result.unchanged || result.op === 'skip') return;
    const writer = group.replace(/^(turn:.+:)\d+$/, '$1'), who = { writer, sessionId: ctx.sessionId || ctx.session?.id, folder: ctx.workingDir, once: {} };
    for (const { lease, file, stamp, row } of met) {
      if (result.op === 'copy' && file === files[0]) { lease.copies.push({ ...who, file: files[1], from: file, stamp }); continue; }
      if (row?.there && row.writer !== writer) lease.gone.push(row);   // a third one stored it, then the command changed it: that one still hears of it
      const now = lease.stored.get(nativeReadKey(file));
      if (now) now.over = { undo: !result.checkpointWarn && now.over?.undo !== false };   // is there an undo that brings back what was there
    }
  } };
}
const sameAsListed = ({ size, mtimeMs }, stamp) => { const [bytes, time] = stamp.split(':'); return Number(bytes) === size && Math.abs(Number(time) / 1e6 - mtimeMs) < 0.01; };
// The answer costs the model a whole round, and it would ask at once again. Not longer than for anything else that is busy. The seconds, or 0: it has
// ended (close), or the turn was stopped.
async function untilCommandEnds(lease, signal) {
  const started = performance.now(), runs = () => !signal?.aborted && lease.resources.some(spec => spec.open);
  while (runs() && performance.now() - started < BRIEF_LEASE_WAIT_MS) await new Promise(resolve => setTimeout(resolve, 100));
  return runs() ? Math.max(1, Math.round((performance.now() - started) / 1000)) : 0;
}
// ── Who is told, and what ──
// Whoever stored a file that is not as it was stored any more: a helper with the next result of a tool, and the thread at once. Its note goes into the
// ledger of what arrived meanwhile (11): a line in the conversation, and the model reads it with its next request, also after a restart.
// Not the thread whose own command it was: there the result says it.
async function tellStored(rows, owner) {
  const threads = new Map();
  for (const { writer, sessionId, folder, file, once } of rows) {
    if (once?.told) continue;
    if (once) once.told = true;
    if (writer && !writer.endsWith(':') && workingThreads.has(writer.split(':')[0])) noteLostStore(writer, file);
    if (!writer || !sessionId || String(owner).startsWith('turn:' + sessionId + ':')) continue;
    if (!threads.has(sessionId)) threads.set(sessionId, { folder, files: new Set() });
    threads.get(sessionId).files.add(file);
  }
  for (const [sessionId, { folder, files }] of threads) try { await EventStreamHooks.noteInFolder?.(sessionId, folderNote([...files], folder, false)); } catch { /* the ledger reports it */ }
}
const lostStores = new Map();   // writer ('<run>:<node>') -> Set(file), until its next result
function noteLostStore(writer, file) {
  const files = lostStores.get(writer) || new Set();
  lostStores.delete(writer); lostStores.set(writer, files); files.add(file);
  if (files.size > 50) files.delete(files.values().next().value);
  if (lostStores.size > 200) lostStores.delete(lostStores.keys().next().value);
}
function takeLostStores(writer) { const files = [...lostStores.get(writer) || []]; lostStores.delete(writer); return files; }
function filesInNote(files, folder) {
  const names = files.slice(0, 5).map(file => workspaceChangeDisplayPath(folder && pathWithinRoot(file, folder) ? path.relative(folder, file).split(path.sep).join('/') : path.basename(file))), more = files.length - names.length;
  return { names: { files: names, ...(more ? { more } : {}) }, list: names.join(', ') + (more ? ` and ${more} more` : '') };
}
// `say` for the model, the rest for the page (folder-wait.js). byThis: for the thread of the command. Nobody can say who changed a file while a
// command ran; it can be a person with an editor. undo: see overwritten.
function folderNote(files, folder, byThis, undo = false) {
  const { names, list } = filesInNote(files, folder), changed = `While this command ran, ${list} was changed, by this command or by somebody else, and another conversation or agent`;
  return { ...names, byThis, ...(undo ? { undo } : {}), say: undo ? `${changed} stored it after that. The undo of that change in the other conversation brings back what was there before. Read it before you go on, and tell the user.`
    : byThis ? `${changed} stored it too. What this command wrote there, or what they stored, may be gone. Read it before you go on, and tell the user.`
    : `${list}: stored in this conversation while a command of another conversation or agent was writing the same file. What was stored may be gone or incomplete. Read it before you go on, and tell the user.` };
}
function withFolderNote(result, files, folder, byThis, undo) {
  if (!files?.length || !result || typeof result !== 'object' || Array.isArray(result)) return result;
  const note = folderNote(files, folder, byThis, undo);
  return Object.isFrozen(result) ? { ...result, folderNote: note } : Object.assign(result, { folderNote: note });
}
// Another command ran beside this one: which files can be the work of either. A command that failed says it without files as well, the other one can
// have changed something under it. A note that something is gone comes first; the card of the turn marks the files in any case.
function withBesideNote(result, files, folder, ranBeside) {
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.folderNote || !files.length && !(ranBeside && result.ok === false)) return result;
  const { names, list } = filesInNote(files, folder), began = 'Another conversation or agent was at work in this folder while this command ran';
  const note = { ...names, beside: true, say: files.length ? `${began}. ${list}: changed by this command or by the other one, nobody can say which. Read a file again before you rely on it.`
    : `${began} and may have changed files under it. That can be the reason for the failure. Check what this command has already done before you run it again.` };
  return Object.isFrozen(result) ? { ...result, folderNote: note } : Object.assign(result, { folderNote: note });
}
// The result of the command carries the note. When nobody will read that result (it failed, or the turn was stopped), its thread gets it like the others.
async function tellCommand(ctx, result, both, folder) {
  if (!both?.files.length) return result;
  if (result && typeof result === 'object' && !ctx.signal?.aborted) return withFolderNote(result, both.files, folder, true, both.undo);
  try { await EventStreamHooks.noteInFolder?.(ctx.sessionId, folderNote(both.files, folder, true, both.undo)); } catch { /* the ledger reports it */ }
  return result;
}
// The next result of any tool of a helper that stored a file. A result that has a note already keeps it; this one comes with the next.
function tellLostStores(result, workspaceFiles, folder) {
  if (!workspaceFiles?.overwritten || !result || typeof result !== 'object' || Array.isArray(result) || result.folderNote) return result;
  return withFolderNote(result, workspaceFiles.overwritten(), folder, false);
}

// Share native receipts while the parent turn or any of its workflows is alive.
// Node ids are only unique within one run. Separate sessions in the same directory
// still need an explicit ThreadWorkspace grant to exchange notices.
const liveAgentWorkspaces = new Map();
function joinAgentWorkspace(session, physical, runId) {
  const root = process.platform === 'win32' ? physical.toLowerCase() : physical;
  const key = JSON.stringify([session.id, session.createdAt, root]);
  let group = liveAgentWorkspaces.get(key);
  if (!group) {
    group = { owners: 0, forNode: createAgentWorkspaceChanges(physical) };
    liveAgentWorkspaces.set(key, group);
  }
  group.owners++;
  const name = runId || 'turn:' + session.id;   // so that whoever waits for this turn or this run reads the name of the thread
  if (!workingThreads.has(name)) workingThreads.set(name, { session, owners: 0 });
  workingThreads.get(name).owners++;
  const shared = joinSharedWorkspaceWrites();
  let released = false;
  return {
    files: node => withSharedWorkspaceWrites(group.forNode(node, { runId }),
      shared.files(JSON.stringify([session.id, session.createdAt, runId || '', node])), { sessionId: session.id, writer: runId ? runId + ':' + node : 'turn:' + session.id + ':', folder: physical }),
    release() {
      if (released) return;
      released = true;
      shared.release();
      if (--group.owners === 0) liveAgentWorkspaces.delete(key);
      if (--workingThreads.get(name).owners === 0) workingThreads.delete(name);
    },
  };
}

// Process-wide native write receipts keyed by physical path (realpath; case-folded on Windows). Every
// main turn and crew member of every session also records its writes here, so turns that share a directory
// concurrently (steward parallel threads, team coordination and delegation turns, separate crews, threads
// in nested folders) observe each other's writes: a whole-file replacement prepared before another thread
// wrote is refused with workspace_file_changed instead of silently discarding that write. It answers
// conflict checks only and discloses no paths, so exchanging change notices still needs a ThreadWorkspace
// grant. Writes made outside native file tools (external editors, scripts, CLI agents) leave no receipt.
const sharedWorkspaceWrites = { forNode: null, joined: new Map() };
function joinSharedWorkspaceWrites() {
  const shared = sharedWorkspaceWrites;
  if (!shared.forNode) shared.forNode = createAgentWorkspaceChanges(null);
  const tracker = shared.forNode, handle = {}, since = tracker.version();
  shared.joined.set(handle, since);
  let released = false;
  return {
    // Like a ThreadWorkspace member, a participant answers for writes made since its turn or run began.
    files: identity => tracker(identity, { since }),
    release() {
      if (released) return;
      released = true;
      shared.joined.delete(handle);
      if (!shared.joined.size) { if (shared.forNode === tracker) shared.forNode = null; return; }
      // Writes older than every live participant can no longer conflict with anyone.
      tracker.prune(Math.min(...shared.joined.values()));
    },
  };
}
// The receipt view of one participant: its session group (conflicts and change notices) plus the
// process-wide write receipts (conflicts only). A full read must be current in both.
// who.writer: the group of its reservations (a turn: without the number of the turn).
function withSharedWorkspaceWrites(local, shared, who) {
  return {
    before: (tool, paths) => local.before(tool, paths) || shared.before(tool, paths),
    changedSinceRead: file => local.changedSinceRead(file) || shared.changedSinceRead(file),
    changedUnderRead: file => shared.changedUnderRead(file),
    version: () => [local.version(), shared.version()],
    readFile(file, [version, sharedVersion], missing, complete) {
      local.readFile(file, version, missing, complete);
      shared.readFile(file, sharedVersion, missing, complete);
    },
    observe(result, paths, scope) {
      local.observe(result, paths, scope);
      shared.observe(result, paths, scope);
      noteStoredPast(who, shared, result, paths);
      ThreadWorkspace.noteStored?.(who.sessionId, result, paths);   // other threads in this folder hear of it with their next request (03aa)
    },
    // Files that this helper stored and a command of somebody else changed after that. Each is told once.
    overwritten: () => takeLostStores(who.writer),
    // Files that a command of this participant changed. Whoever read them before must read them again before replacing them. unsure: another command
    // can have done it, so what this participant stored there may be gone (storedAgain would say that it changed its own file).
    commandChanged(paths, unsure = []) {
      for (const file of [...paths, ...unsure]) { shared.observe({ ok: true, op: 'modify' }, [file]); local.touch(file); }
      for (const file of paths) storedAgain(file, who.writer);
      for (const file of unsure) shared.changedUnderRead(file);
      ThreadWorkspace.noteFiles?.(who.sessionId, [...paths.map(file => ({ file, op: 'modify' })), ...unsure.map(file => ({ file, op: 'modify', unsure: true }))]);
    },
    touch: file => local.touch(file),
    staleFiles: () => [...local.staleFiles(), ...shared.staleFiles()],
    revoke() { local.revoke(); shared.revoke(); },
    pending: own => local.pending(own),
    read: recipient => local.read(recipient),
  };
}

// The parent participates in two independent groups. A full read must be
// current in both groups, including when one changes while the read is in flight.
function parentWorkspaceReceipts(local, threads, scope) {
  return {
    before: (tool, paths) => local.before(tool, paths) || threads?.before(tool, paths),
    version: () => [local.version(), threads?.version()],
    readFile(file, [version, threadVersion], missing, complete) {
      local.readFile(file, version, missing, complete);
      threads?.readFile(file, threadVersion, missing, complete);
    },
    observe(result, paths) {
      local.observe(result, paths, scope);
      threads?.observe(result, paths);
    },
    changedSinceRead: file => local.changedSinceRead(file),
    changedUnderRead: file => local.changedUnderRead?.(file),
    commandChanged: (paths, unsure) => local.commandChanged?.(paths, unsure),
  };
}

// Only native file-operation receipts identify
// a writer; a repository diff cannot distinguish a sibling node from the user.
// Without a cwd the tracker keys absolute physical paths and keeps no change notices (receipts only).
function createAgentWorkspaceChanges(cwd) {
  const latest = new Map(), events = [];
  const historyLimit = 64;
  let sequence = 0, parentHeard = 0;
  function relative(file) {
    if (typeof file !== 'string' || !file) return '';
    if (!cwd) return path.isAbsolute(file) ? path.resolve(file) : '';
    const absolute = path.resolve(cwd, file);
    if (!pathWithinRoot(absolute, cwd)) return '';
    return path.relative(cwd, absolute).split(path.sep).join('/');
  }
  const key = file => process.platform === 'win32' ? file.toLowerCase() : file;
  forNode.version = () => sequence;
  forNode.prune = upTo => { for (const [file, entry] of latest) if (entry.seq <= upTo) latest.delete(file); };
  return forNode;
  function forNode(name, { fromNow = false, runId = '', since = 0 } = {}) {
    const node = runId ? runId + ':' + name : name;
    const joinedAt = fromNow ? sequence : Math.max(0, Math.min(sequence, Number(since) || 0));
    let cursor = node === 'parent' ? Math.max(parentHeard, joinedAt) : joinedAt, revoked = false;
    const stale = new Map();   // file -> { seq, partly }: changed by a command after this node read it (noteReadPastCommand)
    const touched = new Set();   // what this node read or wrote
    function changed(file, op, scope) {
      const name = relative(file);
      if (!name) return;
      touched.add(key(name));
      // An in-place change (a merged file_edit) keeps the peer text this node never read. Its own receipt must
      // not hide that: the node still answers for the peer's change until it reads the file again, or a
      // whole-file write prepared from its earlier read would pass as an overwrite of its own latest version.
      const previous = op === 'modify' ? peerChange(file) : null;
      const unseen = previous ? readOf(previous) : true;
      const change = { seq: ++sequence, node, runId, op, path: name, scope, revoked: () => revoked };
      const entry = { seq: sequence, node, op, readers: new Map() };
      if (unseen !== true) Object.assign(entry, { unseenBy: node, unseenRead: unseen });
      latest.set(key(name), entry);
      if (!cwd) return;
      events.push(change);
      if (events.length > historyLimit) events.shift();
    }
    // A change this node must have read before replacing the file: a peer's, or its own merge over a peer's.
    function peerChange(file) {
      const entry = latest.get(key(relative(file)));
      return !revoked && entry && entry.seq > joinedAt && (entry.node !== node || entry.unseenBy === node) ? entry : null;
    }
    // undefined: not read since that change; false: read in part; true: read in full.
    function readOf(entry) {
      return entry.readers.has(node) ? entry.readers.get(node) : entry.unseenBy === node ? entry.unseenRead : undefined;
    }
    return {
      revoke() {
        revoked = true;
        // Withdraw the notice and the departing reader's grants. The write still exists on disk.
        for (const entry of latest.values()) {
          entry.readers.delete(node);
          if (entry.node === node) entry.node = '';
          if (entry.unseenBy === node) delete entry.unseenBy;
        }
        for (let i = events.length - 1; i >= 0; i--) if (events[i].node === node) events.splice(i, 1);
      },
      // A lock serializes the primitive; a fresh read also protects a full
      // replacement prepared from an earlier version while another node edited.
      before(tool, targets) {
        if (revoked || !['file_write', 'file_delete', 'file_move', 'file_copy'].includes(tool)) return null;
        for (const target of targets) {
          const entry = peerChange(target), late = stale.get(key(relative(target)));
          const read = entry && readOf(entry);
          if (entry && (read === undefined || (tool === 'file_write' && !read)) || late && (tool === 'file_write' || !late.partly)) {
            const error = tool === 'file_write'
              ? '目标文件已变更；请用 file_read 完整读取当前文件再覆盖，或用 file_edit 提交局部修改。'
              : '目标文件已变更；请用 file_read 重新读取，再基于当前版本修改。';
            return { ok: false, code: 'workspace_file_changed', error };
          }
        }
        return null;
      },
      changedSinceRead(file) {
        const entry = peerChange(file), late = stale.get(key(relative(file)));
        return !!entry && readOf(entry) === undefined || !!late && !late.partly;
      },
      changedUnderRead(file) { stale.set(key(relative(file)), { seq: ++sequence, partly: false }); },
      version() { return sequence; },
      readFile(file, startedAtVersion, missing, complete) {
        const name = key(relative(file)), entry = latest.get(name), late = stale.get(name);
        touched.add(name);
        if (late && late.seq <= startedAtVersion) { if (missing || complete) stale.delete(name); else late.partly = true; }
        if (!revoked && entry && entry.seq > joinedAt && entry.seq <= startedAtVersion && (entry.op === 'delete') === missing) {
          entry.readers.set(node, missing || complete || entry.readers.get(node) === true);
        }
      },
      observe(result, paths, scope) {
        if (revoked || result?.ok !== true || result.unchanged || result.op === 'skip') return;
        if (result.op === 'move') changed(paths[0], 'delete', scope);
        if (result.op === 'move' || result.op === 'copy') changed(paths[1], result.op, scope);
        else if (['modify', 'create', 'delete'].includes(result.op)) changed(paths[0], result.op, scope);
      },
      // What this node knows and must read again before replacing it (12b carries this over into a folder of its own).
      staleFiles() { return [...touched].map(name => cwd ? path.join(cwd, name) : name).filter(file => this.before('file_write', [file])); },
      // Used without a receipt: read by another tool than file_read, or changed by this node's command.
      touch(file) { touched.add(key(relative(file))); },
      // own: only changes to what this node itself read or wrote (or to a folder around it).
      pending(own = false) {
        const mine = row => { const name = key(row.path); return touched.has(name) || [...touched].some(file => file.startsWith(name + '/')); };
        return !revoked && events.some(row => row.seq > cursor && row.node !== node && (!own || mine(row)));
      },
      async read(recipient) {
        if (revoked) return null;
        const batch = events.filter(row => row.seq > cursor && row.node !== node);
        if (!batch.length) return null;
        let missed = cursor < events[0].seq - 1;
        cursor = sequence;
        if (node === 'parent') parentHeard = cursor;
        const rows = [];
        let size = 0;
        for (const item of batch.slice().reverse()) {
          const sameRun = item.runId && item.runId === runId;
          const row = { node: sameRun ? item.node.slice(runId.length + 1) : item.node, op: item.op, path: workspaceChangeDisplayPath(item.path) };
          const bytes = Buffer.byteLength(JSON.stringify(row));
          if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(row.path) || bytes > 512 || size + bytes > 3000 || rows.length >= 16) {
            missed = true;
            continue;
          }
          rows.unshift(row);
          size += bytes;
        }
        const scopes = [...new Set([...batch.map(row => row.scope), recipient])];
        try {
          const prepared = await PrivacyGateway.prepareMultiSourceDisclosure(rows, scopes, { recipient,
            purpose: 'workflow-workspace-changes', sourceHash: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex') });
          prepared.assert();
          return { rows: prepared.value, missed, assert() {
            if (revoked || batch.some(item => item.revoked())) throw Error('workspace_group.membership_changed');
            prepared.assert();
          } };
        } catch { return { rows: [], missed: true }; }
      },
    };
  }
}
// 审计 A9:ACC 桌面工具的租约分类。write = 改变桌面/输入状态(独占);read = 只观察屏幕或窗口状态(共享)。
const ACC_DESKTOP_READ_TOOLS = new Set([
  'screenshot', 'screenshot_region', 'window_screenshot', 'observe', 'ocr_screen', 'find_on_screen', 'find_template', 'find_all_templates',
  'wait_for_image', 'wait_for_pixel', 'get_pixel_color', 'get_screen_info', 'list_windows', 'get_active_window', 'get_mouse_position',
  'list_monitors', 'get_dpi_info', 'ui_inspect', 'ui_find', 'wait_for_window', 'wait_for_window_idle', 'get_clipboard', 'get_clipboard_image',
]);
// ACC 里【不碰桌面】的其余注册名:文件/Office/记忆/网络/进程/浏览器(浏览器另有 browser:<profile> 锁)/发声/诊断。
const ACC_NON_DESKTOP_TOOLS = new Set([
  'audit_tail', 'diagnostics', 'safety_info', 'version_info', 'run_command', 'list_processes', 'kill_process', 'get_system_info', 'wait',
  'get_environment_variable', 'read_file', 'write_file', 'list_directory', 'copy_file', 'move_file', 'delete_file', 'file_info', 'read_document',
  'write_document', 'write_excel', 'write_pdf', 'excel_beautify', 'excel_chart', 'write_pptx', 'chart_image', 'excel_read', 'pdf_read_pages',
  'browser_open', 'browser_backend_status', 'browser_click', 'browser_type', 'browser_screenshot', 'browser_get_text', 'browser_execute_js',
  'browser_navigate', 'browser_get_elements', 'browser_list_tabs', 'browser_switch_tab', 'browser_close', 'edit_file', 'image_info', 'image_resize',
  'ocr_image', 'ocr_available_languages', 'record_start', 'record_stop', 'macro_list', 'memory_save', 'memory_read', 'memory_list', 'memory_delete',
  'fetch', 'sequential_thinking', 'beep', 'notify_attention', 'play_sound',
]);
const ACC_SERVICE_ONLY_TOOLS = new Set([
  'audit_tail','diagnostics','safety_info','version_info','list_processes','get_system_info','wait','get_environment_variable',
  'memory_save','memory_read','memory_list','memory_delete','sequential_thinking','beep','notify_attention','ocr_available_languages',
]);
function bridgedDesktopLeaseMode(bare, input) {
  if (ACC_DESKTOP_WRITE_TOOLS.has(bare)) return 'write';
  if (bare === 'ocr_find_text') return input && input.click === true ? 'write' : 'read';   // click=True 才真点击
  if (ACC_DESKTOP_READ_TOOLS.has(bare)) return 'read';
  if (ACC_NON_DESKTOP_TOOLS.has(bare)) return '';
  return /click|mouse|keyboard|hotkey|ocr|screen|window|desktop|type|press|scroll|drag/.test(bare) ? 'write' : '';   // 表外(第三方 MCP):旧口径
}
// Native edit/exec tools that act on the workbench's own state rather than the workspace tree: the steward
// control plane (threads, decisions, runs, schedules, its memory and settings), agent launchers (members
// take their own leases), the MCP registry, the CLI permission bridge, shell bookkeeping, outbound HTTP and
// transcription, the session scratchpad and user questions. Before 3.1 they took no lease; the path-less
// fallback in inferToolResources must not hand them a whole-workspace write lease either, or a steward in a
// home-directory workspace would queue steward_thread_stop behind the very script it is meant to stop.
// Unclassified native tools, unknown proxy targets and bridged MCP tools still fail closed;
// unit/resource-lease-concurrency.test.js lists every native edit/exec tool so a new one gets classified.
const WORKSPACE_FREE_NATIVE_TOOLS = new Set([
  'shell_list', 'shell_poll', 'shell_kill', 'http_request', 'audio_transcribe', 'scratchpad_write', 'ask_user', 'request_user_input',
  'permission_prompt', 'mcp_configure', 'orchestrate_agents', 'spawn_agent',
  'steward_thread_new', 'steward_thread_continue', 'steward_thread_rename', 'steward_thread_permission', 'steward_thread_note',
  'steward_thread_prioritize', 'steward_thread_workspace', 'steward_thread_stop', 'steward_decide', 'steward_run_action',
  'steward_memory_write', 'steward_memory_veto', 'steward_memory_search', 'steward_thread_memory_set', 'steward_agreement', 'steward_config_set',
  'steward_playbook_draft', 'steward_skill_toggle', 'steward_quick_ask',
  'steward_schedule_create', 'steward_schedule_pause', 'steward_schedule_resume', 'steward_schedule_run_now', 'steward_schedule_delete',
  // HyperLink project selection history lives under <dataRoot>/hyperlink, not in the workspace tree;
  // revisions are guarded by expectedRevision, so it needs no workspace lease.
  'hyperlink_select',
]);
// Opt-in Node analysis only. An explicit list is also enforced by the child process.
// Never infer read-only access from script text, a declared tool tier, or a narrower cwd.
function nodeScriptReadFiles(input, cwd) {
  if (!['node','javascript'].includes(input.language) || !Array.isArray(input.readFiles)
      || input.readFiles.length > 16 || input.cwd !== undefined || !cwd || /[*?\0]/.test(cwd)) return null;
  const files = [];
  for (const raw of input.readFiles) {
    if (typeof raw !== 'string' || /[:*?\x00-\x1f]/.test(raw)
        || raw.split(/[\\/]/).some(part => !part || part !== part.trim() || part.endsWith('.'))) return null;
    const target = path.resolve(cwd, raw);
    if (!resourcePathContains(cwd, target) || target.length > 1800) return null;
    if (!files.includes(target)) files.push(target);
  }
  return files;
}
// The caller's own lease reserves the folder. Calls of CLI agents and of the HTTP interface take none and hold nothing.
function commandHoldsFolder(root, token) {
  return !!resourceLeases.get(token)?.resources.some(spec => spec.guess && spec.type === 'workspace' && resourcePathContains(spec.target, root));
}
// `git status`, `Get-Content a.txt` (02g has the list). Not in a repository whose own settings make git start a program for it, or fetch. Git goes by
// the real path of a folder, so in a junction the settings of the other repository count. The settings of a folder on another computer are not read: if
// that one does not answer, everything here would wait. In all these cases, and when the real path cannot be found, the command queues.
function commandOnlyLooks(command, cwd, startsIn) {
  const text = file => { try { const stat = fs.statSync(file); return !stat.isFile() ? null : stat.size > 262144 ? '[include]' : fs.readFileSync(file, 'utf8'); } catch { return null; } };   // too long to look at: not certain
  const away = dir => /^[\\/]{2}/.test(dir), real = dir => { try { return fs.realpathSync.native(process.platform === 'win32' ? dir : dir.replace(/^[A-Za-z]:(?=\\)/, '').replace(/\\/g, '/')); } catch { return ''; } };
  return CommandLooks.only(command, cwd, startsIn, dir => { const at = away(dir) ? '' : real(dir); return !!at && !away(at) && CommandLooks.gitStartsNothing(at, text, path, process.env, gitHomes(process.env)); });
}
// Where git for Windows looks for the settings of the user: HOME, and only without it the home share or the profile.
const gitHomes = env => env.HOME ? [env.HOME] : [...new Set([(env.HOMEDRIVE || '') + (env.HOMEPATH || ''), env.USERPROFILE, os.homedir()].filter(Boolean))];
// May this command run beside another one (02h)? Scripts are read for that. What is sent to a shell that is open already is not known well enough:
// nobody can say where that shell stands and what was defined in it.
function commandMayRunBeside(name, input, cwd) {
  if (!TURN_FILE_COMMAND_TOOLS.has(name) || name === 'shell_send') return false;
  const read = file => {
    const full = process.platform === 'win32' ? file : file.replace(/^[A-Za-z]:(?=\\)/, '').replace(/\\/g, '/');
    try { const stat = fs.statSync(full); return stat.isFile() && stat.size <= 262144 ? fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '') : null; } catch { return null; }
  };
  return CommandKinds.classify({ text: input.command ?? input.code ?? '', language: name === 'script_run' ? input.language : '' },
    { cwd: path.resolve(cwd, String(input.cwd || '')), split: SharedResources.statements, splitCode: SharedResources.scriptStatements, read }).kind === 'free';
}
// projectRoot: the folder of the project when the caller works in a copy of it. A connector knows only the project itself.
// session: whose second folder (03ab) counts. A command that names it works there as well.
function inferToolResources(name, args, bridge, cwd, tier, config, projectRoot, session) {
  if (bridge && projectRoot) cwd = projectRoot;
  const bare = String(bridge ? bridge.toolName : name || '').toLowerCase();
  const input = args && typeof args === 'object' ? args : {};
  if (!bridge && name === 'script_run' && input.readFiles !== undefined) {
    const files = nodeScriptReadFiles(input, cwd);
    if (files) return normalizeAgentResources(files.map(file => 'read:file:' + file), cwd);
  }
  // Tools of a HyperLink component keep their state in the component's own studio, never in workspace files. Queries take
  // no lease even while a resume waits up to 300 s (rlinkWait); submissions use the component's admission gate. The
  // component puts imports into one editor project in order and refuses a stale expectedRevision. A lease here
  // would turn other sessions away from that project for the whole wait. The module says which rule holds for a tool
  // (04k leases). A tool nobody described keeps the generic rules (null).
  const component = bridge ? RuyiHyperLink.leases(bridge.serverId, bridge.toolName, input) : null;
  if (component) return normalizeAgentResources(component, cwd);
  // A proxy call to a native tool takes the target's own lease (a file, the desktop, a browser profile, the
  // script roots, or none for workbench-state tools). Targets without a rule still fail closed below.
  if (!bridge && /^tool_invoke_(read|edit|exec)$/.test(name)) {
    // Match toolCall's envelope repair, whitespace trimming and JSON-string argument handling.
    const target = unwrapToolInvokeCall({ name, input });
    if (target.name !== name && !target.name.includes('__')) return inferToolResources(target.name, target.input, null, cwd, tier, config, projectRoot, session);
  }
  // `git status`, `Get-Content a.txt`: changes nothing, so nobody has to wait for it and it waits for nobody. Not even a read lease: a file
  // that somebody wants to store would wait for that one (02g has the list; what is not certain is not on it).
  if (!bridge && name === 'powershell_run' && commandOnlyLooks(input.command, cwd, input.cwd)) return [];
  const specs = [];
  const add = (raw, mode, guess) => { const s = normalizeAgentResource((mode === 'read' ? 'read:' : '') + raw, cwd); if (s) specs.push(guess ? { ...s, guess } : s); };
  const exactReadNames = new Set(['file_read', 'docs_search']);
  const treeReadNames = new Set(['file_list', 'file_search', 'glob', 'project_snapshot', 'git_status', 'git_diff', 'git_log', 'dependency_inventory', 'code_review_scan', 'frontend_audit', 'claude_md_audit', 'codebase_symbol_search']);
  const writeNames = new Set(['file_write', 'file_edit', 'file_delete', 'file_move', 'file_copy', 'archive_zip', 'archive_unzip', 'http_download', 'media_generate', 'acceptance_report']);
  // Component capacity is checked at dispatch (also covers CLI and voice).
  // A queued GPU job must never reserve files or a node lifetime lease.
  if (name === 'audio_transcribe' && input.path) add('file:' + input.path, 'read');
  if (name === 'motion_build') { add('file:' + input.path, 'read'); add('workspace:' + input.dest, 'write'); }
  if (name === 'motion_search') add('workspace:' + (input.path || 'motions'), 'read');
  if (exactReadNames.has(name)) add(`file:${input.path || input.root || input.cwd || cwd}`, 'read');
  if (treeReadNames.has(name)) {
    add(`workspace:${input.path || input.root || input.cwd || cwd}`, 'read');
    if (specs.length) specs[specs.length - 1].glance = true;
  }
  if (writeNames.has(name)) {
    for (const key of ['path', 'source', 'destination', 'dest', 'output', 'output_path']) if (input[key]) add(`file:${input[key]}`, 'write');
  }
  // Match the single and batch forms accepted by the native handlers. A recursive
  // operation covers descendants throughout its preflight and filesystem work.
  const addPath = (target, mode) => {
    if (typeof target === 'string' && target.trim()) add((input.recursive === true ? 'workspace:' : 'file:') + target, mode);
  };
  if (name === 'file_delete') {
    for (const target of Array.isArray(input.paths) ? input.paths : [input.path]) addPath(target, 'write');
  }
  if (name === 'file_move' || name === 'file_copy') {
    for (const item of Array.isArray(input.items) ? input.items : [input]) {
      addPath(item?.from, name === 'file_copy' ? 'read' : 'write');
      addPath(item?.to, 'write');
    }
  }
  if (name === 'archive_zip') {
    for (const src of Array.isArray(input.paths) ? input.paths : []) if (typeof src === 'string') add('workspace:' + src, 'read');
  }
  if (name === 'archive_unzip') {
    if (input.src) add('file:' + input.src, 'read');
    if (input.list !== true && input.destDir) add('workspace:' + input.destDir, 'write');
  }
  // Shell and script contents cannot be classified reliably. Reserve both roots
  // for the invocation, not for all the model streaming and thinking around it.
  // A commit of named files (git commit --only) needs those files and the index, not the whole folder.
  const commitPaths = name === 'git_commit' && Array.isArray(input.paths) ? input.paths.filter(p => typeof p === 'string' && p.trim()) : [];
  if (commitPaths.length) {
    const root = path.resolve(cwd, String(input.cwd || ''));
    for (const file of commitPaths) add('workspace:' + path.resolve(root, file), 'write');
    add('file:' + path.join(root, '.git', 'index'), 'write');
  } else if (['shell_start','shell_send','powershell_run','script_run','git_commit'].includes(name) || bridge && bare === 'run_command') {
    const guess = TURN_FILE_COMMAND_TOOLS.has(name) ? 'watched' : true;
    add('workspace:' + cwd, 'write', guess);
    if (input.cwd) add('workspace:' + input.cwd, 'write', guess);
    const named = text => session ? SecondFolderHooks.named(session, config, text) : '', second = named([input.command, input.code, input.input, input.text].filter(text => typeof text === 'string').join('\n'));
    if (second) add('workspace:' + second, 'write', guess);
    const there = second || input.cwd && named(path.resolve(cwd, String(input.cwd)));
    if (there) for (const spec of specs) worksThere.set(spec, { root: there, text: cliCommandText(input), cwd: path.resolve(cwd, String(input.cwd || '')) });
    const said = commandName(name, input);
    if (said) for (const spec of specs) commandNames.set(spec, said);
    if (commandMayRunBeside(name, input, cwd)) for (const spec of specs) spec.beside = true;
  }
  if (name === 'browser_open' || /browser|chrom(e|ium)|playwright/.test(bare)) add(`browser:${input.profile || input.profileName || 'default'}`, 'write');
  if (name === 'office_open' || /excel|word|powerpoint|office|docx|xlsx|pptx|pdf/.test(bare)) {
    const p = input.path || input.file || input.input_path || input.output_path;
    if (p) add(`office:${p}`, tier === 'read' ? 'read' : 'write');
  }
  // 桌面锁(审计 A9):修前是一条名字正则 —— 漏掉 macro_run / batch_actions(回放鼠标键盘)、key_down/up、ui_invoke、act_and_verify、
  // launch_application、剪贴板写、message_box,两个 agent 可以交错点击;又把只读的 get_screen_info / list_windows 也当独占写锁。
  // 现在按 ACC 的真实工具名(mcp/ai-computer-control 的 109 个注册名逐个分过类)显式分两张表:会动桌面的 → 独占写锁,
  // 只看桌面的 → 共享读锁(读读可并发、与写互斥),其余 ACC 工具(文件/Office/记忆/网络/浏览器…)不占桌面。
  // 表外的名字(第三方 MCP)仍走旧正则兜底 —— 未知的保守当写。原生 keyboard_send_keys 修前完全没锁,一并补上。
  const deskMode = name === 'keyboard_send_keys' ? 'write'
    : name === 'desktop_screenshot' ? 'read'
    : bridge ? bridgedDesktopLeaseMode(bare, input) : '';
  if (deskMode) add('desktop', deskMode);
  if (bridge) {
    for (const target of collectBridgedWriteTargets(bridge.toolName, input)) add(`file:${target.path}`, 'write');
  }
  if (tier !== 'read') for (const spec of specs) if (spec.mode === 'write' && (spec.type === 'desktop' || spec.type === 'browser')) storesAnywhere.add(spec);
  // Unknown mutating proxies and tools without a path fail closed. Fully
  // scoped desktop, browser, file and office calls keep their own leases.
  // These built-in ACC actions only affect the ACC service or the network. A third party
  // reusing a bare tool name must still take the unknown-writer fallback.
  const serviceOnly = bridge?.serverId === 'ai-computer-control' && ACC_SERVICE_ONLY_TOOLS.has(bare);
  const elsewhere = bridge && bridge.serverId !== 'ai-computer-control' && bridgedCallOutsideFolder(bridge.toolName, input);
  if (!specs.length && !serviceOnly && !elsewhere && (tier === 'edit' || tier === 'exec') && (bridge || !WORKSPACE_FREE_NATIVE_TOOLS.has(name))) {
    add('workspace:' + cwd, 'write', true);
  }
  if (!bridge && FILE_STORE_TOOLS.has(name)) for (const spec of specs) if (spec.type === 'file' && !/[\\/]\.git(?:[\\/]|$)/i.test(spec.target)) namedFiles.add(spec);
  const seen = new Set(); return specs.filter(s => !seen.has(`${s.mode}:${s.key}`) && seen.add(`${s.mode}:${s.key}`));
}

