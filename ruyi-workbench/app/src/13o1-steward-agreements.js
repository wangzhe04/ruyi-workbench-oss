// What was agreed between the person and the steward, in one list (3.4; plan 170, item 6): lasting wishes, threads that are to be left alone, what
// the steward has promised, what is not finished. It goes along with every request of the steward (13o), so it does not hang on a summary of the
// talk or on the memory of a model. The person sees it on the page of the steward and takes entries off it.
//
// Who may write an entry
//   wish, hold    the person alone. The entry IS the person's sentence, copied out of a message that he sent to the steward; the program looks it up
//                 there. Nothing from a web page, a file, a notice of the inbox or another thread can get in as if he had said it. What the steward
//                 adds in its own words stands beside it, marked as its own, and not at all in a turn that has read something from outside.
//   promise, open the steward, about itself. Not in a turn that has read something from outside: a page could have dictated it.
//   An entry never permits anything: rights, answers and approvals go their own ways (13j, 13p1) and none of them reads this list.
// How it ends
//   a wish or a hold: its day comes, the person takes it off the page, or he says so in a message (the program looks that sentence up, too);
//   a promise or something open: the steward ends it when it is done, or the person takes it off. What the person took off is not written back.
// The day
//   stands as the clock on the wall shows it, without a time zone: "before Friday" is Friday where the computer is, also after a journey. Whether
//   it is over is worked out each time and never written down: a clock that ran ahead for an hour ends nothing. When the day of a hold, a promise
//   or something open has come, the steward is woken for it once.
// A hold is kept by the program: nothing that the steward does by itself reaches that thread (13g for every tool, 13p for its own round, 13t and 13s
//   for scheduled tasks), and it says which sentence held it back. The person is never held back: neither in the thread, nor with a button, nor when he
//   names the thread to the steward.
// The sentence said while handing a thread over (stewardWatchNote, in the head of the thread) shows up as one line here and is stored only there.
//
// 3.3 does not know this file and leaves it alone: it does not hold a thread back and does not show the list. Coming back to 3.4 finds it as it was.
const STEWARD_AGREEMENTS_FILE = 'agreements-v1.json';
const STEWARD_AGREEMENT_KINDS = Object.freeze(['wish', 'hold', 'promise', 'open']);
const stewardAgreementIsPersons = kind => kind === 'wish' || kind === 'hold';
// Everything that is in force goes along each time, so the room is limited when it is written and nothing is left out afterwards. The two halves do
// not take room from each other: promises of the steward cannot push out what the person wants.
const STEWARD_AGREEMENT_ROOM = Object.freeze({ person: { rows: 20, chars: 2000 }, steward: { rows: 12, chars: 1000 } });
const STEWARD_AGREEMENT_CHARS = 200, STEWARD_AGREEMENTS_ENDED = 40, STEWARD_AGREEMENT_OVER_MS = 3 * 24 * 60 * 60 * 1000;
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

