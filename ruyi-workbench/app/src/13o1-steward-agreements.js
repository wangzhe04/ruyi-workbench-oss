// What was agreed between the person and the steward, in one list (3.4; plan 170, item 6): lasting wishes, threads that are to be left alone, what
// the steward has promised, what is not finished. It goes along with every request of the steward (13o), so it does not hang on a summary of the
// talk or on the memory of a model. The person sees it on the page of the steward and takes entries off it.
//
// Who may write an entry
//   wish, hold    the person alone. The entry IS the person's own words, copied out of a message that he sent to the steward; the program looks them up
//                 there. A wish is his whole message: half of "never send it" is "send it", and nobody has to judge which half. Only out of a message
//                 that is too long for the list a part is taken, in whole sentences. A hold is the sentence that names that thread, in full or in part.
//                 Nothing from a web page, a file, a notice of the inbox or another thread can get in as if he had said it. What the steward adds in
//                 its own words stands beside it, marked as its own, and not at all in a turn that has read something from outside.
//                 What stands is never replaced: said again it may last longer, and a wish in other words is a row of its own.
//   promise, open the steward, about itself. Not in a turn that has read something from outside: a page could have dictated it.
//   An entry never permits anything: rights, answers and approvals go their own ways (13j, 13p1) and none of them reads this list.
// How it ends
//   The program does not judge what he means. A mistake may cost him a press, never a thread that is sent on, never a wish that is gone.
//   a wish: on its day, or by his press. No sentence ends it.
//   a hold: on its day, by his press, or by a message that is nothing but the name of the thread and a plain permission (stewardLetsGo).
//      The program ends the hold for such a message by itself (stewardAgreementsHeard), whatever the steward does.
//   For everything else the entry stays and he gets a button in the talk (stewardAgreementStays); the page "What we agreed" can do it as well.
//   A later day is taken from a sentence, because it only holds longer; an earlier one is his press, too.
//   Whatever was noted, changed or ended stands in a line under the answer (13q), with the name of the thread and the day.
//   a promise or something open: the steward ends it when it is done, or the person takes it off. What the person took off is not written back.
// The day
//   stands as the clock on the wall shows it, without a time zone: "before Friday" is Friday where the computer is, also after a journey. Whether
//   it is over is worked out each time and never written down: a clock that ran ahead for an hour ends nothing. When the day of a hold, a promise
//   or something open has come, the steward is woken for it once.
// A hold is kept by the program: nothing that the steward does by itself reaches that thread (13g for every tool, 13p for its own round, 13t and 13s
//   for scheduled tasks), and it says which sentence held it back. The person is never held back: neither in the thread nor with a button.
// The sentence said while handing a thread over (stewardWatchNote, in the head of the thread) shows up as one line here and is stored only there.
//
// 3.3 does not know this file and leaves it alone: it does not hold a thread back and does not show the list. Coming back to 3.4 finds it as it was.
const STEWARD_AGREEMENTS_FILE = 'agreements-v1.json';
const STEWARD_AGREEMENT_KINDS = Object.freeze(['wish', 'hold', 'promise', 'open']);
const stewardAgreementIsPersons = kind => kind === 'wish' || kind === 'hold';
// Everything that is in force goes along each time, so the room is limited when it is written and nothing is left out afterwards. The three do not take
// room from each other: neither promises of the steward nor many wishes of the person may keep a thread from being held.
const STEWARD_AGREEMENT_ROOM = Object.freeze({ wish: { rows: 20, chars: 2000 }, hold: { rows: 40, chars: 4000 }, steward: { rows: 12, chars: 1000 } });
const stewardAgreementRoom = kind => stewardAgreementIsPersons(kind) ? kind : 'steward';
const STEWARD_AGREEMENT_CHARS = 200, STEWARD_AGREEMENTS_ENDED = 40, STEWARD_AGREEMENT_OVER_MS = 3 * 24 * 60 * 60 * 1000;
const STEWARD_SENTENCE_END_RE = /[。！？\n]|[!?](?=\s)|(?<!\b(?:[Mm]rs?|[MmDd][rs]|[Nn]o|[Ss]t|vs|e\.g|i\.e|etc))\.(?=\s+[^\p{Ll}\s])/gu;   // "e.g. the quotation" goes on: too much of a sentence is right, too little is not
const STEWARD_ASKS_RE = /[?？]|[吗么呢]\s*$|(\p{Script=Han})[不没]\1/u;   // "能不能", "会不会"
// A plain permission, "#" standing for the name of the thread, and the few words that change nothing beside it. Short on purpose: what is missing here
// costs him one press.
const STEWARD_GO_RE = /^(?:可以(?:动|继续|开始|接着做)了?|(?:继续|接着做|放开|开始|动)吧)$/;
const STEWARD_GO_EN_RE = /^(?:#(?: can| may)? (?:go on|go ahead|continue|carry on)|(?:you (?:can|may) )?(?:go on with|go ahead with|carry on with|continue(?: with)?) #)$/;
const STEWARD_GO_FILLER_RE = /那就|那条|这条|那|请|你|现在|线程|\b(?:please|now|the|thread)\b/g, STEWARD_GO_YES_RE = /^(?:好的|好了|好|(?:ok(?:ay)?|yes)\b)/;   // a "yes" only at the very beginning: "the quotation is done, go on" is about something else
const STEWARD_GO_HINT_RE = /可以|吧|\b(?:go\s+(?:on|ahead)|continue|carry\s+on)\b/i;           // every permission above holds one of these
const STEWARD_HOLD_TOOLS = new Set(['steward_thread_continue', 'steward_thread_note', 'steward_thread_permission', 'steward_thread_workspace',
  'steward_thread_prioritize', 'steward_thread_stop', 'steward_decide', 'steward_run_action', 'steward_skill_toggle']);

function stewardWallTime(ms) {
  const at = new Date(ms), two = value => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
}
// '' = no end; null = cannot be read as a day. "2026-12-31" is the beginning of that day.
function stewardAgreementUntil(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return '';
  const wall = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?)?$/.exec(text);
  if (wall) {
    const ms = new Date(`${wall[1]}T${wall[2] || '00:00'}`).getTime();
    return Number.isFinite(ms) && stewardWallTime(ms).startsWith(wall[1]) ? stewardWallTime(ms) : null;   // there is no 30 February
  }
  const ms = /^\d{4}-\d\d-\d\dT\d\d:\d\d\S*(?:Z|[+-]\d\d:?\d\d)$/i.test(text) ? Date.parse(text) : NaN;
  return Number.isFinite(ms) ? stewardWallTime(ms) : null;
}
const stewardAgreementOver = (entry, now = Date.now()) => Boolean(entry.until) && new Date(entry.until).getTime() <= now;
const stewardAgreementHolds = (entry, now) => entry.state === 'on' && !stewardAgreementOver(entry, now);
const stewardAgreementLastSaid = entry => entry.againAt || entry.saidAt;   // the words are those of the first time, the order of events goes by the last

