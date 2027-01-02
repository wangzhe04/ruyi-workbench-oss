'use strict';
// Live talk (4.0): how js/talk.js is tied to this page. Nothing here runs before Settings say so (liveTalk, and the new look): no request, no microphone.
//   a press on the microphone     the first one asks what it is for; then it listens, or stops listening, or writes into the box as before
//   held for a third of a second  one sentence, handed over when it is let go. The space bar on the microphone does the same
import { questions } from './thread-say.js';
import { onSight, stewardInSight, threadBeside, tight, workbenchInSight } from './beside.js';
import { oldRecognizer } from './component-rules.js';
import { COMPOSER_VOICE_SETUP_EVENT, composerVoiceConfigured } from './composer-voice.js';
import { ownName } from './i18n.js';
import { LOOK_EVENT, isNextLook } from './look.js';
import { apiRaw, readNdjsonStream } from './net.js';
import { ROW_WORDS, rowNews } from './rail-rows.js';
import { readingNews, talkReader } from './read-aloud.js';
import { createTalkEar } from './talk-ear.js';
import { createTalkFace } from './talk-face.js';
import { createTalkLine, createTalkVoice } from './talk-line.js';
import { createTalk } from './talk.js';
import { CONFIG_CHANGED_EVENT } from './util.js';

const HOLD_MS = 300, ON_KEY = 'wcw.liveTalk', LOCK = 'ruyi-live-talk';
const MARKS = { [ROW_WORDS.review]: 'review', [ROW_WORDS.stopped]: 'stopped' };   // in the list they look like "done" and like nothing; here they are said differently

