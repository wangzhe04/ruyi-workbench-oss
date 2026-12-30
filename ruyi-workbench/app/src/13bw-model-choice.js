// A turn that has no model to answer it (plan 167, 引1). Two reasons: the thread was answered by a program that Ruyi does not start any
// more (01f `retired`), or no model is chosen at all. Which of them it is, if any, is decided by 02e sessionModelState.
//
//   admitModel      10 asks this for every turn, before a thread is made and before anything is registered: a person, a schedule, the
//                   steward, another thread, helpers that wake this one, a second attempt. It throws, and nothing was begun.
//                   A person reads the refusal on the page, with the words still in the box. Nobody reads that of the others, so they
//                   leave a card on the thread: "choose a model". It counts as waiting for the person, like a question.
//   askForModel     the card alone, for work that is not a turn (a team that would go on by itself after a start, 08)
//   modelCard       what can be done with the card itself: put it away
//
// One card for a thread, however often something wants to go on there. It is a row of the interventions journal of type 'question' with
// `choose: 'model'` and no question in it, so everything that counts, lists or announces waiting questions knows it already, and an
// earlier version closes it at its start like any question of a process that is gone. Choosing a model settles it: for this thread, or
// for all that had none, if the choice was made in the settings. Unlike a question it outlives a restart: nothing in memory waits for it.
const ModelChoice = (() => {
  const cards = new Map();    // thread -> number of its open card
  const chains = new Map();
  // Who wanted to go on there. The page has a sentence for each (public/js/model-choice.js); this one goes into the lists of the steward.
  const SUMMARY = Object.freeze({
    zh: { retired: '这条对话以前靠一个如意不再启动的程序回答。选一个模型，它才能接着往下走', none: '还没选模型。选一个，这条对话才能接着往下走' },
    en: { retired: 'A program that Ruyi no longer starts used to answer this thread. It can go on once a model is chosen', none: 'No model is chosen. This thread can go on once there is one' },
  });

  function ask(sessionId, { source = '', state = 'none', config } = {}) {
    return runKeyedChain(chains, sessionId, async () => {
      if (cards.has(sessionId)) return cards.get(sessionId);
      const id = makeId('model'), english = stewardSpeaksEnglish(config || await readConfig());
      cards.set(sessionId, id);
      registerIntervention(sessionId, 'question', id, { choose: 'model', modelState: state, source: String(source).slice(0, 40), questionSummary: SUMMARY[english ? 'en' : 'zh'][state], questions: [] });
      logEvent({ kind: 'model_card', sessionId, state, source });
      return id;
    });
  }
  function settle(sessionId, status, decidedBy) {
    const id = cards.get(sessionId);
    if (!id) return '';
    cards.delete(sessionId);
    settleIntervention(sessionId, id, status, { type: 'question', choose: 'model', decidedBy });
    return id;
  }
  // With no valid fallback, clearing a new automated thread's route would
  // otherwise just pick the same speech-only or disabled default at dispatch.
  // Recheck the live settings here, before registration and any network call.
  function initialModelState(config, session, target = session) {
    const state = sessionModelState(config, target);
    if (state !== 'ready' || !['steward', 'schedule'].includes(session?.origin)
        || session.turnSeq > 0 || session.messages?.length) return state;
    const route = inferSessionEngineRoute(target) || unroutedThreadRoute(config) || sessionEngineRouteFromConfig(config);
    if (route?.engine !== 'openai') return state;
    const service = config?.providers?.find(p => p?.id === route.providerId);
    return stewardChatModelAllowed(service, route.model) ? state : 'none';
  }

  // The thread itself, or what it goes by, has changed: is there a model now?
  async function look(sessionId, config) {
    if (!cards.has(sessionId)) return;
    const head = await readSessionHeadResilient(sessionId);
    if (!head) { if (!fs.existsSync(sessionPath(sessionId))) cards.delete(sessionId); return; }
    // Threads from before the field for the route name their model in the messages only.
    const thread = inferSessionEngineRoute(head) ? head : await loadSession(sessionId, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null);
    if (thread && initialModelState(config, thread) === 'ready') settle(sessionId, 'answered', 'user');
  }
  async function lookAtAll() {
    if (!cards.size) return;
    const config = await readConfig();
    for (const sessionId of [...cards.keys()]) await look(sessionId, config).catch(() => {});
  }

  async function admit({ session, config, body = {}, source }) {
    const target = normalizeSessionEngineRoute(body.engineRoute) ? { engineRoute: body.engineRoute } : session;
    const person = source === 'http' || body.byUser === true;
    const refusal = sessionModelRefusal(config, target, person ? undefined : initialModelState(config, session, target));
    // A pending summary is no reason against the native /compact once the CLI has bound a native session for this thread (init):
    // that transcript begins with the summary, so there is something to compact. The summary itself stands until a turn gets through.
    if (!refusal && session?.agentRecoverySummary && !session?.claudeSessionId && /^\/compact(?:\s|$)/.test(String(body.message || '').trim()) && modelChoiceOf(configForSessionEngineRoute(config, target)) === 'claude-cli') {
      throw Object.assign(new Error('Send a message to Claude Code before using /compact again.'), { apiCode: 'claude.compact_after_summary', statusCode: 409 });
    }
    if (!refusal) { if (session) settle(session.id, 'answered', 'user'); return; }
    logEvent({ kind: 'turn_without_model', sessionId: session ? session.id : '', source, state: refusal.modelState });
    if (session && !person) await ask(session.id, { source, state: refusal.modelState, config });
    throw refusal;
  }

  RUYI_EVENTS.subscribe((name, payload) => {
    if (!cards.size) return;
    if (name === 'config.written') setImmediate(() => { void lookAtAll(); });
    // Told while the head of the thread is being written, so the route comes along.
    if (name === 'session.engine_route' && payload && cards.has(payload.sessionId)) settle(payload.sessionId, 'answered', 'user');
  });

  return Object.freeze({
    admit, ask, lookAtAll,
    async askFor(sessionId, { source } = {}) {
      const session = await loadSession(sessionId, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null), config = await readConfig();
      const state = session ? initialModelState(config, session) : 'ready';
      return state === 'ready' ? '' : ask(sessionId, { source, state, config });
    },
    // A card from before a restart (02 markInterruptedInterventions). It stands for as long as the thread has no model.
    found(sessionId, id) { cards.set(sessionId, id); },
    decide(sessionId, card, action) {
      if (action !== 'dismiss') return interventionCommandFailure('choose_model', 409, { type: 'question' }, 'this card takes no answer: choose a model for the thread');
      cards.set(sessionId, String(card.id));
      settle(sessionId, 'cancelled', 'user');
      return { status: 200, body: { ok: true, missionId: sessionId, interventionId: String(card.id), type: 'question', action, status: 'cancelled', interventionVersion: (Number(card.interventionVersion) || 0) + 1 } };
    },
  });
})();

Object.assign(SessionExecutionHooks, { admitModel: ModelChoice.admit, askForModel: ModelChoice.askFor, modelCard: ModelChoice.decide, modelCardFound: ModelChoice.found, lookAtModelCards: ModelChoice.lookAtAll });
