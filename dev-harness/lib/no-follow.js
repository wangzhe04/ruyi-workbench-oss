'use strict';
// 让这一页看不了别处起的回合(GET /api/chat/follow 一律 503):它只剩快照,也会有一小会儿以为线程空着。
// 逐字看那一半在 thread-follow.browser.e2e.js;这里给那些要测「快照」和「手上的状态旧了」的件用。
//   await noFollow(cdp);   在第一次导航之前,或者之后自己刷新一次
const SOURCE = `(() => { const real = window.fetch; window.fetch = (input, init) => String(input && input.url || input).includes('/api/chat/follow') ? Promise.resolve(new Response('', { status: 503 })) : real.call(window, input, init); })()`;
const noFollow = cdp => cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: SOURCE });
module.exports = { noFollow };
