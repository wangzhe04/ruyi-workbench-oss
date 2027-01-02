// The plan of a turn is one card: while it waits for the person, once it is decided, and in the thread that is opened again. What it
// says comes from the plan as it is stored (a segment of turn-segments.js: its words, how it stands, the remark of the person) and from
// who proposed it. Buttons are on it only while it waits. Once it is decided one line is left. The words lie in a <details>, which the
// mouse, the keyboard and a screen reader open.
import { createWordsWriter } from './turn-words.js';
import { markedIn } from './turn-folds.js';
import { ownCard } from './turn-row.js';
import { planEndedWithTurn } from './turn-narrative.js';

export function createStatePill({ el, t }) {
  function narrativeStateLabel(status) {
    const key = {
      pending: 'narrative.status.pending', paused: 'narrative.status.paused',
      allowed: 'narrative.status.allowed', denied: 'narrative.status.denied',
      approved: 'narrative.status.approved', rejected: 'narrative.status.rejected',
      answered: 'narrative.status.answered', cancelled: 'narrative.status.cancelled', unconfirmed: 'narrative.status.unconfirmed',
      running: 'status.running', done: 'status.done', error: 'status.error',
      background: 'narrative.status.background', // 代理模式 v2:后台代理 run(回合收尾不标 cancelled)
      snapshot: 'narrative.status.snapshot', removed: 'narrative.status.removed',
      updated: 'narrative.status.updated',
    }[String(status || '')] || 'narrative.status.updated';
    return t(key);
  }
  return function narrativeStatePill(status) {
    const value = String(status || 'updated');
    return el('span', `narrative-state-pill state-${value}`, narrativeStateLabel(value));
  };
}

// How a plan stands. Nobody decided it and its turn is over: it is void, and nobody turned it down.
const standing = (status, note, over = false) => (status === 'rejected' && planEndedWithTurn(note) || status === 'pending' && over ? 'cancelled' : String(status || 'pending'));

// What a card says is known before it is drawn (turn-row.js `madeFrom`).
const planFrom = (plan, status, said, by) => ['plan', plan.planId, status, by, said || '', plan.markdown || ''].join(' ');
const nameOf = who => who?.providerLabel || who?.agentCliLabel || '';
export const planSays = (plan, who, over) => (plan.readOnly === true ? undefined : planFrom(plan, standing(plan.status, plan.note, over), plan.note, nameOf(who)));

export function createPlanCard({ el, t, renderMarkdown, highlightIn }) {
  const writeWords = createWordsWriter({ renderMarkdown, highlightIn }), statePill = createStatePill({ el, t });
  // who: the message of the plan, or what is known of its engine while the turn runs. over: its turn has ended. bind(body, words): where
  // the words are stored, for the charts in them. answer(decision, remark): what the buttons do; without it there are none. grown(): the
  // card has become higher.
  return function planCard(plan, { who = {}, over = false, bind = () => {}, answer = null, grown = () => {} } = {}) {
    const kimi = plan.readOnly === true && plan.source === 'kimi-acp', by = nameOf(who);   // kimi: to be read only, left in old threads by Kimi Code
    const card = el('div', `plan-card narrative-plan${kimi ? ' kimi-plan-snapshot' : ''}`), text = el('details', 'plan-card-text'), head = el('summary', 'plan-card-head'), body = el('div', 'plan-card-body');
    const words = String(plan.markdown || ''); let pill = el('span'), remark = null, buttons = null;
    card.dataset.planId = String(plan.planId || '');
    if (kimi) { card.dataset.readOnly = 'true'; card.dataset.source = 'kimi-acp'; card.classList.toggle('kimi-plan-snapshot-removed', plan.status === 'removed'); }
    head.append(el('span', 'plan-card-caret'), el('span', 'plan-card-title', kimi ? t('plan.kimiSnapshot.heading') : by ? t('plan.card.heading', { engine: by }) : t('chat.planSegment')), pill);
    writeWords(body, words, () => bind(body, words));
    text.append(head, body); card.append(text); ownCard(text, 'plan:' + card.dataset.planId);

    function show(status, said = '') {
      const waits = status === 'pending', fresh = statePill(status), asks = buttons?.contains(document.activeElement); card.madeFrom = planFrom(plan, status, said, by);
      pill.replaceWith(fresh); pill = fresh; card.dataset.status = status;
      card.classList.toggle('decided', !waits && !kimi); card.classList.toggle('plan-expired', status === 'cancelled');
      // Whoever has marked words in it or stands in it with the keyboard reads on.
      text.open = waits || kimi || text.open && (markedIn(body) || body.contains(document.activeElement));
      const line = status === 'cancelled' ? t('plan.result.expired') : kimi ? plan.path && t('plan.kimiSnapshot.path', { path: String(plan.path).slice(0, 2000) }) : said && status === 'approved' ? t('chat.planNoteContinued', { text: said }) : said;
      remark?.remove(); remark = line ? el('div', `narrative-state-note${kimi ? ' kimi-plan-snapshot-path' : ''}`, line) : null;
      if (remark) text.after(remark);
      buttons?.remove(); buttons = waits && answer ? ask() : null;
      if (buttons) card.append(buttons); else if (asks) head.focus({ preventScroll: true });
    }
    // Yes, yes with a remark, no. Asked once, however often he clicks.
    function ask() {
      const host = el('div', 'plan-card-ask'), foot = el('div', 'plan-card-foot'); let asked = false;
      const button = (cls, key, run) => { const node = el('button', cls, t(key)); node.type = 'button'; node.onclick = run; return node; };
      const max = 2000;   // Keep oversized pastes intact so the last instruction can be reviewed.
      const say = (decision, words = () => '') => async () => {
        if (asked) return;
        const field = host.querySelector('textarea');
        if (decision === 'approve' && field?.value.length > max) { field.focus(); return; }
        asked = true; try { await answer(decision, words()); } finally { asked = false; }
      };
      function amend() {
        if (host.querySelector('textarea')) return;
        const box = el('div', 'plan-card-note'), field = el('textarea'); field.rows = 2; field.placeholder = t('plan.card.notePlaceholder'); field.setAttribute('aria-label', field.placeholder);
        const limit = el('span', 'field-help', t('plan.card.noteLimit', { count: max })); limit.hidden = true;
        field.oninput = () => { limit.hidden = field.value.length < 1900; field.setAttribute('aria-invalid', String(field.value.length > max)); };
        box.append(field, limit, button('primary', 'plan.card.approveWithNote', say('approve', () => field.value.trim()))); foot.before(box); field.focus(); grown();
      }
      foot.append(button('primary', 'plan.card.approve', say('approve')), button('ghost', 'plan.card.amend', amend), button('danger', 'plan.card.reject', say('reject')));
      host.append(foot);
      return host;
    }
    show(kimi ? plan.status === 'removed' ? 'removed' : 'snapshot' : standing(plan.status, plan.note, over), plan.note);
    return { card, body, show };
  };
}