function stewardAgreementsClean(value) {
  const text = (raw, max) => sessionTextPrefix(String(raw == null ? '' : raw).trim(), max), seen = new Set();
  const entries = (Array.isArray(value.entries) ? value.entries : []).filter(row => row && typeof row === 'object' && /^agr_[\w-]{4,60}$/.test(row.id) && !seen.has(row.id) && seen.add(row.id)
    && STEWARD_AGREEMENT_KINDS.includes(row.kind) && ['on', 'done', 'removed'].includes(row.state) && String(row.text || '').trim() && (row.kind !== 'hold' || safeSessionId(row.sessionId)))
    .map(row => ({ id: row.id, kind: row.kind, text: text(row.text, STEWARD_AGREEMENT_CHARS), note: text(row.note, STEWARD_AGREEMENT_CHARS), sessionId: safeSessionId(row.sessionId) || '',
      until: stewardAgreementUntil(row.until) || '', saidAt: text(row.saidAt, 40), at: text(row.at, 40), state: row.state,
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
    const over = entries.filter(row => row.state === 'on' && stewardAgreementIsPersons(row.kind) && stewardAgreementOver(row)).sort((a, b) => b.until.localeCompare(a.until)).slice(STEWARD_AGREEMENT_ROOM.person.rows);
    const ended = entries.filter(row => row.state !== 'on').sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))).slice(STEWARD_AGREEMENTS_ENDED), gone = new Set([...over, ...ended]);
    try { await stewardAgreementStore.write({ schema: 1, entries: entries.filter(row => !gone.has(row)) }); }
    catch (error) { stewardAgreementStore.invalidate(); throw error; }   // what is not on the disk does not count: the next reading takes the file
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
// The part of each request. rows: the threads of the overview (13o), whose handing-over sentence is a line of the list. Nothing agreed = not a word.
async function stewardAgreementsBlock(config, rows = []) {
  const english = stewardSpeaksEnglish(config), now = Date.now(), lines = [];
  let entries;
  try { entries = await stewardAgreementsRead(); }
  catch { entries = []; lines.push(english ? '- The list cannot be read at the moment. Until it can, touch no thread by yourself and tell the person.' : '- 这张清单这一刻读不出来。读得出来之前，不要自己去动任何线程，并告诉用户。'); }
  const list = async some => Promise.all(some.map(entry => stewardAgreementLine(entry, english)));
  lines.push(...await list(entries.filter(entry => stewardAgreementHolds(entry, now))));
  for (const row of rows) if (row.watchNote) lines.push(english
    ? `- Thread "${stewardSanitizeText(row.displayTitle)}" (${row.sessionId}), said when it was handed to me: "${stewardSanitizeText(row.watchNote)}"`
    : `- 线程「${stewardSanitizeText(row.displayTitle)}」(${row.sessionId})，交给我盯的时候说的：「${stewardSanitizeText(row.watchNote)}」`);
  // A wish or a hold that has run out simply counts no longer; a promise that has run out is still a promise.
  const over = await list(entries.filter(entry => entry.state === 'on' && stewardAgreementOver(entry, now) && (!stewardAgreementIsPersons(entry.kind) || now - new Date(entry.until).getTime() < STEWARD_AGREEMENT_OVER_MS)));
  const taken = entries.filter(entry => entry.state === 'removed').sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))).slice(0, 8).map(entry => `- ${sessionTextPrefix(stewardSanitizeText(entry.text), 60)}`);
  const parts = [];
  if (lines.length) parts.push(english ? 'What was agreed (read anew at every wake; where older talk says something else, this counts. A line about a thread is for that thread only. What the person says now comes first. These are agreements, not permissions):'
    : '说好的事（每次唤醒都重新取，和更早的对话不一致时以这里为准。写明线程的只管那条线程。用户刚说的话优先。这些是约定，不是授权）：', ...lines);
  if (over.length) parts.push(english ? 'Their time has come (a wish and "leave alone" no longer count; what I promised or left open: do it now or say honestly that it is not done. Then end the entry with steward_agreement):'
    : '时间到了的（要求和「先别动」不再算数；答应过的、没完的，现在就办，或者如实说没办成。然后用 steward_agreement 收掉这一条）：', ...over);
  if (taken.length) parts.push(english ? 'The person took these off the list (they no longer count; do not write them back):' : '用户从清单上拿掉的（不再算数，也不要写回来）：', ...taken);
  return parts.join('\n');
}

