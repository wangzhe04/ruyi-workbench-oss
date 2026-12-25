// ============================================================================
// 交办资源的文字推断(管家 thread_new 的资源范围):stewardResourceMatch 与 StewardHooks.planResources。
//
// 自 13l-steward-ops.js 零行为搬家而来:13l 已到 steward-runner.static ① 的 2000 行目标线,这一段
// 判据又是自成一体的纯文字推断(常量 + 小助手 + 一个入口),单独成文件便于整段审读与切片测试
// (dev-harness/unit/steward-resource-scope.test.js 直接切本文件)。
//
// 落点:manifest 中排在 13h-steward-runner.js 之后、13r-event-stream.js 之前 —— 管家族(13i…13h)在
// manifest 里被 steward-events.static D4 钉成连续的一段,本文件不插进去。
// 依赖纪律:只引用拼接顺序在它之前的符号(04 的 MCP 清册、06h 的 retrievalTerms、12 的 loadSkillRegistry、
// 13j 的 stewardFail、13k 的 stewardSkillWorkspace、13l 的 stewardRankResources),全部后向边;
// 唯一的入口 planResources 经 StewardHooks 延迟绑定由 13k 的 thread_new 调用,不产生前向边。
// ============================================================================

// ── 交办资源的文字推断 ─────────────────────────────────────────────────────────────────
// 产品安全规则：服务端从用户原话里推断出的范围【只能收窄】（排除 / 仅限 / 一个都不用），不能凭一个裸动词
// （使用 / 调用 / 用 / use）替用户添一条「必须实际调用」的义务。必用 MCP 会写进交办书、由 09 催模型去调、
// 不调就判交办失败，而且不像必用技能那样过一道确认按钮 —— 修前「严禁调用 ledger MCP」「avoid using ledger MCP」
// 「必要时调用」「上次用 ledger MCP 出错了」都被推成了必用，线程真的去调了 ledger。
// 必用项只认「义务标记直接管着动词」（必须 / 务必 / 一定要 / 需要实际 / 必需 + 用；must use / required to use /
// make sure to use），且义务本身没被否定、所在整句不带条件、二选一、举例或问句，所在小句不是叙述（过去时）。
// 再加两道硬闸（STEWARD_SCOPE_REJECT）：
//   1. 义务所在小句只要带任何否定、对比或例外标记（不 / 别 / 禁 / 避免 / not / never / avoid / 而不是 / instead of /
//      除 / 以外 / 之外 / except / other than / apart from / besides …），就不推必用。义务前面的否定连这个动作一起作废：
//      「不要以为必须调用 X」「Do not assume you must use X」「Nobody said you must use X」「谁说必须用 X 了」。
//   2. 同一段请求里，某个资源只要在任何一个带上述标记的小句里被提到（「…，但 X 不用了」「…，禁止 X」「X: do not use」），
//      它就不进必用 —— 不管那句能不能被认成排除。「取消 / 删掉 / 省了 / 放弃 / 忽略 / forget / cancel / leave out / minus」
//      这类撤销说法也常是常见的任务动词（「必须用 X 删除重复记录」），只在它直接管着资源名时（「取消 other MCP」
//      「other MCP 省了吧」）才让那个名字不进必用（STEWARD_SCOPE_DROP）；放在义务前面时连义务一起作废（「Forget the idea
//      that you must use X」）。
// 宁可少推：模型负责理解语义，仍可在 requiredSkills / requiredMcpServers 里写明，那条路另有冲突检查。
// 收窄也不能凭描述：「X 不能用了」「X cannot be used anymore」多半是在报故障、请人排查，不当禁止（不排除，也不推必用）；
// 前置的「不能用 X / can't use X」在请求带排查、修复、为什么这类线索时同样当描述（STEWARD_SCOPE_FAULT）。
// 被描述成坏了的资源若被排除，线程就碰不到它、也没处说明原因 —— 所以宁可中性。
const STEWARD_SCOPE_VERB = '(?:使用|调用|启用|用|通过)';
// 「分别 / 特别 / 区别 / 个别 / 级别……」里的「别」不是否定：「分别用 ledger MCP 和 other MCP 核对」不能把两个都排除掉。
const STEWARD_SCOPE_BIE = '(?<![分特区个级派类性识告鉴辨差离判甄送道惜诀永久阔辞拜话])别';
const STEWARD_SCOPE_ACTION = new RegExp([
  // 义务：标记与动词之间只许「先 / 实际 / 只」这类副词。
  '(?<must>(?:必须(?:要|得)?|务必(?:要)?|一定(?:要|得)|必需(?:要)?|需要实际)(?:先|再|亲自|实际|真实|真正|只|仅|同时|也){0,2}' + STEWARD_SCOPE_VERB + ')',
  "(?<mustEn>\\b(?:must|(?:(?:are|is|be)\\s+)?required\\s+to|make\\s+sure\\s+(?:to|you|that\\s+you)|be\\s+sure\\s+to)\\s+(?:(?:also|actually|first|only|always|really)\\s+)?(?:use|call|invoke)\\b)",
  // 否定。「不必」「没必要」说的是没必要，不是禁止，不在这里。
  '(?<neg>(?:严禁|禁止|不要|不想|不需要|不准|不能|不得|不可以|不可|不允许|不许|不应该|不应|不建议|不该|无需|勿|' + STEWARD_SCOPE_BIE + '|避免|禁|不)(?:再|去|直接|继续|擅自|随意|随便|轻易|主动|额外|自行){0,3}' + STEWARD_SCOPE_VERB + '|禁用|排除)',
  "(?<negEn>\\b(?:(?:do|does|did|must|should|may|will|would|could|can)\\s+not|don't|doesn't|didn't|dont|mustn't|shouldn't|won't|can't|cannot|never|not)\\s+(?:to\\s+)?(?:(?:ever|again|directly|even|actually)\\s+)?(?:use|call|invoke|enable)\\b|\\b(?:do\\s+not|don't|dont)\\s+want\\s+(?:you\\s+|it\\s+)?to\\s+(?:use|call|invoke)\\b|\\b(?:avoid|stop|quit|refrain\\s+from)\\s+(?:using|calling|invoking|the\\s+use\\s+of)\\b|\\bwithout(?:\\s+(?:using|calling|invoking))?\\b|\\bavoid\\b)",
  '(?<only>(?:只允许|只能|只|仅限于|仅限|仅)(?:再|去|直接)?' + STEWARD_SCOPE_VERB + '|仅限)',
  '(?<onlyEn>\\b(?:only\\s+(?:use|call|invoke|allow)|use\\s+only)\\b)',
  // 不带动词、直接跟名字的禁止（「禁止 other MCP」「不允许 other MCP」「去掉 other MCP」「exclude / skip / never / no other MCP」）：
  // 宾语必须【只有】名字才算（见 stewardScopeNameList），「不允许 ledger MCP 修改数据」「skip the ledger MCP step」不排除谁。
  '(?<ban>严禁|禁止|不允许|不准|不许|去掉|去除|移除|剔除|拿掉|跳过|停用|\\b(?:exclude|excluding|skip|skipping|ban|forbid|prohibit|disallow|drop|remove|omit|scratch|never|no)\\b)',
  // 裸动词什么也不产出，只给前一个动作的宾语划界。
  '(?<bare>' + STEWARD_SCOPE_VERB + '|\\b(?:use|using|call|calling|invoke|invoking)\\b)',
].join('|'), 'g');
// 「举例 / 如果 / 可选」之后的用法不当真（修前判据，收窄与义务都适用）。
const STEWARD_SCOPE_HYPOTHETICAL = /(?:举例|例如|比如|如果|可选|prefer|example)/;
// 「能否 / 是否 / whether」：义务与仅限只要前面出现就不当真；否定只在它们直接管着时才不当真（「是否不用」「whether or not
// to use」）——「检查是否已入账但不要调用 ledger MCP」「Check whether the invoice is booked but don't use ledger MCP」里的
// 禁止照样成立，不能因为句里另有一个无关的「是否」就把被禁止的 MCP 留给线程。
const STEWARD_SCOPE_INTERROGATIVE = /(?:能否|是否|可否|\bwhether\b)/;
const STEWARD_SCOPE_INTERROGATIVE_NEG = /(?:能否|是否|可否|\bwhether)\s*(?:(?:需要|应该|应当|应|要|该|可以|or|we|you|i|to|should)\s*)*$/;
// 「为什么不用 X」「何不用 X」「Why not use X?」是在提议，不是禁止。「无论如何不要用」「如何」不算。
const STEWARD_SCOPE_WHY_NOT = /(?:为什么|为何|干嘛|干吗|(?<![如论任])何|怎么|\bwhy)\s*$/;
// 义务只在明确的祈使里成立。条件、二选一、可选、举例、列举未尽对整句生效 ——「如果需要，必须调用 X」
// 「必须用 X，或者 Y 也行」的条件与备选常落在逗号另一侧，只看义务所在小句会把它们推成硬要求。
// 「A 和 B 中的一个」「one of A and B」同样是二选一：两个都推成必用，模型用了一个还会被催去调另一个。
const STEWARD_SCOPE_SOFT = /必要时|必要的时候|需要时|需要的时候|需要的话|如有需要|有需要|如果|假如|倘若|若(?!干)|万一|除非|视情况|酌情|按需|可选|或|还是|任选|任一|任意一?[个种]|之一|中的一[个种]|其中一[个种]|其一|择一|[二两三多]选一|随便|都行|都可|举例|例如|比如|譬如|诸如|等(?:等|\s*(?:mcp|技能|工具))|要不要|是不是|需不需要|\b(?:if|unless|when(?:ever)?|in\s+case|as\s+needed|optional(?:ly)?|may|might|could|or|either|one\s+of|whichever|e\.g|for\s+example|such\s+as|etc)\b/;
// 叙述（过去时）与「可以」只看义务所在小句：「上次用 X 出错了，这次必须调用 Y」里 Y 仍是这次的明确义务。
const STEWARD_SCOPE_CLAUSE_SOFT = /可以|上次|上回|之前|以前|先前|刚才|刚刚|曾经|昨天|前天|已经|\b(?:last\s+time|previously|earlier|before|used\s+to|yesterday|already)\b/;
const STEWARD_SCOPE_QUESTION = /(?:\?|[吗嘛么呢][。.!]?)\s*$/;
// 被否定的义务或仅限（不一定要用、并非必须、不只用、not required to）是中性的。
const STEWARD_SCOPE_NEGATED_MARKER = new RegExp('(?:不|不是|并非|并不|非|没|没有|无|毋|未|' + STEWARD_SCOPE_BIE + '|不要|不用)\\s*$|(?:\\bnot|n\'t|\\bnever|\\bno)\\s+(?:(?:be|being|is|are|was|were)\\s+)?$');
// 「不能不用」「不得不使用」「don't stop using」「do not avoid」是双重否定，不当禁止（也不当义务）。
// 「不禁用」「不排除使用」「没有禁止使用」否定的是禁止本身，同样不是禁止。
const STEWARD_SCOPE_DOUBLE_NEGATION = new RegExp('(?:不能|不可以?|不得|不会|没法|无法|不准|不许|' + STEWARD_SCOPE_BIE + '|不要|不|没有?|未)\\s*$|(?:\\bnot|n\'t|\\bnever)\\s*$');
// 宾语列举的分隔。
const STEWARD_SCOPE_CONJUNCTION = /\s*(?:、|和|以及|与|或者?|\band\b|\bor\b)\s*/;
// 宾语列举在某一项自带谓语时结束：「You must use the ledger MCP and the other MCP must not be used」里 other 是后一个小句的
// 主语，不是 must use 的宾语。明确的禁止（must not be used / should be avoided / is forbidden / you must not use / 别碰）
// 把它记为排除；别的谓语（is fine / can help / 不需要）只结束列举。中文列举末项后面常是全句共用的谓语（「和 crm MCP 核对」
// 「和 crm MCP 不要改数据」），中文只认整段就是禁止的说法（「crm MCP 别碰」「crm MCP 严禁被调用」）。
const STEWARD_SCOPE_EN_LEAD = '^\\s*,?\\s*(?:(?:which|that|who|it|they|you|we|i|also|too|then|please|absolutely|definitely|strictly|really|simply|just|still)\\s+)*';
const STEWARD_SCOPE_CN_LEAD = '^\\s*(?:(?:你|你们|我们|咱们|它|也|都|就|则|却|倒|还|千万|绝对|一律|全都|统统|全部|这次|这回|本次|暂时|先|请)\\s*)*';
const STEWARD_SCOPE_OWN_PROHIBIT = new RegExp([
  STEWARD_SCOPE_EN_LEAD + "(?:(?:(?:(?:must|should|shall|may|can|could|will|would|is|are|was|were|do|does)\\s+)?(?:not|never)|mustn't|shouldn't|shan't|can't|cannot|won't|wouldn't|isn't|aren't|don't|doesn't)\\s+(?:(?:be|being|ever|again|even|to)\\s+)*(?:used|use|called|call|invoked|invoke|enabled|enable|touched|touch)"
    + '|(?:must|should|shall|is|are|has\\s+to|have\\s+to|needs?\\s+to)\\s+(?:(?:be|also)\\s+)*(?:avoided|excluded|disabled|skipped)'
    + '|(?:is|are)\\s+(?:(?:strictly|absolutely)\\s+)?(?:forbidden|prohibited|banned|off[-\\s]?limits|disallowed|not\\s+allowed|not\\s+permitted)'
    + "|(?:isn't|aren't)\\s+(?:allowed|permitted))"
    + '(?:\\s+(?:at\\s+all(?:\\s+costs)?|again|here|anymore|any\\s+more|this\\s+time|now|either|in\\s+this\\s+(?:task|thread|job|conversation)))*\\s*$',
  // 「other MCP 被禁止 / 被禁用」是被动的禁止。「不能 / 不可」只在「碰 / 动」上算禁止：「X 不能用了」「X 不可用」是在报故障
  // （STEWARD_SCOPE_CAPABILITY）。「X 就算了」是不要了。
  STEWARD_SCOPE_CN_LEAD + '被?\\s*(?:(?:严禁|禁止|禁用|不要|不准|不许|不得|不可以|不应该?|不该|不建议|' + STEWARD_SCOPE_BIE + '|勿|避免|排除)'
    + '(?:再|去|直接|继续|擅自|随意|随便|轻易|主动|额外|自行)*\\s*被?\\s*(?:使用|调用|启用|用|碰|动|接触)?'
    + '|(?:不能|不可)(?:再|去|直接|继续|擅自|随意|随便|轻易|主动|额外|自行)*\\s*被?\\s*(?:碰|动|接触)|(?:还是)?算了)\\s*[了啦吧哦呢]*\\s*$',
].join('|'));
// 裸 not 不算谓语：「other MCP not crm」里它是对比，交给下面的 STEWARD_SCOPE_CONTRAST。
const STEWARD_SCOPE_OWN_PREDICATE = new RegExp([
  STEWARD_SCOPE_EN_LEAD + "(?:is|are|was|were|be|been|being|must|should|shall|may|might|can|could|will|would|has|have|had|needs?|does|do|did|cannot|never|\\w+n't)\\b",
  STEWARD_SCOPE_CN_LEAD + '(?:不需要|无需|不必|没必要|不一定|可以不)(?:使用|调用|用)?\\s*[了啦吧]*\\s*$',
].join('|'));
// 对比：「必须用 other MCP 而不是 ledger 和 crm」「must use other MCP rather than ledger and crm」——标记之后紧跟的名字
// 是被比下去的（排除），列举也到此为止，不能把 crm 当成 must use 的又一个宾语。「用 ledger 代替 other 和 crm」「in place of」同理。
const STEWARD_SCOPE_CONTRAST = /而不是|而非|并非|不是|代替|替代|取代|\b(?:instead\s+of|in\s+place\s+of|rather\s+than|not)\b/;
// 名字作主语、自带禁止谓语的说法可以落在任何小句里（「必须用 ledger 和 other MCP，other MCP 严禁被调用」「The other MCP must
// not be used.」）：照样记为排除，义务里的同名项随之丢掉。比列举更宽，所以多三道闸：陈述不算（「The ledger MCP is not enabled」
// 「could not be used」），条件、问句、举例、叙述里的不算（「If the other MCP must not be used」「上次 ledger MCP 不能用」）；
// 「but / 但」之后另起一层，前面的「whether / 是否」管不到它。
// 「cannot / can't be used (anymore)」同样是在说用不了（报故障），不是禁止。
const STEWARD_SCOPE_DESCRIPTIVE_NEG = new RegExp(STEWARD_SCOPE_EN_LEAD
  + "(?:(?:is|are|was|were|does|did|could|would|can)\\s+not|cannot|can't|isn't|aren't|wasn't|weren't|doesn't|didn't|couldn't|wouldn't)\\s+(?!allowed\\b|permitted\\b|to\\b)");
