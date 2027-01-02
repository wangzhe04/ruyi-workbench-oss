// The stop key of the desktop component, as the workbench sees it (3.4; plan 168, step 共0).
//
// The key itself belongs to the component (mcp/ai-computer-control, utils/hands.py): that is the process which moves the mouse, so the key
// works in the browser version as well, for the components that Claude Code starts itself, and is gone when the process is gone. The two
// sides share two small files in the data folder of the component, because Claude Code's component has no other line to the workbench:
//
//   hands-stopped.json   written by the component after it has let go: { why, key, at, pid, created }. The workbench adds kept: true, and
//                        then it holds until the person allows it again (resume), whatever becomes of the process that wrote it.
//   hands-stopped-key.json   4.0: the same words beside it, only for as long as a takeover stands in the file above and somebody (a virus scanner) has that file in use:
//                        Windows replaces none that is, and the key says more than a takeover. Without a stop in the file it says nothing.
//   hands.json           what the person chose in the settings: { stop_key, pause_on_person, lang }. And `allowed`: the `at` of the stop that
//                        was lifted last, so that another Ruyi with the same folder knows that a person took the file away. Since 4.0 `sharing`
//                        and `presenting`, too.
//   hands-given.json     4.0: what the person has handed over: { desktop: { at } | null, windows: [{ handle, pid, born, title, process, at }],
//                        screen: { id, arrangement, at } | null, asked: [arrangement] }. Written here, when the person clicks, and only read by the
//                        component (utils/sharing.py), which refuses what it needs and was not given: { ok: false, held_back: 'window' | 'desktop' | … }.
//   hands-back.json      4.0: { windows: [{ handle, pid, at }] }: windows that the person has taken back by using them, or that are gone. Written by the component.
//
// When the key was pressed, every turn and every helper that used the desktop is stopped as with the Stop button. Which ones: `around` notes
// it for each call that Ruyi makes, `turnEvent` for the calls of a command-line engine and of a helper. A turn that never touched the desktop
// goes on. The file is looked at all the same, more than once a second while the server runs: a stop holds also when no call was recognised.
// The turns are ended a tenth of a second after the press. Ending a turn can end its component, and that one has to let go of its keys and mouse
// buttons first: Windows keeps them down for a program that is gone, and nobody else can release them, because Windows does not say whether
// the person holds the same key.
// A turn that was refused the desktop, or lost it, keeps that (`desktopRefused`) until a later call of the same server goes through: a scheduled
// task then waits for the person (13s). Only the answer of a call says so. What a command-line engine calls may be another tool with the same name.
// why 'person' (a setting, off as shipped): the person took the mouse. The desktop is off limits in the same way, but no turn is ended: the model
// hears it as the answer of its tool.
// Nobody calls this file by name: it binds what it offers to DesktopHandsHooks, and so stays outside the ring of modules.
const DesktopHands = (() => {
  const LOOK_MS = 100, SLOW_MS = 700, AFTER_MS = 30000;    // the key works 20 s after the last input (hands.py AFTER_S)
  const HANG_MS = 250, SOON = 5;                           // a reading of the file that takes longer hangs: the next one does not wait for it. So often one that fails is soon tried again
  const LET_GO_MS = 100, FILE_MS = 2000;                   // so long a component has to release its keys, and to write its file: it waits up to 1.5 s for the clipboard
  const now = () => performance.now(), pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });   // no waiting by the clock: it can be set
  const folder = () => String(process.env.WCW_DATA_DIR || '').trim()
    || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ai-computer-control', 'data') : path.join(os.homedir(), '.ai-computer-control'));
  const stopFile = () => path.join(folder(), 'hands-stopped.json'), besideFile = () => path.join(folder(), 'hands-stopped-key.json'), choiceFile = () => path.join(folder(), 'hands.json'), givenFile = () => path.join(folder(), 'hands-given.json'), backFile = () => path.join(folder(), 'hands-back.json');
  // null: there is no such file. undefined: it cannot be read now (in use, no rights, not complete), and that says nothing.
  const parsed = text => { const row = JSON.parse(text); return row && typeof row === 'object' ? row : undefined; }, unread = error => error.code === 'ENOENT' ? null : undefined;
  const read = file => { try { return parsed(fs.readFileSync(file, 'utf8')); } catch (error) { return unread(error); } };      // the whole program waits for it
  const readAside = file => fsp.readFile(file, 'utf8').then(parsed).catch(unread);
  // Names that only a server for the desktop has, for one that the person gave another name in the settings of a command-line engine.
  const UNMISTAKABLE = new Set(['mouse_click', 'mouse_move', 'mouse_drag', 'mouse_scroll', 'scroll_at', 'type_text', 'press_key', 'hotkey', 'key_down', 'key_up', 'ui_invoke', 'ui_step', 'ui_steps', 'ocr_click', 'vision_click', 'unreal_do']);
  let stopped = null, note = null;         // what the page hears: { why, key, at }, and the file that belongs to it
  let lifts = 0, lifting = null;           // how often a stop was lifted, and the lifting that is under way
  let keeping = null, writing = null, unkept = false;
  let ended = Promise.resolve();           // until the turns of the last press have been told to stop
  let silent = '';                         // our component that is stopped, but whose file never came
  let filed = 0;                           // `at` of the stop that surely stands in the file

  // A stop that nobody kept ends with the program that wrote it; the component clears such a file away itself. undefined: not known yet.
  // While a server runs it keeps every stop within a second. So this is about a file from before, and the number in it may belong to
  // another program by now. When that one was started tells it.
  let judged = {};
  function isOver(row) {
    if (row.kept || !row.pid) return false;
    if (Math.abs(Date.now() - Number(row.at) * 1000) < 10000) return false;
    try { process.kill(Number(row.pid), 0); } catch (error) { if (error.code === 'ESRCH') return true; }
    if (!row.created) return false;
    const id = row.pid + ' ' + row.created;
    if (judged.id !== id) {
      const mine = judged = { id, over: undefined };
      void ServerOwnership.windowsProcessStart(Number(row.pid)).then(stamp => {   // 100 ns since 1601; '' when Windows does not say: then the stop counts
        mine.over = stamp !== '' && Math.abs(Number(stamp) / 1e7 - 11644473600 - Number(row.created)) > 1;
        known();
      });
    }
    return judged.over;
  }
  // Only a file that was read is a stop. Only the button ends one, here or in another Ruyi with the same folder: when the file has gone in
  // any other way it is written again. Until then, mostly for less than a second, the components may act.
  let guessed = 0;                         // `at` of a stop that was made out of an answer (heard): the file of that press is older, when it can be read after all
  function look() {
    if (lifting || stopped?.stopping) return stopped;
    const row = read(stopFile()), over = row === undefined ? undefined : row === null || isOver(row);
    if (over === false) {
      filed = Number(row.at);
      const person = row.why === 'person', other = !!note && Number(row.at) > 0 && Number(row.at) !== note.at && !(note.at === guessed && Number(row.at) < guessed);
      if (!row.kept) silent = '';
      if (other && read(choiceFile())?.allowed === note.at) { stopped = note = null; lifts += 1; early = new WeakMap(); }   // ours was lifted elsewhere, this is the next one
      if (!stopped || stopped.why === 'person' && !person || !row.kept && other && (stopped.why === 'person' || !person)) pressed(row);
      else if (!row.kept || person !== (stopped.why === 'person') || other && Number(row.at) < note.at) keep();      // ours is the later one
      else note = row;   // as another Ruyi may have written it
    } else if (over && stopped) {
      const choice = read(choiceFile());
      if (choice === undefined) return stopped;   // whether somebody allowed it cannot be read now: the next look asks again
      if (choice?.allowed === note.at) lifted(); else keep();
    }
    return stopped;
  }
  // While a reading of the loop hangs, the state is told and an answer is heard without one that the whole program would wait for: what is known counts. An
  // act of Ruyi asks the file itself all the same (refusal), and so does the button (resume).
  const known = () => hanging ? stopped : look(), status = () => ({ stopped: known(), share: shared() });
  const inUse = () => now() < until || working().some(one => one?.usedDesktop);
  // 13ce: the person said "stop". Mouse and keyboard are let go as when the person takes them: no turn ends, and the button lets Ruyi go on. Only
  // while something of ours has its hands there; otherwise the word was about the voice. The component sees the file before its next movement.
  // true: the file is there, so it is so.
  // The word can also come while the model still thinks about what it was just asked. Then the turns at work remember it: the first step one of them takes on
  // the desktop within two minutes is not taken, and the stop stands. A turn that never gets there goes on, nothing is to be seen of it.
  // Publish without replacing a stop that arrived while the write was waiting for the disk.
  async function writeSpoken(row, previous) {
    const file = stopFile(), part = `${file}.${process.pid}.said`;
    await atomicWriteJson(part, row);
    try {
      if (note?.at !== row.at || !stopped?.stopping) return;
      try { await fsp.link(part, file); return; } catch { /* another stop is there, or this disk has no links (exFAT says EISDIR) */ }
      const there = await readAside(file);
      if (note?.at !== row.at || !stopped?.stopping) return;
      if (there === undefined) throw new Error('Cannot read the desktop stop');
      if (there && there.why !== 'person' && there.at !== previous && isOver(there) !== true) {
        filed = Number(there.at); pressed(there); return;
      }
      if (there) await fsp.rename(part, file);
      else await fsp.copyFile(part, file, fs.constants.COPYFILE_EXCL);
    } finally { await fsp.unlink(part).catch(() => {}); }
  }
  function stopHere() {
    const previous = lifting ? note?.at : undefined;
    pressed({ why: 'person', said: true, key: '', at: Math.max(Date.now() / 1000, (note?.at || 0) + 0.001) }, true, previous);
  }
  const EARLY_MS = 120000;
  let early = new WeakMap();      // turn or helper -> when the word was said
  // → { letGo, lifts, late }. late: the stop holds here, and after two seconds the disk still has not taken the file by which the component goes: nobody can
  // say that it has let go. again: how often Ruyi had been allowed to go on when the word was said. The page says it once more when the thread has taken the sentence
  // before it, and by then the person may have pressed the button.
  async function quiet(again) {
    const none = { letGo: false, lifts };
    if (again !== undefined && again !== lifts) return none;
    if (!stopped && !inUse()) { for (const one of working()) early.set(one, now()); return none; }
    if (stopped && !lifting && (stopped.why === 'key' || stopped.said && !stopped.stopping)) return none;
    if (!stopped?.stopping || lifting) stopHere();
    await soon(keeping);
    const there = !!note && filed === note.at && !stopped.stopping;
    return { letGo: there, lifts, ...(there ? {} : { late: true }) };
  }
  const soon = work => Promise.race([Promise.resolve(work).catch(() => {}), pause(2000)]);      // the disk may hang
  // 09: a helper begins. What was said aloud to its turn was said to it as well, also when it works on after the turn; and so was a "stop" that no act has met yet.
  function joins(live) {
    const turn = turnSettlers.get(live.run.sessionId), one = live.run.turnSeq <= turn?.turnSeqAtStart ? null : turn;      // an earlier one that is taken up again is none of this turn
    live.spoken = one?.spoken === true;
    if (early.has(one)) early.set(live, early.get(one));
  }
  // 13k: a turn that the steward starts while the turn in which he heard the word still runs. The word was said to both.
  function follows(sessionId, from) {
    const one = turnSettlers.get(sessionId), at = early.get(turnSettlers.get(from));
    if (one && at !== undefined) early.set(one, at);
  }
  const tell = news => { const share = shared(); told = JSON.stringify(share); RUYI_EVENTS.emit('desktop.hands', { stopped, share, ...news }); };
  // When it fails, the next look tries again.
  function keep(previous) {
    if (!note || writing === note) return;
    const mine = writing = note, row = { ...mine, kept: true };
    keeping = Promise.resolve(keeping).then(async () => {
      if (note !== mine) return;
      if (stopped.stopping) await writeSpoken(row, previous);
      else await atomicWriteJson(stopFile(), row);
      unkept = false;
      if (note !== mine) return;
      filed = mine.at;
      if (stopped.stopping) { stopped = { ...stopped, stopping: false }; tell(); }
    }).catch(error => {
      if (!unkept) logEvent({ kind: 'desktop_stop_not_kept', error: String(error?.code || error).slice(0, 200) });
      unkept = true;
    }).finally(() => { if (writing === mine) keeping = writing = null; });
  }
  function pressed(row, stopping = false, previous) {
    const why = row.why === 'person' ? 'person' : 'key', at = Number(row.at) || Date.now() / 1000;
    const said = why === 'person' && (row.said === true || stopped?.said === true);      // what was said stays said when a touch of the mouse follows
    if (why === 'key' && given.desktop) void back('desktop');
    // The desktop was in Ruyi's hands, and a moment ago the last turn that used it has ended here: the person just goes on with their own work. Nothing has to
    // be allowed again, unless the person said "stop". Every other stop may belong to somebody else with the same folder: only the button ends it.
    const idle = why === 'person' && !said && sharing() && now() - overAt < 5000 && !working().some(one => one?.usedDesktop) && !theirs(read(givenFile())?.desktop);
    note = { ...row, why, at, ...(said ? { said } : {}) };
    stopped = { why, key: String(row.key || '').slice(0, 40), at: new Date(at * 1000).toISOString(), ...(said ? { said } : {}) };
    if (stopping) stopped.stopping = true;
    if (!row.kept) keep(previous);
    if (idle) { resume().catch(error => { logEvent({ kind: 'desktop_stop_not_lifted', error: String(error?.code || error).slice(0, 200) }); tell(); watch(); }); return; }
    tell(); watch();
    const log = turns => logEvent({ kind: 'desktop_stop_key', why, key: stopped?.key || '', ...turns });
    if (why === 'key') ended = pause(LET_GO_MS).then(() => log(stopAll())).catch(error => log({ error: String(error?.message || error).slice(0, 200) }));
    else log();
  }
  function stopAll() {
    let turns = 0, crews = 0;
    for (const [sessionId, owner] of [...turnSettlers]) {
      if (!owner?.usedDesktop) continue;
      const done = requestSessionExecutionStop(sessionId, sessionExecutionSnapshot(sessionId), 'stop_key', 'you');
      if (!done.ok || !done.stopped) continue;
      turns += 1;
      if (!done.alreadyRequested && typeof StewardHooks.appendUserStop === 'function') StewardHooks.appendUserStop(sessionId, done).catch(() => { /* the record never holds up the stop */ });
    }
    for (const [runId, live] of [...activeAgentRuns]) {
      if (!live?.usedDesktop) continue;
      crews += 1;
      void EventStreamHooks.agentRunAction({ sessionId: live.run.sessionId, runId, action: 'stop', by: 'you' });
    }
    return { turns, crews };
  }
  function lifted() {
    stopped = note = null; lifts += 1; early = new WeakMap();
    if (held()) { users.clear(); void give(row => { if (row.desktop) row.desktop = mark(); }).catch(notGiven); }   // told to go on: what was handed over holds for the next turn
    tell();
  }
  async function lift() {
    const was = note, another = () => Boolean(note) && (note.at !== was?.at || Boolean(note.said) !== Boolean(was?.said));      // stopped once more while the disk was waited for: that was not allowed
    await keeping; if (another()) return;
    if (stopped) await choose(row => row || row === null || lastGoodConfig ? { ...row, ...chosen(lastGoodConfig), allowed: was.at } : row);
    if (another()) return;
    await fsp.rm(besideFile(), { force: true, maxRetries: 2, retryDelay: 50 }).catch(() => { /* without the other one it says nothing */ });
    const there = read(stopFile());   // somebody may have pressed again meanwhile: that is another stop, and the next look finds it
    if (!(there && note && !there.kept && Number(there.at) > note.at)) await fsp.rm(stopFile(), { force: true, maxRetries: 10, retryDelay: 50 });
    if (another()) { filed = 0; if (stopped.said) stopped = { ...stopped, stopping: true }; keep(); tell(); return; }
    // It could not write its file, so it does not see that the file is gone either. The next call starts a new one.
    if (silent) invalidateMcpRuntime(silent);
    silent = '';
    if (stopped) lifted();
    logEvent({ kind: 'desktop_stop_lifted' });
  }
  async function resume() {
    lifting ||= lift().finally(() => { lifting = null; });
    await lifting;
    return { stopped: look(), share: shared() };      // it may have been pressed again meanwhile
  }

  // The looks at the file: every tenth of a second while something of ours has its hands on the desktop, and for as long after it as the key
  // works; otherwise every SLOW_MS. The program does not stand still for them, and the page hears of a stop within about a second, also when one
  // reading fails or hangs (a scanner, a network drive, a computer with much to do): then the next one is soon begun beside it. Never more than two of
  // this file, and one in takenBack: each of them holds one of the few threads (four, as Node comes) that all files of this program go through. When both
  // hang nobody can know, until one of them answers.
  // What was read in this way may be old when it is told: another Ruyi may have lifted that stop meanwhile. So it only says that there is something
  // new, and then the file, which has just answered, is asked once more at once, and for that one reading the program does wait.
  let timer = null, slow = false, until = 0, serving = false;
  let open = 0, hanging = 0, failed = 0;   // readings under way; those of them that hang; how many have failed one after the other
  const isNew = row => row === null ? !!stopped : !(stopped && row.kept && Number(row.at) === note.at && (row.why === 'person') === (stopped.why === 'person'));
  // A takeover stands in the file, or nobody can read it: was the key pressed as well (hands-stopped-key.json)? Only a press after that takeover counts. The next
  // look does not wait for this, and it is one of the two readings. Only one at a time: two that hang would leave none for the file of the key itself.
  let besides = false;
  async function lookBeside(row) {
    if (row === null || row && row.why !== 'person' || stopped?.why === 'key' || besides || open > 1) return;
    open += 1; besides = true;
    const since = lifts, beside = await readAside(besideFile()), after = row ? Number(row.at) : note ? note.at : Date.now() / 1000 - 10;
    open -= 1; besides = false;
    if (beside?.why !== 'key' || !(Number(beside.at) > after)) return;
    const choice = await readAside(choiceFile());      // one that was allowed already and could not be deleted says nothing any more
    if (choice !== undefined && choice?.allowed !== Number(beside.at) && lifts === since && !lifting && stopped?.why !== 'key' && isOver(beside) === false) pressed(beside);
  }
  function polled(row, pending) {
    if (row === undefined) return;
    if (!pending) { if (isNew(row)) look(); return; }
    // A blocked voice write must not delay the stronger key. Ignore readings from before a resume.
    if (pending !== stopped || lifting || !row || row.why === 'person' || isOver(row) !== false) return;
    filed = Number(row.at); pressed(row);
  }
  async function round() {
    const pending = stopped?.stopping && !lifting ? stopped : null;
    if (pending) keep();
    let hangs = false, limit;
    if (open < 2) {
      open += 1;
      const reading = readAside(stopFile()).then(row => {
        open -= 1; if (hangs) hanging -= 1;
        failed = row === undefined ? failed + 1 : 0;
        polled(row, pending);
        void lookBeside(row);
      }).catch(error => logEvent({ kind: 'desktop_stop_not_seen', error: String(error?.code || error).slice(0, 200) }));
      await Promise.race([reading, new Promise(resolve => { limit = setTimeout(() => { hangs = true; hanging += 1; resolve(); }, HANG_MS); })]);
      clearTimeout(limit);
    }
    next();
  }
  function next() {
    clearTimeout(timer); timer = null;
    if (!stopped) over();
    takenBack();
    const busy = !stopped && (inUse() || held());
    if (!busy && !stopped && !serving) return;
    slow = !busy;
    timer = setTimeout(round, !slow || hanging || failed > 0 && failed <= SOON ? LOOK_MS : SLOW_MS);
    timer.unref?.();
  }
  function watch() { until = now() + AFTER_MS; if (!timer || slow) next(); }
  // 13 at the start of the server. What was handed over before is taken back: nobody remembers it. A lent screen stays, it says itself when it is gone.
  function serve() {
    serving = true; look(); if (!timer) next();
    give(row => { if (!theirs(row.desktop)) row.desktop = null; row.windows = row.windows.filter(theirs); }, true).catch(notGiven);
  }

  // Reading the screen is not the hand on the mouse. A batch counts when one of its steps does; they may come as text, the component reads that too.
  function acts(tool, input, includeShows = false) {
    if (includeShows && SHOWS.has(tool)) return true;
    if (BRIDGED_STEP_LIST_ARGS.has(tool)) return [].concat(stewardExemptJsonArg(input?.[BRIDGED_STEP_LIST_ARGS.get(tool)]) || []).some(step => step && acts(step.tool || step.name, stewardExemptStepInput(step), includeShows));
    if (tool === 'ocr_find_text') return Boolean(input?.click) && !/^(?:false|f|no|n|off|0)$/i.test(String(input.click));
    return ACC_DESKTOP_WRITE_TOOLS.has(tool) && tool !== 'message_box' && tool !== 'show_notification';
  }
  const refusal = () => look() && { ok: false, stopped_by_person: true, ...(stopped.why === 'person' ? { person_took_over: true } : {}),
    error: stopped.stopping ? '用户说了「停」，正在停止桌面操作。不要重试或换别的工具操作桌面。' :
      (stopped.said ? '用户说了「停」,如意先松开了鼠标和键盘。' : stopped.why === 'person' ? '用户自己动了鼠标或键盘,如意先停手了。' : '用户按了停止键,如意已经放开鼠标和键盘。') + '用户点「让它继续」之前不能再动桌面:不要重试,也不要改用命令或别的工具去点、去输入。用一句话告诉用户已经停下,停下之前做到了哪里。' };
  // A helper that the turn waits for works for the turn: both stop, and both hear a refusal.
  const turnOf = (sessionId, runId) => activeAgentRuns.get(runId)?.run?.background === true ? null : turnSettlers.get(sessionId);
  function use(sessionId, runId) {
    for (const one of [activeAgentRuns.get(runId), turnOf(sessionId, runId)]) if (one) { one.usedDesktop = true; if (given.desktop) users.add(one); }
    watch();
  }
  // Before a step: was "stop" said when this turn had not touched the desktop yet?
  function saidBefore(sessionId, runId) {
    const mine = [activeAgentRuns.get(runId), turnOf(sessionId, runId)].filter(one => early.has(one));
    if (!mine.some(one => now() - early.get(one) < EARLY_MS)) return;
    for (const one of working()) early.delete(one);          // one word is one stop: after the button it is over
    if (!stopped) stopHere();
  }
  // The server of a call. All that reach our desktop component are one, together with keyboard_send_keys of our own.
  const DESKTOP = 'desktop', serverOf = (name, config) => isDesktopComponentTool(name, config) ? DESKTOP : name.slice(0, name.lastIndexOf('__'));
  const refusals = new WeakMap();   // turn -> server -> why it refused
  // `answer`: what the call got that was refused, or stopped in the middle; null when a call went through.
  function refused(sessionId, runId, server, answer) {
    const turn = turnOf(sessionId, runId), mine = refusals.get(turn) || new Map();
    if (!turn) return;
    mine.delete(server);
    if (answer) mine.set(server, answer.person_took_over ? 'person_took_over' : 'desktop_stopped');
    refusals.set(turn, mine); turn.desktopRefused = [...mine.values()].at(-1);
  }
  // A component answered that the person stopped it. Its file comes a moment later, or never (a full disk): then the answer counts. Not when
  // the stop was lifted while the call was under way. Returns when the turns have been stopped, so that the model is not asked once more.
  async function heard(answer, since, server = '') {
    for (const end = now() + FILE_MS; now() < end && !known() && lifts === since;) await pause(20);
    if (!known() && lifts === since) { silent = server; guessed = Date.now() / 1000; pressed({ why: answer.person_took_over ? 'person' : 'key', at: guessed }); }
    await ended;
  }
  // It does not go through the component: its keys carry no signature, so the component would take them for a touch of the person. Where the two share the
  // desktop only the component types.
  function kept() {
    if (lastGoodConfig?.desktopPresenting === true) return { ok: false, held_back: 'presenting', error: '用户正在演示,别人可能看得到屏幕,所以没有按键。先做不用屏幕的事,或者等用户说演示完了。' };
    if (rulesMissing()) return missingRules();
    return !sharing() ? null : { ok: false, held_back: 'desktop', error: '现在窗口、鼠标和键盘要用户交出来才能用,这个工具不会先问,所以没有按键。改用桌面控制的 ui_step、type_text 或 press_key:它们会说明要用户交出什么。' };
  }
  // 12, before a tool of our own shows something on the screen (office_open, browser_open), or looks at it (desktop_screenshot takes whole screens).
  const shows = () => lastGoodConfig?.desktopPresenting !== true ? null
    : { ok: false, held_back: 'presenting', error: '用户正在演示,别人可能看得到屏幕,所以没有打开。先做不用屏幕的事,或者等用户说演示完了。' };
  const looks = () => !(sharing() && given.screen) ? null
    : { ok: false, held_back: 'not_lent', error: '用户借出了一块屏幕,如意只看那一块,所以没有截图。改用桌面控制的 screenshot:它只截借出的那块。' };
  // 12 keyboard_send_keys, the one tool of our own that presses keys. Returns the refusal while the person has not allowed the desktop again.
  function begin(sessionId, runId) {
    const mine = refusal() ? null : kept();
    if (mine) return mine;
    saidBefore(sessionId, runId);
    const no = refusal();
    refused(sessionId, runId, DESKTOP, no);
    if (!no) use(sessionId, runId);
    return no;
  }
  // The answer of a tool that shows what is on the screens carries the number of their arrangement (utils/screens.py), no other answer does, and with
  // an old number nothing is clicked. A click without one is measured by the last look of the component, but one component serves many threads:
  // another thread may have looked since the screens changed. So the number that a thread or a helper saw last goes along with its click.
  const PLACED = new Set(['mouse_click', 'mouse_move', 'mouse_drag', 'mouse_scroll', 'scroll_at', 'act_and_verify']);
  const lastSeen = new Map();   // the thread and the helper -> the number
  const real = number => Number(number) >= 100000 && Number(number) <= 999999;   // a model that has to fill every field writes 0: that is none
  function saw(who, answer) {
    const rows = [answer, ...(Array.isArray(answer?.results) ? answer.results.map(row => row?.result) : [])];
    const number = rows.filter(row => row && row.ok !== false && Number.isInteger(row.arrangement)).at(-1)?.arrangement;
    if (!number) return;
    lastSeen.delete(who); lastSeen.set(who, number);
    if (lastSeen.size > 500) lastSeen.delete(lastSeen.keys().next().value);
  }
  function placed(tool, input, number) {
    if (!number || !input || typeof input !== 'object') return input;
    if (PLACED.has(tool)) return real(input.arrangement) || real(stewardExemptJsonArg(input.action)?.arrangement) ? input : { ...input, arrangement: number };
    const actions = tool === 'batch_actions' && stewardExemptJsonArg(input.actions);   // a macro has the numbers it was recorded with, or none
    if (!Array.isArray(actions)) return input;
    return { ...input, actions: actions.map(step => {
      const args = step?.args ? 'args' : 'arguments', given = placed(step?.tool || step?.name, step?.[args], number);
      return given === step?.[args] ? step : { ...step, [args]: given };
    }) };
  }
  // 04k call: every call of a connector that Ruyi makes itself passes here. `work` gets what is sent.
  async function around(bridge, input, ctx, work, client) {
    if (!isDesktopComponentTool(bridge.serverId + '__' + bridge.toolName, ctx?.config)) return work(input);
    const sessionId = ctx?.session?.id || ctx?.sessionId, runId = ctx?.runId, who = (sessionId || '') + ' ' + (runId || '');
    // The settings as they are now: `ctx.config` is from the beginning of the turn. With one of the rules on nothing is done before they stand in the file.
    if (stopped?.stopping && acts(bridge.toolName, input)) { const no = refusal(); refused(sessionId, runId, DESKTOP, no); return no; }
    await ready(lastGoodConfig || ctx?.config, bridge.serverId);
    const hold = acts(bridge.toolName, input, true) && restriction(lastGoodConfig, bridge.serverId, client);
    if (hold) { wants(hold, sessionId); return hold; }
    if (ask?.what === 'old' && knownSharing() === true) { ask = null; tell(); }      // it has come meanwhile, or is a newer one
    if (!acts(bridge.toolName, input)) { const looked = await work(input); saw(who, looked); wants(looked, sessionId); return looked; }
    saidBefore(sessionId, runId);
    const no = refusal(), since = lifts;
    if (no) { refused(sessionId, runId, DESKTOP, no); return no; }
    use(sessionId, runId);
    const answer = await work(placed(bridge.toolName, input, lastSeen.get(who)));
    saw(who, answer);
    if (answer?.stopped_by_person) { refused(sessionId, runId, DESKTOP, answer); await heard(answer, since, bridge.serverId); }
    else if (answer?.ok !== false) refused(sessionId, runId, DESKTOP, null);
    wants(answer, sessionId);
    if (answer?.stop_key) tell({ otherKey: { key: String(answer.stop_key.key || '').slice(0, 40), insteadOf: String(answer.stop_key.instead_of || '').slice(0, 40) } });   // another program owns the chosen key
    return answer;
  }
  // 10 runSessionTurn, each event of a turn: a command-line engine calls the component itself. 09, each event of a helper, with its
  // runId; what a helper in the background says passes the turn that started it too, and is not the turn's own.
  const calls = new WeakMap();   // turn or helper -> its calls of the component: the id -> { server, since: `lifts` when it began }
  function desktopResult(content) {
    const row = typeof content === 'string' ? safeJsonParse(content) : content, blocks = row?.content ?? row;
    if (typeof row?.ok === 'boolean' || typeof row?.stopped_by_person === 'boolean') return row;
    return row?.structuredContent ?? (Array.isArray(blocks) && safeJsonParse(blocks.find(b => b?.type === 'text')?.text));
  }
  function turnEvent(session, event, runId) {
    const type = event?.type;
    if (type !== 'tool_use' && type !== 'tool_result' || !runId && event.background && event.subagentId) return;
    const who = activeAgentRuns.get(runId) || turnSettlers.get(session.id), mine = calls.get(who);
    const id = event.subagentId ? JSON.stringify([event.subagentId, event.id]) : event.id;
    if (type === 'tool_result') {
      if (!mine?.has(id)) return;
      const { server, since, effect, looked } = mine.get(id), result = desktopResult(event.content), ok = !event.isError && result?.ok !== false;
      mine.delete(id);
      if (effect) effect.ok = ok;
      wants(result, session.id);
      if (looked) return;
      if (result?.stopped_by_person === true) {
        const answer = { person_took_over: result.person_took_over === true };
        refused(session.id, runId, server, answer); void heard(answer, since);
      } else if (ok) refused(session.id, runId, server, null);
      return;
    }
    const call = unwrapToolInvokeCall(event), name = String(call !== event ? call.name : event.nativeName || event.name || '');
    if (!name.startsWith('mcp__') && !(event.subagentId && isDesktopComponentTool(name, lastGoodConfig))) return;
    const tool = name.slice(name.lastIndexOf('__') + 2);
    const ours = isDesktopComponentTool(name, lastGoodConfig);
    if (!(ours || UNMISTAKABLE.has(tool)) || !acts(tool, call.input)) {
      if (ours && sharing() && who && event.id) calls.set(who, (mine || new Map()).set(id, { looked: true }));      // it may say that there is a screen to lend
      return;
    }
    if (who && event.id && !mine?.has(id)) {
      const row = { server: serverOf(name, lastGoodConfig), since: lifts };
      // A stop can leave a dispatched call without a result.
      if (!runId && event.subagentId && irreversibleToolKind(name) === 'desktop' && (who.helperDesktop ||= []).length < IRREVERSIBLE_LEDGER_MAX)
        who.helperDesktop.push(row.effect = { name, ok: false });
      calls.set(who, (mine || new Map()).set(id, row));
    }
    saidBefore(session.id, runId);       // it has begun already: the component reads the file before it moves anything, and looks again while it acts
    use(session.id, runId);
  }

  // hands.json. The choice in the settings, for all components on this computer. Without the component nothing is written.
  let choosing = Promise.resolve();
  const since = Math.round(Date.now() / 1000 - process.uptime());      // once: counted anew for each look it is another number when the clock is set, and now and then by rounding alone
  const chosen = config => !config?.desktopStopKey ? {} : { stop_key: config.desktopStopKey, pause_on_person: config.desktopPauseOnPerson === true, sharing: holds(config), sharing_watch: talks(config) || undefined, presenting: config.desktopPresenting === true, lang: { 'zh-CN': 'zh', 'en-US': 'en' }[config.locale],
    // The two rules hold while this program runs: without it there is nobody whom the person could hand something, and other programs use the component, too.
    ...(holds(config) || talks(config) || config.desktopPresenting === true ? { by: process.pid, by_since: since } : { by: undefined, by_since: undefined }) };
  let stands, unwritten = false;           // the rule as the file has it, as far as it is known; whether the last writing failed
  let left = false;                        // whether the file had one of the rules on, or could not be read, when it was last to be written
  const choose = change => (choosing = choosing.then(async () => {
    if (!fs.existsSync(folder())) { if (!strict()) { stands = false; unwritten = false; return; } await fsp.mkdir(folder(), { recursive: true }); }
    let row = read(choiceFile());
    for (let i = 0; i < 5 && row === undefined; i++) { await pause(20); row = read(choiceFile()); }   // somebody has it for a moment
    left = row === undefined || row?.sharing === true || row?.presenting === true;
    const want = change(row);
    if (JSON.stringify(row) !== JSON.stringify(want)) await atomicWriteJson(choiceFile(), want);
    unwritten = false; if (want && 'sharing' in want) stands = want.sharing;
  }).catch(error => { stands = undefined; if (!unwritten) logEvent({ kind: 'desktop_stop_key_not_written', error: String(error?.code || error).slice(0, 200) }); unwritten = true; }));
  const apply = config => config?.desktopStopKey ? choose(row => ({ ...row, ...chosen(config) })) : choosing;
  RUYI_EVENTS.subscribe(name => {
    if (name !== 'config.written') return;
    void apply(lastGoodConfig);
    if (!mayGive() && (ask || offer || given.desktop || given.windows.length || given.screen)) back('all').catch(notGiven);
    else if (told !== JSON.stringify(shared())) tell();
  });

  // ── What the person hands over (4.0) ──
  let given = { desktop: null, windows: [], screen: null, asked: [] }, giving = Promise.resolve();
  let ask = null, asks = 0;                // what Ruyi was refused last: { n, what: 'window' | 'desktop' | 'lost' | 'old', window, sessionId }. The page sends the number back
  let offer = null;                        // { n, what: 'screen', screens, arrangement }: a second screen that nobody was asked about. It waits until nothing else is asked
  let overAt = -Infinity;                  // when the desktop went back to the person because the work was over
  let told = '';                           // what the pages heard last by the event. Somebody who only reads the state changes nothing here
  const users = new Set();                 // the turns and helpers that have used the desktop since it was handed over
  const stamp = () => Date.now() / 1000;
  // A word is misheard now and then, and a voice is no hand. So with live talk the rule holds for somebody who has not switched it on, too, but only while a turn
  // runs in which the person has spoken. The choice holds even while the component has yet to answer.
  const talks = config => config?.liveTalk === true && config.newLook === true && config.desktopSharing !== true && config.desktopSharingInTalk !== false;
  const speaks = () => working().some(one => one?.spoken === true);      // also a helper in the background that outlives the turn: 09 gives it the mark of its turn
  const holds = config => config?.desktopSharing === true || talks(config) && speaks();
  const sharing = () => holds(lastGoodConfig);
  const mayGive = () => lastGoodConfig?.desktopSharing === true || talks(lastGoodConfig) && knownSharing() !== false;      // also while the component is not there: it has asked before
  // 10, a turn begins with a sentence that was said, and 13b, one is said into a turn that runs. The end of the last such turn is looked for: whatever ends it, the file is put back.
  // And as long as the file says something else than what holds, it is written again. The words do not wait longer than three seconds for it.
  let ending = null, heeding = false;
  const heed = () => apply(lastGoodConfig).then(() => { if (told !== JSON.stringify(shared())) tell(); });
  function mind() {
    if (heeding) return;
    if (stands !== sharing()) { heeding = true; void heed().finally(() => { heeding = false; }); } else if (!speaks()) { clearInterval(ending); ending = null; }
  }
  async function spoken(sessionId) {
    const one = turnSettlers.get(sessionId);
    if (!one || one.spoken) return;
    one.spoken = true; stewardSpokenTurns.set(sessionId, (one.turnSeqAtStart || 0) + 1);
    for (const live of activeAgentRuns.values()) if (live?.run?.sessionId === sessionId && live.run.turnSeq > one.turnSeqAtStart) live.spoken = true;      // those of this turn, and none of an earlier one
    if (!ending) { ending = setInterval(mind, 300); ending.unref?.(); }
    await readySoon();
    if (told !== JSON.stringify(shared())) tell();
    if (turnSettlers.get(sessionId) !== one) await spoken(sessionId);      // another turn has begun meanwhile, and the words go to that one
  }
  const working = () => [...turnSettlers.values(), ...activeAgentRuns.values()];
  // A title comes from a page or a document: without characters that nobody sees or that turn the direction, and never without the name of the program.
  const clean = (text, most) => String(text || '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, most);
  const named = one => ({ title: clean(one?.title, 120), process: clean(one?.process, 60) });
  const mark = () => ({ at: stamp(), by: process.pid });
  const theirs = row => { if (!row?.by || row.by === process.pid) return false; try { process.kill(Number(row.by), 0); return true; } catch (error) { return error.code === 'EPERM'; } };   // given in another Ruyi that runs
  const held = () => !!given.desktop && !theirs(given.desktop);
  const notGiven = error => logEvent({ kind: 'desktop_not_given', error: String(error?.code || error).slice(0, 200) });
  // One of the two rules is on. Then the component has to know them: one from before 4.0 acts without asking.
  const SHOWS = new Set(['message_box', 'show_notification', 'notify_attention', 'beep', 'play_sound', 'browser_open']);
  const strict = () => sharing() || lastGoodConfig?.desktopPresenting === true;
  // Diagnostics describe one running client. A late answer from a previous Python must not qualify its replacement.
  let proof;
  const asking = new WeakMap();
  const current = (id, client, fingerprint) => client && !client.dead && mcpClients.get(id) === client && mcpClientFingerprints.get(id) === fingerprint;
  function knownSharing() {
    if (proof && !current(proof.id, proof.client, proof.fingerprint)) proof = undefined;
    return proof?.knows;
  }
  function learnSharing(entry, client, answer) {
    const fingerprint = mcpEntryFingerprint(entry);
    if (!current(entry.id, client, fingerprint)) return;
    proof = answer?.version && answer.ok !== false ? { id: entry.id, client, fingerprint, knows: typeof answer.stop_key?.sharing === 'boolean' } : undefined;
  }
  function desktopEntry(config, id) {
    return resolveExternalMcpServers(config).find(one => (!id || one.id === id) && (one.id === DESKTOP_MCP_SERVER_ID || isEquivalentDesktopAccServer(one)));
  }
  function confirmed(entry, client) {
    return knownSharing() === true && entry?.id === proof.id && (!client || client === proof.client) && mcpEntryFingerprint(entry) === proof.fingerprint;
  }
  // Without the rules, and with none of them in the file, one that cannot be written keeps nobody from the desktop: the component only does not hear of another stop key.
  const rulesMissing = () => unwritten && (strict() || left) || stands === true && !sharing();
  const missingRules = () => ({ ok: false, held_back: 'rules', error: lastGoodConfig?.locale === 'en-US' ? 'The desktop settings were not saved. No action was taken.' : '桌面设置还没保存好，这一步没有执行。' });
  function restriction(config, id, client) {
    if (rulesMissing()) return missingRules();
    if (!strict()) return null;
    const entry = desktopEntry(config, id);
    if (!confirmed(entry, client)) return { ok: false, held_back: 'old_component', error: lastGoodConfig?.locale === 'en-US'
      ? 'No action was taken because desktop control could not confirm the sharing rule. Tell the user they can update the component or turn off the rule themselves in Settings.'
      : '还不能确认桌面控制能遵守共享规则，这一步没有执行。请告诉用户，可以更新组件，或自行在设置里关闭这条规则。' };
    const row = read(choiceFile()), want = chosen(lastGoodConfig);
    return !row || !want.by || ['sharing', 'presenting', 'by', 'by_since'].some(key => row[key] !== want[key]) ? missingRules() : null;
  }
  async function discover(config, id) {
    await awaitDesktopMcpKnown(config);
    const entry = desktopEntry(config, id);
    if (!entry || confirmed(entry)) return;
    const client = await getMcpClient(entry);
    if (!client || !current(entry.id, client, mcpEntryFingerprint(entry))) return;
    if (!asking.has(client)) {
      const probe = client.callTool('diagnostics', {}).then(answer => learnSharing(entry, client, answer)).finally(() => asking.delete(client));
      asking.set(client, probe);
    }
    await asking.get(client);
  }
  async function ready(config = lastGoodConfig, id) {
    await apply(lastGoodConfig || config);
    if (!strict() || unwritten) return;
    await discover(config, id).catch(() => { /* unknown: the step is held back */ });
  }
  // Before the rights of a Claude Code thread are looked at once more (05, 07), and before spoken words go on: a component that has ended since it was asked is asked again.
  // Nothing else has to wait longer than this for it.
  const readySoon = () => Promise.race([ready(lastGoodConfig), pause(3000)]);
  // 07: the tools that a Claude Code thread must not have now, because it calls the component itself.
  const denied = (config = lastGoodConfig) => restriction(config, DESKTOP_MCP_SERVER_ID) ? [...ACC_DESKTOP_WRITE_TOOLS, ...SHOWS] : [];
  function shared() {
    const presenting = lastGoodConfig?.desktopPresenting === true;
    const asked = ask || offer, on = sharing() || (mayGive() || ask?.what === 'old') && Boolean(asked || given.desktop || given.windows.length || given.screen);
    const row = !strict() && !on ? { on: false, presenting } : { on, presenting, ...(!on ? {} : { desktop: !!given.desktop, windows: given.windows.map(named), screen: given.screen ? { id: given.screen.id } : null }),
      ask: asked && { n: asked.n, what: asked.what, sessionId: asked.sessionId || '', ...(asked.window ? { window: named(asked.window) } : {}), ...(asked.screens ? { screens: asked.screens } : {}) } };
    if (talks(lastGoodConfig) && knownSharing() === false) row.old = true;
    return row;
  }
  // One change after the other. `quiet`: nobody has to hear of it. The component reads the file before each act and twice a second.
  const give = (change, quiet) => (giving = giving.catch(() => {}).then(async () => {
    if (!fs.existsSync(folder())) { if (quiet) return; throw Object.assign(new Error('the desktop component is not installed'), { code: 'no_component' }); }
    const row = read(givenFile()), list = value => Array.isArray(value) ? value : [];
    const next = { desktop: null, screen: null, ...row, windows: list(row?.windows), asked: list(row?.asked).slice(-20) };
    change(next);
    if (JSON.stringify(row) !== JSON.stringify(next)) await atomicWriteJson(givenFile(), next);
    given = next;
    if (!quiet) tell();
  }));
  async function back(part) {
    if (part !== 'windows' && part !== 'screen') users.clear();
    if (part === 'all') ask = offer = null;
    if (part === 'screen' && ask?.what === 'lost') ask = null;
    await give(row => {
      if (part === 'desktop' || part === 'all') row.desktop = null;
      if (part === 'windows' || part === 'all') row.windows = [];
      if (part === 'screen' || part === 'all') row.screen = null;
    });
  }
  // The person has used a window that they had handed over, or it is gone: the component noticed it.
  let backs = null;
  function takenBack() {
    if (backs || !given.windows.length) return;
    backs = readAside(backFile()).then(file => {
      const rows = file?.windows, gone = one => Array.isArray(rows) && rows.some(row => row?.handle === one.handle && row?.pid === one.pid && Number(row.at) >= Number(one.at));
      if (given.windows.some(gone)) return give(row => { row.windows = row.windows.filter(one => !gone(one)); });
    }).catch(notGiven).finally(() => { backs = null; });
  }
  // The desktop is handed over for one piece of work: it ends with the turns that used it, or when none has begun after ten minutes. A single window
  // stays Ruyi's until the person uses it or takes it back.
  function over() {
    if (ask && now() - ask.at > 1800000) { ask = null; tell(); }
    if (!held()) return;
    const live = working();
    if (users.size ? [...users].some(one => live.includes(one)) : stamp() - given.desktop.at <= 600) {
      // Long work: a component that is started now goes by the time in the file.
      if (users.size && stamp() - given.desktop.at > 300) { given.desktop.at = stamp(); give(row => { if (row.desktop) row.desktop = mark(); }, true).catch(notGiven); }
      return;
    }
    if (users.size) overAt = now();
    back('desktop').catch(notGiven);
  }
  // The answer of a call: what the component was refused, or that there is a second screen that nobody was asked about.
  function wants(answer, sessionId) {
    if (!strict() || !answer || typeof answer !== 'object') return;
    const what = answer.held_back, spare = answer.screens_to_lend, window = answer.window;
    let next = null;
    if (sharing() && !given.screen && Array.isArray(spare?.screens) && Number.isInteger(spare.arrangement) && !given.asked.includes(spare.arrangement)) {
      const screens = spare.screens.filter(one => typeof one?.id === 'string').slice(0, 3).map(({ id, width, height, x, y }) => ({ id: id.slice(0, 80), width: Number(width) || 0, height: Number(height) || 0, x: Number(x) || 0, y: Number(y) || 0 }));
      if (screens.length) { offer = { n: ++asks, what: 'screen', screens, arrangement: spare.arrangement, sessionId, at: now() }; if (!ask) tell(); }
    }
    if (what === 'old_component') next = { what: 'old' };
    else if (!sharing()) return;
    else if ((what === 'window' || what === 'not_lent') && Number.isInteger(window?.handle) && Number.isInteger(window?.pid)) next = { what: 'window', window };
    else if (what === 'desktop') next = { what };
    else if (what === 'screen' && given.screen) next = { what: 'lost' };
    if (!next) return;
    // The same thing once more: the line that the person is looking at stays the same.
    const same = ask?.what === next.what && ask.window?.handle === next.window?.handle && ask.window?.pid === next.window?.pid;
    ask = { ...next, n: same ? ask.n : ++asks, sessionId, at: now() };
    tell();
  }
  // What the person said. The window and the screen are those that Ruyi was refused; the page names none, but for the choice between several screens. The
  // number is that of the question on the page: when another one has taken its place, the click was not meant for that.
  async function answered(body) {
    const what = String(body?.what || ''), asked = [ask, offer].find(one => one && one.n === body?.n);
    if (what === 'back') await back(['desktop', 'windows', 'screen'].includes(body.part) ? body.part : 'all');
    else if (!asked || what !== 'no' && (what !== asked.what || !mayGive())) return false;
    else {
      const screen = what === 'screen' ? asked.screens.find(one => one.id === body.screen) : null;
      if (what === 'screen' && !screen || !['no', 'window', 'desktop', 'screen'].includes(what)) return false;
      const settle = value => { if (asked.what === 'screen') offer = value; else if (!ask || ask === asked) ask = value; };
      settle(null);
      try {
        await give(row => {
          if (what === 'no') { if (asked.what === 'screen') row.asked.push(asked.arrangement); }
          else if (what === 'desktop') { users.clear(); row.desktop = mark(); }
          else if (what === 'screen') row.screen = { id: screen.id, arrangement: asked.arrangement, at: stamp() };
          else {
            const { handle, pid, born } = asked.window;
            row.windows = [...row.windows.filter(one => !(one?.handle === handle && one?.pid === pid)), { handle, pid, born: Number(born) || null, ...named(asked.window), ...mark() }].slice(-30);
          }
        });
      } catch (error) { settle(asked); throw error; }      // nothing was handed over: the question stands, and the next click tries again
      if (what === 'desktop') watch();
    }
    logEvent({ kind: 'desktop_given', what, part: String(body?.part || '').slice(0, 20) });
    return true;
  }

  // POST /api/desktop-hands/resume: the person lets Ruyi go on. With the token only. This is no lock against a turn that may run commands: such
  // a turn can delete the file (look writes it again), and can do to it whatever the person can.
  async function handleDesktopHandsApiRoutes(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/desktop-hands/resume') {
      try { send(res, json({ ok: true, ...await resume() })); }
      catch (error) { send(res, apiFailure('desktop.resume_failed', { code: String(error?.code || 'error') }, 'the note of the stop could not be removed', 500)); }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/desktop-hands/give') {
      try {
        const done = await answered(await readJsonBody(req));
        send(res, done ? json({ ok: true, ...status() }) : apiFailure('desktop.nothing_asked', {}, 'nothing was asked for, or it is over by now', 409));
      } catch (error) { send(res, apiFailure('desktop.give_failed', { code: String(error?.code || 'error') }, 'what was handed over could not be written down', 500)); }
      return true;
    }
    return false;
  }

  return Object.assign(DesktopHandsHooks, { around, begin, shows, looks, ready, readySoon, denied, learnSharing, turnEvent, serve, apply, status, resume, quiet, follows, joins, spoken, stopFile, handleApiRoutes: handleDesktopHandsApiRoutes });
})();