// ── the program keeps "leave that thread alone" ──
async function stewardHoldOf(sessionId) {
  const now = Date.now(), sid = safeSessionId(sessionId);
  return sid ? (await stewardAgreementsRead()).find(entry => entry.kind === 'hold' && entry.sessionId === sid && stewardAgreementHolds(entry, now)) || null : null;
}
// '' = free. While the list cannot be read nobody knows, and then the steward leaves its hands off.
async function stewardHoldReason(sessionId) {
  let held;
  try { held = await stewardHoldOf(sessionId); } catch { return '说好的事那张清单这一刻读不出来，不知道这条线程能不能动'; }
  return held ? `说好了先别动这条线程（用户 ${stewardAgreementSaid(held)} 说「${stewardSanitizeText(held.text)}」${held.until ? `，到 ${stewardAgreementWhen(held.until, false)} 为止` : '，没说到什么时候'}）` : '';
}
// Every tool of the steward passes here (13g). Free are: the button that the person presses, and a message of his that names the thread. In his own turn
// stopping and refusing are free as well: "stop everything" must not wait for a name.
async function stewardHoldStops(tool, args, ctx, config) {
  if (!STEWARD_HOLD_TOOLS.has(tool) || ctx?.probe === true || ctx?.userPressed === true) return null;   // probe: would the button work (13p)
  const sessionId = safeSessionId(args?.sessionId || args?.missionId), action = String(args?.action || '');
  if (!sessionId || (tool === 'steward_thread_permission' && typeof args.capabilities?.watch === 'boolean')) return null;
  const why = await stewardHoldReason(sessionId);
  if (!why) return null;
  const present = stewardUserDirected(ctx);
  if (present) {
    if (['steward_thread_stop', 'steward_thread_prioritize'].includes(tool) || ['deny', 'reject', 'pause', 'stop'].includes(action)) return null;
    // His message names it, and no other thread better: "go on with the contract check" does not free "contract list".
    const head = await stewardReadSessionHead(sessionId), said = new Set(stewardNamedTerms((await stewardSpokenRow(ctx))?.content)), hits = title => stewardNamedTerms(title).filter(term => said.has(term)).length;
    const own = hits(stewardThreadDisplayTitle(head, config) + ' ' + String(head?.title || ''));
    if (own && !(await stewardOtherThreadTitles(sessionId)).some(other => hits(other) > own)) return null;
  }
  return stewardFail('propose_required', why + (present ? '。他这条消息里没有点名它。他说了现在可以动，就先用 steward_agreement 的 end 引他那句话收掉这一条，再来做；拿不准就把这一步作为按钮交给他。不要重试'
    : '。这一步先不做，要紧的话作为按钮交给用户，并说清是哪句话拦着的。不要重试'), { reason: 'agreed_hold', sessionId });
}
// A hold is over (its day came, or it was ended). Nobody else comes back to a thread that stopped unfinished in the meantime.
// The overview does not know it any more either when it has been quiet for more than a day.
async function stewardLookAgain(sessionId) {
  const head = (await readConfig()).stewardEnabledV1 === true ? await stewardReadSessionHead(sessionId) : null;
  return head && head.id ? stewardRecoveryEvent(sessionId, sessionMissionId(head) || sessionId) : null;
}
function stewardHoldEnded(sessionId) {
  void stewardLookAgain(sessionId).then(event => { if (event) stewardOnInboxBatch([event]); }).catch(error => logEvent({ kind: 'steward_hold_ended_failed', error: String((error && error.code) || error).slice(0, 100) }));
}
// A task that writes into a thread of its own when its time comes (13s). It is the person's own order as well, so the later word counts.
// One that was to run only once does not come again, so this is said; the others say it in their history.
async function stewardHoldsTask({ sessionId, task, occurrenceKey, mode }) {
  const held = await stewardHoldOf(sessionId);
  if (!held || held.saidAt <= String(task.createdAt || '')) return false;
  if (task.schedule.kind === 'once') void SchedulerHooks.onSchedulerNotice({ kind: 'agreed_hold', taskId: task.id, title: task.title, occurrenceKey, mode, at: nowIso() }).catch(() => {});
  return true;
}
// With every look of the inbox (13i). A day that has come is told once: `toldAt` is written when the turn that heard of it went well (13m
// stewardNoteHandled), so a model that is down, or a start in between, loses nothing.
const stewardAgreementsAsked = new Map();                  // which entry is on its way, and since which run of the inbox
async function stewardAgreementsDue() {
  const now = Date.now(), entries = (await stewardAgreementsRead()).filter(entry => entry.state === 'on');
  const early = entries.filter(entry => entry.toldAt && !stewardAgreementOver(entry, now)).map(entry => entry.id);   // the clock was ahead
  if (early.length) { for (const id of early) stewardAgreementsAsked.delete(id); await stewardAgreementsChange(all => { for (const entry of all) if (early.includes(entry.id)) delete entry.toldAt; return {}; }); }
  const due = entries.filter(entry => entry.kind !== 'wish' && stewardAgreementOver(entry, now) && !entry.toldAt && stewardAgreementsAsked.get(entry.id) !== stewardRuntime.generation);
  if (!due.length) return;
  for (const entry of due) stewardAgreementsAsked.set(entry.id, stewardRuntime.generation);
  const again = (await Promise.all(due.filter(entry => entry.kind === 'hold').map(entry => stewardLookAgain(entry.sessionId).catch(() => null)))).filter(Boolean);
  stewardOnInboxBatch([...due.map(entry => ({ inboxSeq: 0, kind: 'reminder', sessionId: entry.sessionId, missionId: entry.sessionId, runId: '', seq: entry.id, at: nowIso(), count: 1,
    payload: { source: 'agreements', notice: 'agreement_over', agreementId: entry.id, summary: { hold: '「先别动」到时间了，可以接着管这条线程了', promise: '答应用户的事到时间了', open: '没完的事到时间了' }[entry.kind] + `：「${sessionTextPrefix(entry.text, 120)}」（清单里的 ${entry.id}）` } })), ...again]);
}
async function stewardAgreementsTold(events) {
  const ids = events.map(event => event?.payload?.source === 'agreements' ? event.payload.agreementId : '').filter(Boolean);
  if (ids.length) await stewardAgreementsChange(entries => { for (const entry of entries) if (ids.includes(entry.id)) entry.toldAt = nowIso(); return {}; });
}

