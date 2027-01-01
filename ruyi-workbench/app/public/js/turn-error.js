'use strict';

// turn-error.js — 一轮没做成时，把服务商的报错说成人话：出了什么事、下一步按哪个钮。
// 修前实时那一次画的是「模型端点未配置或不可用」，刷新之后只剩「HTTP 401: {"error":{…}}」一段原文，也没有下一步。
// 实时与重画共用这一份判断。纯函数，不碰 DOM、不读状态；文案键在 locales 里。
import { turnTouched } from './turn-narrative.js';
import { unnamedPrivacyFailure } from './privacy-failure.js';

const PREFIX = /^\s*\[([^\]]{1,120}?) (?:请求失败|空闲超时)\]\s*/;

// 「[DeepSeek 请求失败] HTTP 401: {"error":{"message":"…"}}」→ { provider, text }。text 尽量取服务商那句 message。
export function splitTurnFailure(raw) {
  const full = String(raw == null ? '' : raw).trim();
  const hit = PREFIX.exec(full);
  const rest = hit ? full.slice(hit[0].length) : full;
  return { provider: hit ? hit[1] : '', text: rest };
}
// 失败的原话开头写着是哪一家（「[DeepSeek 请求失败] …」）：回它的 id。叫这个名字的不止一家、或一家都没有，回空串。
export function namedProviderId(raw, providers) {
  const name = splitTurnFailure(raw).provider, hits = (name && Array.isArray(providers) ? providers : []).filter(p => p && (p.label === name || p.id === name));
  return hits.length === 1 ? String(hits[0].id || '') : '';
}
export function providerSentence(text) {
  const source = String(text || '');
  const at = source.indexOf('{');
  if (at >= 0) {
    try {
      const body = JSON.parse(source.slice(at));
      const said = body && body.error && typeof body.error === 'object' ? body.error.message : (body && (body.message || body.error));
      if (typeof said === 'string' && said.trim()) return source.slice(0, at).replace(/[:：]\s*$/, '').trim() + (at ? ': ' : '') + said.trim();
    } catch { /* 不是完整 JSON：原样给 */ }
  }
  return source;
}

const VIEWS = {
  clientOnly: ['providers'], organizationBlocked: ['providers'], key: ['fixKey', 'retry'], notFound: ['providers', 'retry'], webpage: ['providers', 'retry'], local: ['retry', 'providers'],
  cut: ['retry'], timeout: ['retry'], network: ['retry'], rate: ['retry'], credit: ['providers'], server: ['retry'],
  rejected: ['retry', 'providers'], declined: ['providers'], idle: ['retry'], launch: ['retry'], launchNotSaved: ['retry'],
};
// Here another model helps at once: the first button opens the list of them, and the one that is chosen gets the same message (new look).
const ELSEWHERE = new Set(['clientOnly', 'organizationBlocked', 'key', 'notFound', 'webpage', 'local', 'network', 'credit', 'declined']);
// What a service calls its failure, in the body of its answer. It says more than the HTTP status, and both go before any words.
const CODES = { modelnotfound: 'notFound', modelnotexist: 'notFound', invalidendpointormodelnotfound: 'notFound', invalidapikey: 'key', authenticationerror: 'key',
  insufficientquota: 'credit', arrearage: 'credit', accountoverdueerror: 'credit', billingerror: 'credit' };
