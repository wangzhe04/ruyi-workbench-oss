// Live talk (4.0; docs/architecture/live-talk.md). Off until config.liveTalk. The page listens (public/js/talk*.js); here is what it cannot do alone:
//
//   GET  /api/talk/ear     can this computer hear by itself, and how the name of Ruyi may sound
//   POST /api/talk/hear    a WAV of the last seconds -> its words. Only a speech component of the toolbox that says nothing leaves this computer:
//                          this is what the microphone that is always open goes to. Not stored, not billed, not in the log
//   POST /api/talk/aim     a sentence that was heard -> to whom it was said. Nothing has entered a thread before this answers
//   POST /api/talk/quiet   "stop" was said: mouse and keyboard are let go (13by). No turn ends
//
// To whom (measured with written sentences: 94% go to the right one, less than 1% go wrong unnoticed):
//   1  a rule: it begins with the whole name of another thread, or with the steward
//   2  the model of the thread in view looks at the sentence, outside of the thread: is it mine? It gets the title, what the thread does, and what
//      it said last. When it is not sure, it is
//   3  not mine: the steward's model gets the same words and all the threads, and says to whom. Nobody is an answer, too
// Sentences are not sent anywhere while protection before sending is on: then only what was surely said to Ruyi is taken, by the thread in view.
// Nobody calls this file by name (LiveTalkHooks, 00-boot): it stays outside the ring of modules.
const LiveTalk = (() => {
  const HEAR_MAX = 2 * 1024 * 1024;            // a minute of 16 kHz, 16 bit
  const SAID_MAX = 4000, ROWS_MAX = 24, LOOK_MS = 8000;
  const isOn = config => config?.liveTalk === true;
  // Is protection before sending on? When its rules cannot be read now, nothing goes out either.
  const protects = config => { try { return PrivacyGateway.protectedNow(config); } catch { return true; } };

  // The quick component first: it answers in a tenth of a second on the processor. Else the one that was chosen for speech, if it stays here, else any.
  function ear(config) {
    const heard = (config.providers || []).filter(provider => PrivacyGateway.staysHere(provider?.id, config))
      .map(provider => ({ provider, model: (provider.models || []).find(row => row?.caps?.includes('asr'))?.id })).filter(row => row.model);
    const rank = row => (row.provider.id === 'toolbox-asr-stream' ? 0 : row.provider.id === config.asrProviderId ? 1 : 2);
    return heard.sort((a, b) => rank(a) - rank(b))[0] || null;
  }

  // What hears has died. Until it runs again nobody can say "stop", so it is not left to the next sentence to start it. One that keeps dying is started once in half a minute.
  let revived = -Infinity;
  ToolboxHooks.gone = async id => {
    const config = await readConfig().catch(() => null);
    if (!isOn(config) || ear(config)?.provider.id !== id || performance.now() - revived < 30000) return;
    revived = performance.now(); await ToolboxHooks.ensureForProvider?.(id)?.catch(() => {});
  };

  // Which signs are read like those of the name. A recognizer writes what it hears: 茹意, 如义.
  const known = new Map();
  function soundsOf(name) {
    const text = String(name || '').trim();
    if (known.has(text)) return known.get(text);
    const wanted = [...text].map(sign => new Set(HanziPinyin.readings(sign)));
    const like = wanted.map(() => '');
    for (let code = HanziPinyin.FROM; code <= HanziPinyin.TO; code += 1) {
      const sign = String.fromCodePoint(code), first = HanziPinyin.readings(sign)[0];
      if (first) wanted.forEach((mine, at) => { if (mine.has(first)) like[at] += sign; });
    }
    const answer = { signs: like.map((all, at) => all || [...text][at].toLowerCase()), latin: wanted.every(mine => mine.size) ? wanted.map(mine => [...mine][0]).join('') : '' };
    known.clear(); known.set(text, answer);
    return answer;
  }

  const clip = (text, most) => { const line = String(text || '').replace(/\s+/g, ' ').trim(); return line.length > most ? line.slice(0, most) + '…' : line; };
  // The threads of the person, the newest first, the one in view always among them.
  async function threads(here) {
    const index = await getPretenderProjectionIndex();
    const cards = index.sessions.filter(row => row.card && row.sessionId !== STEWARD_SESSION_ID).map(row => ({ id: String(row.sessionId), card: row.card }))
      .sort((a, b) => Number(b.id === here) - Number(a.id === here) || String(b.card.updatedAt).localeCompare(String(a.card.updatedAt))).slice(0, ROWS_MAX);
    return cards.map(({ id, card }) => ({ id, title: clip(card.displayTitle || card.title, 80), doing: clip(card.brief?.gist, 120), last: clip(card.lastSay, 120), asks: stewardThreadStateFromCard(card).state === 'needs_you' }));
  }

  const plain = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const CALLS = /^(?:给|让|叫|跟|告诉|请|tell|ask)\s*/i;
  // -> { to: steward | here | thread, id? } | null. rest: the words without the name of the steward. A name somewhere inside of the sentence is no
  // address: "把「产品页翻译」的结果贴过来" is said to the thread in view. A name of two signs needs a pause after it: 翻译，短一点 is one, 翻译一下这段 is not.
  function named(message, rows, here) {
    const steward = /^(?:管家|steward)[\s,，、:：]+/i.exec(message);
    if (steward) return { to: 'steward', rest: message.slice(steward[0].length).trim() || message };
    const whole = [message, message.replace(CALLS, '')], said = whole.map(plain), first = whole.map(words => plain(/^[^，,、。.:：；;!！?？\n]*(?=[，,、。.:：；;!！?？\n])/u.exec(words)?.[0]));
    const hits = rows.filter(row => { const name = plain(row.title); return said.some((words, at) => words.length > name.length && (name.length >= 3 ? words.startsWith(name) : name.length === 2 && first[at] === name)); });
    const longest = Math.max(0, ...hits.map(row => plain(row.title).length)), best = hits.filter(row => plain(row.title).length === longest);
    return best.length !== 1 ? null : best[0].id === here ? { to: 'here' } : { to: 'thread', id: best[0].id };
  }

  // Which model looks. The one of the thread in view if it answers over an address; a command-line engine has no such small call.
  function modelOf(route, config) {
    const provider = route?.engine === 'openai' ? resolveProvider(config, route.providerId) : null, model = String(route?.model || provider?.model || '').trim();
    return provider && model ? { provider, model } : null;
  }
  const stewardModel = config => { const chosen = stewardOpenAiFallback(config); return chosen ? modelOf({ engine: 'openai', ...chosen }, config) : null; };

  const LOOK = Object.freeze({
    zh: row => `你是如意里的一个对话，正在替用户做一件活。
名字：${row.title}
在做什么：${row.doing || '（没有写）'}
最近说的：${row.last || '（还没有）'}${row.asks ? '\n现在：在等用户回答。像是回答的，就是给你的' : ''}

用户在用语音说话，听写没有标点，名字可能被听成同音字。他面前开着好几件活，所以有时一句话不是给你的。你只判断，不回答，也不照做。
给你的：说的是你这件活；换了话头但沾得上边；拿别的对话当样子或材料；只是「继续」「嗯」「不对」。拿不准，也算给你的。
不是给你的：说的东西只在别的对话里有；问全部的进展，或对全部的活下令；一件完全不沾边的新活；跟旁边的人说话、打电话、自言自语。
只写一个字母：M 给你的；B 不是给你的。`,
    en: row => `You are one of several conversations in Ruyi, doing a piece of work for the user.
Name: ${row.title}
What it does: ${row.doing || '(not written down)'}
Last said: ${row.last || '(nothing yet)'}${row.asks ? '\nNow: it waits for an answer of the user. What may be the answer is for you' : ''}

The user is talking. The words were heard by a recognizer, without punctuation, and names may be wrong. Several conversations are open, so sometimes a sentence is not for you. Only judge: do not answer it and do not act on it.
For you: it is about your work; it changes the subject but is related; it takes another conversation as an example or as material; it is only "go on", "yes", "no". When unsure, it is for you.
Not for you: what it speaks of exists only in another conversation; it asks how everything is going or commands all the work; it is a new and unrelated piece of work; it was said to somebody in the room, on the phone, or to oneself.
Write one letter only: M for you, B not for you.`,
  });
  const DECIDE = Object.freeze({
    zh: ({ rows, here, sure }) => `你是如意的管家，看得见全部的对话。用户在用语音说话，听写没有标点，名字可能被听成同音字。${here ? '他刚说的一句话，眼前开着的对话看过，说不是给它的，什么也没做。它有时会看错。' : '现在开着的就是你这一页。'}由你决定这句话交给谁。你只判断，不回答，也不照做。

对话名单（标题｜在做什么｜最近说的）：
${rows.map((row, at) => `${at + 1}. ${row.title}｜${row.doing || '—'}｜${row.last || '—'}${row.id === here ? '（眼前开着）' : ''}`).join('\n') || '（还没有对话）'}

只写一个记号：
数字  交给那个对话
S  你自己来：问全部的进展，对全部的活下令，提醒他什么
N  一件新的活，名单上哪个对话都不是干这个的
?  两个对话差不多一样像：写问号和两个数字，例如 ?2,5${here ? '\nB  退回眼前开着的对话：它看错了，这句话就是给它的' : ''}${sure ? '\n这句话一定是对如意说的。' : '\nX  不是对如意说的：跟旁边的人说话、打电话、自言自语。拿不准是不是对如意说的，也写 X'}`,
    en: ({ rows, here, sure }) => `You are the steward of Ruyi and see all conversations. The user is talking; the words were heard by a recognizer, without punctuation, and names may be wrong. ${here ? 'The conversation in view has looked at the sentence, says that it is not for it, and has done nothing. It is sometimes wrong.' : 'Your own page is in view.'} You decide who gets the sentence. Only judge: do not answer it and do not act on it.

Conversations (title | what it does | last said):
${rows.map((row, at) => `${at + 1}. ${row.title} | ${row.doing || '—'} | ${row.last || '—'}${row.id === here ? ' (in view)' : ''}`).join('\n') || '(none yet)'}

Write one mark only:
a number  that conversation gets it
S  you take it: how everything is going, a command for all the work, a reminder
N  a new piece of work that none of them does
?  two of them fit about equally: a question mark and both numbers, for example ?2,5${here ? '\nB  back to the conversation in view: it was wrong, the sentence is for it' : ''}${sure ? '\nThe sentence was surely said to Ruyi.' : '\nX  not said to Ruyi: to somebody in the room, on the phone, to oneself. Also when you are not sure that it was said to Ruyi'}`,
  });
  // The first mark in the answer. A model that explains itself has written it first, or on its last line.
  function readLook(text) { const mark = /^[\s"'「*`]*([MB])(?![A-Za-z])/i.exec(String(text || '')) || /(?:^|[\s:：])([MB])[\s"'」*`.。]*$/i.exec(String(text || '')); return mark ? mark[1].toUpperCase() : ''; }
  function readDecision(text, rows, here, sure) {
    const line = String(text || '').trim().split('\n')[0].replace(/^[\s"'「*`]+/, ''), row = number => rows[Number(number) - 1];
    const two = /^[?？]\s*(\d+)\D+(\d+)/.exec(line);
    if (two && row(two[1]) && row(two[2]) && two[1] !== two[2]) return { to: 'ask', ids: [row(two[1]).id, row(two[2]).id] };
    const one = /^(\d+|[SNXB])(?![A-Za-z\d])/i.exec(line)?.[1].toUpperCase();
    if (!one) return null;
    if (/^\d/.test(one)) return !row(one) ? null : row(one).id === here ? { to: 'here' } : { to: 'thread', id: row(one).id };
    if (one === 'X') return sure ? { to: 'steward' } : { to: 'nobody' };
    return one === 'S' ? { to: 'steward' } : one === 'N' ? { to: 'new' } : here ? { to: 'here' } : null;
  }

  async function ask(who, system, message, signal) {
    const messages = [{ role: 'system', content: system }, { role: 'user', content: '「' + message + '」' }];
    const limit = AbortSignal.timeout(LOOK_MS);
    const got = await providerFixCompletion(who.provider, who.model, messages, { signal: signal ? AbortSignal.any([signal, limit]) : limit });
    appendAsrFixUsage(who, got, system.length + message.length, 'talk-look');
    return got.ok ? got.content : '';
  }

  // message: what was heard. here: the thread in view, '' on the page of the steward. sure: it was said to Ruyi (called by its name).
  // -> { to: here | thread | steward | new | ask | nobody | unclear, id?, ids?, rest?, by }. unclear: nobody could be asked, the words stay with the person.
  async function aim({ message, here, sure, signal }, config) {
    const rows = await threads(here), rule = named(message, rows, here);
    if (rule) return { ...rule, by: 'name' };
    const taken = here ? 'here' : 'steward';
    if (sure && !here) return { to: taken, by: 'sure' };
    const chief = stewardModel(config), head = here ? await stewardReadSessionHead(here) : null, own = here ? modelOf(inferSessionEngineRoute(head) || unroutedThreadRoute(config), config) : null;
    if (protects(config)) return { to: sure ? taken : 'nobody', by: 'protected' };
    if (!own && !chief) return { to: sure ? taken : 'nobody', by: 'no_model' };
    const words = stewardSpeaksEnglish(config) ? 'en' : 'zh', mine = rows.find(row => row.id === here) || { title: clip(head?.title, 80), doing: '', last: '' };
    if (own) {
      const look = readLook(await ask(own, LOOK[words](mine), message, signal));
      if (look === 'M') return { to: 'here', by: 'thread' };
      if (!look) return { to: sure ? 'here' : 'unclear', by: 'thread' };
    }
    if (!chief) return { to: 'unclear', by: 'no_model' };
    const decision = readDecision(await ask(chief, DECIDE[words]({ rows, here, sure }), message, signal), rows, here, sure);
    return { ...(decision || { to: 'unclear' }), by: 'steward' };
  }

  const refuse = (res, code, message, status = 409) => send(res, apiFailure(code, {}, message, status));
  async function handleTalkApiRoutes(req, res, pathname) {
    if (req.method === 'GET' && pathname === '/api/talk/ear') {
      const config = await readConfig(), mine = ear(config);
      send(res, json({ ok: true, on: isOn(config), local: Boolean(mine), component: mine?.provider.id || '', name: config.liveTalkName, sounds: soundsOf(config.liveTalkName), line: isOn(config) ? LiveTalkHooks.chosenLine?.(config)?.row.label[stewardSpeaksEnglish(config) ? 'en' : 'zh'] || '' : '' }));
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/talk/hear') {
      const config = await readConfig(), mine = ear(config);
      let audio;
      try { audio = await readAudioBody(req, HEAR_MAX); }
      catch (error) { if (error?.statusCode !== 413) throw error; refuse(res, 'talk.too_long', 'more than a minute at once', 413); return true; }
      if (!isOn(config)) { refuse(res, 'talk.off', 'live talk is off'); return true; }
      if (!mine) { refuse(res, 'talk.no_ear', 'no speech component on this computer'); return true; }
      if (!audio.length) { refuse(res, 'asr.empty', 'no sound', 400); return true; }
      const heard = await transcribeAudioViaProvider(mine.provider, mine.model, { audio, contentType: 'audio/wav', filename: 'talk.wav', language: '', prompt: '', listening: true });
      if (heard.failure) { send(res, apiFailure(heard.failure.code, heard.failure.params, heard.failure.message, heard.failure.status)); return true; }
      send(res, json({ ok: true, text: String(heard.text || '').trim(), durationMs: heard.durationMs }));
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/talk/aim') {
      const body = await readJsonBody(req), config = await readConfig(), message = String(body?.message || '').trim().slice(0, SAID_MAX), here = body?.sessionId ? safeSessionId(body.sessionId) : '';
      if (!isOn(config)) { refuse(res, 'talk.off', 'live talk is off'); return true; }
      if (body?.sessionId && !here) { send(res, apiSessionIdInvalid()); return true; }
      if (!message) { send(res, apiFailure('request.field_required', { field: 'message' }, 'message is required', 400)); return true; }
      const began = Date.now(), gone = new AbortController();
      res.once?.('close', () => gone.abort());
      const found = await aim({ message, here: here === STEWARD_SESSION_ID ? '' : here, sure: body.sure === true, signal: gone.signal }, config);
      logEvent({ kind: 'talk_aim', to: found.to, by: found.by, chars: message.length, durationMs: Date.now() - began });   // never the words
      send(res, json({ ok: true, ...found }));
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/talk/quiet') {
      const again = (await readJsonBody(req)).lifts;
      send(res, json({ ok: true, ...await DesktopHandsHooks.quiet?.(Number.isInteger(again) ? again : undefined) }));
      return true;
    }
    return LiveTalkHooks.handleLineRoutes ? LiveTalkHooks.handleLineRoutes(req, res, pathname) : false;   // 13cf
  }
  return Object.assign(LiveTalkHooks, { handleApiRoutes: handleTalkApiRoutes, aim, ear, named, protects, readDecision, readLook, soundsOf });
})();
