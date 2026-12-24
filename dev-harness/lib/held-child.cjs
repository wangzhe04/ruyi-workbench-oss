'use strict';
// Watching a child process that a test holds itself: its exit, its close and the end of its pipes, never a lookup by number.
// Moved here from the tests of the former QQ and Feishu bots; the package and liveness tests use it.
const fs = require('node:fs');
const assert = require('node:assert/strict');
function assertThat(value, message) { if (!value) throw new Error(message); return value; }
const BUDGET = Object.freeze({ cleanup: 120000 });
function remaining(deadline, cap) {
  const value = Math.min(cap, deadline - Date.now());
  if (value <= 0) throw Error('caller absolute deadline'); return value;
}
async function waitWithin(work, deadline, label, cancel = () => {}) {
  let timer;
  try { return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => { cancel(); reject(Error(label + ': absolute deadline')); }, remaining(deadline, 2147483647)); })]); }
  finally { clearTimeout(timer); }
}
// Narrow caller bookkeeping around already-held original ChildProcess objects.
// Original retention evidence records bytes/events; these facts support awaiting
// actual close. There is no process table, PID lookup or replacement child here.
function observeHeldChild(child, role, metadata = {}) {
  let resolveClose;
  const facts = { role, pid: child.pid || null, stdio: metadata.stdio, spawn: false, error: null, exit: null, close: null, streams: {} };
  const closed = new Promise(resolve => { resolveClose = resolve; });
  child.on('spawn', () => { facts.spawn = true; facts.pid = child.pid; });
  child.on('error', error => { facts.error = { code: error.code || '', message: error.message }; });
  child.on('exit', (code, signal) => { facts.exit = { code, signal }; });
  child.on('close', (code, signal) => { facts.close = { code, signal }; resolveClose(facts.close); });
  for (const name of ['stdout', 'stderr']) {
    const stream = child[name];
    const row = facts.streams[name] = stream ? { availability: 'original-pipe', end: false, close: false, error: null } : { availability: 'ignored-or-unavailable', end: null, close: null, error: null };
    if (stream) { stream.on('end', () => { row.end = true; }); stream.on('close', () => { row.close = true; }); stream.on('error', error => { row.error = error.message; }); }
  }
  return { child, facts, closed, killReceipt: null };
}
function knownClosed(row) {
  return row.facts.spawn && !row.facts.error && row.facts.exit && row.facts.close
    && row.facts.exit.code === row.facts.close.code && row.facts.exit.signal === row.facts.close.signal
    && Object.values(row.facts.streams).every(stream => stream.availability !== 'original-pipe' || stream.end && stream.close && !stream.error);
}
function knownCleanup(row) { return Boolean(knownClosed(row) && (!row.killReceipt?.skipped || row.killReceipt.skipped === 'root-exited')); }
// Retain exactly the original fake provider startup. A caller timeout never
// cancels that helper's listen promise, so late ownership must remain reachable.
function retainProviderStartup(pending, own, record, cleanupDeadline) {
  let value = null, startupError = null, closePromise = null, retentionPromise = null, evidenceError = null;
  const diagnosticErrors = [];
  const state = { phase: 'pending', settled: false, closeRequested: false, closeStatus: 'not-requested', listenerCloseObserved: false, rejection: null, closeError: null };
  const snapshot = () => ({ ...state, diagnosticErrors: diagnosticErrors.slice() });
  const note = (type, data) => { try { record(type, data); } catch (error) { diagnosticErrors.push({ type, code: error.code || '', message: error.message }); } };
  const incompleteEvidence = () => { evidenceError ||= Object.assign(Error('provider retention evidence incomplete'), { code: 'C2_EVIDENCE_INCOMPLETE' }); return evidenceError; };
  const closeOwned = () => {
    if (!closePromise) {
      state.closeStatus = 'pending';
      // Install the close obligation before any diagnostic operation. Its
      // original close still runs if the original evidence writer throws EIO.
      closePromise = waitWithin(Promise.resolve().then(() => value.close()), Math.min(cleanupDeadline, Date.now() + BUDGET.cleanup), 'retained original provider close')
        .then(() => { assertThat(state.listenerCloseObserved && value.server.listening === false, 'original provider close event/callback unproven'); state.closeStatus = 'closed'; note('c2-provider-close-observed', snapshot()); if (diagnosticErrors.length) throw incompleteEvidence(); })
        .catch(error => { state.closeStatus = state.closeStatus === 'closed' ? 'closed-evidence-incomplete' : 'failed'; state.closeError = error.message; note('c2-provider-close-failed', snapshot()); throw error; });
      closePromise.catch(() => {});
      note('c2-provider-close-requested', snapshot());
    }
    return closePromise;
  };
  const started = Promise.resolve(pending).then(provider => {
    value = provider; own(provider); state.phase = 'resolved'; state.settled = true;
    provider.server.once('close', () => { state.listenerCloseObserved = true; note('c2-provider-listener-close', snapshot()); });
    // Owner and close observer exist before recording; diagnostic failure may
    // reject new work, but can never skip an already-requested original close.
    if (state.closeRequested) { const closing = closeOwned(); note('c2-provider-startup-resolved', snapshot()); return closing.then(() => provider); }
    note('c2-provider-startup-resolved', snapshot());
    if (diagnosticErrors.length) throw incompleteEvidence();
    return provider;
  }, error => { startupError = error; state.phase = 'rejected'; state.settled = true; state.rejection = { code: error.code || '', message: error.message }; note('c2-provider-startup-rejected', snapshot()); throw error; });
  started.catch(() => {});
  return { started, snapshot, requestClose() {
    state.closeRequested = true;
    if (retentionPromise) return retentionPromise;
    if (state.phase === 'resolved') retentionPromise = closeOwned();
    else if (state.phase === 'rejected') retentionPromise = Promise.reject(startupError);
    else { state.closeStatus = 'awaiting-startup'; retentionPromise = started.then(() => closeOwned()); }
    retentionPromise.catch(() => {});
    note('c2-provider-startup-retained-pending', snapshot());
    return retentionPromise;
  } };
}
function assertSameDirectory(left, right) {
  // RootAuthority canonicalizes Windows names; a manifest may preserve the
  // original spelling. Compare real directories, not caller spelling alone.
  const real = value => fs.realpathSync.native(value);
  const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
  assert.equal(fold(real(left)), fold(real(right)), 'different physical root path');
  const a = fs.lstatSync(left, { bigint: true }), b = fs.lstatSync(right, { bigint: true });
  assert.ok(a.isDirectory() && b.isDirectory() && !a.isSymbolicLink() && !b.isSymbolicLink(), 'real directory identities required');
  assert.ok(a.ino > 0n && b.ino > 0n && a.dev === b.dev && a.ino === b.ino, 'different physical directory identity');
}
module.exports = { observeHeldChild, knownClosed, knownCleanup, retainProviderStartup, waitWithin, assertSameDirectory };