function stewardAgreementsClean(value) {
  const text = (raw, max) => sessionTextPrefix(String(raw == null ? '' : raw).trim(), max), seen = new Set();
  const entries = (Array.isArray(value.entries) ? value.entries : []).filter(row => row && typeof row === 'object' && /^agr_[\w-]{4,60}$/.test(row.id) && !seen.has(row.id) && seen.add(row.id)
    && STEWARD_AGREEMENT_KINDS.includes(row.kind) && ['on', 'done', 'removed'].includes(row.state) && String(row.text || '').trim() && (row.kind !== 'hold' || safeSessionId(row.sessionId)))
    .map(row => ({ id: row.id, kind: row.kind, text: text(row.text, STEWARD_AGREEMENT_CHARS + 2), note: text(row.note, STEWARD_AGREEMENT_CHARS), sessionId: safeSessionId(row.sessionId) || '',
      until: stewardAgreementUntil(row.until) || '', saidAt: text(row.saidAt, 40), at: text(row.at, 40), state: row.state, ...(row.kind === 'wish' && Array.isArray(row.holds) && row.holds.length ? { holds: row.holds.map(sid => safeSessionId(sid)).filter(Boolean).slice(0, 40) } : {}), ...(row.againAt ? { againAt: text(row.againAt, 40) } : {}),
      ...(row.state === 'on' ? {} : { endedAt: text(row.endedAt, 40) }), ...(row.toldAt ? { toldAt: text(row.toldAt, 40) } : {}) }));
  return { entries };
}
const stewardAgreementStore = DurableJsonStore.create({
  id: 'steward-agreements', file: () => path.join(stewardDir(), STEWARD_AGREEMENTS_FILE), schemaVersion: 1,
  strictRead: true, quarantine: false,                     // held for a moment by another program is not the same as empty: see stewardAgreementsRead
  defaultValue: () => ({ schema: 1, entries: [] }), sanitize: stewardAgreementsClean,
});
const stewardAgreementChain = new Map();
let stewardAgreementsAnew = null;
// Throws while another program holds the file. A damaged file is kept beside it and the list begins again - with an entry that says so, because
// whoever relied on it has to hear that it is gone.
async function stewardAgreementsRead() {
  for (let attempt = 0; ; attempt++) {
    try { return (await stewardAgreementStore.read()).entries; }
    catch (error) {
      if (error instanceof SyntaxError || String(error && error.code || '').startsWith('EDURABLE_')) { await (stewardAgreementsAnew ??= stewardAgreementsBeginAgain().finally(() => { stewardAgreementsAnew = null; })); continue; }
      if (attempt >= 3 || !STORAGE_READ_TRANSIENT.has(String(error && error.code))) throw storageFailure('storage.read_failed', STEWARD_AGREEMENTS_FILE, error);
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
}
async function stewardAgreementsBeginAgain() {
  const config = await readConfig().catch(() => ({})), file = path.join(stewardDir(), STEWARD_AGREEMENTS_FILE);
  await keepDamagedCopy(file);                             // no copy, no new list
  logEvent({ kind: 'steward_agreements_damaged' });
  await stewardAgreementStore.write({ schema: 1, entries: [{ id: makeId('agr'), kind: 'open', state: 'on', at: nowIso(),
    text: stewardSpeaksEnglish(config) ? 'This list was damaged and began again. Ask the person what still counts. A copy of the old file is kept.' : '这张清单坏了，已经重新开始。要问用户哪些还算数。旧文件留了一份。' }] });
}
// One change at a time: read, change a copy, write. `work` gives back { result, keep: false } when nothing is to be written.
function stewardAgreementsChange(work) {
  return runKeyedChain(stewardAgreementChain, 'agreements', async () => {
    const entries = structuredClone(await stewardAgreementsRead()), out = await work(entries, Date.now());
    if (out.keep === false) return out.result;
    // Ended entries are cut by their number, not by their age: a clock that is wrong for a moment deletes nothing.
    const over = entries.filter(row => row.state === 'on' && stewardAgreementIsPersons(row.kind) && stewardAgreementOver(row)).sort((a, b) => b.until.localeCompare(a.until)).slice(STEWARD_AGREEMENT_ROOM.hold.rows);
    const ended = entries.filter(row => row.state !== 'on').sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))).slice(STEWARD_AGREEMENTS_ENDED), gone = new Set([...over, ...ended]);
    let saved;
    try { saved = await stewardAgreementStore.write({ schema: 1, entries: entries.filter(row => !gone.has(row)) }); }
    catch (error) { stewardAgreementStore.invalidate(); throw error; }   // what is not on the disk does not count: the next reading takes the file
    // A release and its recovery can land in consecutive batches.
    const pending = new Set();
    for (const row of saved.entries) {
      const asked = stewardAgreementPending(row);
      if (!asked || (row.state !== 'on' && row.kind !== 'hold')) continue;
      if (row.toldAt) asked.told = true;
      if (row.toldAt ? asked.recovery : !asked.told) pending.add(row.id);
    }
    for (const id of stewardAgreementsAsked.keys()) if (!pending.has(id)) stewardAgreementsAsked.delete(id);
    return out.result;
  });
}