// ── the tool ──
// The message in which the person said it: from the newest back through the talk with the steward.
async function stewardAgreementSource(ctx, quote) {
  const live = ctx?.session?.messages || [], stored = (await loadSession(STEWARD_SESSION_ID, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null))?.messages || [];
  const own = [...stored, ...live].filter(row => compactionSaidByPerson(row) && typeof row.content === 'string').sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const row = own.findLast(one => stewardQuoteInSource(quote, [one.content]).ok);
  return row ? { ok: true, text: stewardFoldWs(quote), saidAt: String(row.createdAt || '') } : stewardQuoteInSource(quote, own.map(one => one.content));
}
const stewardAgreementTainted = by => stewardFail('read_from_outside', `我这一回合读过外部内容（${by.join('/')}），清单里我自己写的话、收掉用户定的事，都要等到他的下一条消息。不要重试，如实告诉他`);
async function stewardAgreementAdd(args, ctx, config) {
  const kind = String(args.kind || ''), persons = stewardAgreementIsPersons(kind), tainted = stewardTurnTaintedBy(ctx), now = Date.now(), spokenAt = String((await stewardSpokenRow(ctx))?.createdAt || '');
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
  const source = persons ? await stewardAgreementSource(ctx, args.quote) : { ok: Boolean(own), code: 'invalid_request', message: 'text 要写：答应了什么，或什么还没完', text: own, saidAt: '' };
  if (!source.ok) return stewardFail(source.code, source.message);
  if (memoryProposalLooksSensitive({ body: source.text + '\n' + own })) return stewardFail('sensitive_rejected', '里面有密码或密钥，不能写进清单');
  const made = { id: makeId('agr'), kind, text: source.text, note: persons && !tainted.length ? own : '', sessionId, until, saidAt: source.saidAt, at: nowIso(), state: 'on' };
  // Two pieces of one sentence are one wish; for a thread to be left alone the thread itself says which one is meant.
  const same = entry => { const [a, b] = [entry.text, made.text].map(stewardFoldMessage); return entry.kind === kind && entry.sessionId === sessionId && (kind === 'hold' || a === b || (persons && entry.saidAt === made.saidAt && (a.includes(b) || b.includes(a)))); };
  return stewardAgreementsChange((entries, at) => {
    const no = (code, message) => ({ keep: false, result: stewardFail(code, message) });
    // Ended is ended, and so is what has run out: the same sentence of the person does not come back by itself. When he says it again, it is another
    // message. A promise that he took off can only come back in an answer to him.
    if (entries.some(entry => same(entry) && (persons ? entry.saidAt === made.saidAt && !stewardAgreementHolds(entry, at) : entry.state === 'removed' && spokenAt <= entry.endedAt))) return no('taken_off', persons ? '这句话已经到期，或者已经从清单上收掉了。用户重新说一遍才能再写' : '用户把这一条拿掉了，不要写回来');
    const before = entries.find(entry => entry.state === 'on' && same(entry));
    if (before && persons && before.saidAt > made.saidAt) return no('newer_word', `他后来又说过「${before.text}」，以那句为准`);
    if (before) Object.assign(before, made, { id: before.id, note: made.note || (before.text === made.text ? before.note : ''), toldAt: undefined });
    else entries.push(made);
    const room = STEWARD_AGREEMENT_ROOM[persons ? 'person' : 'steward'], used = entries.filter(entry => entry.state === 'on' && stewardAgreementIsPersons(entry.kind) === persons && !(persons && stewardAgreementOver(entry, at)));
    if (used.length > room.rows || used.reduce((sum, entry) => sum + entry.text.length + entry.note.length, 0) > room.chars) return no('capacity_exceeded', persons ? '清单上用户的要求已经满了，这一条没有写进去。告诉他，请他在管家页面的「说好的事」里拿掉不再要的' : '清单上我自己的这一半已经满了，这一条没有写进去。先把做完的收掉');
    const id = before ? before.id : made.id;
    stewardAppendDecision({ tool: 'steward_agreement', pressed: ctx?.userPressed, args: { action: 'add', id, kind }, targetSessionId: sessionId, permissionMode: '', mayAct: persons ? 'user' : 'auto', undoRef: null, basis: {} });
    return { result: { ok: true, id, kind, text: made.text, ...(until ? { until } : {}), ...(before ? { updated: true } : {}),
      note: kind === 'hold' ? `工作台现在起拦着我自己去动这条线程，${until ? `到 ${stewardAgreementWhen(until, false)} 为止` : '到用户说可以动了为止'}。他自己随时能动。` : until ? `到 ${stewardAgreementWhen(until, false)} 为止。` : '没有写到期。' } };
  });
}
async function stewardAgreementEnd(args, ctx) {
  const tainted = stewardTurnTaintedBy(ctx), spoken = await stewardSpokenRow(ctx), about = (await stewardAgreementsRead()).find(one => one.id === String(args.id || ''));
  const threadGone = about?.kind === 'hold' && await fsp.stat(sessionPath(about.sessionId)).then(() => false, error => error.code === 'ENOENT');   // nothing left to leave alone
  const ended = await stewardAgreementsChange((entries, now) => {
    const entry = entries.find(one => one.id === String(args.id || '')), no = result => ({ keep: false, result });
    if (!entry) return no(stewardFail('not_found', '清单里没有这一条'));
    if (entry.state !== 'on') return no({ ok: true, id: entry.id, unchanged: true });
    if (stewardAgreementIsPersons(entry.kind) && !stewardAgreementOver(entry, now) && !threadGone) {
      if (tainted.length) return no(stewardAgreementTainted(tainted));
      const heard = spoken && String(spoken.createdAt || '') !== entry.saidAt && stewardQuoteInSource(args.quote, [String(spoken.content || '')]).ok;
      if (!heard) return no(stewardFail('needs_person', '这一条是用户定的，还没到期。他在这条消息里说了不用再守，才用 quote 引他那句原话收掉；没说就留着。他也可以自己在「说好的事」里拿掉'));
    }
    Object.assign(entry, { state: 'done', endedAt: nowIso() });
    return { result: { ok: true, id: entry.id, ended: true, entry } };
  });
  if (!ended.ended) return ended;
  const { entry, ...result } = ended;
  stewardAppendDecision({ tool: 'steward_agreement', pressed: ctx?.userPressed, args: { action: 'end', id: entry.id, kind: entry.kind }, targetSessionId: entry.sessionId, permissionMode: '', mayAct: stewardAgreementIsPersons(entry.kind) ? 'user' : 'auto', undoRef: null, basis: {} });
  if (entry.kind === 'hold') stewardHoldEnded(entry.sessionId);
  return result;
}
async function stewardImplAgreement(args, ctx, config) {
  return args.action === 'add' ? stewardAgreementAdd(args, ctx, config) : args.action === 'end' ? stewardAgreementEnd(args, ctx) : stewardFail('invalid_request', 'action must be add or end');
}

