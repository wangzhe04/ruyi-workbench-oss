// What was agreed between the person and the steward, in one list (3.4; plan 170, item 6): lasting wishes, threads that are to be left alone, what
// the steward has promised, what is not finished. It goes along with every request of the steward (13o), so it does not hang on a summary of the
// talk or on the memory of a model. The person sees it on the page of the steward and takes entries off it.
//
// Who may write an entry
//   wish, hold    the person alone. The entry IS the person's sentence, copied out of a message that he sent to the steward; the program looks it up
//                 there and takes it whole: half of "never send it" is "send it". Nothing from a web page, a file, a notice of the inbox or another
//                 thread can get in as if he had said it. What the steward adds in its own words stands beside it, marked as its own, and not at all
//                 in a turn that has read something from outside. A hold needs a sentence about that very thread.
//                 What stands on the list is changed only by what he says in the message that is being answered, and not in a turn that has read
//                 something from outside: the same old sentence with an earlier day would end a hold that he never ended.
//   promise, open the steward, about itself. Not in a turn that has read something from outside: a page could have dictated it.
//   An entry never permits anything: rights, answers and approvals go their own ways (13j, 13p1) and none of them reads this list.
// How it ends
//   a wish or a hold: its day comes, the person takes it off the page, or he says so in a message: a sentence about it that lets it go. Whether he
//   does is read from his words, not from the model. When that is not clear it stays, and the page and the button are there for him;
//   a promise or something open: the steward ends it when it is done, or the person takes it off. What the person took off is not written back.
// The day
//   stands as the clock on the wall shows it, without a time zone: "before Friday" is Friday where the computer is, also after a journey. Whether
//   it is over is worked out each time and never written down: a clock that ran ahead for an hour ends nothing. When the day of a hold, a promise
//   or something open has come, the steward is woken for it once.
// A hold is kept by the program: nothing that the steward does by itself reaches that thread (13g for every tool, 13p for its own round, 13t and 13s
//   for scheduled tasks), and it says which sentence held it back. The person is never held back: neither in the thread, nor with a button, nor when he
//   names the thread to the steward - unless the same message says to leave it alone.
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
// "Leave it alone", in the ways people say it. Meant is the thread itself: "don't touch the original files" is an instruction for the work. A word that
// is missing here costs one press of a button; so does one too many.
const STEWARD_LEAVE_ALONE_RE = new RegExp([
  /(?:别|不要|不能|不许|不准|不可以|勿|不用|不必|先不|暂不|暂时不)(?:再|先|去|[急忙]着|自己|随便|给我|让[它他])*(?:动|碰|管|理|做|弄|办|跑|继续|接着(?:做|办|跑|弄)?|往下(?:做|走|跑)?|推进|处理|开始)(?=\s*(?:[它他这那了吧啊哦呀的]|[^\s\p{L}\p{N}]|$))/u,
  /(?<![不别要用])(?:暂停|先停|停一下|停着)|(?:放|搁)(?:着|一放|一搁|一边)(?=\s*(?:[它他这那了吧啊哦呀]|[^\s\p{L}\p{N}]|$))|搁置|先缓|缓一?缓|我(?:自己|亲自)来/u,
  /(?<![不别要用必能])再等|(?<![不别要用必])等[^。!?\n]{1,16}再(?:动|说|管|继续|接着|往下|做|弄|跑|处理|开始)|再说(?![一明清])/u,
  /\bleave\b[^.!?\n]{0,80}?\balone\b|\bleave (?:it|this|that|them) (?:be|for now|as)\b|\bhold off\b|\bon hold\b|\bhands off\b|\b(?:can|must|should|has to|let (?:it|that|this)) wait\b|(?<!n.t |not |no )\bpause\b|\bnot (?:yet|now)\b/u,
  /\b(?:don.?t|do not|never|not to|nobody|stop)(?:\s+(?:please|ever|yet|even|should))*\s+(?:touch|continue|resume|proceed|go on|go ahead|carry on|start|run|working on|work on|move)(?=\s*(?:[^\s\p{L}\p{N}]|$)|\s+the\s{2}|\s+(?:it|this|that|them|until|till|yet|before|for|now|any|with (?:it|this|that))\b)/u,
].map(one => one.source).join('|'), 'u');
const STEWARD_LET_GO_RE = /(?<!不)可以|不用|不必|无需|不需要|不再|(?:别|不要)再|取消|算了|作废|解除|放开|恢复|接着|继续|开始|[动做跑弄办]吧|改(?:到|成|为|在)|提前|推迟|照常|随便|随你|回来了|\b(?:ok(?:ay)?|may|can(?!['’]?t\b|not)|go (?:on|ahead)|carry on|continue|resume|start|proceed|no longer|any ?more|no need|drop|forget|cancel|lift|never ?mind|instead|change|back)\b/i;
const STEWARD_OTHER_DAY_RE = /往后|顺延|延(?:到|后|长)|[推挪]到|\b(?:until|till|extend|postpone|delay|move)\b/i;
const STEWARD_SENTENCE_END_RE = /[。！？\n]|[!?](?=\s)|(?<!\b(?:[Mm]rs?|[MmDd][rs]|[Nn]o|[Ss]t|vs|e\.g|i\.e|etc))\.(?=\s+[^\p{Ll}\s])/gu;   // "e.g. the quotation" goes on: too much of a sentence is right, too little is not
const STEWARD_ASKS_RE = /[?？]|[吗么呢]\s*$|是不是|有没有|能不能|可不可|要不要/;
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
    .map(row => ({ id: row.id, kind: row.kind, text: text(row.text, STEWARD_AGREEMENT_CHARS + 2), note: text(row.note, STEWARD_AGREEMENT_CHARS), sessionId: safeSessionId(row.sessionId) || '',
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

// ── what his words say ──
const stewardTitlesOf = async (sessionId, config) => { const head = sessionId ? await stewardReadSessionHead(sessionId) : null; return head ? `${stewardThreadDisplayTitle(head, config)} ${head.title || ''}` : ''; };
const stewardWordsShared = (words, title) => { const said = new Set(stewardNamedTerms(words)); return stewardNamedTerms(title).filter(term => said.has(term)).length; };
// He names this thread, and no other one better: "go on with the contract check" does not mean "contract list".
async function stewardNamesThread(words, own, sessionId) {
  const hits = stewardWordsShared(words, own);
  return hits > 0 && !(await stewardOtherThreadTitles(sessionId)).some(other => stewardWordsShared(words, other) > hits);
}
// The words of the title itself do not count: a thread may be called "paused orders".
const stewardSaysLeaveAlone = (words, own) => STEWARD_LEAVE_ALONE_RE.exec(stewardNamedTerms(own).reduce((rest, term) => rest.split(term).join(' '), String(words).normalize('NFKC').toLowerCase()));
// The whole sentence around what was quoted, the last one when he said it twice. A line under a heading ("Never do this:") takes the heading along.
function stewardSentenceOf(content, quote) {
  const flat = String(content).trim().replace(/\s+/g, gap => gap.includes('\n') ? '\n' : ' '), words = stewardFoldWs(quote), at = flat.replace(/\n/g, ' ').lastIndexOf(words);
  const ends = [...flat.matchAll(STEWARD_SENTENCE_END_RE)].map(end => end.index + 1), from = ends.findLast(end => end <= at) || 0, to = ends.find(end => end >= at + words.length) || flat.length;
  const heading = /(?:^|\n)([^\n]*[:：])\n(?: ?(?:[-*•·]|[(（]?\d{1,2}[.)）、])[^\n]*\n)*[^\n]*$/.exec(flat.slice(0, from));
  return stewardFoldWs((heading ? heading[1] + ' ' : '') + flat.slice(from, to)).replace(/[。.]$/, '');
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
// Every tool of the steward passes here (13g). Free are: the button that the person presses, and a message of his that names the thread and says nowhere
// "leave it alone" ("go on with this one, not with that one" is not clear enough: a button). In his own turn stopping and refusing are free as well:
// "stop everything" must not wait for a name.
async function stewardHoldStops(tool, args, ctx, config) {
  if (!STEWARD_HOLD_TOOLS.has(tool) || ctx?.probe === true || ctx?.userPressed === true) return null;   // probe: would the button work (13p)
  const sessionId = safeSessionId(tool === 'steward_decide' ? args?.missionId : args?.sessionId), action = String(args?.action || '');
  if (!sessionId || (tool === 'steward_thread_permission' && typeof args.capabilities?.watch === 'boolean')) return null;
  const why = await stewardHoldReason(sessionId);
  if (!why) return null;
  const present = stewardUserDirected(ctx);
  if (present) {
    if (['steward_thread_stop', 'steward_thread_prioritize'].includes(tool) || (['steward_decide', 'steward_run_action'].includes(tool) && ['deny', 'reject', 'pause', 'stop'].includes(action))) return null;
    const said = String((await stewardSpokenRow(ctx))?.content || ''), own = await stewardTitlesOf(sessionId, config);
    if (await stewardNamesThread(said, own, sessionId) && !stewardSaysLeaveAlone(said, own)) return null;
  }
  return stewardFail('propose_required', why + (present ? '。他这条消息没有说清现在可以动它。他说了可以动，就先用 steward_agreement 的 end 引他那句话收掉这一条，再来做；拿不准就把这一步作为按钮交给他。不要重试'
    : '。这一步先不做，要紧的话作为按钮交给用户，并说清是哪句话拦着的。不要重试'), { reason: 'agreed_hold', sessionId });
}
// A hold is over (its day came, or it was ended). Nobody else comes back to a thread that stopped unfinished in the meantime.
// The overview does not know it any more either when it has been quiet for more than a day.
async function stewardLookAgain(sessionId) {
  if ((await readConfig()).stewardEnabledV1 !== true) throw Object.assign(new Error('steward.disabled'), { code: 'steward.disabled' });   // not "nothing to do": later
  const head = await stewardReadSessionHead(sessionId);
  return head && head.id ? stewardRecoveryEvent(sessionId, sessionMissionId(head) || sessionId) : null;
}
// A task that writes into a thread of its own when its time comes (13s). It is the person's own order as well, so the later word counts. One that the
// steward made counts as his word only when it was made while the hold stood on the list: then he named the thread or pressed the button (13t).
// The agreement is one with the steward: while the steward is switched off, his own tasks run.
// One that was to run only once does not come again, so this is said; the others say it in their history.
async function stewardHoldsTask({ sessionId, task, occurrenceKey, mode }) {
  const made = task.createdBy === 'steward' ? 'at' : 'saidAt';
  if (made === 'saidAt' && (await readConfig()).stewardEnabledV1 !== true) return false;
  const held = await stewardHoldOf(sessionId);
  if (!held || held[made] <= String(task.createdAt || '')) return false;
  if (task.schedule.kind === 'once') void SchedulerHooks.onSchedulerNotice({ kind: 'agreed_hold', taskId: task.id, title: task.title, occurrenceKey, mode, at: nowIso() }).catch(() => {});
  return true;
}
// With every look of the inbox (13i), and at once when a hold is ended. A day that has come is told once: `toldAt` is written when the turn that heard
// of it went well (13m stewardNoteHandled), so a model that is down, or a start in between, loses nothing. The same for a hold that he ended: nobody
// needs to be told, but the thread may have stopped unfinished in the meantime.
const stewardAgreementsAsked = new Map();                  // which entry is on its way, and since which run of the inbox
async function stewardAgreementsDue() {
  const now = Date.now(), all = await stewardAgreementsRead(), entries = all.filter(entry => entry.state === 'on'), isNew = entry => !entry.toldAt && stewardAgreementsAsked.get(entry.id) !== stewardRuntime.generation;
  const early = entries.filter(entry => entry.toldAt && !stewardAgreementOver(entry, now)).map(entry => entry.id);   // the clock was ahead
  if (early.length) { for (const id of early) stewardAgreementsAsked.delete(id); await stewardAgreementsChange(all => { for (const entry of all) if (early.includes(entry.id)) delete entry.toldAt; return {}; }); }
  const due = entries.filter(entry => entry.kind !== 'wish' && stewardAgreementOver(entry, now) && isNew(entry)), ended = all.filter(entry => entry.kind === 'hold' && entry.state !== 'on' && isNew(entry));
  if (!due.length && !ended.length) return;
  for (const entry of [...due, ...ended]) stewardAgreementsAsked.set(entry.id, stewardRuntime.generation);
  const again = (await Promise.all(due.filter(entry => entry.kind === 'hold').map(entry => stewardLookAgain(entry.sessionId).catch(() => null)))).filter(Boolean), nothing = [];
  for (const entry of ended) {
    try { const event = await stewardLookAgain(entry.sessionId); if (event) again.push({ ...event, payload: { ...event.payload, agreementId: entry.id } }); else nothing.push({ payload: { agreementId: entry.id } }); }
    catch { stewardAgreementsAsked.delete(entry.id); }      // could not be read, or the steward is just being switched off: with the next look
  }
  if (nothing.length) await stewardAgreementsTold(nothing).catch(() => {});   // could not be written: looked at once more after the next start, and what is due is told now all the same
  stewardOnInboxBatch([...due.map(entry => ({ inboxSeq: 0, kind: 'reminder', sessionId: entry.sessionId, missionId: entry.sessionId, runId: '', seq: entry.id, at: nowIso(), count: 1,
    payload: { source: 'agreements', notice: 'agreement_over', agreementId: entry.id, summary: { hold: '「先别动」到时间了，可以接着管这条线程了', promise: '答应用户的事到时间了', open: '没完的事到时间了' }[entry.kind] + `：「${sessionTextPrefix(entry.text, 120)}」（清单里的 ${entry.id}）` } })), ...again]);
}
function stewardHoldEnded() { if (stewardRuntime.running) void StewardHooks.agreementsDue(); }   // at once; when it is not running now, with the first look after it starts
async function stewardAgreementsTold(events) {
  const ids = events.map(event => event?.payload?.agreementId || '').filter(Boolean);
  if (ids.length) await stewardAgreementsChange(entries => { for (const entry of entries) if (ids.includes(entry.id)) entry.toldAt = nowIso(); return {}; });
}

// ── the tool ──
// The sentence in which the person said it: from the newest message back through the talk with the steward.
async function stewardAgreementSource(ctx, quote) {
  const live = ctx?.session?.messages || [], stored = (await loadSession(STEWARD_SESSION_ID, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null))?.messages || [];
  const own = [...stored, ...live].filter(row => compactionSaidByPerson(row) && typeof row.content === 'string').sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const row = own.findLast(one => stewardQuoteInSource(quote, [one.content]).ok);
  if (!row) return stewardQuoteInSource(quote, own.map(one => one.content));
  const words = stewardFoldWs(quote), whole = stewardSentenceOf(row.content, quote), saidAt = String(row.createdAt || '');
  if (whole.length <= STEWARD_AGREEMENT_CHARS) return { ok: true, text: whole, saidAt };
  if (STEWARD_NEGATED_RE.test(whole.split(words).join(' '))) return { ok: false, code: 'sentence_too_long', message: '这句话太长，引文以外还有「不」「别」这样的字，只记一段可能会记反。换一段把它们都带上的（最多 200 字）；做不到就请他用一句短话再说一遍' };
  return { ok: true, text: `…${words}…`, saidAt };
}
// Is the sentence about this very thread? It names it - or it says "leave it alone" in the message that is being answered, and up to there names no other.
async function stewardHoldFits(quote, text, fresh, sessionId, config) {
  const own = await stewardTitlesOf(sessionId, config), said = fresh && stewardSaysLeaveAlone(text, own);
  if (await stewardNamesThread(quote, own, sessionId) || await stewardNamesThread(text, own, sessionId)) return true;
  return Boolean(said) && !(await stewardOtherThreadTitles(sessionId)).some(other => stewardWordsShared(said.input.slice(0, said.index + said[0].length), other));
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
  const made = { id: makeId('agr'), kind, text: source.text, note: persons && !tainted.length ? own : '', sessionId, until, saidAt: source.saidAt, at: nowIso(), state: 'on' }, fresh = Boolean(spokenAt) && made.saidAt === spokenAt;
  if (kind === 'hold' && !await stewardHoldFits(args.quote, made.text, fresh, sessionId, config)) return stewardFail('other_thread', '这句话里听不出说的是这条线程。引他说先别动它的那一句；他没点名、说不准是哪条，就问他一句');
  // What he now says about a thread that is held: that it is to be left alone (until another day), or that it may go on earlier. Not a question, not a word in passing.
  const moves = kind !== 'hold' || (!STEWARD_ASKS_RE.test(made.text) && (STEWARD_LET_GO_RE.test(made.text) || STEWARD_OTHER_DAY_RE.test(made.text) || stewardSaysLeaveAlone(made.text, '')));
  // Is it the same thing once more? For a thread to be left alone the thread itself says so, for the others the words do: "as before: X" is X again.
  const words = stewardFoldMessage(made.text), again = entry => { const old = stewardFoldMessage(entry.text); return stewardAgreementIsPersons(entry.kind) === persons && (kind === 'hold' && entry.kind === 'hold' ? entry.sessionId === sessionId : persons && old ? words.includes(old) : words === old); };
  const same = entry => entry.kind === kind && entry.sessionId === sessionId && again(entry);
  return stewardAgreementsChange((entries, at) => {
    const no = (code, message) => ({ keep: false, result: stewardFail(code, message) });
    // Ended is ended, and so is what has run out: nothing that the person said before it comes back by itself. When he says it again, it is another
    // message. A promise that he took off can only come back in an answer to him.
    // For the message that is being answered the order is known without a clock, but for one thing: he may have pressed "take off" since.
    const past = entry => fresh ? entry.saidAt === made.saidAt || (entry.state === 'removed' && made.saidAt <= entry.endedAt && entry.endedAt <= made.at) : made.saidAt <= (entry.endedAt || entry.saidAt);
    if (entries.some(entry => again(entry) && (persons ? !stewardAgreementHolds(entry, at) && past(entry) : entry.state === 'removed' && spokenAt <= entry.endedAt))) return no('taken_off', persons ? '这句话已经到期，或者已经从清单上收掉了。用户重新说一遍才能再写' : '用户把这一条拿掉了，不要写回来');
    const before = entries.find(entry => entry.state === 'on' && same(entry)), stands = Boolean(before) && persons && stewardAgreementHolds(before, at);
    if (stands && (!fresh || tainted.length || !(moves || before.saidAt === made.saidAt))) return before.text === made.text && before.until === until ? { keep: false, result: { ok: true, id: before.id, kind, text: before.text, ...(until ? { until } : {}), unchanged: true } }
      : no('needs_person', `清单上的「${before.text}」照原样留着（${before.until ? `到 ${stewardAgreementWhen(before.until, false)} 为止` : '没写到期'}），没有改。用户定的只有他能改：他在这条消息里说了新的日子，并且这一回合没有读过外部内容，才引那一句来改。不要重试；他像是想改的话，告诉他现在是怎么记的，请他直说改到哪天，或自己在「说好的事」里拿掉`);
    // One sentence can hold two wishes, and only one of them ends on Friday: the entry stays as long as the longer one.
    if (stands && kind === 'wish' && before.saidAt === made.saidAt && (!before.until || (until && until < before.until))) made.until = before.until;
    if (before) Object.assign(before, made, { id: before.id, note: made.note || (before.text === made.text ? before.note : ''), toldAt: undefined });
    else entries.push(made);
    for (const old of entries.filter(entry => entry.state !== 'on' && again(entry))) entries.splice(entries.indexOf(old), 1);   // it counts again: not "taken off" at the same time
    const room = STEWARD_AGREEMENT_ROOM[persons ? 'person' : 'steward'], used = entries.filter(entry => entry.state === 'on' && stewardAgreementIsPersons(entry.kind) === persons && !(persons && stewardAgreementOver(entry, at)));
    if (used.length > room.rows || used.reduce((sum, entry) => sum + entry.text.length + entry.note.length, 0) > room.chars) return no('capacity_exceeded', persons ? '清单上用户的要求已经满了，这一条没有写进去。告诉他，请他在管家页面的「说好的事」里拿掉不再要的' : '清单上我自己的这一半已经满了，这一条没有写进去。先把做完的收掉');
    const id = before ? before.id : made.id;
    stewardAppendDecision({ tool: 'steward_agreement', pressed: ctx?.userPressed, args: { action: 'add', id, kind }, targetSessionId: sessionId, permissionMode: '', mayAct: persons ? 'user' : 'auto', undoRef: null, basis: {} });
    return { result: { ok: true, id, kind, text: made.text, ...(made.until ? { until: made.until } : {}), ...(before ? { updated: true } : {}),
      note: kind === 'hold' ? `工作台现在起拦着我自己去动这条线程，${until ? `到 ${stewardAgreementWhen(until, false)} 为止` : '到用户说可以动了为止'}。他自己随时能动。` : made.until ? `到 ${stewardAgreementWhen(made.until, false)} 为止。` : '没有写到期。' } };
  });
}
// Does he let go of this entry? In a sentence of the message that is being answered, about the thread or the wish itself, not as a question - and for a
// thread nothing else in the message may say "leave it alone".
async function stewardLetsGo(spoken, quote, entry, config) {
  const content = String(spoken?.content || '');
  if (!content || String(spoken.createdAt || '') === entry.saidAt || !stewardQuoteInSource(quote, [content]).ok) return false;
  const text = stewardSentenceOf(content, quote), own = await stewardTitlesOf(entry.sessionId, config);
  if (STEWARD_ASKS_RE.test(text) || !STEWARD_LET_GO_RE.test(text)) return false;
  if (entry.kind === 'wish') return stewardWordsShared(text, own + ' ' + entry.text) > 0;
  // "Leave it alone until I am back" - "I am back": his reason stands for the thread, too, the words "leave it alone" do not.
  return !stewardSaysLeaveAlone(content, own) && stewardNamesThread(text, own + ' ' + entry.text.normalize('NFKC').toLowerCase().replace(new RegExp(STEWARD_LEAVE_ALONE_RE.source, 'gu'), ' '), entry.sessionId);
}
async function stewardAgreementEnd(args, ctx, config) {
  const tainted = stewardTurnTaintedBy(ctx), about = (await stewardAgreementsRead()).find(one => one.id === String(args.id || '')), heard = Boolean(about) && await stewardLetsGo(await stewardSpokenRow(ctx), args.quote, about, config);
  const threadGone = about?.kind === 'hold' && await fsp.stat(sessionPath(about.sessionId)).then(() => false, error => error.code === 'ENOENT');   // nothing left to leave alone
  const ended = await stewardAgreementsChange((entries, now) => {
    const entry = entries.find(one => one.id === String(args.id || '')), no = result => ({ keep: false, result });
    if (!entry) return no(stewardFail('not_found', '清单里没有这一条'));
    if (entry.state !== 'on') return no({ ok: true, id: entry.id, unchanged: true });
    if (stewardAgreementIsPersons(entry.kind) && !stewardAgreementOver(entry, now) && !threadGone) {
      if (tainted.length) return no(stewardAgreementTainted(tainted));
      if (!heard || entry.saidAt !== about.saidAt) return no(stewardFail('needs_person', '这一条是用户定的，还没到期。他在这条消息里说清了不用再守它，才用 quote 引那一句收掉；没说、问了一句、说的是别的、又说了先别动，都留着。他也可以自己在「说好的事」里拿掉'));
    }
    Object.assign(entry, { state: 'done', endedAt: nowIso() });
    return { result: { ok: true, id: entry.id, ended: true, entry } };
  });
  if (!ended.ended) return ended;
  const { entry, ...result } = ended;
  stewardAppendDecision({ tool: 'steward_agreement', pressed: ctx?.userPressed, args: { action: 'end', id: entry.id, kind: entry.kind }, targetSessionId: entry.sessionId, permissionMode: '', mayAct: stewardAgreementIsPersons(entry.kind) ? 'user' : 'auto', undoRef: null, basis: {} });
  if (entry.kind === 'hold') stewardHoldEnded();
  return result;
}
async function stewardImplAgreement(args, ctx, config) {
  return args.action === 'add' ? stewardAgreementAdd(args, ctx, config) : args.action === 'end' ? stewardAgreementEnd(args, ctx, config) : stewardFail('invalid_request', 'action must be add or end');
}

// ── the page ──
async function stewardAgreementsPage(config) {
  const now = Date.now(), entries = (await stewardAgreementsRead()).filter(entry => entry.state === 'on'), rank = entry => (stewardAgreementOver(entry, now) ? 4 : 0) + STEWARD_AGREEMENT_KINDS.indexOf(entry.kind);
  const rows = await Promise.all(entries.sort((a, b) => rank(a) - rank(b) || String(b.at).localeCompare(String(a.at))).map(async ({ id, kind, text, note, until, saidAt, at, sessionId }) => ({ id, kind, text, note, until, over: stewardAgreementOver({ until }, now), at: saidAt || at,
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
  holdStops: stewardHoldStops, holdReason: stewardHoldReason, holdOf: stewardHoldOf, handleAgreementRoutes: handleStewardAgreementRoutes,
});
SchedulerHooks.threadHeld = stewardHoldsTask;