const STEWARD_SCOPE_SUBJECT_GUARD = /如果|假如|倘若|要是|若(?!干)|万一|除非|是否|能否|可否|为什么|为何|举例|例如|比如|上次|上回|之前|以前|先前|刚才|刚刚|曾经|昨天|前天|\b(?:if|unless|when(?:ever)?|in\s+case|whether|why|example|e\.g|last\s+time|previously|earlier|yesterday)\b/;
const STEWARD_SCOPE_BUT = /\bbut\b|\bhowever\b|\byet\b|但是?|不过|可是|然而/;
const STEWARD_SCOPE_OBJECT_LEAD = new RegExp('(?:' + STEWARD_SCOPE_VERB + '|\\b(?:use|using|call|calling|invoke|invoking))\\s*'
  + '(?:(?:the|this|that|our|my|your)\\s+|(?:这个|那个|该)\\s*)?$');
// 「ledger MCP 不要用」「ledger 和 other MCP 都别用了」：宾语提在否定动作之前。名字与否定之间只许这些副词。
const STEWARD_SCOPE_TOPIC_ADVERBS = /(?:\s*(?:就|这次|这回|本次|先|暂时|暂|也|都|全都|全部|统统|一律|千万|绝对|一定|请))*\s*$/;
// 提前的宾语整段只是「MCP / 技能」（可带任何 / 所有）：「MCP 都不要用」= 一个都不用。「其他 MCP 都不要用」不算。
const STEWARD_SCOPE_TOPIC_GROUP = /^(?:(?:任何|所有|全部|外部|桥接|any|all)\s*)*(mcps?|技能|skills?)$/;
// 「不用 X 也可以 / 也能 / 也行」说的是没必要，不是禁止。
const STEWARD_SCOPE_NOT_NEEDED = /也(?:可以|能|行|成|可|没(?:关系|问题|事))|\b(?:is|are)\s+(?:fine|ok(?:ay)?)\b|\balso\s+works?\b/;
const STEWARD_SCOPE_NOT_NEEDED_NEXT = /^\s*(?:这样|那样|照样|一样)?\s*也(?:可以|能|行|成|可|没(?:关系|问题|事))/;
const STEWARD_SCOPE_GROUP = /^(?:(?:任何|所有|全部|外部|桥接|any|all)\s*)*(mcps?|技能|skills?)(?![a-z0-9_.-])\s*[:：]?\s*[$\x60「“"']?\s*/;
// 「除 X 以外 / 之外」「except X」「other than X」「besides X」：句里另有「其余都不要用」时是仅限范围；在义务、仅限的
// 宾语里（「只用除 X 以外的 MCP」「must use any MCP other than X」）是排除。删除、排除、除非不算。
const STEWARD_SCOPE_EXCEPT_MARK = /(?:(?<![删排消去切免拆扣革废清剔解开根铲摒驱])除(?!非|夕|法|数)(?:了|去)?|\b(?:except(?:\s+for)?|other\s+than|apart\s+from|aside\s+from|besides)\b)\s*/;
const STEWARD_SCOPE_EXCEPT = new RegExp(STEWARD_SCOPE_EXCEPT_MARK.source, 'g');
// 例外标记前面是泛指（「MCP」「工具」「any MCP」「only MCPs」「something」「everything」，或什么也没有）时，它划出的是
// 「X 以外的那些」。
const STEWARD_SCOPE_EXCEPT_HEAD = /^\s*(?:(?:任何|所有|全部|其他|其余|其它|别的|另外的?|一个|any|all|every|only|other|some|the|a|an)\s*(?:的\s*)?)*(?:(?:mcps?(?:\s+servers?)?|技能|skills?|工具|tools?|connectors?|servers?|服务|插件|something|anything|everything|ones?)(?![a-z0-9_.-]))?\s*$/;
const STEWARD_SCOPE_REST = /^(?:(?:任何|所有|全部|其他|其余|其它|别的|另外的?|any|all|other|else)\s*(?:的\s*)?)*(?:(mcps?|技能|skills?)(?![a-z0-9_.-]))?\s*/;
// 管家推荐只是候选，但否定、叙述（上次出错、换个办法）、例外（「ledger MCP 以外的工具」）里提到的名字不该被推成首选。
const STEWARD_SCOPE_NO_SUGGESTION = new RegExp('不用|无需|不要|不需要|禁用|禁止|严禁|' + STEWARD_SCOPE_BIE + '(?:用|再)|避免|不许|不准|不应|不建议|不得|勿|上次|上回|刚才|换个|换一个|换种|换别的|without|avoid|refrain|stop\\s+using|not\\s+use|don.?t\\s+use|never\\s+use|last\\s+time|previously|以外|之外|'
  + STEWARD_SCOPE_EXCEPT_MARK.source);
// 必用项的硬闸（见本段开头）：否定、否认、禁止、对比、例外。宁宽勿窄 —— 多认一个只会少推一条必用，不会少一条禁止。
// 「不同 / 不断 / 不少 / 不仅 / 不但 / 不久 / 不管 / 不论 / 不过（转折）/ 不错」「非常」「无论」不是否定。
const STEWARD_SCOPE_REJECT = new RegExp([
  '不(?!同|断|少|仅|但|久|管|论|过|错)', '没', STEWARD_SCOPE_BIE, '勿', '禁', '莫', '甭', '未', '毋', '非(?!常)', '无(?!论)', '免', '拒',
  '排除', '去掉', '去除', '移除', '剔除', '拿掉', '跳过', '停用', '算了', '代替', '替代', '取代', '以外', '之外', '谁(?:说|讲|规定|要求)', '错(?:的|了)',
  STEWARD_SCOPE_EXCEPT_MARK.source, "n't", 'off[-\\s]?limits',
  '\\b(?:not|no|never|nobody|none|neither|nor|without|cannot|instead|rather|in\\s+place\\s+of|wrong|incorrect|mistaken|untrue|myth|quit|ban(?:s|ned|ning)?|no\\s+one|who\\s+(?:said|says))\\b',
  '\\b(?:avoid|refrain|stop|exclud|skip|forbid|forbad|prohibit|disabl|disallow)\\w*',
].join('|'));
// 撤销说法（见本段开头的硬闸 2）：只在直接管着资源名时让它不进必用；出现在义务之前时连义务一起作废。
// 「删除 / 取消」在任务里多半是动作本身（「必须用 ledger MCP 删除重复记录」），所以不进 STEWARD_SCOPE_REJECT 的整句判据。
const STEWARD_SCOPE_DROP_SOURCE = '取消|删掉|删除|删去|省掉|省去|省略|省了|放弃|暂停|忽略|无视|撤掉|撤销|撤除|弃用|作罢|免掉|免去|丢掉|换掉'
  + '|\\b(?:forget(?:\\s+about)?|ignore|disregard|cancel|leave\\s+out|hold\\s+off(?:\\s+on)?|minus|ditch|scrap|give\\s+up(?:\\s+on)?|pass\\s+on|never\\s+mind)\\b';
const STEWARD_SCOPE_DROP = new RegExp(STEWARD_SCOPE_DROP_SOURCE);
const STEWARD_SCOPE_DROP_ALL = new RegExp(STEWARD_SCOPE_DROP_SOURCE, 'g');
// 请求在报故障、请人排查时，前置的「不能用 X」「can't use X anymore」是在描述，不是禁止（见本段开头）。
// 「检查 / 看看 / check」在普通任务里太常见，不算线索。
const STEWARD_SCOPE_FAULT = /排查|修复|修好|修一下|修修|帮我修|为什么|为何|怎么回事|什么原因|报错|故障|坏了|失效|挂了|\b(?:fix|repair|debug|troubleshoot|investigate|diagnose|why|broken)\b/;
// 资源报故障、不是禁止：话题 / 主语位置上的「不能 / 不可」与「cannot / can't」（「X 不能用了」「X cannot be used」）。
const STEWARD_SCOPE_CAPABILITY = /^(?:不能|不可(?!以)|cannot|can't|can\s+not|could\s+not|couldn't)/;
// 名字列举末尾可带的语气词、状语（「禁止 other MCP 了」「no other MCP though」）。
const STEWARD_SCOPE_LIST_TAIL = /(?:\s*(?:[了啦吧哦呢啊]|\b(?:though|too|either|please|entirely|completely|altogether|at\s+all|this\s+time|for\s+now|here|anymore|any\s+more)\b))+\s*$/;
// 提前的宾语前面的转折、连接词（「…，但 other MCP 不用了」「Actually, other MCP: do not use」）。
const STEWARD_SCOPE_TOPIC_LEAD = /^\s*(?:(?:但是?|不过|可是|然而|而且|并且|另外|还有|请|\bbut\b|\bhowever\b|\byet\b|\band\b|\balso\b|\bactually\b|\bplease\b)\s*[,:：]?\s*)+/;
// 像名字但只是限定词的词：「any MCP」「the MCP」里没有资源名。
const STEWARD_SCOPE_NOT_A_NAME = /^(?:an|the|this|that|these|those|any|every|each|one|some|my|our|your|its|available|appropriate|relevant|suitable|existing|default|all|no|other|another)$/;

// 弯引号先归一，「Don’t use」与「Don't use」同判。
function stewardScopeText(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"');
}

// 列举里的一项以资源名开头时认出它：支持「ledger MCP」「MCP: ledger」，未登记但带 MCP / 技能后缀的名字照样认出。
// except 标出「X 以外 / 之外」—— 那是例外，不是宾语本身；after 是名字之后的原文（含类型后缀），给谓语判断用。
function stewardScopePart(part, aliases, names, mcp) {
  const prefix = part.match(/^(技能|skills?|mcp)(?![a-z0-9_.-])\s*[:：]?\s*/);
  const quoted = part.slice(prefix?.[0].length || 0).replace(/^[$\x60「“"']\s*/, '');
  // 「Don't use the ledger MCP」：冠词、指示词不是名字的一部分（某个登记名正好以它开头时除外）。
  const rest = aliases.some(a => quoted.startsWith(a)) ? quoted
    : quoted.replace(/^(?:(?:the|this|that|a|an|our|my|your)\s+|(?:这个|那个|该)\s*)/, '').replace(/^[$\x60「“"']\s*/, '');
  const alias = aliases.find(a => rest.startsWith(a) && !/^[a-z0-9_.-]/.test(rest.slice(a.length)));
  const unknown = !alias && rest.match(/^([a-z0-9][a-z0-9_.-]{1,63})[\x60」”"']?\s*(技能|skills?\b|mcp\b)/);
  const after = alias ? rest.slice(alias.length) : unknown ? rest.slice(unknown[1].length) : '';
  const type = prefix?.[1] || unknown?.[2] || after.match(/^[\x60」”"']?\s*(技能|skills?\b|mcp\b)/)?.[1];
  if (type && (type === 'mcp') !== mcp) return null;
  if (unknown && STEWARD_SCOPE_NOT_A_NAME.test(unknown[1])) return null;
  const ids = alias ? [...names.get(alias)] : unknown ? [unknown[1]] : [];
  if (ids.length !== 1) return null;
  return { id: ids[0], after, except: /^[\x60」”"']?\s*(?:(?:技能|skills?|mcps?)\s*)?(?:以外|之外|外(?!部))/.test(after) };
}

function stewardScopeNames(text, aliases, names, mcp) {
  return text.split(STEWARD_SCOPE_CONJUNCTION).map(part => stewardScopePart(part, aliases, names, mcp)).filter(Boolean);
}

// 列举里第二项起，名字后面紧跟的若是它自己的谓语：'prohibit' = 明确禁止（记排除），'stop' = 别的谓语（只结束列举）。
// 报故障式的否定（is not enabled / could not / cannot be used）只结束列举，不排除。
const stewardScopePredicate = after => after.replace(/^[\x60」”"']?\s*(?:(?:技能|skills?|mcps?)(?![a-z0-9_.-]))?/, '');
function stewardScopeOwnPredicate(after) {
  const predicate = stewardScopePredicate(after);
  if (STEWARD_SCOPE_DESCRIPTIVE_NEG.test(predicate)) return 'stop';
  return STEWARD_SCOPE_OWN_PROHIBIT.test(predicate) ? 'prohibit' : STEWARD_SCOPE_OWN_PREDICATE.test(predicate) ? 'stop' : '';
}

// 小句里可能是资源名的起点：已登记的名字，以及未登记但带 MCP / 技能后缀的名字（「crm MCP」）。
function stewardScopeNameStarts(clause, aliases) {
  const starts = new Set([...clause.matchAll(/[a-z0-9][a-z0-9_.-]{1,63}(?=[\x60」”"']?\s*(?:技能|skills?\b|mcp\b))/g)].map(m => m.index));
  for (const alias of aliases) for (let at = clause.indexOf(alias); at >= 0; at = clause.indexOf(alias, at + 1)) starts.add(at);
  return [...starts].filter(at => !/[a-z0-9_.-]/.test(clause[at - 1] || '')).sort((a, b) => a - b);
}

// 小句里提到的资源（给必用的硬闸 2 用）。
function stewardScopeMentions(clause, aliases, names, mcp) {
  return stewardScopeNameStarts(clause, aliases)
    .map(at => stewardScopePart(clause.slice(at).split(STEWARD_SCOPE_CONJUNCTION)[0], aliases, names, mcp)).filter(Boolean);
}

// 小句里以资源名作主语、自带明确禁止的那些名字（见 STEWARD_SCOPE_DESCRIPTIVE_NEG 上的说明）。和列举一样，未登记但带
// MCP / 技能后缀的名字也认：「必须用 ledger 和 crm MCP，crm MCP 严禁被调用」里没装的 crm 同样不能留在必用里。
// 主语是一串名字、且就在小句开头时（「Ledger MCP and other MCP must not be used」），整串都被禁止。
function stewardScopeSubjectProhibited(clause, aliases, names, mcp) {
  const out = [];
  for (const at of stewardScopeNameStarts(clause, aliases)) {
    const lead = clause.slice(0, at).split(STEWARD_SCOPE_BUT).at(-1);
    // 紧跟在「用 / use」后面的名字是宾语、不是主语：「异常用 ledger MCP 排除」「旧账户用 ledger MCP 禁用」不排除 ledger。
    if (STEWARD_SCOPE_SUBJECT_GUARD.test(lead) || STEWARD_SCOPE_OBJECT_LEAD.test(lead)) continue;
    const atStart = !stewardScopeTopic(lead).replace(/^(?:the|this|that|our|my|your|这个|那个|该)$/, '');
    const chain = [];
    for (const part of clause.slice(at).split(STEWARD_SCOPE_CONJUNCTION)) {
      const hit = stewardScopePart(part, aliases, names, mcp);
      if (!hit || hit.except) break;
      if (stewardScopeOwnPredicate(hit.after) === 'prohibit') {
        out.push(...(atStart ? chain : []), hit.id);
        break;
      }
      // 只有纯名字（「ledger MCP」）才能接着往下串；名字后面跟了别的字，这串主语到此为止。
      if (stewardScopePredicate(hit.after).trim()) break;
      chain.push(hit.id);
    }
  }
  return out;
}

// 动作的宾语列举：逐项收名字，遇到自带谓语的项、对比标记（而不是 / rather than）或例外标记（除 / 以外 / except /
// other than / besides）就停。spill 是紧跟在末项后面的下一个动作（「the other MCP you must not use」里的 must not use）
// —— 它可能就是末项自己的谓语。返回 objects（宾语）、prohibited（列举里自带禁止的项）、contrasted（对比标记之后紧跟的
// 名字）、excepted（被例外标记划出去的名字）；open 表示宾语里有「X 以外的那些」这种开放的一类，列不出仅限名单。
function stewardScopeObjects(tail, spill, aliases, names, mcp) {
  const objects = [], prohibited = [], contrasted = [], excepted = [];
  let open = false;
  const parts = tail.split(STEWARD_SCOPE_CONJUNCTION);
  if (spill) parts[parts.length - 1] += ' ' + spill;
  for (const [k, part] of parts.entries()) {
    const hit = stewardScopePart(part, aliases, names, mcp);
    const own = hit && k ? stewardScopeOwnPredicate(hit.after) : '';
    if (own) {
      if (own === 'prohibit') prohibited.push(hit.id);
      break;
    }
    // 后置的「以外 / 之外」管着它前面连成一串的纯名字：「ledger MCP 和 crm MCP 以外的工具」两个都是例外，不是宾语。
    if (hit?.except) {
      let from = objects.length;
      while (from > 0 && !stewardScopePredicate(objects[from - 1].after).trim()) from--;
      excepted.push(...objects.splice(from), hit);
      open = true;
      break;
    }
    if (hit) objects.push(hit);
    const text = hit ? hit.after : part;
    const exceptMark = text.match(STEWARD_SCOPE_EXCEPT_MARK);
    const contrast = text.match(STEWARD_SCOPE_CONTRAST);
    const mark = exceptMark && (!contrast || exceptMark.index <= contrast.index) ? exceptMark : contrast;
    if (!mark) continue;
    // 前置的例外标记只在泛指后面（「MCPs other than X」「除 X 以外的 MCP」「something besides X」）才划出例外；跟在具体
    // 名字后面（「other MCP besides ledger MCP」）说不清是「除了」还是「此外」，列举到此为止，后面的名字一个也不收。
    const isExcept = mark === exceptMark;
    if (isExcept && (hit || !STEWARD_SCOPE_EXCEPT_HEAD.test(text.slice(0, mark.index)))) break;
    // 只认紧跟在标记后面、连成一串的名字：「not booked and crm」里的 crm 不是被比下去的；
    // 自带谓语的名字是另一个小句的主语（「whether or not other MCP is up」），也不是。
    for (const item of [text.slice(mark.index + mark[0].length).trim(), ...parts.slice(k + 1)]) {
      const next = stewardScopePart(item, aliases, names, mcp);
      if (!next || (next.except && !isExcept) || stewardScopeOwnPredicate(next.after)) break;
      (isExcept ? excepted : contrasted).push(isExcept ? next : next.id);
      if (next.except) break;
    }
    if (isExcept) open = true;
    break;
  }
  return { objects, prohibited, contrasted, excepted, open };
}

// 提前的宾语：去掉前面的转折词（「但 other MCP 不用了」）与后面的副词、冒号、破折号（「Other MCP: do not use」）。
function stewardScopeTopic(text) {
  return text.replace(/[\s:：\-–—]+$/, '').replace(STEWARD_SCOPE_TOPIC_ADVERBS, '').replace(/[\s:：\-–—]+$/, '')
    .replace(STEWARD_SCOPE_TOPIC_LEAD, '').trim();
}

// 一段文字【只有】资源名列举（可带引号、冠词、类型后缀、句末语气词）时返回这些 id，夹了别的字就返回空：
// 「ledger MCP 查到的数据不要用」否定的是数据，不是 ledger；「不允许 ledger MCP 修改数据」也不排除 ledger。
// 提前的宾语（「ledger MCP 不要用」）与不带动词的禁止（「禁止 other MCP」）都用它。带另一类后缀的名字（技能 / MCP）跳过。
function stewardScopeNameList(list, aliases, names, mcp) {
  const out = [];
  if (!list) return out;
  for (const part of list.replace(STEWARD_SCOPE_LIST_TAIL, '').split(STEWARD_SCOPE_CONJUNCTION)) {
    const quoted = part.replace(/^[$\x60「“"']\s*/, '');
    const bare = aliases.some(a => quoted.startsWith(a)) ? quoted
      : quoted.replace(/^(?:(?:the|this|that|our|my|your)\s+|(?:这个|那个|该)\s*)/, '').replace(/^[$\x60「“"']\s*/, '');
    const alias = aliases.find(a => bare.startsWith(a) && /^[\x60」”"']?\s*(?:(?:技能|skills?|mcps?)\s*)?$/.test(bare.slice(a.length)));
    const typed = (alias ? bare.slice(alias.length) : bare).match(/^([a-z0-9][a-z0-9_.-]{1,63})?[\x60」”"']?\s*(技能|skills?|mcps?)$/);
    if (!alias && !typed) return [];
    if (typed && typed[2].startsWith('mcp') !== mcp) continue;
    if (alias) {
      if (names.get(alias).size === 1) out.push([...names.get(alias)][0]);
    } else if (typed[1] && !STEWARD_SCOPE_NOT_A_NAME.test(typed[1])) out.push(typed[1]);
  }
  return out;
}

// 否定动作没有点名具体资源，而是「其他都不要用」「any MCP except …」：它否定的是例外之外的其余部分。
function stewardScopeNegatesRest(tail, mcp) {
  const head = tail.match(STEWARD_SCOPE_REST);
  const rest = tail.slice(head[0].length);
  return (!head[1] || head[1].startsWith('mcp') === mcp) && (!rest || /^(?:除|except|other\s+than|apart\s+from|aside\s+from|besides|以外|之外)/.test(rest));
}

// 动作前面紧挨着的那段文字，是不是上一个肯定动作（用 / 必须用 / 只用 / use）的宾语：「重复记录用 ledger MCP 移除」里
// ledger 是「用」的宾语、不是「移除」提前的宾语 —— 当成提前的宾语会把用户要用的 ledger 排除掉。
function stewardScopeAfterPositive(actions, i) {
  const prev = actions[i - 1];
  return !!prev && !(prev.groups.neg || prev.groups.negEn || prev.groups.ban);
}

// 小句里被撤销说法直接管着的资源名（硬闸 2）：撤销词后面【只有】名字（「取消 other MCP」「Forget other MCP」），或撤销词
// 前面提前的宾语【只有】名字（「other MCP 省了吧」「但 other MCP 取消」）。不排除谁，只让这些名字不进必用。
function stewardScopeDropped(clause, actions, aliases, names, mcp) {
  const out = [];
  for (const m of clause.matchAll(STEWARD_SCOPE_DROP_ALL)) {
    let end = m.index + m[0].length;
    // 「放弃使用 other MCP」「forget about using other MCP」：紧跟的裸动词之后才是宾语。
    const verb = actions.find(a => a.index >= end);
    if (verb && !verb.groups.neg && !verb.groups.negEn && !verb.groups.ban && !clause.slice(end, verb.index).trim()) end = verb.index + verb[0].length;
    const object = clause.slice(end, actions.find(a => a.index >= end)?.index).trim()
      .replace(/[.。;!?]+$/, '').replace(/\s*[了啦吧哦呢啊]+$/, '');
    if (object) {
      out.push(...stewardScopeNameList(object, aliases, names, mcp));
      continue;
    }
    const before = actions.filter(a => a.index + a[0].length <= m.index);
    if (stewardScopeAfterPositive(before, before.length)) continue;
    const from = before.length ? before.at(-1).index + before.at(-1)[0].length : 0;
    out.push(...stewardScopeNameList(stewardScopeTopic(clause.slice(from, m.index)), aliases, names, mcp));
  }
  return out;
}

// 用户原话里的显式范围。required 只来自明确的义务标记，并已去掉与同一段话里的排除、仅限冲突的项，以及在任何带否定、
// 对比、例外标记的小句里被提到过的项（本段开头的两道硬闸）。
function stewardResourceMatch(rows, task, kind, fields) {
  const text = stewardScopeText(task);
  const required = new Set(), excluded = new Set(), only = new Set(), contested = new Set();
  const mcp = kind === 'mcpServers';
  const names = new Map();
  for (const row of rows) {
    for (const value of [row.id, fields(row)[0]]) {
      const alias = stewardScopeText(value).trim();
      if (!alias || alias.length > 100 || !text.includes(alias)) continue;
      if (!names.has(alias)) names.set(alias, new Set());
      names.get(alias).add(row.id);
    }
  }
  const aliases = [...names.keys()].sort((a, b) => b.length - a.length);
  const parse = tail => stewardScopeNames(tail, aliases, names, mcp);
  let none = false;
  for (const sentence of text.split(/(?<=[。;!?\n])|(?<=\.)(?=\s)/)) {
    const body = sentence.replace(/[\s.。;!?]+$/, '');
    // 先收这一句里的例外名单：「除 X 以外」「X 之外」「except X」。后置的「以外 / 之外」管着它前面连成一串的纯名字
    // （「ledger 和 other 以外都不要用」里两个都是例外）。
    const except = [];
    for (const m of body.matchAll(STEWARD_SCOPE_EXCEPT)) except.push(...parse(body.slice(m.index + m[0].length).split(/以外|之外|[,:：]/)[0]));
    for (const at of stewardScopeNameStarts(body, aliases)) {
      const chain = [];
      for (const part of body.slice(at).split(STEWARD_SCOPE_CONJUNCTION)) {
        const hit = stewardScopePart(part, aliases, names, mcp);
        if (!hit) break;
        chain.push(hit);
        if (hit.except) except.push(...chain);
        if (hit.except || stewardScopePredicate(hit.after).trim()) break;
      }
    }
    let negatesRest = false;
    // 逐个用法判断。「用 X 查询不要改数据」不否定 X；列举、二选一不设硬要求。NFKC 已把「，」「（）」归成「,」「()」；
    // 括号与两边带空格的破折号也分小句：「必须用 ledger MCP 和 other MCP（other MCP 禁用）」。
    const clauses = body.split(/,|[()[\]【】]|\s[-–—]+\s/);
    for (const [ci, clause] of clauses.entries()) {
      if (!STEWARD_SCOPE_QUESTION.test(sentence)) for (const id of stewardScopeSubjectProhibited(clause, aliases, names, mcp)) excluded.add(id);
      // 硬闸 2：带否定、对比、例外标记的小句里提到的资源，整段请求里都不推成必用。
      if (STEWARD_SCOPE_REJECT.test(clause)) for (const hit of stewardScopeMentions(clause, aliases, names, mcp)) contested.add(hit.id);
      // 「不用技能，也能做」：「也能 / 也可以」落在下一小句开头时同样是没必要，不是禁止。
      const notNeededNext = STEWARD_SCOPE_NOT_NEEDED_NEXT.test(clauses[ci + 1] || '');
      const actions = [...clause.matchAll(STEWARD_SCOPE_ACTION)];
      // 硬闸 2 的撤销说法：「…，取消 other MCP」「other MCP 省了吧」「Forget other MCP」。
      for (const id of stewardScopeDropped(clause, actions, aliases, names, mcp)) contested.add(id);
      for (const [i, action] of actions.entries()) {
        const g = action.groups;
        const mode = g.must || g.mustEn ? 'must' : g.neg || g.negEn ? 'neg' : g.ban ? 'ban' : g.only || g.onlyEn ? 'only' : '';
        if (!mode) continue;
        const before = clause.slice(0, action.index), after = clause.slice(action.index + action[0].length);
        if (STEWARD_SCOPE_HYPOTHETICAL.test(before)) continue;
        // 「要不要用」「能不能用」「用不用都行」「是否不用」「为什么不用」是问句、提议或无所谓，不是禁止。
        if (mode === 'neg' || mode === 'ban' ? STEWARD_SCOPE_DOUBLE_NEGATION.test(before) || STEWARD_SCOPE_NOT_NEEDED.test(after)
            || STEWARD_SCOPE_INTERROGATIVE_NEG.test(before) || STEWARD_SCOPE_WHY_NOT.test(before)
            || notNeededNext || (g.neg?.startsWith('不') && before.endsWith(g.neg[1]))
          : STEWARD_SCOPE_INTERROGATIVE.test(before) || STEWARD_SCOPE_NEGATED_MARKER.test(before) || /(?:可以用|还是|或|\bor\b)/.test(clause)) continue;
        // 硬闸 1 的前半：义务前面的否定、否认、撤销（「不要以为 / 别觉得 / Do not assume / Nobody said / 谁说 / Who says /
        // Forget the idea that / 忽略"…"」）连这个动作一起作废。
        if (mode === 'must' && (STEWARD_SCOPE_SOFT.test(body) || STEWARD_SCOPE_CLAUSE_SOFT.test(clause) || STEWARD_SCOPE_QUESTION.test(sentence)
          || STEWARD_SCOPE_REJECT.test(before) || STEWARD_SCOPE_DROP.test(before))) continue;
        const next = actions[i + 1]?.index;
        const tail = clause.slice(action.index + action[0].length, next).trim().replace(/[.。;!?]+$/, '');
        const spill = next === undefined ? '' : clause.slice(next).split(STEWARD_SCOPE_CONJUNCTION)[0].trim();
        if (mode === 'neg' || mode === 'ban') {
          // 报故障、请人排查时的「不能用 X 了」「can't use X anymore, please fix it」是描述，不排除（仍受硬闸 2 管：不推必用）。
          if (mode === 'neg' && STEWARD_SCOPE_CAPABILITY.test(action[0]) && STEWARD_SCOPE_FAULT.test(text)) continue;
          const object = tail.replace(/\s*[了啦吧哦呢啊]+$/, '');
          // 否定后面没有宾语时，看它前面（上一个动作之后）是不是提前的宾语：「ledger MCP 不要用」「MCP 都别用了」
          // 「但 other MCP 不用了」「Other MCP: do not use」。上一个动作是「用 / 必须用」时那段是它的宾语，不是提前的宾语：
          // 「重复记录用 ledger MCP 移除」「异常用 ledger MCP 排除」不排除 ledger。
          const topic = object || stewardScopeAfterPositive(actions, i) ? ''
            : stewardScopeTopic(clause.slice(i ? actions[i - 1].index + actions[i - 1][0].length : 0, action.index));
          const topicNames = stewardScopeNameList(topic, aliases, names, mcp);
          if (topicNames.length) {
            // 「X 不能用了」「X cannot be used」是在报故障，不当禁止（仍受硬闸 2 管：不推必用）。
            if (!STEWARD_SCOPE_CAPABILITY.test(action[0])) for (const id of topicNames) excluded.add(id);
            continue;
          }
          // 不带动词的禁止只收纯名字列举：「禁止 other MCP」「never other MCP」。
          if (mode === 'ban') {
            for (const id of stewardScopeNameList(object, aliases, names, mcp)) excluded.add(id);
            continue;
          }
          const group = object.match(STEWARD_SCOPE_GROUP) || topic.match(STEWARD_SCOPE_TOPIC_GROUP);
          if (group && group[1].startsWith('mcp') === mcp && !aliases.some(a => object.slice(group[0].length).startsWith(a))) {
            // 「除 X 以外不要用任何 MCP」由仅限范围接管，不是一个都不用。
            negatesRest = true;
            if (!except.length) none = true;
            continue;
          }
          // 「Don't use ledger MCP and other MCP must be used」：自带谓语的那一项不是被否定的宾语。
          // 「不要用 ledger 和 other 以外的 MCP」：例外的名字是仅限范围，不是被否定的宾语。
          const { objects: hits, prohibited, excepted } = stewardScopeObjects(object, spill, aliases, names, mcp);
          for (const hit of hits) excluded.add(hit.id);
          for (const id of prohibited) excluded.add(id);
          except.push(...excepted);
          if (!hits.length && (excepted.length || stewardScopeNegatesRest(object, mcp))) negatesRest = true;
          continue;
        }
        // 义务与仅限的宾语列举遇到自带禁止的项（「and the other MCP must not be used」）、对比（「而不是 ledger 和 crm」）或
        // 例外（「ledger MCP 和 crm MCP 以外的工具」「any MCP other than ledger MCP」）就停：被禁止、被比下去、被例外的名字
        // 记为排除，绝不当成义务或仅限的又一个宾语。宾语是「X 以外的那些」这种开放的一类时，列不出仅限名单。
        const { objects, prohibited, contrasted, excepted, open } = stewardScopeObjects(tail, spill, aliases, names, mcp);
        for (const id of [...prohibited, ...contrasted, ...excepted.map(hit => hit.id)]) excluded.add(id);
        for (const hit of objects) {
          // 兜底：这一句的例外名单里的名字绝不当义务或仅限。
          if (except.some(item => item.id === hit.id)) continue;
          if (mode === 'must') required.add(hit.id);
          if (!open && (mode === 'only' || /只|仅|only/.test(action[0]))) only.add(hit.id);
        }
      }
    }
    if (negatesRest) for (const hit of except) only.add(hit.id);
  }
  const candidates = rows.filter(row => !excluded.has(row.id) && row.available !== false);
  const ranked = stewardRankResources(candidates, text, fields);
  const top = ranked[0], second = ranked[1];
  // 描述只能帮助模型选候选。「项目」「几个文件」等字眼只在描述中命中时，不单独触发启用。
  const primary = top && new Set(retrievalTerms([top.id, fields(candidates[0])[0]].join(' ')));
  const strong = top && (top.matched.filter(term => primary.has(term)).length >= 2
    || top.matched[0] === top.id && top.id.length >= 3 && text.includes(top.id.toLowerCase()));
  const clear = strong && (!second || second.matched.length < top.matched.length);
  // 与同一段话里的排除、仅限、一个都不用冲突的推断必用项直接丢掉，不替用户制造冲突；在带否定、对比、例外标记的小句里
  // 被提到过的（硬闸 2）同样丢掉 —— 那句能不能被认成排除都一样。
  const allowed = id => !none && !excluded.has(id) && (!only.size || only.has(id)) && !contested.has(id);
  // 首选只是候选，但被否定、否认、撤销过的名字（「Do not assume you must use X」「Forget X」）也不推成首选。
  const suggested = clear && !STEWARD_SCOPE_NO_SUGGESTION.test(text) && !contested.has(top.id) ? top.id : '';
  return { required: [...required].filter(allowed), excluded, only, none, suggested };
}

StewardHooks.planResources = async function planResources(args, config, pick, selection) {
  const task = String(args.brief?.userText || args.question || '').slice(0, 4000).normalize('NFKC').toLowerCase().trim();
  if (!task) return;
  // 已指定的范围独立于必用项；不能用自动推荐覆盖显式空数组或用户的白名单。
  const registry = await loadSkillRegistry(stewardSkillWorkspace(pick, config), config);
  const skills = registry.filter(e => e.kind === 'skill');
  const inventory = await buildMcpConnectorInventory(config);
  const enabled = new Map(resolveExternalMcpServers(config).map(entry => [entry.id, entry]));
  const servers = inventory.map(s => ({ id: s.id, label: s.label, available: enabled.has(s.id) && config.bridgeExternalToolsToProvider !== false }));
  const skillMatch = stewardResourceMatch(skills, task, 'skills', e => [e.name, e.description]);
  const mcpMatch = stewardResourceMatch(servers, task, 'mcpServers', s => [s.label, (enabled.has(s.id) && cachedMcpToolNames(enabled.get(s.id)) || []).join(' ')]);
  for (const [key, match] of [['requiredSkills', skillMatch], ['requiredMcpServers', mcpMatch]]) {
    if (match.required.length) selection[key] = [...new Set([...(selection[key] || []), ...match.required])];
  }
  // 语言约束只能缩小作用域。模型额外指定了被排除的必用项时，交由创建前的冲突检查拒绝。
  const allowSkill = id => !skillMatch.none && !skillMatch.excluded.has(id) && (!skillMatch.only.size || skillMatch.only.has(id));
  if (selection.requiredSkills?.some(id => !allowSkill(id))) {
    return { fail: stewardFail('invalid_request', '必用技能与本次交办的限制冲突，请核对技能范围', { reason: 'skill_scope_conflict' }) };
  }
  // 新线程会继承常驻技能。遇到冲突先说明，不能为了单次交办修改用户的全局设置。
  const resident = (config.residentSkills || []).find(item => !allowSkill(item.id || item)
    && skills.some(row => row.available !== false && row.id === (item.id || item) && (!item.source || row.source === item.source || row.shadows?.source === item.source)));
  if (resident) return { fail: stewardFail('invalid_request', '本次交办排除了常驻技能，请先在设置中停用该技能或调整交办要求', {
    reason: 'skill_scope_conflict', skill: resident.id || resident,
  }) };
  if (selection.skills) selection.skills = selection.skills.filter(allowSkill);
  if (mcpMatch.none) selection.mcpServers = [];
  else if (mcpMatch.excluded.size || mcpMatch.only.size) {
    const base = selection.mcpServers || (mcpMatch.only.size ? [...mcpMatch.only] : [...enabled.keys()]);
    selection.mcpServers = base.filter(id => !mcpMatch.excluded.has(id) && (!mcpMatch.only.size || mcpMatch.only.has(id)));
  }
  if (!selection.skills && !selection.requiredSkills?.length && skillMatch.suggested && allowSkill(skillMatch.suggested)) selection.skills = [skillMatch.suggested];
  if (!selection.mcpServers && !selection.requiredMcpServers?.length && mcpMatch.suggested) selection.preferredMcpServers = [mcpMatch.suggested];
  return { registry };
};