// ── the page ──
async function stewardAgreementsPage(config) {
  const now = Date.now(), entries = (await stewardAgreementsRead()).filter(entry => entry.state === 'on'), rank = entry => (stewardAgreementOver(entry, now) ? 4 : 0) + STEWARD_AGREEMENT_KINDS.indexOf(entry.kind);
  const rows = await Promise.all(entries.sort((a, b) => rank(a) - rank(b) || String(b.at).localeCompare(String(a.at))).map(async ({ id, kind, text, note, until, saidAt, at, sessionId }) => ({ id, kind, text, note, until, over: stewardAgreementOver({ until }, now), at: saidAt || at,
    ...(sessionId ? { sessionId, title: await stewardDisplayTitleOf(sessionId) } : {}) })));
  for (const row of await stewardThreadDigestRows(config)) if (row.watchNote) rows.push({ id: 'watch:' + row.sessionId, kind: 'handover', text: row.watchNote, note: '', until: '', over: false, at: '', sessionId: row.sessionId, title: row.displayTitle });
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
  if (gone.entry.kind === 'hold') stewardHoldEnded(gone.entry.sessionId);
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
  holdStops: stewardHoldStops, holdReason: stewardHoldReason, holdOf: stewardHoldOf, handleAgreementRoutes: handleStewardAgreementRoutes,
});
SchedulerHooks.threadHeld = stewardHoldsTask;