function codeKind(said) {
  const at = said.indexOf('{'); if (at < 0) return '';
  let body = null; try { body = JSON.parse(said.slice(at)); } catch { return ''; }
  const error = body?.error && typeof body.error === 'object' ? body.error : body;
  return [error?.code, error?.type].map(code => CODES[typeof code === 'string' ? code.toLowerCase().replace(/[^a-z]/g, '') : '']).find(Boolean) || '';
}
// codes: go by what the service calls it, too. The page of today keeps the kinds it has.
export function turnErrorKind(errorClass, text, { local = false, codes = false } = {}) {
  const cls = String(errorClass || ''), said = String(text || '');
  if (['provider_error', 'provider_misconfigured'].includes(cls)) {
    if (said.includes('服务商限制此端点或凭据仅供 Claude Code 使用')) return 'clientOnly';
    // 组织级限制与密钥无关。HTTP 错误体可能被截断，只依赖开头稳定的一句。
    if (/^HTTP 403\b/i.test(said) && /\bThis organization can(?:not|['’]t) receive replies from Claude right now\b/i.test(providerSentence(said))) return 'organizationBlocked';
  }
  if (cls === 'provider_no_credit') return 'credit';
  if (codes && ['provider_error', 'provider_misconfigured'].includes(cls) && codeKind(said)) return codeKind(said);
  if (cls === 'rate_limited') return 'rate';
  if (cls === 'idle_timeout') return 'idle';
  if (cls === 'launch_error') return 'launch';   // 准备时就出错，还没有发给模型
  if (cls === 'launch_error:not_saved') return 'launchNotSaved';
  if (cls === 'provider_misconfigured') {
    if (/returned a web page/i.test(said)) return 'webpage';
    if (/\bHTTP 404\b|model_not_found/i.test(said)) return 'notFound';
    return /\b40[13]\b|unauthorized|api.?key|密钥/i.test(said) ? 'key' : '';
  }
  if (cls === 'network_down') {
    if (/^terminated\b|other side closed|stream ended unexpectedly|ECONNRESET|UND_ERR_SOCKET/i.test(said)) return 'cut';
    if (local) return 'local';
    if (/timed? ?out|ETIMEDOUT|_TIMEOUT/i.test(said)) return 'timeout';
    return 'network';
  }
  if (cls === 'provider_error') return /^HTTP 5\d\d\b/.test(said) ? 'server' : /^Anthropic refusal\b/.test(said) ? 'declined' : 'rejected';
  return '';
}

// The head or the advice of such a card, with the name of the service in it. A Chinese name, and the word that stands for an unknown one, take no space beside
// the Chinese words around them ("公司中转站的余额", "服务商的余额"); a Latin name keeps it. In English the word for an unknown one is small inside a sentence.
const CHINESE = /[\u3400-\u9fff\uff00-\uffef「」]/, NAME = '\u0001', BESIDE = new RegExp(`(?<=(.?))( ?)${NAME}( ?)(?=(.?))`, 'gs');
export function turnSentence(t, key, name) {
  const unknown = t('error.turn.thisProvider'), word = String(name || unknown), meets = (one, other) => CHINESE.test(one) && CHINESE.test(other);
  // The sentence is tidied before the name is put in: a space inside the name ("公司 中转站") is the person's own.
  const text = t(key, { provider: NAME }).replace(BESIDE, (_, before, left, right, after) => (meets(before, word[0]) ? '' : left) + word + (meets(word.at(-1), after) ? '' : right));
  return name ? text : text.replace(new RegExp(`(?<=\\S )${unknown}`), unknown.toLowerCase());
}

// 没认出来（工具出错、计划被否决……）就返回 null，调用方沿用原来的类别文案。
export function turnErrorView({ errorClass = '', raw = '', providerLabel = '', local = false, questionOmitted = false, another = false, codes = another } = {}) {
  const split = splitTurnFailure(raw);
  const kind = turnErrorKind(errorClass, split.text, { local, codes });
  if (!kind) return null;
  const elsewhere = another && ELSEWHERE.has(kind);   // another: this page has a list of models to open
  return {
    kind,
    provider: providerLabel || split.provider,
    titleKey: `error.turn.${kind}.title`,
    nextKey: kind === 'declined' && questionOmitted === true ? 'error.turn.declined.omitted' : elsewhere && kind === 'credit' ? 'error.turn.credit.elsewhere' : `error.turn.${kind}.next`,
    actions: elsewhere ? ['another', ...VIEWS[kind]] : VIEWS[kind],
    detail: kind === 'idle' || kind === 'organizationBlocked' ? '' : providerSentence(split.text),
  };
}

// The card of a turn that failed: which one, and what stands on it. The same choice while the page still has the events of the turn and
// in the thread, from what is stored of the failure (`segment`, turn-segments.js errorSegmentFacts) and of the turn (`message`).
// null: nobody knows what kind of failure it was. Then its words stand there as they are. offer: only these buttons.
export function createFailureCard({ errorCard, cliMissingCard, privacyFailure }) {
  return function turnFailureCard(segment, message, offer = null) {
    const { errorClass, text } = segment, untouched = message.source === 'fallback' || Boolean(message.turnSummary) && !turnTouched(message.turnSummary);
    if (privacyFailure(segment) || unnamedPrivacyFailure(segment)) return errorCard(errorClass, segment, false, { offer });
    // The turn could not begin. The sentence above says why in plain words, so the card only shows the way to the settings.
    if (segment.code === 'cli-missing') return cliMissingCard(String(text || '').replace(/ CLI not found$/, ''));
    if (message.source === 'fallback' && errorClass === 'provider_misconfigured') return errorCard(errorClass, '', untouched, { providerId: segment.providerId, offer });
    if (!errorClass) return null;
    // A class without words of its own (a command line program broke off, a step went wrong): what was said, without "[… 请求失败]".
    return errorCard(errorClass, turnErrorView({ errorClass, raw: text }) ? text : splitTurnFailure(text).text, untouched, { providerId: message.providerId, progressed: Array.isArray(message.toolCalls) && message.toolCalls.length > 0, ...(message.questionOmitted === true ? { questionOmitted: true } : {}), offer });
  };
}
// Was it a person who ended the turn? One that was silent for too long is ended in the same way, and its failure is stored with it.
export const wasStopped = message => message.source === 'aborted' && !(Array.isArray(message.segments) && message.segments.some(segment => segment?.type === 'error'));
