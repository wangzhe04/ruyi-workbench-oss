// Turn notes. A turn sends short notes next to the user's message: capabilities, policies, indexes, memory.
// They used to move to the newest message each turn, so the previous one changed and the provider had to read the
// whole last turn again at full price. Now a note stays with the message it was first sent with, and a later turn
// only adds what is new.
//   state   valid while the current turn still has it. If it is gone or changed, the old text is taken out for good.
//   event   belongs to its message, like the result of a memory check. Later ones add to it. It leaves when its scope
//           (the selection it was made for) is another one, when its sources changed, or after its turn if once is set.
// The history row keeps ids only. Texts of notes stay in memory, never in the session file. After a restart
// texts that are no longer known are left out.
const TURN_NOTE_SESSIONS = 100;
const TURN_NOTE_KEEP_CHARS = 2000;   // a longer one costs more in every later request than it saves
const turnNoteTexts = new Map();
function turnNoteId(text) { return require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 16); }
// event: false, or { scope, once, sources }.
function turnNote(text, event) {
  const value = String(text || '').trim();
  return value ? { id: turnNoteId(value), text: value, event: !!event, ...(event || {}) } : null;
}
const turnNoteIds = row => row && row.role === 'user' && Array.isArray(row.meta && row.meta.turnNotes) ? row.meta.turnNotes : [];

// Takes out event notes whose sources (memory files, relations) are no longer what was quoted.
async function dropStaleTurnNotes(sessionId, current) {
  const texts = turnNoteTexts.get(sessionId);
  for (const [id, n] of [...(texts || [])]) if (n.sources && !await current(n.sources)) texts.delete(id);
}

// Event notes that older messages still carry, for the size estimate. counted: text that is in the estimate already.
function keptTurnNotesText(sessionId, history, counted) {
  const texts = turnNoteTexts.get(sessionId);
  if (!texts) return '';
  return history.flatMap(turnNoteIds).map(id => texts.get(id)?.text).filter(t => t && !counted.includes(t)).join('\n');
}

// Fills in the notes of every user row. history: the rows as stored. view: what will be sent, same order.
// Returns rows with their notes, and stores the ids of the notes that belong to the row at index `at`.
// valid(note) is a last synchronous check. append(rows, text) puts a text behind the last user row of rows
// (10 appendPromptToLastUserMessage).
function placeTurnNotes({ sessionId, history, view, at, notes, scope, turn, valid, append }) {
  const now = new Map(notes.filter(Boolean).map(n => [n.id, n]));
  let texts = turnNoteTexts.get(sessionId);
  if (!texts) texts = new Map();
  turnNoteTexts.delete(sessionId); turnNoteTexts.set(sessionId, texts);
  while (turnNoteTexts.size > TURN_NOTE_SESSIONS) turnNoteTexts.delete(turnNoteTexts.keys().next().value);
  for (const [id, n] of texts) if (n.scope && n.scope !== scope || n.once && n.once !== turn || valid && !valid(n)) texts.delete(id);
  for (const n of now.values()) if (n.event) texts.set(n.id, n);
  const paired = history.length === view.length;
  const seen = new Set();
  const out = view.slice();
  const known = id => now.get(id) || texts.get(id);
  const attach = (i, ids) => {
    if (!ids.length) return;
    const box = [out[i]];
    append(box, ids.map(id => known(id).text).join('\n'));
    out[i] = box[0];
  };
  const store = (i, ids) => {
    const row = paired ? history[i] : null;
    // A note that was taken out must not come back at its old place.
    if (row && JSON.stringify(turnNoteIds(row)) !== JSON.stringify(ids)) row.meta = { ...(row.meta || {}), turnNotes: ids };
  };
  let lastScoped = '';
  for (let i = 0; i < view.length && i < at; i += 1) {
    const live = turnNoteIds(paired ? history[i] : view[i]).filter(known);
    for (const id of live) { seen.add(id); if (known(id).scope) lastScoped = id; }
    attach(i, live); store(i, live);
  }
  if (at >= 0) {
    // The result of a check is repeated when another one came in between.
    const fresh = [...now.keys()].filter(id => !seen.has(id) || now.get(id).scope && id !== lastScoped);
    attach(at, fresh); store(at, fresh);
  }
  return out;
}