// ── words ──
const stewardAgreementWhen = (until, english) => `${until.slice(0, 10)} ${until.slice(11)}${english ? ` (${'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[new Date(until).getDay()]})` : `（周${'日一二三四五六'[new Date(until).getDay()]}）`}`;
const stewardAgreementSaid = entry => { const at = Date.parse(entry.saidAt); return Number.isFinite(at) ? localTurnTimeParts(at).stamp : ''; };
async function stewardAgreementLine(entry, english) {
  const words = stewardSanitizeText(entry.text), title = entry.sessionId ? stewardSanitizeText(await stewardDisplayTitleOf(entry.sessionId)) : '';
  const who = entry.sessionId ? (title ? (english ? `thread "${title}" (${entry.sessionId})` : `线程「${title}」(${entry.sessionId})`) : english ? `a thread that is no longer there (${entry.sessionId})` : `一条已经不在的线程(${entry.sessionId})`) : '';
  const said = stewardAgreementSaid(entry), until = entry.until ? stewardAgreementWhen(entry.until, english) : '', note = entry.note ? (english ? ` My note: ${stewardSanitizeText(entry.note)}` : ` 我的注：${stewardSanitizeText(entry.note)}`) : '';
  if (english) return `- [${entry.id}] ` + {
    wish: () => `The person wants${who ? ` for ${who}` : ''} (said ${said}): "${words}"${until ? `, until ${until}` : ''}.`,
    hold: () => `Leave alone: ${who}. The person said (${said}): "${words}"${until ? `. Ends ${until}` : '. No end was given: until the person says so'}.`,
    promise: () => `I promised: ${words}${who ? ` [${who}]` : ''}${until ? `. Due ${until}` : ''}.`, open: () => `Not finished: ${words}${who ? ` [${who}]` : ''}${until ? `. Look at it ${until}` : ''}.` }[entry.kind]() + note;
  return `- [${entry.id}] ` + {
    wish: () => `用户的要求${who ? `，只管${who}` : ''}（${said} 说的）：「${words}」${until ? `，到 ${until} 为止` : ''}。`,
    hold: () => `先别动${who}。用户 ${said} 说的：「${words}」${until ? `，到 ${until} 为止` : '。他没说到什么时候，等他说可以动了再动'}。`,
    promise: () => `我答应过用户：${words}${who ? `［${who}］` : ''}${until ? `，到期 ${until}` : ''}。`, open: () => `还没完的事：${words}${who ? `［${who}］` : ''}${until ? `，${until} 再看` : ''}。` }[entry.kind]() + note;
}
// A wish is his whole message, and that may say "leave this thread alone" as well (`holds`: the threads). Once such a thread is free, this part no longer
// counts, and the row has to say so: his words stay as they are. Gives back the titles; '' = the thread is not there any more.
const stewardWishFreed = (entry, entries, now) => Promise.all((entry.holds || []).filter(sid => !entries.some(one => one.kind === 'hold' && one.sessionId === sid && stewardAgreementHolds(one, now))).map(async sid => stewardSanitizeText(await stewardDisplayTitleOf(sid))));
const stewardFreedLine = (titles, english) => !titles.length ? '' : english ? ` It also says to leave ${titles.map(title => title ? `thread "${title}"` : 'a thread that is no longer there').join(', ')} alone: that is over and no longer counts, the rest does.`
  : ` 里面说的先别动${titles.map(title => title ? `线程「${title}」` : '一条已经不在的线程').join('、')}已经过去，不再算数，别的照旧。`;
const stewardHoldNamed = (title, english) => english ? `leave ${title ? `thread "${title}"` : 'a thread that is no longer there'} alone` : `先别动${title ? `线程「${title}」` : '一条已经不在的线程'}`;
// The part of each request. rows: the threads of the overview (13o), whose handing-over sentence is a line of the list. Nothing agreed = not a word.
async function stewardAgreementsBlock(config, rows = []) {
  const english = stewardSpeaksEnglish(config), now = Date.now(), lines = [];
  let entries;
  try { entries = await stewardAgreementsRead(); }
  catch { entries = []; lines.push(english ? '- The list cannot be read at the moment. Until it can, touch no thread by yourself and tell the person.' : '- 这张清单这一刻读不出来。读得出来之前，不要自己去动任何线程，并告诉用户。'); }
  const list = async some => Promise.all(some.map(async entry => await stewardAgreementLine(entry, english) + stewardFreedLine(await stewardWishFreed(entry, entries, now), english)));
  lines.push(...await list(entries.filter(entry => stewardAgreementHolds(entry, now))));
  for (const row of rows) if (row.watchNote) lines.push(english
    ? `- Thread "${stewardSanitizeText(row.displayTitle)}" (${row.sessionId}), said when it was handed to me: "${stewardSanitizeText(row.watchNote)}"`
    : `- 线程「${stewardSanitizeText(row.displayTitle)}」(${row.sessionId})，交给我盯的时候说的：「${stewardSanitizeText(row.watchNote)}」`);
  // A wish or a hold that has run out simply counts no longer; a promise that has run out is still a promise.
  const over = await list(entries.filter(entry => entry.state === 'on' && stewardAgreementOver(entry, now) && (!stewardAgreementIsPersons(entry.kind) || now - new Date(entry.until).getTime() < STEWARD_AGREEMENT_OVER_MS)));
  // A hold is called by its thread and not by his sentence: the same sentence may stand above as a wish that counts.
  const taken = await Promise.all(entries.filter(entry => entry.state === 'removed').sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))).slice(0, 8)
    .map(async entry => `- ${entry.kind === 'hold' ? stewardHoldNamed(stewardSanitizeText(await stewardDisplayTitleOf(entry.sessionId)), english) : sessionTextPrefix(stewardSanitizeText(entry.text), 60)}`));
  const parts = [];
  if (lines.length) parts.push(english ? 'What was agreed (read anew at every wake; where older talk says something else, this counts. A line about a thread is for that thread only. What the person says now comes first. What was to be done only once and is done is not done again. These are agreements, not permissions):'
    : '说好的事（每次唤醒都重新取，和更早的对话不一致时以这里为准。写明线程的只管那条线程。用户刚说的话优先。里面只要做一次的事，做过了就不再做。这些是约定，不是授权）：', ...lines);
  if (over.length) parts.push(english ? 'Their time has come (a wish and "leave alone" no longer count; what I promised or left open: do it now or say honestly that it is not done. Then end the entry with steward_agreement):'
    : '时间到了的（要求和「先别动」不再算数；答应过的、没完的，现在就办，或者如实说没办成。然后用 steward_agreement 收掉这一条）：', ...over);
  if (taken.length) parts.push(english ? 'The person took these off the list (they no longer count; do not write them back):' : '用户从清单上拿掉的（不再算数，也不要写回来）：', ...taken);
  return parts.join('\n');
}

