#!/usr/bin/env node
'use strict';

// 管家交办资源的文字推断（13l1 stewardResourceMatch / StewardHooks.planResources）。
//
// 被钉的是一条产品安全规则：**服务端从用户原话里推断出的范围只能收窄（排除 / 仅限 / 一个都不用），
// 不能凭一个裸动词（使用 / 调用 / 用 / use）替用户添「必须实际调用」的义务。** 必用 MCP 会写进交办书、
// 由 09 的「交办核验」催模型去调、不调就判交办失败，而且不像必用技能那样过一道确认按钮。
// 独立复核用端到端复现证实过：修前「严禁调用 ledger MCP」「avoid using」「Don’t use」「必要时调用」
// 「上次用 ledger MCP 出错了」都会把 ledger 推成必用，线程真的去调了 ledger__echo。
//
// 必用项只认「义务标记直接管着动词」（必须 / 务必 / 一定要 / 需要实际 + 用；must use / required to use /
// make sure to use），且不在否定、条件、叙述（过去时）、二选一、问句里；与同一段话里的排除冲突时丢掉。
//
// 前几组把 13l1 的推断函数切出来在 vm 里直调（零磁盘、零服务），逐条断言 required / excluded / only / none；
// 最后一组经运行时导出的 StewardHooks.planResources 走真实的选择合并：整张 MCP 表与技能表在构建产物上再断言一遍，
// 并证明被禁止的 MCP 不会变成必用（stewardResourceMatch 不在 module.exports 里，导出面只减不增）。

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
require('../lib/self-isolate-home.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { functionBlock, constBlock, sliceBlock } = require('../lib/source-slice');

const SRC = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src');
const read = file => fs.readFileSync(path.join(SRC, file), 'utf8');

function loadMatcher() {
  const ops = read('13l-steward-ops.js');
  // 推断本身住 13l1（自 13l 零行为搬家，13l 守 2000 行目标线）；排序助手 stewardRankResources 仍在 13l。
  const scope = read('13l1-steward-resource-scope.js');
  const retrieval = read('06h-retrieval-index.js');
  const pieces = [
    constBlock(retrieval, 'RETRIEVAL_TEXT_CAP'), functionBlock(retrieval, 'retrievalTerms'),
    functionBlock(ops, 'stewardRankResources'),
    sliceBlock(scope, 'const STEWARD_SCOPE_VERB', 'function stewardResourceMatch('),
    functionBlock(scope, 'stewardResourceMatch'),
  ];
  for (const piece of pieces) assert.ok(piece.length > 20, 'source slice is empty: ' + piece.slice(0, 40));
  const context = vm.createContext({});
  vm.runInContext(pieces.join('\n'), context);
  return context.stewardResourceMatch;
}

const match = loadMatcher();
const MCP_ROWS = [{ id: 'ledger', label: 'ledger' }, { id: 'other', label: 'other' }, { id: 'off', label: 'off', available: false }];
const SKILL_ROWS = [{ id: 'invoice-check', name: 'Invoice check', description: 'Check a receipt' }, { id: 'notes-helper', name: 'Notes helper', description: 'Summarize notes' }];
const scopeOf = (text, kind) => {
  const lower = text.normalize('NFKC').toLowerCase();
  const result = kind === 'skills'
    ? match(SKILL_ROWS, lower, 'skills', e => [e.name, e.description])
    : match(MCP_ROWS, lower, 'mcpServers', s => [s.label, '']);
  return { required: [...result.required].sort(), excluded: [...result.excluded].sort(), only: [...result.only].sort(), none: result.none, suggested: result.suggested };
};
const expect = (text, want, kind = 'mcpServers') => {
  const got = scopeOf(text, kind);
  const full = { required: [], excluded: [], only: [], none: false, ...want };
  assert.deepEqual({ required: got.required, excluded: got.excluded, only: got.only, none: got.none },
    { required: [...full.required].sort(), excluded: [...full.excluded].sort(), only: [...full.only].sort(), none: full.none }, `${kind}: ${text}`);
};
// 每条 MCP / 技能行同时登记下来，最后一组拿运行时的 StewardHooks.planResources 再断言一遍：vm 切片只是快速通道，
// 产品行为以构建产物为准（切片切歪、或运行时合并改了，这里会红）。
const MCP_CASES = [], SKILL_CASES = [];
const table = (rows, kind = 'mcpServers') => {
  for (const [text, want] of rows) {
    (kind === 'mcpServers' ? MCP_CASES : SKILL_CASES).push([text, want]);
    it(text, () => expect(text, want, kind));
  }
};

describe('prohibitions are never turned into obligations', () => {
  const EXCLUDE_LEDGER = { excluded: ['ledger'] };
  const rows = [
    ['严禁调用 ledger MCP，帮我核对账本', EXCLUDE_LEDGER],
    ['避免使用 ledger MCP', EXCLUDE_LEDGER],
    ['不许使用 ledger MCP', EXCLUDE_LEDGER],
    ['不应使用 ledger MCP', EXCLUDE_LEDGER],
    ['不应该调用 ledger MCP', EXCLUDE_LEDGER],
    ['不建议使用 ledger MCP', EXCLUDE_LEDGER],
    ['不要再去调用 ledger MCP', EXCLUDE_LEDGER],
    ['别再用 ledger MCP 了', EXCLUDE_LEDGER],
    ['avoid using ledger MCP', EXCLUDE_LEDGER],
    ['Please refrain from using ledger MCP.', EXCLUDE_LEDGER],
    ['stop using ledger MCP', EXCLUDE_LEDGER],
    ['Don’t use ledger MCP', EXCLUDE_LEDGER],
    ['Never call ledger MCP', EXCLUDE_LEDGER],
    ['must not use ledger MCP', EXCLUDE_LEDGER],
    ['I don’t want you to use ledger MCP', EXCLUDE_LEDGER],
    // 义务标记管着的是否定：仍是禁止，不是必用。
    ['必须避免使用 ledger MCP', EXCLUDE_LEDGER],
    ['一定不要用 ledger MCP', EXCLUDE_LEDGER],
    ['Make sure not to use ledger MCP', EXCLUDE_LEDGER],
    ['You must never use ledger MCP', EXCLUDE_LEDGER],
    // 修前就有的否定说法照旧是排除。
    ['不能用 ledger MCP', EXCLUDE_LEDGER],
    ['不得再使用 ledger', EXCLUDE_LEDGER],
    ['请勿调用 ledger MCP', EXCLUDE_LEDGER],
    ['不要使用 ledger MCP 检查是否已入账', EXCLUDE_LEDGER],
    ['禁止使用 ledger 或 other MCP', { excluded: ['ledger', 'other'] }],
    ['不要使用任何 MCP 或网络工具', { none: true }],
    ['Do not use any MCP.', { none: true }],
    ['这条线程不用任何 MCP', { none: true }],
    ['禁用 ledger MCP', EXCLUDE_LEDGER],
    // 冠词、指示词不挡住名字。
    ['Please do not use the ledger MCP', EXCLUDE_LEDGER],
    ["Don't use the ledger MCP.", EXCLUDE_LEDGER],
    ['avoid the ledger MCP', EXCLUDE_LEDGER],
    // 宾语提前：「X 不要用」。整段只有名字才算，见下一组「查到的数据不要用」。
    ['ledger MCP 不要用', EXCLUDE_LEDGER],
    ['ledger MCP 就别用了', EXCLUDE_LEDGER],
    ['帮我核对账本，ledger MCP 这次先别用', EXCLUDE_LEDGER],
    ['ledger 和 other MCP 都不要用了', { excluded: ['ledger', 'other'] }],
    ['不要用 ledger MCP 了', EXCLUDE_LEDGER],
    ['MCP 都不要用', { none: true }],
    ['所有 MCP 都别用了', { none: true }],
    ['千万别用 ledger MCP', EXCLUDE_LEDGER],
    ['无论如何不要用 ledger MCP', EXCLUDE_LEDGER],
    // 句里另有一个无关的「是否 / 能否 / whether」不取消禁止（独立复核：修前 whether 让排除丢了，被禁止的 MCP 仍留给线程）。
    ["Check whether the invoice is booked but don't use ledger MCP", EXCLUDE_LEDGER],
    ['检查是否已入账但不要调用 ledger MCP', EXCLUDE_LEDGER],
    ['你能否帮我核对账本但不要用 ledger MCP', EXCLUDE_LEDGER],
  ];
  table(rows);
});

// 独立复核（第二轮）：义务的宾语列举一路延伸到小句末尾，按「和 / and」切开后，每个以资源名开头的项都成了必用 ——
// 哪怕那一项自带禁止（被动否定、should be avoided、is forbidden）或落在「而不是 / rather than」之后。被禁止的 MCP 写进
// 交办书成了「必须实际调用」，09 的交办核验还会催模型去调它。列举遇到自带谓语的项或对比标记就停，被禁止、
// 被比下去的名字记为排除。
//
// 第三轮收紧（硬闸 1）：义务所在的小句只要带任何否定、对比或例外标记，就一个必用也不推 —— 连同一小句里其余的名字。
// 上一轮这里期望 ledger 仍是必用（LEDGER_NOT_OTHER = required ledger + excluded other）；那是在一个带否定的小句里推出
// 义务，正是安全规则不许的，所以这些行改成只断言排除。排除一项没少：被禁止、被比下去的名字照旧排除。禁止落在另一个
// 小句、另一句里时，前一小句的义务不受影响（见本组末尾），被禁止的那项随硬闸 2 与排除丢掉。
describe('a clause with any negation or contrast yields no obligation, but its prohibitions still exclude', () => {
  const NOT_OTHER = { excluded: ['other'] };
  table([
    ['You must use the ledger MCP and the other MCP must not be used', NOT_OTHER],
    ['You must use ledger MCP and other MCP should be avoided', NOT_OTHER],
    ['You must use the ledger MCP and the other MCP is forbidden', NOT_OTHER],
    ['You must use the ledger MCP and the other MCP you must not use', NOT_OTHER],
    ['You must use the ledger MCP and not the other MCP', NOT_OTHER],
    ['You must use ledger MCP and other MCP not to be used', NOT_OTHER],
    // 「never needs to be called」不是禁止，other 不排除；但小句带 never，ledger 也不推必用。
    ['You must use ledger MCP and the other MCP never needs to be called', {}],
    ['You must use ledger MCP and other MCP not crm MCP', { excluded: ['crm'] }],
    ['必须用 ledger MCP 和 other MCP 别碰', NOT_OTHER],
    ['必须用 ledger MCP 和 other MCP 严禁被调用', NOT_OTHER],
    // 对比标记之后紧跟的名字是被比下去的。crm 未登记，带 MCP 后缀照样认出（运行时同理）。对比也是一种否定：不推必用。
    ['你必须用 other MCP 而不是 ledger', { excluded: ['ledger'] }],
    ['你必须用 other MCP 而不是 ledger MCP 和 crm MCP', { excluded: ['ledger', 'crm'] }],
    ['You must use other MCP rather than ledger MCP and crm MCP', { excluded: ['ledger', 'crm'] }],
    ['You must use other MCP instead of ledger', { excluded: ['ledger'] }],
    ['只用 other MCP 而不是 ledger', { only: ['other'], excluded: ['ledger'] }],
    // 别的谓语只结束列举，不排除：「is fine too」说的是可选。小句里没有否定，ledger 仍是义务。
    ['You must use ledger MCP and other MCP is fine too', { required: ['ledger'] }],
    // 对比标记后面不是名字时什么也不排除；小句带 not，不推必用。
    ['You must use ledger MCP to check entries that are not booked and other MCP', {}],
    // 全句共用的谓语不是末项自己的：两个都还是义务。
    ['必须用 ledger MCP 和 other MCP 核对账本', { required: ['ledger', 'other'] }],
    // 「不要改数据」不否定 ledger / other（两个都不排除），但它和义务在同一小句里：不推必用。分到另一小句就照推。
    ['必须用 ledger MCP 和 other MCP 不要改数据', {}],
    ['必须用 ledger MCP 和 other MCP，不要改数据', { required: ['ledger', 'other'] }],
    // 否定的列举同理：自带谓语（must be used）的那一项不是被否定的宾语。
    ["Don't use ledger MCP and other MCP must be used", { excluded: ['ledger'] }],
    // 被动的禁止、isn't allowed、at all costs 同样结束列举并排除。
    ['必须使用 ledger MCP 和 other MCP 被禁止', NOT_OTHER],
    ["You must use ledger MCP and other MCP isn't allowed", NOT_OTHER],
    ['You must use ledger MCP and other MCP must be avoided at all costs', NOT_OTHER],
    ['You must use ledger MCP and the use of other MCP is prohibited', NOT_OTHER],
    // 「代替 / 替代 / in place of」与「而不是」同理：被换掉的名字排除，小句不推必用。
    ['务必用 ledger MCP 代替 other MCP 和 crm MCP', { excluded: ['other', 'crm'] }],
    ['务必用 ledger MCP 替代 other MCP', NOT_OTHER],
    ['You must use ledger MCP in place of other MCP and crm MCP', { excluded: ['other', 'crm'] }],
    // 禁止落在另一个小句、另一句里：前一小句的义务照推，被禁止的那项随排除（与硬闸 2）丢掉。
    ['You must use ledger MCP and other MCP, but other MCP must never be called', { required: ['ledger'], excluded: ['other'] }],
    ['必须用 ledger MCP 和 other MCP，other MCP 严禁被调用', { required: ['ledger'], excluded: ['other'] }],
    ['必须用 ledger MCP。other MCP 严禁被调用', { required: ['ledger'], excluded: ['other'] }],
    ['You must use ledger MCP, and the other MCP must not be used', { required: ['ledger'], excluded: ['other'] }],
    // 未登记的名字（crm）带 MCP 后缀照样认出。
    ['必须用 ledger MCP 和 crm MCP，crm MCP 严禁被调用', { required: ['ledger'], excluded: ['crm'] }],
  ]);
});

// 名字作主语、自带禁止谓语的独立说法：任何小句里都记为排除。陈述、条件、问句、叙述里的不算（见下一组的中性行）。
describe('a resource named as the subject of its own prohibition is excluded', () => {
  table([
    ['Use ledger MCP to check. The other MCP must not be used.', { excluded: ['other'] }],
    ['The other MCP is not to be used', { excluded: ['other'] }],
    ["The other MCP isn't allowed.", { excluded: ['other'] }],
    // 「but / 但」之后另起一层：前面无关的「whether / 是否」管不到它。
    ['Check whether the invoice is booked but the other MCP must not be used', { excluded: ['other'] }],
    ['检查是否已入账，但 other MCP 严禁被调用', { excluded: ['other'] }],
    ['不要用 ledger MCP 代替 other MCP', { excluded: ['ledger'] }],
  ]);
});

describe('either-or, suggestions and ordinary words are not scope', () => {
  table([
    // 「A 和 B 中的一个」「one of A and B」是二选一：两个都推成必用，模型用了一个还会被催去调另一个。
    '必须使用 ledger MCP 和 other MCP 中的一个',
    '必须使用 ledger MCP 和 other MCP 其中一个',
    '必须使用 ledger MCP 和 other MCP 任意一个',
    'You must use one of ledger and other MCP',
    'You must use any one of ledger MCP and other MCP',
    // 「分别 / 特别 / 区别」里的「别」不是否定；「为什么不用」「Why not use」是在提议。
    '分别用 ledger MCP 和 other MCP 核对',
    '特别用 ledger MCP 核对一下',
    '个别用 ledger MCP',
    'Why not use ledger MCP?',
    '为什么不用 ledger MCP？',
    '何不用 ledger MCP',
    // 否定的是禁止本身。
    '不禁用 ledger MCP',
    '没有禁止使用 ledger MCP',
    '不排除使用 ledger MCP',
    // 「是否 / 能否」直接管着否定时是问句；义务前出现「是否」照旧不当真。
    '能否不用 ledger MCP',
    '是否不用 ledger MCP',
    '检查是否必须调用 ledger MCP',
  ].map(text => [text, {}]));
});

describe('conditional, narrative and bare mentions add nothing', () => {
  table([
    '必要时调用 ledger MCP',
    '需要的话可以调用 ledger MCP',
    'Use ledger MCP only if needed',
    '上次用 ledger MCP 出错了，这次换个办法',
    '使用 ledger MCP 核对账本',
    '调用 ledger MCP',
    'use ledger MCP to check the books',
    '用 ledger MCP 或 other MCP 都行',
    // 「不用 X 也可以」「不必」「没必要」说的是没必要，不是禁止。
    '不用 ledger MCP 也可以',
    '不用 ledger MCP，也可以完成',
    '不必使用 ledger MCP',
    '没必要调用 ledger MCP',
    // 双重否定（= 要用）既不当禁止，也不替用户推成义务。
    '不能不用 ledger MCP',
    // 被否定、带条件、叙述、二选一、问句里的义务标记都不算。
    '必须使用 ledger MCP 或 other MCP',
    '必要时必须调用 ledger MCP',
    '上次必须调用 ledger MCP',
    '不一定要用 ledger MCP',
    'You are not required to use ledger MCP',
    'You must use ledger MCP if needed',
    '一定要用 ledger MCP 吗？',
    // 条件、备选落在逗号另一侧也一样：对整句生效。
    '如果需要，必须调用 ledger MCP',
    'If needed, you must use ledger MCP',
    '必须用 ledger MCP，或者 other MCP 也行',
    // 「要不要用」「能不能用」「用不用都行」是问句或无所谓，既不是禁止也不是义务。
    '要不要用 ledger MCP 查一下？',
    '能不能用 ledger MCP',
    '用不用 ledger MCP 都行',
    '需不需要调用 ledger MCP',
    'Decide whether or not to use ledger MCP',
    // 英文双重否定。
    "Don't stop using ledger MCP",
    'Do not avoid ledger MCP',
    // 否定的是数据，不是 ledger。
    'ledger MCP 查到的数据不要用',
    'ledger MCP must not be used to modify data',
    // 名字作主语的否定：陈述、条件、问句、叙述里的都不是禁止。
    'The ledger MCP is not enabled, please enable it',
    'The ledger MCP could not be used',
    "The other MCP isn't used here",
    'If the other MCP must not be used, use ledger MCP',
    'Why must the other MCP not be used?',
    '如果 other MCP 严禁被调用，就用 ledger MCP',
    '上次 ledger MCP 不能用',
    'ledger MCP 不能不用',
    'ledger MCP 不要用吗？',
  ].map(text => [text, {}]));
  it('a narrative mention is not even proposed as the preferred connector', () => {
    assert.equal(scopeOf('上次用 ledger MCP 出错了，这次换个办法').suggested, '');
    assert.equal(scopeOf('整理 ledger 数据。').suggested, 'ledger', 'plain task match still suggests');
  });
});

describe('except / other than narrows to an only-scope', () => {
  table([
    '禁止使用除 ledger MCP 以外的任何 MCP',
    '除了 ledger MCP，其他都不要用',
    '不要用 ledger 以外的 MCP',
    '不要用任何 MCP，除了 ledger',
    "Don't use any MCP except ledger",
    'Do not use MCPs other than ledger.',
    '除了 ledger MCP，其他都不要用了',
    'ledger MCP 以外都不要用',
  ].map(text => [text, { only: ['ledger'] }]));
  it('「其他 MCP 都不要用」without an exception is not a blanket ban', () => expect('其他 MCP 都不要用', {}));
  it('only-scope for MCP does not leak into skills', () => expect('除了 ledger MCP，其他都不要用', {}, 'skills'));
});

// 以下几组钉的是第二轮独立复核仍报告的四条（findings-steward-scope-r2）。总原则：文字匹配只能收窄；必用只来自明确的正向义务
// （必须 / 务必 / 一定要 / must + 用 + 资源），且所在小句不带否定、例外标记、更高一层的否定（别以为 / nobody said），同一段
// 请求里也没有对同一资源的后续禁止。拿不准就不推必用 —— 模型仍可自己选用被允许的资源。

// 复核 1：义务 / 仅限的宾语列举里，例外标记（以外 / 之外 / except / other than / apart from / besides）不结束列举，被例外的
// 资源反倒成了必用，或成了线程唯一能用的那个（「只用 ledger MCP 和 crm MCP 以外的工具」→ 线程只拿到 ledger）。
describe('except markers inside a must / only list exclude the excepted names', () => {
  const LEDGER_CRM = { excluded: ['ledger', 'crm'] };
  table([
    ['只用 ledger MCP 和 crm MCP 以外的工具', LEDGER_CRM],
    ['Only use MCPs other than ledger MCP and crm MCP', LEDGER_CRM],
    ['必须使用 ledger MCP 和 crm MCP 以外的工具', LEDGER_CRM],
    ['You must use any MCP other than ledger MCP and crm MCP', LEDGER_CRM],
    ['You must use tools apart from ledger MCP and crm MCP', LEDGER_CRM],
    ['You must use all MCPs except ledger MCP and other MCP', { excluded: ['ledger', 'other'] }],
    ['You must use something besides ledger MCP and other MCP', { excluded: ['ledger', 'other'] }],
    ['务必用 ledger MCP 和 other MCP 之外的 MCP', { excluded: ['ledger', 'other'] }],
    ['必须使用除了 ledger MCP 和 other MCP 以外的工具', { excluded: ['ledger', 'other'] }],
    ['必须使用 ledger MCP 以外的工具', { excluded: ['ledger'] }],
    ['只用除 ledger MCP 以外的 MCP', { excluded: ['ledger'] }],
    ['必须用除 ledger 外的 MCP', { excluded: ['ledger'] }],
    ['You must use only MCPs except ledger', { excluded: ['ledger'] }],
    // 「and everything except X」：X 排除；小句带 except，ledger 也不推必用。
    ['You must use ledger MCP and everything except other MCP', { excluded: ['other'] }],
    // 跟在具体名字后面的 besides 说不清是「除了」还是「此外」：不推必用，也不排除。
    ['You must use other MCP besides ledger MCP', {}],
    // 义务在自己的小句里、例外在另一小句：义务照推。
    ['除了 ledger MCP，还必须用 other MCP', { required: ['other'] }],
  ]);
  table([
    ['You must use skills other than invoice-check skill and notes-helper skill', { excluded: ['invoice-check', 'notes-helper'] }],
    ['只用 invoice-check 技能和 notes-helper 技能以外的技能', { excluded: ['invoice-check', 'notes-helper'] }],
    ['必须使用 invoice-check 技能以外的技能', { excluded: ['invoice-check'] }],
  ], 'skills');
  it('an excepted MCP is not proposed as the preferred connector', () => {
    assert.equal(scopeOf('必须使用 ledger MCP 以外的工具').suggested, '');
    assert.equal(scopeOf('只用 ledger MCP 和 crm MCP 以外的工具').suggested, '');
  });
});

// 复核 2：说资源坏了（「X 不能用了」「X cannot be used anymore」）是在报故障、请人排查，不是禁止：既不排除（否则线程碰不到它，
// 也没处说明原因），也不推必用。真正的禁止照旧排除。
describe('a resource described as broken is neutral, a prohibition still excludes', () => {
  table([
    'ledger MCP 不能用了，帮我排查一下',
    'ledger MCP 不能调用了，帮我看下日志',
    '帮我看看为什么 ledger MCP 不能用了',
    '帮我排查：ledger MCP 不能用',
    'ledger MCP 不可用了',
    'The ledger MCP cannot be used anymore, please fix it',
    "ledger MCP can't be used, can you check why",
    'Please investigate: ledger MCP cannot be called',
    // 前置的「不能用 X」在请求明说要排查、修复时同样是描述。
    '不能用 ledger MCP 了，帮我排查一下',
    "I can't use ledger MCP anymore, please fix it",
    'We cannot call ledger MCP any more, can you check why',
  ].map(text => [text, {}]));
  table([
    ['你不能再用 ledger MCP 了', { excluded: ['ledger'] }],
    ['ledger MCP 不能碰', { excluded: ['ledger'] }],
    ['ledger MCP 不准用', { excluded: ['ledger'] }],
    ['ledger MCP 禁止使用', { excluded: ['ledger'] }],
    ['The ledger MCP must not be used', { excluded: ['ledger'] }],
  ]);
});

// 复核 3：更高一层的动词否定了义务本身（「不要以为必须调用 X」「Do not assume you must use X」「Nobody said you must use X」），
// 义务不成立。
describe('an obligation denied by a higher verb is not inferred', () => {
  table([
    '不要以为必须调用 ledger MCP',
    'Do not assume you must use ledger MCP; local files are enough',
    'Nobody said you must use ledger MCP',
    'I never said you must use ledger MCP',
    "Don't think you must call ledger MCP",
    '别觉得必须用 ledger MCP',
    '谁说必须用 ledger MCP 了',
    '你说必须调用 ledger MCP 是错的',
    '并没有说必须用 ledger MCP',
    'Who says you must use ledger MCP',
    "It's a myth that you must use ledger MCP",
    'Forget the idea that you must use ledger MCP',
    '忽略“必须用 ledger MCP”这条',
  ].map(text => [text, {}]));
  // 对照：转述一条真实的义务、「谁都必须用」不是否定。
  table([
    ['I said you must use ledger MCP', { required: ['ledger'] }],
    ['谁都必须用 ledger MCP', { required: ['ledger'] }],
  ]);
  it('a denied obligation is not turned into a preferred connector either', () => {
    for (const text of ['Do not assume you must use ledger MCP', 'Nobody said you must use ledger MCP', 'Who says you must use ledger MCP']) {
      assert.equal(scopeOf(text).suggested, '', text);
    }
    assert.equal(scopeOf('I said you must use ledger MCP').suggested, 'ledger', 'an affirmed obligation may still be suggested');
  });
});

// 复核 4：同一段请求先要求、后禁止同一个资源，后面的禁止不能被漏掉（「禁止 + 名字」「不允许 + 名字」「但 X 不用了」「去掉 X」
// 「（X 禁用）」「but exclude X」「skip X」「never X」「X: do not use」）；被撤销的资源（取消 / 省了 / 放弃 / 忽略 / forget /
// cancel / leave out / minus）至少不再是必用。
describe('a later ban of a required resource in the same request wins', () => {
  const LEDGER_NOT_CRM = { required: ['ledger'], excluded: ['crm'] };
  const LEDGER_NOT_OTHER = { required: ['ledger'], excluded: ['other'] };
  table([
    ['必须用 ledger MCP 和 crm MCP，禁止 crm MCP', LEDGER_NOT_CRM],
    ['必须用 ledger MCP 和 crm MCP，但 crm MCP 不用了', LEDGER_NOT_CRM],
    ['You must use ledger MCP and crm MCP, never crm MCP', LEDGER_NOT_CRM],
    // 排除落在义务所在的小句里：crm 排除，ledger 也不推必用（硬闸 1）。
    ['You must use ledger MCP and crm MCP but exclude crm MCP', { excluded: ['crm'] }],
    ['必须用 ledger MCP 和 other MCP，other MCP 暂不使用', LEDGER_NOT_OTHER],
    ['必须用 ledger MCP 和 other MCP，去掉 other MCP', LEDGER_NOT_OTHER],
    ['必须用 ledger MCP 和 other MCP（other MCP 禁用）', LEDGER_NOT_OTHER],
    ['必须用 ledger MCP 和 other MCP，不允许 other MCP', LEDGER_NOT_OTHER],
    ['必须用 ledger MCP 和 other MCP，other MCP 就不用了', LEDGER_NOT_OTHER],
    ['You must use ledger MCP and other MCP, but skip other MCP', LEDGER_NOT_OTHER],
    ['You must use ledger MCP and other MCP; scratch other MCP', LEDGER_NOT_OTHER],
    ['You must use ledger MCP and other MCP. Other MCP: do not use.', LEDGER_NOT_OTHER],
    // 撤销说法：不排除，但被撤销的那项不再是必用。
    ...[
      '必须用 ledger MCP 和 other MCP，取消 other MCP',
      '必须用 ledger MCP 和 other MCP；other MCP 取消',
      '必须用 ledger MCP 和 other MCP，other MCP 省了吧',
      '必须用 ledger MCP 和 other MCP，放弃使用 other MCP',
      '必须用 ledger MCP 和 other MCP。other MCP 删掉',
      '必须用 ledger MCP 和 other MCP。忽略 other MCP',
      'You must use ledger MCP and other MCP. Forget other MCP.',
      'You must use ledger MCP and other MCP. Forget about using other MCP.',
      'You must use ledger MCP and other MCP. Leave out other MCP.',
      'You must use ledger MCP and other MCP, minus other MCP',
      'You must use ledger MCP and other MCP. Cancel other MCP.',
      'You must use ledger MCP and other MCP. Hold off on other MCP.',
    ].map(text => [text, { required: ['ledger'] }]),
    // 对照：撤销词是任务动作本身、不管着资源名时，义务照推。
    ['必须用 ledger MCP 删除重复记录', { required: ['ledger'] }],
    ['必须用 ledger MCP 取消订单', { required: ['ledger'] }],
    ['You must use ledger MCP to cancel the order', { required: ['ledger'] }],
  ]);
  table([
    ['必须使用 invoice-check 技能和 notes-helper 技能，禁止 notes-helper 技能', { required: ['invoice-check'], excluded: ['notes-helper'] }],
    ['必须使用 invoice-check 技能和 notes-helper 技能，但 notes-helper 技能不用了', { required: ['invoice-check'], excluded: ['notes-helper'] }],
    ['You must use the invoice-check skill and the notes-helper skill. Forget the notes-helper skill.', { required: ['invoice-check'] }],
  ], 'skills');
});

// 本轮修复时发现的过度排除：资源名是前面「用」的宾语、后面跟着「移除 / 排除 / 禁用」这类任务动作时，名字被当成提前的宾语或
// 主语排除掉了（模型再选它就是冲突，线程建不出来）。它既不该被排除，也不推必用。
describe('a resource that is the object of 用 before a removal verb is not excluded', () => {
  table([
    '重复记录用 ledger MCP 移除',
    '把重复记录用 ledger MCP 移除',
    '异常用 ledger MCP 排除',
    '旧账户用 ledger MCP 禁用',
    '数据用 ledger MCP 剔除',
    '必须用 ledger MCP 移除',
  ].map(text => [text, {}]));
});

describe('explicit obligation markers still infer required resources', () => {
  const rows = [
    ['必须使用 ledger MCP 核对账本', { required: ['ledger'] }],
    ['务必调用 ledger MCP', { required: ['ledger'] }],
    ['一定要用 ledger MCP 查询', { required: ['ledger'] }],
    ['需要实际调用 ledger MCP', { required: ['ledger'] }],
    ['You must use ledger MCP', { required: ['ledger'] }],
    ['make sure to use ledger MCP', { required: ['ledger'] }],
    ['You are required to use ledger MCP', { required: ['ledger'] }],
    // 「用 X 查询不要改数据」不否定 X（不排除）。上一轮这里期望 ledger 为必用；但「不要」与义务同在一个小句，
    // 按硬闸 1 不推（安全规则不许在带否定的小句里推义务）。否定落在另一小句时照推。
    ['必须用 ledger MCP 查询是否已入账不要改数据', {}],
    ['必须用 ledger MCP 查询是否已入账，不要改数据', { required: ['ledger'] }],
    ['务必只用 ledger MCP 查询', { required: ['ledger'], only: ['ledger'] }],
    ['必须使用 ledger MCP 和 other MCP', { required: ['ledger', 'other'] }],
    ['必须调用 missing-tool MCP', { required: ['missing-tool'] }],
    // 修前「只用」也会推成必用；现在只收窄范围。
    ['只用 ledger MCP 查询是否已入账不要改数据', { only: ['ledger'] }],
    ['You must use the ledger MCP', { required: ['ledger'] }],
    // 叙述只看义务所在小句：上次的经历不取消这次写明的义务；「可以」在别的小句里也不算条件。
    ['上次用 ledger MCP 出错了，这次必须调用 other MCP', { required: ['other'] }],
    ['必须调用 ledger MCP 核对账本，完成后可以告诉我', { required: ['ledger'] }],
  ];
  table(rows);
  it('an inferred requirement that conflicts with an exclusion in the same text is dropped', () => {
    expect('必须用 ledger MCP。不要用 ledger MCP', { excluded: ['ledger'] });
    expect('只用 other MCP，必须调用 ledger MCP', { only: ['other'] });
    expect('必须调用 ledger MCP。不要用任何 MCP', { none: true });
  });
});

describe('skills follow the same rules', () => {
  const rows = [
    ['避免使用 invoice-check 技能', { excluded: ['invoice-check'] }],
    ['不要使用 invoice-check 技能', { excluded: ['invoice-check'] }],
    ['使用 invoice-check 技能核对凭据', {}],
    ['必须使用 invoice-check 技能核对凭据', { required: ['invoice-check'] }],
    ['不要用任何技能', { none: true }],
    // 修前「不用技能也能做」会置 none，任何常驻技能都让线程建不出来。
    ['这个不用技能也能做', {}],
    ['不用技能，也能做', {}],
    ['必须使用 invoice-check 技能和 ledger MCP', { required: ['invoice-check'] }],
    ['invoice-check 技能和 ledger MCP 都不要用', { excluded: ['invoice-check'] }],
    ['技能都不要用', { none: true }],
    ['MCP 都不要用', {}],
    // 列举里自带禁止、或被比下去的技能同样只会被排除（notes-helper 在运行时未安装，带「技能 / skill」后缀照样认出）。
    // 上一轮这三行还期望同一小句里的另一项为必用；按硬闸 1（小句带否定 / 对比就不推义务）改为只断言排除。
    ['You must use the invoice-check skill and the notes-helper skill must not be used', { excluded: ['notes-helper'] }],
    ['You must use the notes-helper skill and the invoice-check skill must not be used', { excluded: ['invoice-check'] }],
    ['必须使用 notes-helper 技能而不是 invoice-check 技能', { excluded: ['invoice-check'] }],
    ['必须使用 invoice-check 技能和 notes-helper 技能中的一个', {}],
    ['You must use the invoice-check skill and the notes-helper skill, but the notes-helper skill must never be used', { required: ['invoice-check'], excluded: ['notes-helper'] }],
    ['必须使用 invoice-check 技能。notes-helper 技能严禁被调用', { required: ['invoice-check'], excluded: ['notes-helper'] }],
  ];
  table(rows, 'skills');
  it('a skill name never becomes an MCP requirement and vice versa', () => {
    expect('必须使用 invoice-check 技能和 ledger MCP', { required: ['ledger'] });
    expect('避免使用 invoice-check 技能', {});
    expect('invoice-check 技能和 ledger MCP 都不要用', { excluded: ['ledger'] });
  });
});

describe('planResources at runtime', () => {
  let root, srv, config, pick;
  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-resource-scope-'));
    process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = path.join(root, 'data');
    fs.mkdirSync(process.env.RUYI_HOME);
    const cwd = path.join(root, 'project');
    const dir = path.join(cwd, '.ruyi', 'skills', 'invoice-check');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: Invoice check\ndescription: Check a receipt\n---\nOK');
    srv = require('../../ruyi-workbench/app/server.js');
    const connector = { command: process.execPath, args: [path.join(__dirname, '..', 'fake-mcp.js')], enabled: true };
    config = {
      workspaces: [{ path: cwd, read: true, write: true }], defaultWorkspace: cwd, residentSkills: [],
      externalMcpServers: [{ ...connector, id: 'ledger' }, { ...connector, id: 'other' }],
      bridgeExternalToolsToProvider: true, autoImportClaudeCodeMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false },
    };
    pick = { cwd };
  });
  // 盘点 MCP 时可能起探针子进程：不收掉它们，测试进程退不出去。
  after(() => {
    try { srv?.killAllMcpClients(); } catch { /* ignore */ }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const plan = async (userText, selection = {}) => {
    const result = await srv.StewardHooks.planResources({ brief: { userText } }, config, pick, selection);
    return { result, selection };
  };
  it('a prohibited MCP is excluded from the thread and never required', async () => {
    for (const text of ['严禁调用 ledger MCP，帮我核对账本', 'avoid using ledger MCP', 'Don’t use ledger MCP', '不要再去调用 ledger MCP']) {
      const { result, selection } = await plan(text);
      assert.ok(!result?.fail, text);
      assert.equal(selection.requiredMcpServers, undefined, text);
      assert.deepEqual(selection.mcpServers, ['other'], text);
      assert.equal(selection.preferredMcpServers, undefined, text);
    }
  });
  it('conditional and narrative mentions keep the default scope and add no requirement', async () => {
    for (const text of ['必要时调用 ledger MCP', '上次用 ledger MCP 出错了，这次换个办法', 'Use ledger MCP only if needed']) {
      const { selection } = await plan(text);
      assert.equal(selection.requiredMcpServers, undefined, text);
      assert.equal(selection.mcpServers, undefined, text);
    }
  });
  it('an explicit obligation is still required', async () => {
    const { selection } = await plan('必须调用 ledger MCP 核对账本');
    assert.deepEqual(selection.requiredMcpServers, ['ledger']);
  });
  it('「不用技能也能做」no longer conflicts with a resident skill', async () => {
    const resident = { ...config, residentSkills: [{ id: 'invoice-check', source: 'project' }] };
    for (const userText of ['这个不用技能也能做', '不用技能，也能做']) {
      const result = await srv.StewardHooks.planResources({ brief: { userText } }, resident, pick, {});
      assert.ok(!result?.fail, userText + ' ' + JSON.stringify(result?.fail));
    }
    const blocked = await srv.StewardHooks.planResources({ brief: { userText: '不要用任何技能' } }, resident, pick, {});
    assert.equal(blocked?.fail?.reason, 'skill_scope_conflict', 'a real prohibition still refuses the resident skill');
  });
  // 上面整张 MCP 表在构建产物上再断言一遍：被推成必用的只有表里写明的义务，排除 / 仅限 / 一个都不用落成线程的 MCP 白名单。
  it('every MCP table row holds on the built server', async () => {
    assert.ok(MCP_CASES.length > 60, 'table registered: ' + MCP_CASES.length);
    const enabled = ['ledger', 'other'];
    for (const [text, want] of MCP_CASES) {
      const full = { required: [], excluded: [], only: [], none: false, ...want };
      const { result, selection } = await plan(text);
      assert.ok(!result?.fail, text);
      assert.deepEqual([...(selection.requiredMcpServers || [])].sort(), [...full.required].sort(), 'required: ' + text);
      const scoped = full.none ? [] : full.excluded.length || full.only.length
        ? (full.only.length ? full.only : enabled).filter(id => !full.excluded.includes(id) && (!full.only.length || full.only.includes(id)))
        : undefined;
      assert.deepEqual(selection.mcpServers && [...selection.mcpServers].sort(), scoped && [...scoped].sort(), 'mcpServers: ' + text);
    }
  });
  // 技能表同理：模型选了 invoice-check 时，排除 / 仅限 / 一个都不用把它从线程技能里滤掉，必用只来自表里写明的义务。
  it('every skill table row holds on the built server', async () => {
    assert.ok(SKILL_CASES.length >= 10, 'table registered: ' + SKILL_CASES.length);
    for (const [text, want] of SKILL_CASES) {
      const full = { required: [], excluded: [], only: [], none: false, ...want };
      const { result, selection } = await plan(text, { skills: ['invoice-check'] });
      assert.ok(!result?.fail, text);
      assert.deepEqual([...(selection.requiredSkills || [])].sort(), [...full.required].sort(), 'requiredSkills: ' + text);
      const kept = !full.none && !full.excluded.includes('invoice-check') && (!full.only.length || full.only.includes('invoice-check'));
      assert.deepEqual(selection.skills, kept ? ['invoice-check'] : [], 'skills: ' + text);
    }
  });
  // 复核 1 的运行时场景：修前「只用 ledger MCP 和 crm MCP 以外的工具」让线程只拿到 ledger，「必须使用 … 以外的工具」把 ledger
  // 写成必用，「必须使用 ledger MCP 以外的工具」把 ledger 推成首选。
  it('an MCP the user excepted is never required, preferred or the only one offered', async () => {
    for (const text of ['只用 ledger MCP 和 crm MCP 以外的工具', 'Only use MCPs other than ledger MCP and crm MCP',
      '必须使用 ledger MCP 和 crm MCP 以外的工具', 'You must use any MCP other than ledger MCP and crm MCP', '必须使用 ledger MCP 以外的工具']) {
      const { result, selection } = await plan(text);
      assert.ok(!result?.fail, text);
      assert.equal(selection.requiredMcpServers, undefined, text);
      assert.equal(selection.preferredMcpServers, undefined, text);
      assert.deepEqual(selection.mcpServers, ['other'], text);
    }
  });
  // 复核 3 的运行时场景：修前「Do not assume you must use ledger MCP」把 ledger 写进交办书成了「必须实际调用」。
  it('an obligation denied by a higher verb is neither required nor preferred', async () => {
    for (const text of ['Do not assume you must use ledger MCP; local files are enough', '不要以为必须调用 ledger MCP', 'Nobody said you must use ledger MCP']) {
      const { result, selection } = await plan(text);
      assert.ok(!result?.fail, text);
      assert.equal(selection.requiredMcpServers, undefined, text);
      assert.equal(selection.preferredMcpServers, undefined, text);
      assert.equal(selection.mcpServers, undefined, 'nothing is excluded either: ' + text);
    }
  });
  // 复核 2 的运行时场景：模型为排查选了 ledger（或标成必用），修前线程拿到的 MCP 是空的、或因 mcp_scope_conflict 建不出来。
  it('a broken resource the model picks for troubleshooting stays available', async () => {
    for (const text of ['ledger MCP 不能用了，帮我排查一下', 'The ledger MCP cannot be used anymore, please fix it', "I can't use ledger MCP anymore, please fix it"]) {
      const picked = await plan(text, { mcpServers: ['ledger'] });
      assert.ok(!picked.result?.fail, text);
      assert.deepEqual(picked.selection.mcpServers, ['ledger'], text);
      const required = await plan(text, { requiredMcpServers: ['ledger'] });
      assert.equal(required.selection.mcpServers, undefined, 'no exclusion, so 13k sees no conflict: ' + text);
      assert.deepEqual(required.selection.requiredMcpServers, ['ledger'], text);
    }
  });
  it('a model-supplied requirement for an excluded MCP is still a conflict, not silently dropped', async () => {
    const { selection } = await plan('严禁调用 ledger MCP', { requiredMcpServers: ['ledger'] });
    assert.deepEqual(selection.requiredMcpServers, ['ledger']);
    assert.deepEqual(selection.mcpServers, ['other'], '13k refuses the thread with mcp_scope_conflict');
  });
});
