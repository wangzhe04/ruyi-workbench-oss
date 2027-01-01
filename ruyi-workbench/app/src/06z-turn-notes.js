// Turn notes. A turn sends short notes next to the user's message: capabilities, policies, indexes, memory.
// They used to move to the newest message each turn, so the previous one changed and the provider had to read the
// whole last turn again at full price. Now a note stays with the message it was first sent with, and a later turn
// only adds what is new.
//   state   valid while the current turn still has it. If it is gone or changed, the old text is taken out for good.
//           A state with a subject (language, permission, capabilities, folder, task ledger ...) may stay where it was sent when it
//           changes: the new text follows further down and says that it replaces the old one. Taking the old one out
//           would make the provider read everything behind it again at full price. Texts that must not be sent any
//           more (skills that were switched off, a mode that ended) have no subject.
//   event   belongs to its message, like the result of a memory check. Later ones add to it. It leaves when its scope
//           (the selection it was made for) is another one, when its sources changed, or after its turn if once is set.
// Another service or model takes some notes elsewhere (Claude has the rules in its system prompt) or not at all (a model that sees no pictures).
// What the rows carried for the one before waits on them under its name (meta.turnNotesOf) and is put back when the user returns to it:
// its provider still knows the conversation as it was, and a first message that has changed is read again with everything behind it.
// The history row keeps ids only. Memory excerpts stay in memory, never in the session file. The other texts (policies,
// states) are saved with the session (02 setSessionPrefixCache): without them the first message after a restart was sent without its old notes,
// and the provider read the whole session again at full price. After a restart unknown texts are left out.
const TURN_NOTE_SESSIONS = 100;
const TURN_NOTE_KEEP_CHARS = 2000;   // a longer one costs more in every later request than it saves
const TURN_NOTE_SUBJECT_CHARS = 6000;   // states change rarely; a longer one (a very full scratchpad) leaves its old place when it changes
const turnNoteTexts = new Map();
function turnNoteId(text) { return require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 16); }
// event: false, or { scope, once, sources }. subject: see turnNoteSubject, or nothing.
function turnNote(text, event, subject) {
  const value = String(text || '').trim();
  return value ? { id: turnNoteId(value), text: value, event: !!event, ...(event || {}), ...(subject ? { subject } : {}) } : null;
}
const TURN_NOTE_SUBJECTS = [['language', /^<response-language-policy>/], ['permission', /^(?:权限：|Permission: )/],
  ['capabilities', /^(?:当前能力：|Current capabilities: )/], ['folder', /^(?:工作目录：|Current working directory: )/], ['second folder', /^(?:附加文件夹：|Additional folder: |第二个文件夹：|Second folder: )/],
  ['scratchpad', /^<session-scratchpad>/], ['recovery', /^\[Ruyi recovery index/], ['notes', /^\[Ruyi session notes/],
  ['mission', /^<mission-ledger>/], ['playbooks', /^[^<]*<playbook-index>/]];
const turnNoteSubject = text => TURN_NOTE_SUBJECTS.find(([, start]) => start.test(String(text || '').trim()))?.[0] || '';
const TURN_NOTE_REPLACES = '[Updated. This replaces the earlier note on the same subject. Follow only this one.]';
const turnNoteIds = row => row && row.role === 'user' && Array.isArray(row.meta && row.meta.turnNotes) ? row.meta.turnNotes : [];

// Copies the saved texts into memory once per process, and back into the session after a request was built.
// Notes with sources quote memories, notes with once end with their turn: neither is saved.
function restoreTurnNotes(session) {
  const saved = session.prefixCache.notes;
  if (turnNoteTexts.has(session.id) || !Array.isArray(saved)) return;
  turnNoteTexts.set(session.id, new Map(saved.filter(n => typeof n?.text === 'string' && n.id === turnNoteId(n.text) && !n.sources).map(n => [n.id, n])));
}
function saveTurnNotes(session) {
  const used = new Set(session.providerHistory.flatMap(turnNoteIds));
  session.prefixCache.notes = [...(turnNoteTexts.get(session.id) || new Map()).values()].filter(n => used.has(n.id) && !n.sources && !n.once);
}

// Takes out event notes whose sources (memory files, relations) are no longer what was quoted.
async function dropStaleTurnNotes(sessionId, current) {
  const texts = turnNoteTexts.get(sessionId);
  for (const [id, n] of [...(texts || [])]) if (n.sources && !await current(n.sources)) texts.delete(id);
}

// What those quote that older messages can still carry.
const keptTurnNoteEntries = sessionId => [...(turnNoteTexts.get(sessionId)?.values() || [])].flatMap(n => n.sources?.entries || []);

// Event notes that older messages still carry, for the size estimate. counted: text that is in the estimate already.
// now: the notes of this turn. They are cut and joined in another way than the prompt they come from, so compare with both.
function keptTurnNotesText(sessionId, history, counted, now = []) {
  const texts = turnNoteTexts.get(sessionId);
  if (!texts) return '';
  counted = [counted, ...now.map(n => n?.text)].join('\n');
  return history.flatMap(turnNoteIds).map(id => texts.get(id)?.text).filter(t => t && !counted.includes(t)).join('\n');
}

// Fills in the notes of every user row. history: the rows as stored. view: what will be sent, same order.
// Returns rows with their notes, and stores the ids of the notes that belong to the row at index `at`.
// valid(note) is a last synchronous check. append(rows, text) puts a text behind the last user row of rows
// (10 appendPromptToLastUserMessage).
// route: whom this request goes to. was: whom the last one went to.
function placeTurnNotes({ sessionId, history, view, at, notes, scope, turn, valid, append, route, was }) {
  const now = new Map(notes.filter(Boolean).map(n => [n.id, n]));
  let texts = turnNoteTexts.get(sessionId);
  if (!texts) texts = new Map();
  turnNoteTexts.delete(sessionId); turnNoteTexts.set(sessionId, texts);
  while (turnNoteTexts.size > TURN_NOTE_SESSIONS) turnNoteTexts.delete(turnNoteTexts.keys().next().value);
  const subjects = new Set([...now.values()].map(n => n.subject));
  for (const [id, n] of texts) if (n.scope && n.scope !== scope || n.once && n.once !== turn || n.subject && !subjects.has(n.subject) || valid && !valid(n)) texts.delete(id);
  for (const n of now.values()) if (n.event || n.subject && n.text.length <= TURN_NOTE_SUBJECT_CHARS) texts.set(n.id, n);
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
  const moved = paired && !!route && !!was && route !== was;
  const comeBack = row => {
    const ids = turnNoteIds(row), of = row?.meta?.turnNotesOf || {}, back = of[route] || ids;
    if (ids.length || of[route]) row.meta = { ...row.meta, turnNotesOf: Object.fromEntries([[was, ids], ...Object.entries(of).filter(([key]) => key !== was && key !== route)].slice(0, 6)) };
    return back.filter(id => !seen.has(id) || known(id)?.subject || known(id)?.event);   // a rule that stands further up again is not said twice
  };
  let lastScoped = '';
  for (let i = 0; i < view.length && i < at; i += 1) {
    const live = (moved ? comeBack(history[i]) : turnNoteIds(paired ? history[i] : view[i])).filter(known);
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

// What other threads have changed in the folder (03aa hear) stays with the message behind which it was first sent, the last one then: of the user, or the
// result of a tool. Every later request then begins like the one before: the provider goes on reading from its cache, the thinking stays valid (09), and
// the model still knows of it. It stands beside the text of the message (meta), which nobody else has to know, and goes with it when the
// history is summarised. false: the last message is none of these; the next request asks again.
function keepFolderNews(history, text, row = history.at(-1)) {
  if (!(row?.role === 'tool' && typeof row.content === 'string' || row?.role === 'user' && (typeof row.content === 'string' || Array.isArray(row.content)))) return false;
  row.meta = { ...row.meta, folderNews: [...folderNewsOf(row), text] };
  return true;
}
const folderNewsOf = row => Array.isArray(row?.meta?.folderNews) ? row.meta.folderNews : [];
// Group grants live only in this process. Save an id with the row, never a path that could be replayed without its grant.
const workspaceNewsBySession = new Map();
const workspaceNewsKey = session => session.id && JSON.stringify([session.id, session.createdAt, session.cwd]);
function workspaceNewsFor(session) {
  const key = workspaceNewsKey(session);
  const kept = workspaceNewsBySession.get(key) || new Map(), pending = new Map();
  if (key) {
    workspaceNewsBySession.delete(key); workspaceNewsBySession.set(key, kept);
    if (workspaceNewsBySession.size > TURN_NOTE_SESSIONS) workspaceNewsBySession.delete(workspaceNewsBySession.keys().next().value);
  }
  return {
    keep: (update, text) => {
      for (const news of update.notices || [{ text, assert: update.assert }]) {
        const id = require('node:crypto').randomUUID();
        kept.set(id, news); pending.set(id, session.providerHistory.at(-1)?.tool_call_id);
      }
      update.done?.();
    },
    send: async (mediaGuard, send) => {
      if (!kept.size) return send(undefined, mediaGuard);
      const history = session.providerHistory, ids = new Set(history.flatMap(folderNewsOf).map(n => n?.workspace));
      for (const [id, news] of kept) if (!ids.has(id)) {
        if (!pending.has(id)) { kept.delete(id); continue; }
        // A restored checkpoint can still have the tool result. A summary replaces it.
        const call = pending.get(id), row = call ? history.findLast(m => m?.role === 'tool' && m.tool_call_id === call) : undefined;
        keepFolderNews(history, { workspace: id, chars: news.text.length }, row);
      }
      for (;;) {
        const checked = new Set(), expired = Error('workspace notice expired before dispatch');
        const read = id => {
          const news = kept.get(id);
          if (!news) return '';
          try { news.assert?.(); checked.add(id); return news.text; }
          catch {
            kept.delete(id); pending.delete(id);
            for (const row of history) if (folderNewsOf(row).some(n => n?.workspace === id)) row.meta.folderNews = folderNewsOf(row).filter(n => n?.workspace !== id);
            return '';
          }
        };
        const guard = kept.size ? () => { mediaGuard?.(); for (const id of checked) if (!read(id)) throw expired; } : mediaGuard;
        try {
          const answer = await send(read, guard);
          if (!answer?.httpError && !answer?.transportError) for (const id of checked) pending.delete(id);
          return answer;
        } catch (error) { if (error !== expired) throw error; }
      }
    },
  };
}
// The news of one turn (09). ask: 03aa hear.
//   hear  as soon as the last message is complete, before it is saved
//   now   before each request, until one was answered (sent). A summary may have taken the place of that message before the model had read it: then the
//         line goes onto the last one. And the protection may know more by now than when it checked the line: then it is asked anew.
function folderNewsOfTurn(session, ask) {
  let news = null;
  const rowOf = () => session.providerHistory.find(row => folderNewsOf(row).includes(news.text));
  const turn = {
    async hear() { const heard = await ask(); news = heard && keepFolderNews(session.providerHistory, heard.text) ? heard : null; news?.done(); },
    async now() {
      if (!news) return null;
      const row = rowOf();
      try { news.assert(); if (!row) keepFolderNews(session.providerHistory, news.text); }
      catch { if (row) row.meta = { ...row.meta, folderNews: folderNewsOf(row).filter(text => text !== news.text) }; news.again(); await turn.hear(); }
      return news;
    },
    sent(answer) { if (!answer?.httpError && !answer?.transportError) news = null; return answer; },
  };
  return turn;
}
// view: what will be sent of the history, row for row. Copies where something is added.
function showFolderNews(view, history, read) {
  if (view.length !== history.length) return view;
  return view.map((message, i) => folderNewsOf(history[i]).map(n => typeof n === 'string' ? n : read?.(n?.workspace)).filter(Boolean)
    .reduce((row, text) => typeof row?.content === 'string' ? { ...row, content: row.content + '\n\n' + text }
    : Array.isArray(row?.content) ? { ...row, content: [...row.content, { type: 'text', text }] } : row, message));
}
