#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 静态锁（122 波 §2.10 · 36 号文）：en-US.json 值里的「chat/session」归一成「thread」。
//
// 现状（本波实测清点）:改动前 en-US.json 值里含 \b(chat|chats|session|sessions)\b（大小写不敏感）
// 的键有 144 个；键名本身含 "chat."/"session." 前缀的（如 chat.send、session.new）不计入 ——
// 判据只看【值】，键名不动（36 号文 §2.10 原话）。逐条核对 zh-CN 对应值后，134 个改成 thread/
// conversation 一类的中性译法，10 个保留在下面 ALLOWED 表。
//
// 允许名单（逐键附理由，任何一条改动都会让下面第②段先报出具体哪一键）：
const ALLOWED = {
  'error.api.authToken':
    '"session token" 是安全用语（工作台鉴权令牌），36 号文 §2.10 原话点名的允许项。',
  'ctx.compact.hintExternal':
    '"native session" 指 Agent CLI 的 --resume 原生会话目标（引擎原生概念），不是 Ruyi 线程。',
  'turnActivity.notice.resumeRecovery':
    '"engine session" 指底层引擎会话（引擎原生概念），不是 Ruyi 线程。',
  'settings.resumeAgentCli':
    '"sessions" 指 --resume 的原生会话续接开关（引擎原生概念），不是 Ruyi 线程。',
  'provider.apiStyle.chat':
    '"Chat Completions" 是 OpenAI 兼容 Provider 的官方 API 风格名（第三方专有名词，不可意译）。',
  'provider.apiStyle.hint':
    '同上，引用同一个第三方 API 名 "Chat Completions"。',
  // 厂商预设删除(2026-09-27):onboarding.wizard.steward.modelPlaceholder 不再举 "deepseek-chat" 为例,豁免撤掉。
  // W6 设置重组：settings.providers.hint 整句重写（讲的是「这一页管什么、谁用哪个模型去哪儿选」），不再引用
  // "/chat/completions" 那条字面路径，所以它的豁免随之撤掉 —— 不撤的话第②段会把它报成「名不副实」。
  'provider.asrProtocol.chatAudio':
    '107-A1：选项名要说清这条协议打的是哪个端点，"/chat/completions" 是 OpenAI 兼容协议的字面 REST 路径' +
    '（第三方接口名，不可意译）；与 provider.apiStyle.chat 同类。',
  'provider.asrProtocol.hint':
    '同上，说明文字里引用的是同一个字面路径 /chat/completions 与它的风格名 "Chat style"（第三方协议名），' +
    '不是 Ruyi 的线程概念。',
};

// 反向验证（已实测，见提交说明）：① 把 session.new 的值改回 "New chat" → 下面第①段红；
// ② 从 ALLOWED 表删掉 error.api.authToken 一条 → 第②段把它当新增违规重新报出来，红。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EN_PATH = path.join(ROOT, 'ruyi-workbench', 'app', 'public', 'locales', 'en-US.json');
const RE = /\b(chat|chats|session|sessions)\b/i;

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

// What people type into the search of the settings (4.0): these words are looked up and never shown, and they are meant to be the other ones.
const shown = text => Object.fromEntries(Object.entries(text).filter(([key]) => !key.startsWith('settings.words.')));
const en = shown(JSON.parse(fs.readFileSync(EN_PATH, 'utf8')));
const violations = [];
for (const [key, value] of Object.entries(en)) {
  if (typeof value !== 'string') continue;
  if (!RE.test(value)) continue;
  if (Object.prototype.hasOwnProperty.call(ALLOWED, key)) continue;
  violations.push(key);
}

ok(violations.length === 0,
  '除允许名单外，en-US.json 的值里零 chat/chats/session/sessions（大小写不敏感）' +
  (violations.length ? `；实得违规键:${JSON.stringify(violations)}` : ''));

// 允许名单本身必须原样存在(键还在、值还含那个词)——防止有人把某个键删了/改了却忘记同步这张表,
// 让"允许名单"名不副实。
const staleAllowed = Object.keys(ALLOWED).filter(key => {
  const v = en[key];
  return typeof v !== 'string' || !RE.test(v);
});
ok(staleAllowed.length === 0,
  '允许名单里每一键在 en-US.json 里都还存在且值仍命中该词(否则这条豁免已经名不副实)' +
  (staleAllowed.length ? `；失效项:${JSON.stringify(staleAllowed)}` : ''));

// 键名不动:本锁只看值。抽查几个确定改过值的键,键名字面必须原样在(36 号文 §2.10「键名不动」)。
for (const key of ['session.new', 'session.name', 'palette.newSession', 'storage.store.sessions']) {
  ok(Object.prototype.hasOwnProperty.call(en, key), `键名不动:${key} 仍在(只改值,不改键)`);
}

// zh-CN 零改动(36 号文 §2.10):本波不碰 zh-CN.json,这里读一次做记录性断言(键集不变才谈得上"零改动",
// 逐字节比较交给版本控制,这里只钉"键还在、这把锁不认为它被本波波及")。
const ZH_PATH = path.join(ROOT, 'ruyi-workbench', 'app', 'public', 'locales', 'zh-CN.json');
const zh = shown(JSON.parse(fs.readFileSync(ZH_PATH, 'utf8')));
ok(Object.keys(zh).length === Object.keys(en).length, 'zh-CN 与 en-US 键数仍相等(本波只改值不改键,不会打乱两份目录的键集对齐)');

// One name for each of the models (4.0). 对话主模型 / main model: what the chats use. 默认模型 / default model: what one service uses when nothing else was
// chosen. 首选模型 / primary model: the steward's first choice, before his backups. 当前模型 / current model: that of the open thread.
const named = (words, text) => Object.keys(text).filter(key => words.test(String(text[key])));
ok(!named(/(?<!对话)主模型/, zh).length, '主模型只有一个叫法「对话主模型」' + JSON.stringify(named(/(?<!对话)主模型/, zh)));
const FIRST = ['stewardShell.chat.backupOffer', 'stewardShell.chat.noValidBackup', 'settings.steward.fallback.hint', 'settings.steward.fallback.samePrimary'];
ok(JSON.stringify(named(/首选模型/, zh).sort()) === JSON.stringify([...FIRST].sort()) && JSON.stringify(named(/primary model/i, en).sort()) === JSON.stringify([...FIRST].sort()), '管家的首选模型在两种语言里都是另一个词，也只说它');
ok(['settings.newThreadEngine.global', 'settings.steward.providerFollow', 'settings.steward.schedule.tier.global', 'onboarding.wizard.steward.follow', 'settings.advanced.subagentPreferredProvider.followPrimary']
  .every(key => zh[key] === '跟随对话主模型' && en[key] === 'Follow the main model'), '「跟着对话主模型走」处处是同一句');
ok(/默认模型/.test(zh['provider.subagentModel.hint']) && /default model/.test(en['provider.subagentModel.hint']) && !/main model/.test(en['provider.subagentModel.hint']), '服务商卡上留空，用的是这一家的默认模型');

console.log('\nI18N EN TERMS STATIC E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
process.exit(fail ? 1 : 0);
