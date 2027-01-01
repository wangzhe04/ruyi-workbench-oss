'use strict';
// Unit:59 号文 §6(从修改里学)的前端一侧 —— composer-voice.js 的发送事件与「交给服务端学」那一步。
//
//   [F1] 前后端上限同值:账最多几句 = 服务端一次最多几句;发出去的字上限 = 服务端上限
//   [F2] composerSent 在输入框上派冒泡的 COMPOSER_VOICE_SENT_EVENT,detail.text = 发出去的字
//   [F3] 三条发送路都派同一个事件、且在清空输入框之前派:工作台 sendPrompt / steerPrompt 运行完整 runtime,
//        管家输入行 submit 保留 composerSent 的结构性接线判据。
//   [F4] 发送监听:配了语音识别才交;只认自己那个输入框;太长不交;交的是 { sentences, final };学会新词提示一句;
//        服务端报错不打扰
//   [F5] 提示文案:有错听样子 / 没有 / 不止一个
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { functionBlock } = require('../lib/source-slice.js');
const { fixture: composerFixture } = require('../lib/composer-race-fixture.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-voice-learn-front-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
const repo = path.resolve(__dirname, '../..');
const { VoiceLearn } = require(path.join(repo, 'ruyi-workbench', 'app', 'server.js'));
process.on('exit', () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } });
const PUBLIC_JS = path.join(repo, 'ruyi-workbench', 'app', 'public', 'js');
const load = () => import(pathToFileURL(path.join(PUBLIC_JS, 'composer-voice.js')).href);
const fmt = (key, params = {}) => key + JSON.stringify(params);

test('[F1] 前后端上限同值', async () => {
  const cv = await load();
  assert.equal(cv.COMPOSER_VOICE_LEDGER_MAX, VoiceLearn.MAX_SENTENCES);
  assert.equal(cv.COMPOSER_VOICE_LEARN_MAX_CHARS, VoiceLearn.MAX_FINAL_CHARS);
});

test('[F2] composerSent 在输入框上派冒泡事件', async () => {
  const cv = await load();
  const box = new EventTarget();
  let got = null;
  box.addEventListener(cv.COMPOSER_VOICE_SENT_EVENT, e => { got = e; });
  cv.composerSent(box, '你好 world');
  assert.ok(got && got.bubbles === true);
  assert.deepEqual(got.detail, { text: '你好 world' });
  assert.doesNotThrow(() => cv.composerSent(null, 'x'));
});

test('[F3] 三条发送路派同一个事件,且在清空输入框之前', async () => {
  const cv = await load();
  for (const name of ['sendPrompt', 'steerPrompt']) {
    for (const override of [false, true]) {
      const fx = composerFixture();
      if (name === 'sendPrompt') fx.state.sessionRelay = null;
      fx.nodes.promptInput.value = '输入框里的字';
      const pending = fx.runtime.sendPrompt(override ? '/compact' : undefined);
      if (name === 'steerPrompt') { fx.response.resolve({ ok: true }); await pending; }
      else await new Promise(resolve => setImmediate(resolve));
      if (override) {
        assert.equal(fx.nodes.promptInput.events.length, 0, name + ':覆写文字不派事件');
        assert.equal(fx.nodes.promptInput.value, '输入框里的字', name + ':覆写文字不清草稿');
      } else {
        assert.deepEqual(fx.nodes.promptInput.events, [{ type: cv.COMPOSER_VOICE_SENT_EVENT, text: '输入框里的字', before: '输入框里的字', bubbles: true }], name + ':先派同一事件、再清空输入框');
        assert.equal(fx.nodes.promptInput.value, '');
      }
    }
  }
  const steward = fs.readFileSync(path.join(PUBLIC_JS, 'steward-composer.js'), 'utf8');
  assert.match(steward, /import \{ createComposerVoice, composerSent \} from '\.\/composer-voice\.js';/);
  const submit = functionBlock(steward, 'submit');
  assert.ok(submit.indexOf('composerSent(input, text);') > 0 && submit.indexOf('composerSent(input, text);') < submit.indexOf("input.value = '';"), '管家输入行:先派事件、再清空');
});