// ── what his words say ──
const stewardPlain = value => stewardFoldWs(String(value || '').normalize('NFKC').toLowerCase());
// A name stands in a sentence as itself: "test" is not in "latest".
const stewardFind = (text, name) => !name || !text.includes(name) ? [] : [...text.matchAll(new RegExp((/^\w/.test(name) ? '\\b' : '') + escapeRegexLiteral(name) + (/\w$/.test(name) ? '\\b' : ''), 'g'))].map(hit => hit.index);
const stewardWithout = (text, names) => { const out = text.split(''); for (const name of names) for (const at of stewardFind(text, name)) out.fill(' ', at, at + name.length); return out.join(''); };
// "HR" is a name; a single letter, "this thread" and "unnamed thread" are none. A part of a name: a word of it, two letters when they are capitals.
const stewardIsName = name => name.length > 1 && [...stewardMemoryTerms(name)].some(term => !STEWARD_COMMON_TERMS.has(term));
const stewardNameParts = raw => [...stewardNamedTerms(raw), ...(raw.normalize('NFKC').match(/\b[A-Z][A-Z\d]\b/g) || []).map(term => term.toLowerCase())];
// This thread and the others. `name` stands on the screen; `title` is what the thread was called before, often his first message.
async function stewardThreadNames(sessionId, config, sessions = null) {
  const head = await stewardReadSessionHead(sessionId), row = (name, title) => ({ name: stewardPlain(name), title: stewardPlain(title), words: `${name} ${title || ''}` });
  return { own: head ? row(stewardThreadDisplayTitle(head, config), head.title) : row('', ''), others: (sessions || await listSessions()).filter(meta => meta.id !== sessionId && meta.kind !== 'steward').map(meta => row(sessionDisplayTitle(meta), meta.title)) };
}
// He names this thread when its name or a part of it stands in the sentence. Full names of other threads are taken out first ("report layout" is not
// "report"); beyond that no other thread is compared: one hold too many costs a press, one too few sends a thread on.
function stewardNamesThread(words, { own, others }) {
  const text = stewardPlain(words), names = others.map(other => other.name).filter(name => name !== own.name && stewardIsName(name));
  if (stewardIsName(own.name) && stewardFind(stewardWithout(text, names.filter(name => name.includes(own.name))), own.name).length) return true;
  const mine = stewardPlain(own.words), said = stewardMemoryTerms(stewardWithout(text, names.filter(name => !mine.includes(name))));   // "monthly report" is a part of "monthly report layout", also when a thread is called so
  return stewardNameParts(own.words).some(term => said.has(term));
}
// Does he let go? Only when his whole message is the name of the thread and a plain permission. Another thread of the same or a longer name: not clear.
function stewardLetsGo(content, { own, others }) {
  const text = stewardPlain(content);
  return [own.name, own.title].some(name => {
    if (!stewardIsName(name) || !text.includes(name) || others.some(other => [other.name, name === own.name ? '' : other.title].some(one => one.includes(name) && text.includes(one)))) return false;
    const rest = text.replace(name, ' # ').replace(/[,.;:!。、~"'“”‘’「」『』《》]/g, ' ').trim().replace(STEWARD_GO_YES_RE, ' ').replace(STEWARD_GO_FILLER_RE, ' ').replace(/ +/g, ' ').trim();
    return STEWARD_GO_RE.test(rest.replace('#', '').replace(/ /g, '')) || STEWARD_GO_EN_RE.test(rest);
  });
}
async function stewardHearsGo(ctx, sessionId, config) {
  const row = await stewardSpokenRow(ctx);
  return Boolean(row) && !row.attachments?.length && stewardLetsGo(row.content, await stewardThreadNames(sessionId, config));
}
// The whole sentence around what was quoted, the last one when he said it twice.
function stewardSentenceOf(content, quote) {
  const flat = String(content).trim().replace(/\s+/g, gap => gap.includes('\n') ? '\n' : ' ');
  const hit = [...flat.matchAll(new RegExp(stewardFoldWs(quote).split(' ').map(escapeRegexLiteral).join('\\s+'), 'g'))].at(-1), at = hit ? hit.index : 0;
  const ends = [0, ...[...flat.matchAll(STEWARD_SENTENCE_END_RE)].map(end => end.index + 1), flat.length];
  return stewardFoldWs(flat.slice(ends.findLast(end => end <= at), ends.find(end => end >= at + (hit ? hit[0].length : 1)) ?? flat.length)).replace(/[。.]$/, '');
}

// ── the program keeps "leave that thread alone" ──
async function stewardHoldOf(sessionId) {
  const now = Date.now(), sid = safeSessionId(sessionId);
  return sid ? (await stewardAgreementsRead()).find(entry => entry.kind === 'hold' && entry.sessionId === sid && stewardAgreementHolds(entry, now)) || null : null;
}
// '' = free. While the list cannot be read nobody knows, and then the steward leaves its hands off.
const STEWARD_HOLD_UNREAD = '说好的事那张清单这一刻读不出来，不知道这条线程能不能动', stewardHoldNeed = why => why === STEWARD_HOLD_UNREAD ? 'agreed_unread' : 'agreed_hold';
async function stewardHoldReason(sessionId) {
  let held;
  try { held = await stewardHoldOf(sessionId); } catch { return STEWARD_HOLD_UNREAD; }
  return held ? `说好了先别动这条线程（用户 ${stewardAgreementSaid(held)} 说「${stewardSanitizeText(held.text)}」${held.until ? `，到 ${stewardAgreementWhen(held.until, false)} 为止` : '，没说到什么时候'}）` : '';
}
// Every tool of the steward passes here (13g). Free are the button that the person presses, and a message of his that is nothing but the permission. In
// his own turn stopping and refusing are free as well: "stop everything" must not wait for a name.
async function stewardHoldStops(tool, args, ctx, config) {
  if (!STEWARD_HOLD_TOOLS.has(tool) || ctx?.probe === true || ctx?.userPressed === true) return null;   // probe: would the button work (13p)
  const sessionId = safeSessionId(tool === 'steward_decide' ? args?.missionId : args?.sessionId), action = String(args?.action || '');
  if (!sessionId || (tool === 'steward_thread_permission' && typeof args.capabilities?.watch === 'boolean')) return null;
  const why = await stewardHoldReason(sessionId);
  if (!why) return null;
  // unread: nobody has seen a hold. So nothing says that he has spoken of this thread, and a round in which this happened is not one that found
  // everything as it was agreed (13q stewardFoldQuietRound).
  const present = stewardUserDirected(ctx), reason = stewardHoldNeed(why), unread = reason === 'agreed_unread';
  if (present) {
    if (['steward_thread_stop', 'steward_thread_prioritize'].includes(tool) || (['steward_decide', 'steward_run_action'].includes(tool) && ['deny', 'reject', 'pause', 'stop'].includes(action))) return null;
    if (await stewardHearsGo(ctx, sessionId, config)) return null;
  }
  return stewardFail('propose_required', why + (present ? (unread ? '' : '。他整条消息就是一句「线程名 + 可以动了」才算放开') + '。这一步的按钮已经放在这条回复下面，按一下只做这一步。不要重试'
    : unread ? '。这一步先不做，不要重试' : '。这一步先不做，要紧的话作为按钮交给用户，并说清是哪句话拦着的。不要重试'), { reason, sessionId, ...(present ? { button: [sessionId, args.interventionId].join(' ') } : {}) });
}
// A hold is over (its day came, or it was ended). Nobody else comes back to a thread that stopped unfinished in the meantime.
// The overview does not know it any more either when it has been quiet for more than a day.
async function stewardLookAgain(sessionId) {
  if ((await readConfig()).stewardEnabledV1 !== true) throw Object.assign(new Error('steward.disabled'), { code: 'steward.disabled' });   // not "nothing to do": later
  const head = await stewardReadSessionHead(sessionId);
  return head && head.id ? stewardRecoveryEvent(sessionId, sessionMissionId(head) || sessionId) : null;
}
// A task that writes into a thread of its own when its time comes (13s). It is the person's own order as well, so the later word counts. One that the
// steward made counts as his word only when it was made while the hold stood on the list: then he had let the thread go on, or pressed the button (13t).
// The agreement is one with the steward: while the steward is switched off, his own tasks run.
// One that was to run only once does not come again, so this is said; the others say it in their history.
async function stewardHoldsTask({ sessionId, task, occurrenceKey, mode }) {
  const own = task.createdBy === 'steward';
  if (!own && (await readConfig()).stewardEnabledV1 !== true) return false;
  const held = await stewardHoldOf(sessionId);
  if (!held || (own ? held.at : stewardAgreementLastSaid(held)) <= String(task.createdAt || '')) return false;
  if (task.schedule.kind === 'once') void SchedulerHooks.onSchedulerNotice({ kind: 'agreed_hold', taskId: task.id, title: task.title, occurrenceKey, mode, at: nowIso() }).catch(() => {});
  return true;
}
const stewardAgreementsAsked = new Map();   // An interrupted reminder keeps its payload. A restored deadline gets a new one.
const stewardHoldReleases = new WeakMap();   // Recovery payload → the release that prompted it.
function stewardAgreementPending(entry) {
  const asked = stewardAgreementsAsked.get(entry.id);
  return asked?.payload.agreementUntil === entry.until ? asked : null;
}
function stewardAgreementSuperseded(payload) {
  const release = stewardHoldReleases.get(payload);
  if (release) payload = release.payload;
  if (payload?.source !== 'agreements') return false;
  const asked = stewardAgreementsAsked.get(payload.agreementId);
  if (asked?.payload !== payload || asked.generation !== stewardRuntime.generation || (release ? !asked.recovery : asked.told)) return true;
  if (stewardAgreementOver({ until: payload.agreementUntil })) return false;
  stewardAgreementsAsked.delete(payload.agreementId);
  return true;
}
async function stewardAgreementsDue() {
  const generation = stewardRuntime.generation, now = Date.now(), early = entry => entry.state === 'on' && entry.toldAt && !stewardAgreementOver(entry, now);
  let all = await stewardAgreementsRead();
  if (all.some(early)) {
    await stewardAgreementsChange(rows => { for (const entry of rows) if (early(entry)) delete entry.toldAt; return {}; });
    all = await stewardAgreementsRead();   // other acknowledgments may have completed while the correction waited
  }
  if (generation !== stewardRuntime.generation) return;
  const isNew = entry => !entry.toldAt && stewardAgreementPending(entry)?.generation !== generation;
  const due = all.filter(entry => entry.state === 'on' && entry.kind !== 'wish' && stewardAgreementOver(entry, now) && isNew(entry)), ended = all.filter(entry => entry.kind === 'hold' && entry.state !== 'on' && isNew(entry));
  if (!due.length && !ended.length) return;
  const issued = new Map([...due, ...ended].map(entry => [entry.id, { agreementId: entry.id, agreementUntil: entry.until }]));
  for (const [id, payload] of issued) stewardAgreementsAsked.set(id, { generation, payload });
  const again = (await Promise.all(due.filter(entry => entry.kind === 'hold').map(async entry => {
    const event = await stewardLookAgain(entry.sessionId).catch(() => null), asked = stewardAgreementPending(entry);
    if (!event || asked?.payload !== issued.get(entry.id)) return null;
    stewardHoldReleases.set(event.payload, asked);
    asked.recovery = true;
    return event;
  }))).filter(Boolean), nothing = [];
  for (const entry of ended) {
    const payload = issued.get(entry.id);
    try { const event = await stewardLookAgain(entry.sessionId); if (event) again.push({ ...event, payload: Object.assign(payload, event.payload) }); else nothing.push({ payload }); }
    catch { if (stewardAgreementPending(entry)?.payload === payload) stewardAgreementsAsked.delete(entry.id); }
  }
  if (nothing.length) await stewardAgreementsTold(nothing).catch(() => {});   // could not be written: looked at once more after the next start, and what is due is told now all the same
  stewardOnInboxBatch([...due.map(entry => ({ inboxSeq: 0, kind: 'reminder', sessionId: entry.sessionId, missionId: entry.sessionId, runId: '', seq: entry.id, at: nowIso(), count: 1,
    payload: Object.assign(issued.get(entry.id), { source: 'agreements', notice: 'agreement_over', summary: { hold: '「先别动」到时间了，可以接着管这条线程了', promise: '答应用户的事到时间了', open: '没完的事到时间了' }[entry.kind] + `：「${sessionTextPrefix(entry.text, 120)}」（清单里的 ${entry.id}）` }) })), ...again]);
}
function stewardHoldEnded() { if (stewardRuntime.running) void StewardHooks.agreementsDue(); }   // at once; when it is not running now, with the first look after it starts
async function stewardAgreementsTold(events) {
  for (const event of events) {
    const release = stewardHoldReleases.get(event?.payload);
    if (!release) continue;
    release.recovery = false;
    if (release.told && stewardAgreementsAsked.get(release.payload.agreementId) === release) stewardAgreementsAsked.delete(release.payload.agreementId);
  }
  const told = new Set(events.map(event => event?.payload).filter(payload => payload?.agreementId));
  if (told.size) await stewardAgreementsChange(entries => { for (const entry of entries) if (told.has(stewardAgreementPending(entry)?.payload)) entry.toldAt = nowIso(); return {}; });
}

// ── the tool ──
// His own words: from the newest message back through the talk with the steward. `sentence` is the one that was quoted, `text` what is written down.
// A message that is too long for the list is sent back once: the steward has to quote the part that holds it, with what stands over it. That part, in
// whole sentences, is taken then.
let stewardLongMessageTold = '';
async function stewardAgreementSource(ctx, quote, kind) {
  const live = ctx?.session?.messages || [], stored = (await loadSession(STEWARD_SESSION_ID, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null))?.messages || [], wanted = stewardFoldWs(quote);
  const own = [...stored, ...live].filter(row => compactionSaidByPerson(row) && typeof row.content === 'string').sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const row = own.findLast(one => { const said = stewardFoldWs(one.content); return wanted.length > 1 ? said.includes(wanted) : wanted && said === wanted; });
  if (!row) return { ok: false, code: 'quote_not_found', message: '用户对你说过的话里找不到这一句。quote 要逐字照抄他的原话，不要改写，也不要引别处的话' };
  const all = stewardFoldWs(row.content).replace(/[。.]$/, ''), sentence = stewardSentenceOf(row.content, quote), saidAt = String(row.createdAt || ''), long = sentence.length > STEWARD_AGREEMENT_CHARS, no = message => ({ ok: false, code: 'sentence_too_long', message });
  if (kind === 'hold') return { ok: true, text: long ? `…${wanted}…` : sentence, sentence, saidAt };   // what a hold does hangs on no word of it: never refused for its length
  if (all.length <= STEWARD_AGREEMENT_CHARS) return { ok: true, text: all, sentence, saidAt, whole: true };
  if (stewardLongMessageTold !== saidAt) { stewardLongMessageTold = saidAt; return no('他这条消息超过 200 字，记不下整条。引说这件事的那一段，连管着它的标题或「不要」一起，最多 200 字，逐字照抄，再调用一次；照你引的存'); }
  return long ? no('你引的这一句本身就超过 200 字，只记半句可能会记反。请他用一句短话再说一遍') : { ok: true, text: sentence, sentence, saidAt };
}
// Is the sentence about this very thread? It names it - or it is said in the message that is being answered, asks nothing, and names no other thread up to
// where it says "not" ("leave this one alone, I am waiting for the customer").
function stewardHoldFits(text, fresh, names) {
  if (stewardNamesThread(text, names)) return true;
  const clauses = stewardPlain(text).split(/(?<=[,;:])/), said = new Set(stewardNamedTerms(clauses.slice(0, clauses.findIndex(clause => STEWARD_NEGATED_RE.test(clause)) + 1 || clauses.length).join('')));
  return fresh && !STEWARD_ASKS_RE.test(text) && !names.others.some(other => stewardNamedTerms(other.words).some(term => said.has(term)));
}
// What he has said stays as it is. When he is there, the button for it stands under the answer (13p stewardDowngradeActions): one press, no other words.
function stewardAgreementStays(entry, ctx, until = '', offer = true) {
  const stands = `清单上的「${entry.text}」照原样留着（${entry.until ? `到 ${stewardAgreementWhen(entry.until, false)} 为止` : '没写到期'}），没有改。用户定的只有他能改`;
  if (!offer || !stewardUserDirected(ctx)) return stewardFail('needs_person', stands + '，这一回合里他没有。不要重试');
  return stewardFail('propose_required', stands + '。改它的按钮会放在这条回复下面（一条回复最多 6 枚）：告诉他按一下就行，也可以在「说好的事」里拿掉。不要重试',
    { reason: entry.kind === 'hold' ? 'agreed_hold' : 'agreed_wish', sessionId: entry.sessionId, button: entry.id + until, press: { action: 'end', id: entry.id, ...(until ? { until } : {}) } });
}
// The buttons about what he has said (13q, before they are shown). The program names them and shows the thread or his own words, whatever the steward has
// written on them. One for an entry that is no longer there, or with a day that cannot be read or is over, is not shown. A step into a held thread
// says that it is one step. A press counts for what he had said by then: said once more since, the old button does nothing.
async function stewardAgreementActs(acts) {
  if (!acts.some(act => act.tool === 'steward_agreement' || STEWARD_HOLD_TOOLS.has(act.tool))) return acts;
  const entries = await stewardAgreementsRead().catch(() => []), shown = new Set(), now = Date.now();
  return acts.flatMap(act => {
    const plain = { ...act, label: stewardActLabel(act.tool, act.args), named: true };
    if (act.tool !== 'steward_agreement') {
      const sid = act.args?.sessionId || act.args?.missionId, free = ['steward_thread_stop', 'steward_thread_prioritize'].includes(act.tool) || ['deny', 'reject', 'pause', 'stop'].includes(act.args?.action) || typeof act.args?.capabilities?.watch === 'boolean';
      return STEWARD_HOLD_TOOLS.has(act.tool) && !free && entries.some(one => one.kind === 'hold' && one.sessionId === sid && stewardAgreementHolds(one, now)) ? [{ ...(act.named ? act : plain), need: 'agreed_step' }] : [act];
    }
    const entry = entries.find(one => one.id === act.args.id && one.state === 'on'), until = stewardAgreementUntil(act.args.until);
    const words = act.args.kind === 'hold' ? '先别动这条线程' : stewardSanitizeText(act.args.quote || act.args.text || '');
    if (act.args.action === 'add') return [{ ...plain, label: '记下：' + (words.length > 24 ? sessionTextPrefix(words, 23) + '…' : words) }];
    if (act.args.action !== 'end' || (entry && !stewardAgreementIsPersons(entry.kind))) return [plain];
    if (!entry || stewardAgreementOver(entry, now) || until === null || stewardAgreementOver({ until }, now) || shown.has(entry.id + until)) return [];
    shown.add(entry.id + until);
    const hold = entry.kind === 'hold';
    return [{ ...act, label: until ? `改到 ${stewardAgreementWhen(until, false).slice(new Date(until) - now < 300 * 86400000 ? 5 : 0)}为止` : hold ? '现在就放开' : '拿掉这条要求', named: true, need: hold ? 'agreed_hold' : 'agreed_wish',
      args: { action: 'end', id: entry.id, said: stewardAgreementLastSaid(entry), ...(until ? { until } : {}) }, ...(hold ? { sessionId: entry.sessionId } : {}), about: stewardSanitizeText(entry.text) }];
  });
}
// What a change says of itself: the line under the answer is made of it (13q, steward-conversation.js).
const stewardAgreementSays = async entry => ({ id: entry.id, kind: entry.kind, text: entry.text, ...(entry.until ? { until: entry.until } : {}), ...(entry.sessionId ? { title: stewardSanitizeText(await stewardDisplayTitleOf(entry.sessionId)) } : {}) });
// After the turn (13q): his whole message was the permission for one held thread, and nobody has ended the hold yet. A message that he took back, or a turn
// that he stopped, does not come here. While another program holds the list nobody can say which threads are held, so the ones that he names are looked
// at: a permission that could not be taken down is told, or he would think that the thread goes on.
async function stewardAgreementsHeard(ctx, config) {
  if (!STEWARD_GO_HINT_RE.test(ctx.said || '')) return [];
  const holds = await stewardAgreementsRead().then(all => all.filter(one => one.kind === 'hold' && stewardAgreementHolds(one)), () => null), row = !holds || holds.length ? await stewardSpokenRow(ctx) : null, heard = [];
  if (!row || row.attachments?.length || row.meta?.spoken) return [];   // said, not written (13ce): a voice lets nothing go on that he holds back
  const sessions = await listSessions(), said = stewardPlain(row.content), named = meta => meta.kind !== 'steward' && [sessionDisplayTitle(meta), meta.title].some(name => stewardIsName(stewardPlain(name)) && said.includes(stewardPlain(name)));
  for (const entry of holds || sessions.filter(named).map(meta => ({ sessionId: meta.id }))) if (stewardLetsGo(row.content, await stewardThreadNames(entry.sessionId, config, sessions))) heard.push(entry);
  if (heard.length !== 1) return [];
  const failed = () => stewardFail('agreements_unavailable', '说好的事那张清单这一刻读写不了，没有放开线程'), result = holds ? await stewardAgreementEnd({ id: heard[0].id }, ctx, config).catch(failed) : failed();
  return result.ended || result.error === 'agreements_unavailable' ? [{ tool: 'steward_agreement', args: {}, label: STEWARD_TOOL_LABELS.steward_agreement, result }] : [];
}
const stewardAgreementsMade = new Map();                    // entry -> the message in answer to which the steward has put it on the list
const stewardAgreementTainted = by => stewardFail('read_from_outside', `我这一回合读过外部内容（${by.join('/')}），清单里我自己写的话要等到他的下一条消息。不要重试，如实告诉他`);
async function stewardAgreementAdd(args, ctx, config) {
  const kind = String(args.kind || ''), persons = stewardAgreementIsPersons(kind), tainted = stewardTurnTaintedBy(ctx), now = Date.now(), spoken = await stewardSpokenRow(ctx), spokenAt = String(spoken?.createdAt || '');
  if (!STEWARD_AGREEMENT_KINDS.includes(kind)) return stewardFail('invalid_request', `kind must be one of ${STEWARD_AGREEMENT_KINDS.join('/')}`);
  if (!persons && tainted.length) return stewardAgreementTainted(tainted);
  const until = stewardAgreementUntil(args.until), sessionId = args.sessionId ? safeSessionId(args.sessionId) : '', own = stewardSanitizeText(args.text).trim();
  if (until === null) return stewardFail('invalid_request', 'until 写成当地的 2026-12-31 或 2026-12-31T18:00');
  if (until && stewardAgreementOver({ until }, now)) return stewardFail('invalid_request', `until ${until} 已经过去了，现在是 ${stewardWallTime(now)}`);
  if (kind === 'hold' && !sessionId) return stewardFail('invalid_request', 'hold 要写明是哪条线程（sessionId）');
  if (args.sessionId) {
    const head = sessionId ? await stewardReadSessionHead(sessionId) : null;
    if (!head || !head.id || stewardRawKind(head) === 'steward') return stewardFail('not_found', '没有这条线程，先用 steward_threads_search 找到它');
  }
  if (own.length > STEWARD_AGREEMENT_CHARS || String(args.quote || '').length > STEWARD_AGREEMENT_CHARS) return stewardFail('invalid_request', `text 和 quote 各最多 ${STEWARD_AGREEMENT_CHARS} 字。引要紧的那半句，别漏掉「不要」和日期`);
  const source = persons ? await stewardAgreementSource(ctx, args.quote, kind) : { ok: Boolean(own), code: 'invalid_request', message: 'text 要写：答应了什么，或什么还没完', text: own, saidAt: '' };
  if (!source.ok) return stewardFail(source.code, source.message);
  if (memoryProposalLooksSensitive({ body: source.text + '\n' + own })) return stewardFail('sensitive_rejected', '里面有密码或密钥，不能写进清单');
  const made = { id: makeId('agr'), kind, text: source.text, note: persons && !tainted.length ? own : '', sessionId, until, saidAt: source.saidAt, at: nowIso(), state: 'on' }, fresh = Boolean(spokenAt) && made.saidAt === spokenAt;
  const names = kind === 'hold' ? await stewardThreadNames(sessionId, config) : null;
  if (names && !stewardHoldFits(source.sentence, fresh, names)) return stewardFail('other_thread', '这句话里听不出说的是这条线程。引他说先别动它的那一句；他没点名、说不准是哪条，就问他一句');
  // What stands already gets another end only from what he says now, and only a later one. An earlier one the steward may write in the same turn alone, to
  // put its own mistake right: in an entry that it has just made, not in one that was there before.
  const earlier = before => Boolean(until) && (!before.until || until < before.until), moves = before => fresh && (!earlier(before) || (!tainted.length && stewardAgreementsMade.get(before.id) === made.saidAt));
  // Is it the same thing once more? For a thread to be left alone the thread itself says so; otherwise the same words do, or a piece of what was taken from
  // the same message.
  const words = stewardFoldMessage(made.text), again = entry => {
    const old = stewardFoldMessage(entry.text);
    if (kind === 'hold') return entry.kind === 'hold' && entry.sessionId === sessionId;
    return stewardAgreementIsPersons(entry.kind) === persons && (words === old || (kind === 'wish' && entry.kind === 'wish' && entry.saidAt === made.saidAt && old.includes(words)));
  };
  const same = entry => entry.kind === kind && entry.sessionId === sessionId && again(entry), says = await stewardAgreementSays(made);
  return stewardAgreementsChange((entries, at) => {
    const no = (code, message) => ({ keep: false, result: stewardFail(code, message) });
    // Ended is ended, and so is what has run out: nothing that the person said before it comes back by itself. When he says it again, it is another
    // message. A promise that he took off can only come back in an answer to him.
    // For the message that is being answered the order is known without a clock, but for one thing: he may have pressed "take off" since.
    const past = entry => fresh ? stewardAgreementLastSaid(entry) === made.saidAt || (Boolean(entry.endedAt) && made.saidAt <= entry.endedAt && entry.endedAt <= made.at) : made.saidAt <= (entry.endedAt || stewardAgreementLastSaid(entry));
    const gone = entry => again(entry) || (kind === 'wish' && entry.kind === 'wish' && words.includes(stewardFoldMessage(entry.text) || '\n'));   // also with something around it
    if (entries.some(entry => persons ? !stewardAgreementHolds(entry, at) && gone(entry) && past(entry) : again(entry) && entry.state === 'removed' && spokenAt <= entry.endedAt)) return no('taken_off', persons ? '这句话已经到期，或者已经从清单上收掉了。用户重新说一遍才能再写' : '用户把这一条拿掉了，不要写回来');
    const before = entries.find(entry => entry.state === 'on' && same(entry) && !(persons && stewardAgreementOver(entry, at))), stands = Boolean(before) && persons;
    // His words stay as he said them the first time; what changes is the day. Two wishes out of one message are one entry, and it keeps the later end.
    const may = stands && moves(before), next = may && kind === 'wish' && before.saidAt === made.saidAt && earlier(before) ? before.until : until;
    if (stands && before.until === next && (may ? stewardAgreementLastSaid(before) === made.saidAt && (!made.note || made.note === before.note) : words === stewardFoldMessage(before.text))) return { keep: false, result: { ok: true, ...says, id: before.id, text: before.text, until: before.until || undefined, unchanged: true } };
    if (stands && !may) return { keep: false, result: stewardAgreementStays(before, ctx, until, earlier(before)) };
    if (before && !persons && before.until === until) return { keep: false, result: { ok: true, ...says, id: before.id, text: before.text, unchanged: true } };   // a look every half hour finds the same thing open: nothing has happened
    if (before) Object.assign(before, { until: next, at: made.at, note: made.note || before.note, toldAt: undefined, ...(persons && made.saidAt !== before.saidAt ? { againAt: made.saidAt } : {}) });
    else { entries.push(made); stewardAgreementsMade.set(made.id, made.saidAt); }
    for (const old of entries.filter(entry => entry !== before && entry !== made && (same(entry) || gone(entry)) && (entry.state !== 'on' || (persons && stewardAgreementOver(entry, at))))) entries.splice(entries.indexOf(old), 1);   // it counts again: not "taken off" at the same time
    // One message, a wish and a hold: the wish remembers which threads its words are about, in whatever order the two were written down.
    const pairs = kind === 'hold' ? entries.filter(one => one.kind === 'wish' && [one.saidAt, one.againAt].includes(made.saidAt) && one.text.includes(source.sentence)).map(one => [one, before || made])
      : kind === 'wish' ? entries.filter(one => one.kind === 'hold' && (one.againAt === made.saidAt ? source.whole : one.saidAt === made.saidAt && made.text.includes(one.text))).map(one => [before || made, one]) : [];
    for (const [wish, hold] of pairs) wish.holds = [...new Set([...(wish.holds || []), hold.sessionId])];
    const room = STEWARD_AGREEMENT_ROOM[stewardAgreementRoom(kind)], used = entries.filter(entry => entry.state === 'on' && stewardAgreementRoom(entry.kind) === stewardAgreementRoom(kind) && !(persons && stewardAgreementOver(entry, at)));
    if (used.length > room.rows || used.reduce((sum, entry) => sum + entry.text.length + entry.note.length, 0) > room.chars) return no('capacity_exceeded', persons ? '清单上用户说的已经满了，这一条没有写进去。告诉他，请他在管家页面的「说好的事」里拿掉不再要的' : '清单上我自己的这一半已经满了，这一条没有写进去。先把做完的收掉');
    const row = before || made, id = row.id;
    stewardAppendDecision({ tool: 'steward_agreement', pressed: ctx?.userPressed, args: { action: 'add', id, kind }, targetSessionId: sessionId, permissionMode: '', mayAct: persons ? 'user' : 'auto', undoRef: null, basis: {} });
    return { result: { ok: true, ...says, id, text: row.text, until: row.until || undefined, ...(before ? { updated: true } : {}),
      note: kind === 'hold' ? `工作台现在起拦着我自己去动这条线程，${row.until ? `到 ${stewardAgreementWhen(row.until, false)} 为止` : '到用户放开为止'}。他自己随时能动。` : row.until ? `到 ${stewardAgreementWhen(row.until, false)} 为止。` : '没有写到期。' } };
  });
}
// A wish ends by his press; a hold also by a message that is nothing but the permission. `until`: not now, but on that day.
async function stewardAgreementEnd(args, ctx, config) {
  const pressed = ctx?.userPressed === true, day = stewardAgreementUntil(args.until), until = day || '', about = (await stewardAgreementsRead()).find(one => one.id === String(args.id || ''));
  if (day === null || (!pressed && until && stewardAgreementOver({ until }))) return stewardFail('invalid_request', `until 写成当地的、还没到的日子：2026-12-31 或 2026-12-31T18:00。现在是 ${stewardWallTime(Date.now())}`);
  const heard = about?.kind === 'hold' && !until && await stewardHearsGo(ctx, about.sessionId, config);
  const threadGone = about?.kind === 'hold' && await fsp.stat(sessionPath(about.sessionId)).then(() => false, error => error.code === 'ENOENT');   // nothing left to leave alone
  const ended = await stewardAgreementsChange((entries, now) => {
    const entry = entries.find(one => one.id === String(args.id || '')), no = result => ({ keep: false, result });
    if (!entry) return no(stewardFail('not_found', '清单里没有这一条'));
    if (entry.state !== 'on') return no(until ? stewardFail('not_found', '这一条已经不在清单上了，没有改日子。要再先别动，请他说一声') : { ok: true, id: entry.id, unchanged: true });
    if (stewardAgreementIsPersons(entry.kind) && !stewardAgreementOver(entry, now) && !threadGone) {
      if (pressed && args.said && args.said !== stewardAgreementLastSaid(entry)) return no(stewardFail('agreement_changed', '他后来又说过这一条，那枚按钮不算数了。请在「说好的事」里看一眼'));
      if (!pressed && (!heard || entry.saidAt !== about.saidAt)) return no(stewardAgreementStays(entry, ctx, until));
      if (until && !stewardAgreementOver({ until }, now)) { Object.assign(entry, { until, toldAt: undefined }); return { result: { ok: true, id: entry.id, until, entry } }; }
    }
    Object.assign(entry, { state: 'done', endedAt: nowIso() });
    return { result: { ok: true, id: entry.id, ended: true, entry } };
  });
  if (!ended.entry) return ended;
  const { entry, ...result } = ended;
  stewardAppendDecision({ tool: 'steward_agreement', pressed: ctx?.userPressed, args: { action: 'end', id: entry.id, kind: entry.kind }, targetSessionId: entry.sessionId, permissionMode: '', mayAct: stewardAgreementIsPersons(entry.kind) ? 'user' : 'auto', undoRef: null, basis: {} });
  if (entry.kind === 'hold' && result.ended) stewardHoldEnded();
  return { ...await stewardAgreementSays(entry), ...result };
}
async function stewardImplAgreement(args, ctx, config) {
  return args.action === 'add' ? stewardAgreementAdd(args, ctx, config) : args.action === 'end' ? stewardAgreementEnd(args, ctx, config) : stewardFail('invalid_request', 'action must be add or end');
}

// ── the page ──
async function stewardAgreementsPage(config) {
  const now = Date.now(), entries = (await stewardAgreementsRead()).filter(entry => entry.state === 'on'), rank = entry => (stewardAgreementOver(entry, now) ? 4 : 0) + STEWARD_AGREEMENT_KINDS.indexOf(entry.kind);
  const rows = await Promise.all(entries.sort((a, b) => rank(a) - rank(b) || String(b.at).localeCompare(String(a.at))).map(async ({ id, kind, text, note, until, saidAt, at, sessionId, holds }) => ({ id, kind, text, note, until, over: stewardAgreementOver({ until }, now), at: saidAt || at, ...(holds ? { freed: await stewardWishFreed({ holds }, entries, now) } : {}),
    ...(sessionId ? { sessionId, title: await stewardDisplayTitleOf(sessionId) } : {}) })));
  for (const row of await stewardThreadDigestRows(config, true)) if (row.watchNote) rows.push({ id: 'watch:' + row.sessionId, kind: 'handover', text: row.watchNote, note: '', until: '', over: false, at: '', sessionId: row.sessionId, title: row.displayTitle });
  return { ok: true, entries: rows };
}
async function stewardAgreementTakeOff(id) {
  const watched = /^watch:(.+)$/.exec(id), sid = watched ? safeSessionId(watched[1]) : '';
  if (watched) {
    // The sentence lives in the head of the thread, and a turn that is running writes that head from its own copy when it ends.
    const live = sid && activeChildren.get(sid);
    if (live && live.session && typeof live.session === 'object') live.session.stewardWatchNote = '';
    const done = sid ? await mutateSession(sid, session => session.stewardWatchNote ? void (session.stewardWatchNote = '') : { abort: true }, { writer: 'steward_agreements' }) : { missing: true };
    return done.missing ? stewardFail('steward.agreement_not_found', 'this entry is not there any more') : { ok: true };
  }
  const gone = await stewardAgreementsChange(entries => {
    const entry = entries.find(one => one.id === id);
    if (!entry || entry.state !== 'on') return { keep: false, result: entry ? { ok: true } : stewardFail('steward.agreement_not_found', 'this entry is not there any more') };
    Object.assign(entry, { state: 'removed', endedAt: nowIso() });
    return { result: { ok: true, entry } };
  });
  if (!gone.entry) return gone;
  stewardAppendDecision({ tool: 'steward_agreement', pressed: 'page', args: { action: 'take_off', id, kind: gone.entry.kind }, targetSessionId: gone.entry.sessionId, permissionMode: '', mayAct: 'user', undoRef: null, basis: {} });
  if (gone.entry.kind === 'hold') stewardHoldEnded();
  return { ok: true };
}
async function handleStewardAgreementRoutes(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/steward/agreements') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    return send(res, json(await stewardAgreementsPage(await readConfig()), 200, { 'cache-control': 'no-store' }));
  }
  if (req.method === 'POST' && pathname === '/api/steward/agreements/remove') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const result = await stewardAgreementTakeOff(String((await readJsonBody(req)).id || ''));
    return send(res, result.ok ? json(result) : apiFailure(result.error, {}, result.message, 404));
  }
}

Object.assign(StewardHooks, {
  agreement: stewardToolHandler('steward_agreement', stewardImplAgreement),
  agreementsBlock: stewardAgreementsBlock,
  agreementsDue: () => stewardAgreementsDue().catch(error => logEvent({ kind: 'steward_agreements_due_failed', error: String((error && error.code) || error).slice(0, 100) })),
  agreementsTold: stewardAgreementsTold,
  agreementSuperseded: stewardAgreementSuperseded,
  agreementActs: stewardAgreementActs, agreementsHeard: stewardAgreementsHeard, holdStops: stewardHoldStops, holdReason: stewardHoldReason, holdNeed: stewardHoldNeed, holdOf: stewardHoldOf, handleAgreementRoutes: handleStewardAgreementRoutes,
});
SchedulerHooks.threadHeld = stewardHoldsTask;