export function mountTalk({ state, api, t, apiErrText, sendPrompt, sayToThread, steward, openThread, saveConfig, threadBeingOpened = () => null }) {
  const doc = globalThis.document, $ = id => doc.getElementById(id), config = () => state.config || {};
  // A sentence belongs to the box whose microphone was pressed. Of the two that can be in sight it is his, until the other one is pressed (side).
  let side = '';
  const wanted = () => isNextLook() && config().liveTalk === true, atSteward = () => stewardInSight() && !(side === 'thread' && threadBeside());
  const seat = () => {
    if (!isNextLook()) return null;
    const box = atSteward() ? $('stewardComposer') : doc.querySelector('.composer-box'), mic = box?.querySelector('.composer-voice');
    const above = atSteward() ? $('stewardAbove') : doc.querySelector('.chat-pane .look-above');
    return box && mic && above && field() ? { box, mic, above, field: field() } : null;
  };
  const field = () => $(atSteward() ? 'stewardComposerInput' : 'promptInput');       // there in the classic look, too
  let rows = [], unlock = null, allowed;      // allowed: how often Ruyi had been told to go on when "stop" was said last

  const place = () => {
    if (atSteward()) return { kind: 'steward', id: '', title: '' };
    const now = state.currentSession, next = state.openingThread;       // its name stands there already, and the page still has the one before
    if (next?.id && next.id !== now?.id) return { kind: 'thread', id: String(next.id), title: String(next.row?.title || ''), turn: 0, runs: false, opening: true };
    return now?.id ? { kind: 'thread', id: String(now.id), title: String(state.displayTitles?.get(now.id) || now.displayTitle || now.title || ''), turn: Number(now.turnSeq) || 0, runs: Boolean(state.streaming) } : { kind: 'new', id: '', title: '' };
  };
  const face = createTalkFace({ t, seat, field, onTargets: anchor => face.targets(talk.choices(), to => talk.choose(to), () => {}, anchor) });
  const audio = async (path, wav) => (await api(path, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav })).text;
  // The service that answers at once, when one was chosen (13cf). Its voice and that of Windows are one voice for whoever listens.
  let made = null;
  const line = () => made ||= createTalkLine({ aloud: () => config().liveTalkAloud !== 'none', voice: createTalkVoice({ changed: reads => talk.voice(reads || talkReader.reading()) }),
    open: async (history, tell) => { const response = await apiRaw('/api/talk/line', { method: 'POST', body: JSON.stringify({ history }) }); if (!response.ok) throw new Error(await response.text()); await readNdjsonStream(response.body, row => { if (row.trim()) tell(JSON.parse(row)); }, () => {}); },
    sound: (id, bytes) => api('/api/talk/line/sound?line=' + encodeURIComponent(id), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes }),
    act: (id, act, more = {}) => api('/api/talk/line/act', { method: 'POST', body: JSON.stringify({ line: id, act, ...more }) }),
    on: { call: call => talk.called(call), progress: () => talk.progress(), words: words => talk.said(words, false), over: words => talk.said(words, true), unfounded: (why, read) => talk.unfounded(why, read), trouble: code => talk.lineFails(code) } });
  const reader = { ...talkReader, reading: () => talkReader.reading() || Boolean(made?.voice.playing()), heard: () => [talkReader.heard(), made?.saying()].filter(Boolean).join(' '),
    hush: () => { const own = talkReader.hush(), service = made?.voice.hush() || null; return own || service ? { own, service } : null; }, resume: mark => { if (mark?.service) made.voice.resume(); else talkReader.resume(mark?.own); } };
  // The thread in view gets a spoken sentence the way it gets a typed one, but the draft in the box has nothing to do with it (chat-stream-runtime.js spoken).
  // → when it was taken. It throws when it was not; late(error) when the thread turns out not to have it after all.
  const sayHere = (words, begun, late) => new Promise((done, fail) => {
    let taken = false;
    const spoken = { begun, taken: () => { taken = true; done(); }, back: error => { if (taken) late(error); else fail(error); }, until: null };
    // until: no answer came, and the thread is being asked whether it has the words. If it has not, back() says so.
    sendPrompt(words, { attachments: [], draft: { text: words, attachments: [], work: undefined }, spoken })
      .then(async () => { if (spoken.until) { await spoken.until; done(); } else if (!taken) fail(new Error(t('chat.notSent'))); }).catch(spoken.back);
  });
  const windows = globalThis.BroadcastChannel ? new BroadcastChannel(LOCK) : null;
  if (windows) windows.onmessage = event => talk.deafen(event.data?.held === true);
  const talk = createTalk({
    config, place, face, t, reader, line, rows: () => rows, errText: apiErrText,
    ear: () => api('/api/talk/ear'),
    cloud: () => composerVoiceConfigured(config()),
    ears: (local, on) => createTalkEar({ on, partial: local, hear: wav => audio(local ? '/api/talk/hear' : '/api/audio/transcribe?filename=voice.wav', wav) }),
    waits: id => questions.asks?.(id) || '', hands: to => { const ask = state.status?.desktopHands?.share?.ask; return ['window', 'desktop'].includes(ask?.what) && (to.kind === 'thread' ? ask.sessionId === to.id : to.kind === 'steward' && !(state.sessions || []).some(one => one.id === ask.sessionId)); },
    here: sayHere, other: (id, words, more = {}) => sayToThread({ sessionId: id, message: words, spoken: true, whenIdle: 'run', ...more }),
    steward: (words, startNew, taken) => steward(words, { ...(startNew ? { startNew } : {}), taken }),
    aim: body => api('/api/talk/aim', { method: 'POST', body: JSON.stringify(body) }),
    quiet: async again => { const got = await api('/api/talk/quiet', { method: 'POST', body: JSON.stringify(again ? { lifts: allowed } : {}) }); if (!again) allowed = got.lifts; return got.late === true ? 'late' : got.letGo === true; },
    may: wanted, opened: async () => { await threadBeingOpened(); },
    front: () => doc.visibilityState === 'visible' && doc.hasFocus(),
    keep: on => { try { globalThis.localStorage.setItem(ON_KEY, on ? '1' : '0'); } catch { /* it is asked again next time */ } if (on) take(); else { unlock?.(); unlock = null; } },
    others: yes => windows?.postMessage({ held: yes }), setup: () => doc.dispatchEvent(new CustomEvent(COMPOSER_VOICE_SETUP_EVENT)),
    unsaid: () => { const old = oldRecognizer(state.status?.toolbox?.components); return old && { name: ownName(old) || old.id, run: () => { doc.dispatchEvent(new CustomEvent(COMPOSER_VOICE_SETUP_EVENT, { detail: { tab: 'toolbox' } })); setTimeout(() => doc.querySelector(`.toolbox-row[data-id="${old.id}"]`)?.scrollIntoView({ block: 'nearest' }), 50); } }; },
    open: openThread, show: id => { if (id && id !== String(state.currentSession?.id || '') || id && !workbenchInSight()) openThread(id); else questions.look(); },
  });

  // Two windows of Ruyi would both hear the sentence. The one that began to listen last has the microphone.
  function take() {
    unlock?.();
    const held = globalThis.navigator?.locks?.request(LOCK, { steal: true }, () => new Promise(done => { unlock = done; }));
    held?.catch?.(() => { unlock = null; if (talk.on) { talk.leave({ remember: false, atOnce: true }); face.note({ text: t('talk.elsewhere') }); } });
  }

  /* the microphone of the box */
  const micOf = event => (wanted() ? event.target?.closest?.('.composer-voice') : null);
  const writes = mic => ['starting', 'warming', 'recording', 'transcribing'].includes(mic.dataset.state);   // it is writing into the box: that goes on as ever
  let timer = null, swallow = false;
  // Held: what has been switched off meanwhile, or is not in front any more, is not opened.
  const where = () => { const at = place(); return `${at.kind} ${at.id}`; };
  const pressed = mic => { side = mic.closest('#stewardComposer') ? 'steward' : 'thread'; };
  function clickedThread() {
    const to = place();
    if (to.kind !== 'thread') return null;
    const present = () => state.currentSession?.id === to.id || state.openingThread?.id === to.id || state.sessions?.some(row => row.id === to.id);
    return { to, present };
  }
  const down = mic => { clearTimeout(timer); pressed(mic); const at = where(); timer = setTimeout(() => { timer = null; swallow = true; if (wanted() && where() === at) void talk.hold(); }, HOLD_MS); };
  const up = () => { clearTimeout(timer); timer = null; if (talk.holding) talk.release(); };
  doc.addEventListener('pointerdown', event => { const mic = micOf(event); swallow = false; if (mic && event.button === 0 && !writes(mic)) down(mic); }, true);
  for (const kind of ['pointerup', 'pointercancel']) globalThis.addEventListener(kind, up, true);
  globalThis.addEventListener('blur', up);
  doc.addEventListener('keydown', event => { if (event.repeat || ![' ', 'Enter'].includes(event.key) || !event.target?.closest?.('.composer-voice')) return; swallow = false; const mic = micOf(event); if (mic && event.key === ' ' && !writes(mic)) down(mic); }, true);
  doc.addEventListener('keyup', event => { if (event.key === ' ') up(); }, true);
  doc.addEventListener('contextmenu', event => { if (micOf(event) && (timer || talk.holding)) event.preventDefault(); }, true);
  doc.addEventListener('click', event => {
    const mic = swallow ? event.target?.closest?.('.composer-voice') : micOf(event); if (!mic || writes(mic)) return;       // the end of a hold is no press, also when live talk was switched off meanwhile
    if (!swallow) pressed(mic);
    const thread = !swallow && side === 'thread' ? clickedThread() : null, mine = swallow || talk.press(thread); swallow = false;
    if (mine === false) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (mine === null) face.ways(async way => { if (!await saveConfig({ liveTalkWay: way })) return; if (way === 'live') void talk.listen(thread); else mic.click(); });
  }, true);

  /* what happens on the page */
  for (const kind of ['pointerdown', 'keydown', 'wheel']) doc.addEventListener(kind, () => talk.touched(), { capture: true, passive: true });
  for (const kind of ['ruyi:thread-shown', 'ruyi:thread-opening', 'ruyi:thread-not-created']) doc.addEventListener(kind, () => talk.moved());       // the last one: it did not come, or takes long, and the one before is in front again
  const sight = () => { side = ''; talk.moved(); }; onSight(sight); tight?.addEventListener?.('change', sight);
  rowNews.talk = (all, wordOf) => { rows = all.map(row => ({ sessionId: String(row.sessionId), name: String(row.displayTitle || row.title || ''), mark: MARKS[wordOf(row).word] || wordOf(row).mark, says: String(row.lastSay || ''), turn: Math.max(0, Number(row.turnSeq) || 0) })); if (wanted()) talk.news(); };
  readingNews.changed = reads => talk.voice(reads || Boolean(made?.voice.playing()));
  for (const name of ['focus', 'blur', 'i18n:change']) globalThis.addEventListener(name, () => { if (wanted()) talk.paint(); });

  // Listening goes on after a reload, when it was on and the browser needs no new yes for the microphone.
  // known: which time it was switched on. What was asked the time before does not open it any more.
  let known = 0, times = 0;
  async function follow() {
    if (talk.allow(wanted())) face.leave();
    if (!wanted()) { known = 0; return; }
    if (config().liveTalkWay !== 'live') { if (known) { talk.leave({ remember: false, atOnce: true }); face.leave(); } known = 0; return; }
    if (known) { void talk.follow(); return; }
    const mine = known = times += 1, was = () => globalThis.localStorage?.getItem(ON_KEY) === '1'; if (!was()) return;
    const may = await globalThis.navigator?.permissions?.query?.({ name: 'microphone' }).catch(() => null);
    if (may?.state === 'granted' && mine === known && was()) void talk.listen();
  }
  doc.addEventListener(CONFIG_CHANGED_EVENT, () => { void follow(); }); doc.addEventListener(LOOK_EVENT, () => { void follow(); });
  return { follow, talk };
}
