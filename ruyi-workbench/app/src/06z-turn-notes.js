// Turn notes. A turn sends short notes next to the user's message: capabilities, policies, indexes, memory.
// They used to move to the newest message each turn, so the previous one changed and the provider had to read the
// whole last turn again at full price. Now a note stays with the message it was first sent with, and a later turn
// only adds what is new.
//   state   valid while the current turn still has it. If it is gone or changed, the old text is taken out for good.
//           A state with a subject (language, permission, capabilities, folder) may stay where it was sent when it
//           changes: the new text follows further down and says that it replaces the old one. Taking the old one out
//           would make the provider read everything behind it again at full price. Texts that must not be sent any
//           more (skills that were switched off, a mode that ended) have no subject.
//   event   belongs to its message, like the result of a memory check. Later ones add to it. It leaves when its scope
//           (the selection it was made for) is another one, when its sources changed, or after its turn if once is set.
// The history row keeps ids only. Texts of notes stay in memory, never in the session file. After a restart
// texts that are no longer known are left out.
const TURN_NOTE_SESSIONS = 100;
const TURN_NOTE_KEEP_CHARS = 2000;   // a longer one costs more in every later request than it saves
const turnNoteTexts = new Map();
function turnNoteId(text) { return require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 16); }
// event: false, or { scope, once, sources }. subject: see turnNoteSubject, or nothing.
function turnNote(text, event, subject) {
  const value = String(text || '').trim();
  return value ? { id: turnNoteId(value), text: value, event: !!event, ...(event || {}), ...(subject ? { subject } : {}) } : null;
}
const TURN_NOTE_SUBJECTS = [['language', /^<response-language-policy>/], ['permission', /^(?:权限：|Permission: )/],
  ['capabilities', /^(?:当前能力：|Current capabilities: )/], ['folder', /^(?:工作目录：|Current working directory: )/]];
const turnNoteSubject = text => TURN_NOTE_SUBJECTS.find(([, start]) => start.test(String(text || '').trim()))?.[0] || '';
const TURN_NOTE_REPLACES = '[Updated. This replaces the earlier note on the same subject. Follow only this one.]';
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
  const subjects = new Set([...now.values()].map(n => n.subject));
  for (const [id, n] of texts) if (n.scope && n.scope !== scope || n.once && n.once !== turn || n.subject && !subjects.has(n.subject) || valid && !valid(n)) texts.delete(id);
  for (const n of now.values()) if (n.event || n.subject && n.text.length <= TURN_NOTE_KEEP_CHARS) texts.set(n.id, n);
  const paired = history.length === view.length;
  const seen = new Set();
  const out = view.slice();
  const known = id => now.get(id) || texts.get(id);
  const latest = new Map();   // subject -> id of the newest note about it so far
  const render = id => {
    const note = known(id), replaces = note.subject && latest.has(note.subject);
    if (note.subject) latest.set(note.subject, id);
    return replaces ? TURN_NOTE_REPLACES + '\n' + note.text : note.text;
  };
  const attach = (i, ids) => {
    if (!ids.length) return;
    const box = [out[i]];
    append(box, ids.map(render).join('\n'));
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
    // So is a state that is switched back: the newest note on a subject is the one in force.
    const fresh = [...now.keys()].filter(id => !seen.has(id) || now.get(id).scope && id !== lastScoped
      || now.get(id).subject && id !== latest.get(now.get(id).subject));
    attach(at, fresh); store(at, fresh);
  }
  return out;
}
