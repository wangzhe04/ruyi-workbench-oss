'use strict';

// turn-error.js — 一轮没做成时，把服务商的报错说成人话：出了什么事、下一步按哪个钮。
// 修前实时那一次画的是「模型端点未配置或不可用」，刷新之后只剩「HTTP 401: {"error":{…}}」一段原文，也没有下一步。
// 实时与重画共用这一份判断。纯函数，不碰 DOM、不读状态；文案键在 locales 里。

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
  key: ['fixKey', 'retry'], notFound: ['providers', 'retry'], webpage: ['providers', 'retry'], local: ['retry', 'providers'],
  cut: ['retry'], timeout: ['retry'], network: ['retry'], rate: ['retry'], credit: ['providers'], server: ['retry'],
  rejected: ['retry', 'providers'], declined: ['providers'], idle: ['retry'], launch: ['retry'], launchNotSaved: ['retry'],
};
export function turnErrorKind(errorClass, text, { local = false } = {}) {
  const cls = String(errorClass || ''), said = String(text || '');
  if (cls === 'provider_no_credit') return 'credit';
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

// 没认出来（工具出错、计划被否决……）就返回 null，调用方沿用原来的类别文案。
export function turnErrorView({ errorClass = '', raw = '', providerLabel = '', local = false } = {}) {
  const split = splitTurnFailure(raw);
  const kind = turnErrorKind(errorClass, split.text, { local });
  if (!kind) return null;
  return {
    kind,
    provider: providerLabel || split.provider,
    titleKey: `error.turn.${kind}.title`,
    nextKey: `error.turn.${kind}.next`,
    actions: VIEWS[kind],
    detail: kind === 'idle' ? '' : providerSentence(split.text),
  };
}
