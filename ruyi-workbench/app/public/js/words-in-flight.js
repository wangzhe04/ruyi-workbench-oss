// Words that have left the box and do not stand in their thread yet (3.3). They stay on this computer until the thread shows
// them, so neither a reload nor a service that dies in between loses them. One rule decides who may let go of them: only the
// thread, by having them in its messages. A turn that waits with them (`accepted`, 13d) has them in memory only: that is no
// arrival, it is a reason to wait.
//
//   leave(id, text, seq, files)   on their way -> the key of this one sentence; `seq` = the turn of the thread before it. This
//                                 page waits for the answer.
//   landed(id, key)               it stands in the thread, or this page puts it back itself -> false: that is settled already
//   loose(id, key)                this page waits no longer and does not know: the next look at the thread decides
//   open(id)                      something of this thread is undecided
//   drop(id)                      the thread is deleted
//   seen(id, answer)              the thread was read -> { back: [{ text, files }], again: ms }
//       back = the sentences that nobody has: they belong into the draft again
//       again = look once more after so long: another page may still be sending one of them
const KEY = 'wcw.flight', TAB = 'wcw.tab', OTHERS_MS = 30000, MAX_THREADS = 40;
const some = () => Math.random().toString(36).slice(2, 12);
// What the server knows a file by. Previews are addresses inside the page that made them, and a protected picture carries a copy
// of the rules of protection: both are made anew when the file is back in the tray.
const kept = files => (files || []).map(({ previewUrl, protectedImage, imageBasePreview, imagePreparationController, imagePreparationGeneration, ...record }) => { try { return JSON.parse(JSON.stringify(record)); } catch { return null; } }).filter(Boolean);

// Accepted rows carry parallel names and IDs. Stored rows carry the attachment records.
export function sameFiles(theirs, ours, ids) {
  if (!ours?.length) return !theirs?.length;
  return theirs?.length === ours.length && ours.every((file, i) => {
    const other = theirs[i], id = ids?.[i] || other?.id;
    return id || file.id ? id === file.id : (other?.name ?? other) === file.name;
  });
}

// The live ID belongs to the current turn's opening message, never to a steer or an earlier turn.
export function delivery(answer, { seq, key, text, files }) {
  return answer?.session?.messages?.find(m => {
    if (m.role !== 'user' || !(Number(m.turnSeq) > seq) || text && String(m.content).trim() !== text) return false;
    const current = !m.steered && !m.overtaken && (answer.session.turnSeq == null || Number(m.turnSeq) === Number(answer.session.turnSeq));
    const sent = m.sendId || (current && !answer.accepted?.length && answer.sendId);
    if (sent && sent !== key) return false;
    const failed = m.failedAttachmentIds;
    return failed?.length ? sameFiles(failed, files, failed) : sameFiles(m.attachments, files);
  });
}

export function createWordsInFlight({ storage = globalThis.localStorage, tabStorage = globalThis.sessionStorage, now = Date.now } = {}) {
  // held: the rows this page waits for itself, with their files as they are here (with a preview). loosened: it waits no longer.
  // stored: those that this computer could keep.
  const page = some(), held = new Map(), loosened = new Map(), stored = new Set();
  let tab = '';
  try { tab = tabStorage?.getItem(TAB) || ''; if (!tab) { tab = some(); tabStorage?.setItem(TAB, tab); } } catch { /* every load is a tab of its own then */ }
  const whole = row => row && typeof row.text === 'string' && typeof row.key === 'string' && (row.text || row.files?.length);
  let memory = {};   // without a storage this page still keeps them for itself
  function read() {
    try {
      const saved = storage ? JSON.parse(storage.getItem(KEY) || '{}') : memory;
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? Object.fromEntries(Object.entries(saved).map(([id, rows]) => [id, Array.isArray(rows) ? rows.filter(whole) : []])) : {};
    } catch { return {}; }
  }
  function write(all) {
    const rest = Object.entries(all).filter(([, rows]) => rows.length).slice(-MAX_THREADS);
    memory = Object.fromEntries(rest);
    try { if (rest.length) storage?.setItem(KEY, JSON.stringify(memory)); else storage?.removeItem(KEY); } catch { /* full: this page still waits for the answer itself */ }
  }
  function leave(id, text, seq, files = [], queueId) {
    const all = read(), rows = all[id] || [], row = { key: queueId || some(), queueId, text, seq: Number(seq) || 0, at: now(), page, tab, files: kept(files) };
    delete all[id];   // the last one used goes to the end, the oldest is dropped first
    write({ ...all, [id]: [...rows, row] });
    if (queueId) return queueId;
    held.set(row.key, files); if ((read()[id] || []).some(other => other.key === row.key)) stored.add(row.key);
    return row.key;
  }
  function landed(id, key) {
    // Not there any more although it was stored: another window has seen the thread and has settled it.
    const undecided = held.delete(key) || loosened.delete(key), all = read(), there = Boolean(all[id]?.some(row => row.key === key));
    if (there) write({ ...all, [id]: all[id].filter(row => row.key !== key) });
    return undecided && (there || !stored.has(key));
  }
  function loose(id, key) { if (held.has(key)) { loosened.set(key, held.get(key)); held.delete(key); } return loosened.has(key); }
  const open = id => Boolean(read()[id]?.length);
  const drop = id => write({ ...read(), [id]: [] });
  function seen(id, answer) {
    const all = read(), rows = all[id] || [], back = [];
    let again = 0;
    if (!rows.length || !answer) return { back, again };
    const busy = answer.view === 'live' || answer.resumable?.live === true || Boolean(answer.relay) || Boolean(answer.accepted?.length);
    const injected = answer.type === 'steered';
    const left = rows.filter(row => {
      // The queue already owns the words. Only a matching injection can return files.
      if (injected && (!row.queueId || row.queueId !== answer.queueId)) return true;
      if (row.queueId) {
        const entry = injected ? answer : answer.session?.messages?.find(m => m.steered && m.queueId === row.queueId);
        if (!entry) return busy || !answer.session;
        const files = row.files.filter(file => entry.failedAttachmentIds?.includes(file.id));
        if (files.length) back.push({ text: '', files, partial: true });
        return false;
      }
      const said = delivery(answer, row);
      if (said) {
        if (said.failedAttachmentIds?.length) back.push({ text: '', files: row.files, partial: true });
        held.delete(row.key); loosened.delete(row.key); return false;
      }
      if (busy || held.has(row.key)) return true;
      const wait = row.page === page || row.tab === tab ? 0 : row.at + OTHERS_MS - now();
      if (wait > 0) { again = Math.max(again, wait); return true; }
      back.push({ text: row.text, files: loosened.get(row.key) || row.files || [] }); loosened.delete(row.key);
      return false;
    });
    if (left.length !== rows.length) write({ ...all, [id]: left });
    return { back, again };
  }
  return Object.freeze({ leave, landed, loose, open, drop, seen });
}