test('[F4] 发送监听:交给服务端学', async () => {
  const cv = await load();
  const handlers = [];
  const prevDoc = globalThis.document;
  globalThis.document = { addEventListener: (type, fn) => { if (type === cv.COMPOSER_VOICE_SENT_EVENT) handlers.push(fn); } };
  try {
    const box = { value: '' };
    const calls = [], notes = [];
    let reply = { ok: true, learn: true, learned: [{ term: '张玮', heard: '张伟' }], reversed: 0 };
    let status = 200;
    const state = { config: { asrProviderId: 'p', asrModel: 'm' } };
    cv.createComposerVoice({
      state, t: fmt, input: () => box, anchor: () => null, notify: (text, kind) => notes.push([text, kind]),
      request: async (url, opts) => { calls.push([url, JSON.parse(opts.body)]); return { ok: status === 200, status, json: async () => reply }; },
    });
    assert.equal(handlers.length, 1, '每个麦克风只挂一个发送监听');
    const fire = async (target, text) => { await handlers[0]({ target, detail: { text } }); };
    await fire(box, '我和张玮去吃饭');
    assert.deepEqual(calls, [['/api/audio/lexicon/observe', { sentences: [], final: '我和张玮去吃饭' }]], '没用麦克风的消息也交(只抽打的字)');
    assert.deepEqual(notes, [['composer.voice.learned{"term":"张玮","heard":"张伟","more":""}', 'ok']]);
    await fire({ value: '' }, '别的输入框');
    assert.equal(calls.length, 1, '只认自己那个输入框');
    await fire(box, '   ');
    await fire(box, 'x'.repeat(cv.COMPOSER_VOICE_LEARN_MAX_CHARS + 1));
    assert.equal(calls.length, 1, '空的、太长的不交');
    state.config = { asrProviderId: '', asrModel: '' };
    await fire(box, 'hello');
    assert.equal(calls.length, 1, '没配语音识别不交');
    state.config = { asrProviderId: 'p', asrModel: 'm' };
    reply = { ok: true, learn: true, learned: [], reversed: 0 };
    await fire(box, 'hello');
    status = 500;
    await fire(box, 'hello again');
    assert.equal(calls.length, 3);
    assert.equal(notes.length, 1, '没学会新词、服务端报错:都不提示');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('[F5] 提示文案', async () => {
  const cv = await load();
  assert.equal(cv.composerVoiceLearnedText([], fmt), '');
  assert.equal(cv.composerVoiceLearnedText(null, fmt), '');
  assert.equal(cv.composerVoiceLearnedText([{ term: 'Redis', heard: '瑞迪斯' }], fmt), 'composer.voice.learned{"term":"Redis","heard":"瑞迪斯","more":""}');
  assert.equal(cv.composerVoiceLearnedText([{ term: 'FooBar', heard: '' }], fmt), 'composer.voice.learnedTerm{"term":"FooBar","more":""}');
  assert.equal(cv.composerVoiceLearnedText([{ term: 'A1', heard: 'x' }, { term: 'B2' }, { bad: 1 }], fmt),
    'composer.voice.learned{"term":"A1","heard":"x","more":"composer.voice.learnedMore{\\"count\\":1}"}');
  const zh = JSON.parse(fs.readFileSync(path.join(repo, 'ruyi-workbench', 'app', 'public', 'locales', 'zh-CN.json'), 'utf8'));
  for (const key of ['composer.voice.learned', 'composer.voice.learnedTerm']) assert.match(zh[key], /\{\{more\}\}/, key + ' 留着 {{more}} 的位置');
});

// ── 听写落在哪条线程、哪个位置（真的 composer-voice + composer-drafts，lib/voice-page-fixture.js） ──────────────────
const { voicePage, LIVE, PAUSED } = require('../lib/voice-page-fixture.js');
const P = partial => ({ partial }), F = text => ({ finals: [{ text, startMs: 0, endMs: 1000 }] });
const place = (name, options, run) => test(name, async () => { const page = await voicePage(options); try { await run(page); } finally { page.close(); } });
const gate = () => { let open; const promise = new Promise(resolve => { open = resolve; }); return { promise, open }; };

{
  const wait = gate();
  place('[G1] 转写还没回来就换了线程：字进原来那条的草稿，不进眼前这条', { config: PAUSED, transcript: '这段话是说给甲的', transcribed: wait.promise }, async p => {
    p.show('A'); p.box.type('甲：'); await p.click(); await p.click();
    p.show('B'); p.box.type('乙的草稿'); wait.open();
    assert.ok(await p.until(() => p.voice.phase() === 'idle'));
    assert.equal(p.box.value, '乙的草稿');
    assert.equal(p.drafts.draftOf('A'), '甲：这段话是说给甲的');
    p.show('A'); assert.equal(p.box.value, '甲：这段话是说给甲的');
  });
}
place('[G2] 边说边换线程：停录，说过的都归原来那条，半句不留在眼前这条', { script: [P('把合同'), P('把合同发给')], finish: [{ text: '把合同发给客户', startMs: 0, endMs: 1000 }] }, async p => {
  p.show('A'); await p.click(); await p.hear(); assert.equal(p.box.value, '把合同');
  p.show('B');
  assert.ok(await p.until(() => p.voice.phase() === 'idle'), '换走就停录');
  assert.equal(p.box.value, ''); assert.equal(p.drafts.draftOf('B'), '');
  assert.equal(p.drafts.draftOf('A'), '把合同发给客户');
  assert.deepEqual(p.toasts, []);
});
place('[G3] 开线程之前说的话跟着第一条线程进去；按下「新建」之后落下的字仍归原来那条', { script: [P('第一句'), P('第一句话'), P('第一句话说完')], finish: [] }, async p => {
  await p.click(); await p.hear(); p.show('NEW', true); await p.hear();
  assert.equal(p.box.value, '第一句话'); assert.equal(p.voice.phase(), 'recording');
  p.tell('ruyi:thread-creating'); await p.hear();
  p.show('NEXT', true);
  assert.equal(p.box.value, ''); assert.equal(p.drafts.draftOf('NEW'), '第一句话说完');
});
{
  const wait = gate();
  place('[G4] 线程在转写途中被删：它的字不落进别的线程', { config: PAUSED, transcript: '给甲的', transcribed: wait.promise }, async p => {
    p.show('A'); await p.click(); await p.click(); p.show('B'); p.tell('ruyi:thread-gone', { id: 'A' }); wait.open();
    assert.ok(await p.until(() => p.voice.phase() === 'idle'));
    assert.equal(p.box.value, ''); assert.equal(p.drafts.draftOf('A'), ''); assert.deepEqual(p.toasts, []);
  });
}
place('[G5] 没关麦克风就发送：刚发出去的那句不再回到框里，之后说的照常进来', { script: [P('明天下午三点'), P('明天下午三点开会'), P('明天下午3点开会，然后'), F('明天下午3点开会，然后呢。'), P('下一句')] }, async p => {
  p.show('A'); await p.click(); await p.hear(); await p.hear();
  p.sent('明天下午三点开会'); assert.equal(p.box.value, '');
  await p.hear(); assert.equal(p.box.value, '然后', '只有发送之后才说的');
  await p.hear(); assert.equal(p.box.value, '然后呢。');
  await p.hear(); assert.equal(p.box.value, '然后呢。下一句');
});
place('[G6] 发送之后没再说话：定稿不把整句放回来，也不报「没听出字」', { script: [P('明天开会'), F('明天开会。')] }, async p => {
  p.show('A'); await p.click(); await p.hear(); p.sent('明天开会'); await p.hear();
  assert.equal(p.box.value, ''); await p.click();
  assert.ok(await p.until(() => p.voice.phase() === 'idle')); assert.deepEqual(p.toasts, []);
});
place('[G7] 说着话去改前面的字：字打在光标那里，新的话仍接在最后', { script: [F('第一句话。'), F('第二句话。'), {}, {}, F('第三句。')] }, async p => {
  p.show('A'); await p.click(); await p.hear(); await p.hear(); assert.equal(p.box.selectionStart, 10, '没动过光标就跟着走');
  p.box.focus(); p.box.setSelectionRange(1, 1);
  p.box.type('A'); await p.hear(); p.box.type('B'); await p.hear(); p.box.type('C');
  assert.equal(p.box.value, '第ABC一句话。第二句话。');
  p.box.setSelectionRange(0, 4); await p.hear();
  assert.equal(p.box.value, '第ABC一句话。第二句话。第三句。');
  assert.deepEqual([p.box.selectionStart, p.box.selectionEnd], [0, 4], '选中的一段还选着');
});
{
  const wait = gate();
  place('[G8] 停录之后接着打字，晚到的改错不把光标拽走', { config: { ...LIVE, asrFixMode: 'llm', asrFixProviderId: 'x' }, script: [F('明天开汇')], correct: text => text.replace('汇', '会议'), corrected: wait.promise }, async p => {
    p.show('A'); await p.click(); await p.hear(); await p.click(); assert.ok(await p.until(() => p.voice.phase() === 'idle'));
    p.box.focus(); p.box.type('ABC'); wait.open(); assert.ok(await p.until(() => p.box.value.includes('会议')));
    p.box.type('DEF'); assert.equal(p.box.value, '明天开会议ABCDEF');
  });
}
place('[G9] 改了正在说的那半句：不再写第二遍，后面的话接在它后面', { script: [F('先说一句。'), P('请把报表发给李鸣'), P('请把报表发给李明然后'), F('请把报表发给李明然后抄送我')] }, async p => {
  p.show('A'); await p.click(); await p.hear(); await p.hear();
  p.box.focus(); p.box.setSelectionRange(p.box.value.length - 1, p.box.value.length); p.box.type('铭');
  await p.hear(); assert.equal(p.box.value, '先说一句。请把报表发给李铭然后');
  await p.hear(); assert.equal(p.box.value, '先说一句。请把报表发给李铭然后抄送我');
});
place('[G10] 在正说的那半句前面打字：那半句没被碰过，照常往下变', { script: [P('今天下午'), P('今天下午开会'), F('今天下午开会')] }, async p => {
  p.show('A'); await p.click(); await p.hear(); p.box.setSelectionRange(0, 0); p.box.type('X'); await p.hear(); await p.hear();
  assert.equal(p.box.value, 'X今天下午开会'); assert.equal(p.box.selectionStart, 1);
});
place('[G11] 转写回来时人在别的框里打字：字进输入框，光标留在他那里', { config: PAUSED, transcript: '一句话' }, async p => {
  p.show('A'); await p.click(); const other = new p.Node('input'); p.mic.click(); other.focus();
  assert.ok(await p.until(() => p.voice.phase() === 'idle')); assert.equal(p.box.value, '一句话'); assert.equal(p.doc.activeElement, other);
  await p.click(); await p.click(); assert.ok(await p.until(() => p.voice.phase() === 'idle')); assert.equal(p.doc.activeElement, p.box, '焦点在麦克风上时照旧回到输入框');
});
const catalogs = ['zh-CN', 'en-US'].map(lang => JSON.parse(fs.readFileSync(path.join(repo, 'ruyi-workbench', 'app', 'public', 'locales', lang + '.json'), 'utf8')));
place('[G12] 录满三分钟自动结束、麦克风断开：都说出来，认出来的字留下', { script: [P('念到一半')], finish: [{ text: '念到一半了', startMs: 0, endMs: 900 }] }, async p => {
  p.show('A'); await p.click(); await p.hear(); p.later(3 * 60 * 1000);
  assert.ok(await p.until(() => p.voice.phase() === 'idle')); assert.deepEqual(p.toasts, ['composer.voice.limitReached']); assert.equal(p.box.value, '念到一半了');
  p.sent('念到一半了'); await p.click(); assert.equal(p.voice.phase(), 'recording');
  p.track.dispatchEvent(new Event('ended'));
  assert.ok(await p.until(() => p.voice.phase() === 'idle')); assert.equal(p.toasts.length, 2); for (const say of catalogs) { assert.match(say[p.toasts[1]], /麦克风|microphone/); assert.doesNotMatch(say[p.toasts[1]], /没有改动|unchanged/, '框里有刚念的字，不能说没有改动'); } assert.equal(p.box.value, '念到一半了');
});
place('[G13] 一条线程盖住了管家的输入框（窄窗口里他还占着位置，只是看不见）：不再替看不见的框听着', { script: [P('给管家的')] }, async p => {
  p.show('A'); await p.click(); await p.hear(); assert.equal(p.voice.phase(), 'recording');
  p.mic.checkVisibility = ({ visibilityProperty = false } = {}) => !visibilityProperty;
  assert.ok(await p.until(() => p.voice.phase() === 'idle'), '当场停'); assert.equal(p.box.value, '');
});
place('[G14] 乙还没打开时说给乙的，又去点了丙：停录，说过的归乙，丙与原来那条都没有', { script: [P('把合同')], finish: [{ text: '把合同发给客户', startMs: 0, endMs: 1000 }] }, async p => {
  p.show('A'); p.box.type('甲的草稿'); p.tell('ruyi:thread-opening', { id: 'B' }); await p.click(); await p.hear(); assert.equal(p.box.value, '甲的草稿把合同');
  p.tell('ruyi:thread-opening', { id: 'C' }); p.show('C');
  assert.ok(await p.until(() => p.voice.phase() === 'idle'), '换走就停录');
  assert.deepEqual([p.box.value, p.drafts.draftOf('A'), p.drafts.draftOf('B')], ['', '甲的草稿', '把合同发给客户']);
});
place('[G15] 乙打开了：接着说，都归乙', { script: [P('把合同'), P('把合同发给客户')], finish: [{ text: '把合同发给客户', startMs: 0, endMs: 1000 }] }, async p => {
  p.show('A'); p.tell('ruyi:thread-opening', { id: 'B' }); await p.click(); await p.hear(); p.show('B'); assert.equal(p.voice.phase(), 'recording'); await p.hear(); assert.equal(p.box.value, '把合同发给客户');
  await p.click(); assert.ok(await p.until(() => p.voice.phase() === 'idle')); assert.deepEqual([p.box.value, p.drafts.draftOf('A')], ['把合同发给客户', '']);
});
place('[G16] 对着甲说话时点了乙：甲后来的字归甲，给乙打的字归乙', { script: [P('把合同'), P('把合同发给'), P('把合同发给客户')], finish: [{ text: '把合同发给客户', startMs: 0, endMs: 1000 }] }, async p => {
  p.show('A'); await p.click(); await p.hear(); p.tell('ruyi:thread-opening', { id: 'B' }); await p.hear(); assert.equal(p.box.value, '把合同发给');
  p.box.type('给乙的'); await p.hear(); p.show('B'); assert.ok(await p.until(() => p.voice.phase() === 'idle'));
  assert.deepEqual([p.box.value, p.drafts.draftOf('A')], ['给乙的', '把合同发给客户']);
});
for (const [what, goes] of [['输入框被盖住', p => { p.mic.checkVisibility = ({ visibilityProperty = false } = {}) => !visibilityProperty; }], ['换了线程', p => p.show('B')], ['点了另一条、还没打开', p => p.tell('ruyi:thread-opening', { id: 'B' })]]) {
  const wait = gate();
  place('[G17] 还在等麦克风，' + what + '：不开始录', { microphone: wait.promise, script: [P('给谁的')] }, async p => {
    let freed = 0; p.track.stop = () => { freed += 1; };
    p.show('A'); await p.click(); assert.equal(p.voice.phase(), 'starting'); goes(p); wait.open(); await p.sleep(30);
    assert.deepEqual([p.voice.phase(), freed, p.calls.filter(url => url.endsWith('/sessions')).length], ['idle', 1, 0]);
  });
}