// The remark with which a plan was approved stands on its card. It also comes as an event and a segment of its own (plan_note), behind
// the plan, and there it is whole: the plan keeps 2,000 characters of it.
export const remarkOf = (plan, next) => (plan.status === 'approved' && plan.note && next?.type === 'note' && String(next.text || '').startsWith(plan.note) ? next.text : '');

// The plans on this page that wait for the person.
export function createLivePlans({ planCard, t, toast, apiErrText, decidePlan, setComposerHint, sealLiveTextSegment, keepPlace = () => {}, maybeScrollToBottom }) {
  const waiting = new Map();   // the number of the plan -> its card
  function settle(planId, status, remark = '') {
    const plan = waiting.get(planId);
    if (!plan) return;
    waiting.delete(planId); setComposerHint(''); keepPlace(); plan.show(status, remark);
  }
  function handlePlanEvent(evt, host, live) {
    const planId = String(evt.planId || ''), markdown = String(evt.markdown || '');
    if (planId && [...host.querySelectorAll('.plan-card')].some(card => card.dataset.planId === planId)) return;   // the same news once more
    const plan = planCard({ planId, markdown, status: 'pending' }, { who: live.who, grown: maybeScrollToBottom, answer: async (decision, remark) => {
      const told = await decidePlan(planId, decision, remark);
      if (told?.ok) settle(planId, decision === 'approve' ? 'approved' : 'rejected', remark); else if (told) toast(apiErrText(told.error) || t('plan.expired'), '');
    } });
    sealLiveTextSegment(live, markdown, plan.body);
    for (const [id, other] of waiting) if (!other.card.isConnected) waiting.delete(id);   // of a thread that was left: it is drawn again there
    waiting.set(planId, plan);
    host.append(plan.card); setComposerHint(t('plan.awaitingApproval')); maybeScrollToBottom();
  }
  // The turn in `root` was stopped or has failed: what still waits there is void, and nobody can press anything any more.
  function expirePendingPlanCards(root) { for (const [id, plan] of [...waiting]) if (root.contains(plan.card)) settle(id, 'cancelled'); }
  function resolveClassicPlanIntervention({ interventionId, action, feedback = '' }) { settle(String(interventionId), action === 'cancelled' ? 'cancelled' : standing(action === 'approve' ? 'approved' : 'rejected', feedback), feedback); }
  return { handlePlanEvent, expirePendingPlanCards, resolveClassicPlanIntervention };
}
