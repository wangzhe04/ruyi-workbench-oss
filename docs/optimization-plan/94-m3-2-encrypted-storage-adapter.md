# 94 · M3-2 加密存储适配：边界、开关与第一个数据族

更新：2026-10-24。状态：**M3-2 整体仍在进行中**（41 个必需族已接线 **38 个**，最新为管家收件箱、决策、任务事件和调度触发日志；当前进度见 §23，余 3 族）。起点提交 `c9234040`，分支 `codex/3.1-completion-plan`，应用版本仍为 `3.0.1`。本批**没有迁移任何用户数据**，也没有启用界面入口。

## 1. 本批交付

| 交付 | 位置 | 说明 |
|---|---|---|
| 工作数据主钥 | `app/src/01o-work-data-keys.js` | 独立于凭据库主钥的 32 字节 master，DPAPI CurrentUser 封装，`instanceId` 进 DPAPI entropy；只有显式启用流程（`ensure`）才创建 |
| 受管记录存储 | `app/src/01p-work-data-store.js` | 整件记录的读写适配层：开关关 = 与旧路径逐字节相同；开关开 = `WorkDataCrypto` v2 容器；容器解不开就抛错，绝不回落明文或空记录 |
| 首个数据族接线 | `app/src/02-session-store.js` `sessionScratchpadStore` | 会话草稿本（小 JSON、`cache:false`、旁车语义）改走适配层；键集与 `atomicWriteJson` 由调用方注入 |
| 开关 | `app/src/01-config.js`、`app/src/06k-config-patch.js` | `workDataEncryptionV1` 默认 `false`；管家配置分级钉成 `forbidden`；通用配置补丁 `POST /api/config` 显式拒绝它（409 `work_data.encryption_requires_setup`），M3-3 才有唯一的启用入口 |
| 清册登记 | `dev-harness/durable-state-inventory.js`、`dev-harness/encrypted-storage-freeze.js` | 新增 `<data>/work-data-key-v1.json`（第 70 个持久面）；冻结清册新增该族（excluded：它就是密钥信封本身）并记录 `adapterWired: session-scratchpad` |
| 单元测试 | `dev-harness/unit/work-data-store.test.js` | 10 项：关时与**真实** `atomicWriteJson` 逐字节一致 / 开时封印往返 / **异步 `enabled()`（生产形状）仍能解锁并封印** / 无钥拒写 / 坏密文硬失败 / 跨实例与跨族拒绝 / 明文仍可读且旧"坏=空"合同保留 / 读不建钥 / 通用配置补丁拒绝开关 / 接线结构锁 |

## 2. 适配层合同

`WorkDataStore.create({ file, purpose, schema, scopeId, recordId, keys, writeJson, enabled, prepare, defaultValue, onCorrupt })`

- **读**：文件不存在 → `defaultValue()`；明文 JSON 解析失败或形状不合 → 调 `onCorrupt` 并返回默认值（保住草稿本"坏文件当空 + 诊断"的既有合同）；`workData: 2` 容器 → 解锁并 `WorkDataCrypto.open`，认证失败/密钥不可用 → **抛错**，不返回空记录。
- **写**：开关关 → `writeJson(file, value)`，与旧 `DurableJsonStore` 逐字节一致（单测直接比对）；开关开 → 解不开就抛，解开了写 `{ workData: 2, …容器 }`。**写路径不创建密钥**。
- **绑定**：`purpose / schema / scopeId / recordId` 由族声明，`instanceId` 来自键集，`seq` 目前固定 1。没有外部锚点就**不承诺**抵抗"整盘换回旧快照"这类回滚（93 §5 的合同仍然成立）。
- **上限**：单条明文 ≤ `WorkDataCrypto.MAX_PLAINTEXT`（1 MiB）。NDJSON 追加日志（消息、provider 历史、干预日志）需要"逐记录独立认证"，留给 M3-2b，不在本批假装覆盖。
- **错误码**：`work_data_key.*`（disabled/absent/unavailable/decrypt_failed/unsupported）、`work_data.*`（binding/purpose/keyId/decrypt/envelope）、`work_data_store.corrupt|shape`。都带 `apiCode`，但没有预设 HTTP 状态码——本模块还没有路由消费方。

## 3. 键与生命周期

- **独立于凭据 master**：93 §4 冻结的两条生命周期不允许合并，所以工作数据有自己的 `<data>/work-data-key-v1.json`（DPAPI CurrentUser + entropy 绑 `instanceId`），凭据库文件一个字节都不动。
- **只在显式启用时创建**：`WorkDataKeys.ensure()` 只该被"用户打开开关"的流程调用（M3-3 的 UI / 本批的测试）。读、写、解密路径都不会建钥；开关关时 `unlock()` 直接 `disabled`。
- **丢了钥不丢密文**：解不开时原文件原地保留、读写都失败，不会把密文覆盖成明文；轮换、恢复包、关闭加密属 M3-3。
- **解锁缓存**：按 `instanceId` 缓存已解锁 master，`clear()` 会先 `fill(0)` 再丢引用。**`clear()` 目前还没有生产调用方**（退出/锁定路径未接），清零只在测试里被触发；这条留给 M3-3 的锁定与恢复接线。

## 4. 为什么先做草稿本

草稿本是清册里最"干净"的一族：每会话一个小 JSON、`cache:false`、本来就是"读失败当空、不阻断回合"的旁车，且不参与会话头/正文那条最难的写链。用它验证适配层的三个关键性质（关时字节不变、开时封印、坏密文不吞空），风险最低、可回退最好。

代价要说清楚：**会话头、消息正文、provider 历史、索引、记忆、队列、任务、日志、备份都还没接线**。在这些族接完之前，任何"会话/工作数据已加密"的说法都是假的。

## 5. 开关与体验

- 默认关闭；关闭时落盘字节与旧实现完全一致（单测逐字节比对），不创建任何新文件。
- 开关**没有专用接口、也没有界面**：通用配置补丁 `POST /api/config` 会显式 409 拒绝 `workDataEncryptionV1`，管家配置分级里是 `forbidden`。启用入口留给 M3-3 的本地设置流程——在此之前要打开只能手工编辑 `config.json`（本批测试就是这么做的）。
- 开关打开后，未迁移的明文记录仍然可读（写才封印）——这是迁移前的真实状态，不宣称"已加密"。
- 草稿本的"坏文件当空"合同对**明文**保留、对**密文**不保留：密文解不开时 `readSessionScratchpad` 仍回落空表，但 `updateSessionScratchpad` 会失败，避免用空表覆盖一份解不开的旧密文。

## 6. 验证

| 门 | 结果 |
|---|---|
| 
ode --test dev-harness/unit/work-data-store.test.js` | 10/10 通过 |
| 
ode --test dev-harness/unit/work-data-crypto.test.js` | 7/7 通过（M3-1 的测试未回归） |
| 完整单测 
ode --test "dev-harness/unit/*.test.js"` | 2588 项 / 2562 过 / 26 条件跳过 / **0 失败**（首轮并行跑时 `steward-queue-robustness` 的 Q3 计时用例抖红一次，单跑与整轮复跑都过，记为既有计时抖动） |
| 
ode dev-harness/run-all.js --fast` | 81 件全过（见下"首次失败"一条条修完后的复跑） |
| 依赖图 / facts / route / 清册 / 冻结清册 | 92 模块 647 边 1 SCC（**SCC 32 → 31**）；facts 557 e2e / 290 unit suite；清册 70 面；冻结清册 41 required / 29 excluded、`adapterWired=session-scratchpad`、`encryptionImplemented: false` |
| `syntax-gate` / `build --check` | 1136 文件 0 失败；产物新鲜、manifest 行区间自洽 |

**首次失败与处理（保留记录，不重写成一次过）**：

1. 新模块把依赖图 SCC 顶到 33（`01p → 01-config`、`02 → 01p`）。按仓库规矩把键集与原子写改成调用方注入，`01p` 不静态引用 `01-config`，并顺手修掉 `01p` 里局部名 `text` 误命中 `00-boot` 的假边。
2. `02 → 01j` 让 `01j` 进了大环，`01j` 里 `const path = require('node:path')` 的局部别名又假命中 `00-boot` 的 `path` → 改名 
odePath` 后 SCC 回到 31，并把静态门上限从 32 调到 31（只降不升）。
3. 清册登记行的 owner/anchor 一度指向 `01p`，而键文件实际在 `02` 构造 → 清册校验报 stale anchor，改到 `02-session-store.js`。
4. `process-safety` 的"使用 killOwnTree 的文件数"从 345 变 346（M3-1b 的基线件），按门的要求回来改数并写明原因。
5. `steward-config-tier` 要求默认表里每个键都有显式分级：`workDataEncryptionV1` 判为 `forbidden`（改存储格式与密钥生命周期不是管家能远程翻的开关）。
6. 单测首轮 4 项失败：跨 realm 的 `deepStrictEqual`（vm 对象原型不同）与一处过严的 `corrupts` 断言，改按 JSON 形状比较后通过。

## 7. 残留风险与下一批

- **1/41**：清册里 41 个"必须加密"族只有草稿本接线。会话头/正文/索引/记忆/队列/任务/日志/备份全部未接，不得声称已加密。
- 没有迁移器、没有启用 UI、没有轮换、没有恢复包、没有"关闭加密"的反向迁移（M3-3）。
- `seq` 固定 1 且没有外部锚点：不抵抗整盘回滚，也不抵抗"把旧密文换回来但认证仍然成立"（认证只能证明它属于本实例/本族/本记录）。
- NDJSON 追加（消息与 provider 历史）需要逐记录独立认证与序号绑定，M3-2b 设计；附件需要分块与认证清单，属于附件批。
- 一次性的 `workDataKeys` 建在 `02-session-store` 顶层：它只构造对象、不读盘，但意味着"启用开关"的最终入口仍要等 M3-3 的 UI 调用 `ensure()`。
- **没有封印态的产品级 e2e**：`session-scratchpad.e2e.js` 目前只在开关关闭下跑（开关不能被 HTTP 打开、`ensure()` 也没有入口），封印路径由单测覆盖；等 M3-3 提供启用入口后再补一条开态 e2e。
- 下一批：M3-2b —— 会话头（整件 JSON）+ messages/provider（NDJSON 逐记录）+ 会话索引/搜索索引；再接 M3-2c（记忆、队列、任务族）。

## 8. 独立审查记录（2026-10-22）

审查方式：独立子代理（worker、exec 档、57 次工具调用、DeepSeek `deepseek-flash`），在工作树冻结后审查，并自己用真实 DPAPI 复刻了生产接线形状。原始结论：**需修复**——1 项阻塞 + 1 项重要 + 3 项次要。

| 编号 | 严重度 | 问题 | 处理 |
|---|---|---|---|
| C1 | **阻塞** | `01o` 的 `enabled()` 写成 `return host.enabled() === true`，没有 `await`；生产接线 `02` 传的是 `readConfig().then(...)` 的 Promise，恒不等于 `true` → 开关永远关着、`ensure()` 建不出钥、开开关后草稿本写入全废。8 项单测没抓到是因为 stub 是同步布尔 | 改为 `(await host.enabled()) === true`；测试改用**异步** `enabled` 复刻生产形状，并新增"异步 enabled 仍能解锁并封印"回归 |
| C2 | 重要 | doc 94 §5 写"只从配置文件读，没有路由"，但 `POST /api/config` 的通用补丁能把 `workDataEncryptionV1` 打开 | `06k-config-patch.js` 显式拒绝该键（409 `work_data.encryption_requires_setup`），并加单测；doc §5 改成"没有专用接口/界面，通用补丁拒绝，M3-3 才有启用入口" |
| C3 | 次要 | `WorkDataKeys.clear()` 没有生产调用方，解锁后的 master 在进程内常驻 | doc §3 明写"清零待 M3-3 锁定/恢复接线"，不声称已生效 |
| C4 | 次要 | 密文读失败与"本来没有草稿"在下游不可区分 | `readSessionScratchpad` 对 `work_data*` 错误记一条 `session_scratchpad_unreadable` 诊断；仍回落空表（写侧会失败，不会覆盖密文） |
| C5 | 次要 | 单测的"逐字节一致"比的是本地 stub，不是真实 `atomicWriteJson` | 改为从 `server.js` 取真实 `atomicWriteJson`，并与同对象的一次参考写逐字节比对（另核：真实 writer 不追加尾换行，`payload = JSON.stringify(value, null, 2)`） |

审查者复核通过、未改动的点：主钥与凭据库完全独立（只写 `<data>/work-data-key-v1.json`）、DPAPI entropy 绑 `instanceId`、三处失败路径都 `fill(0)`、错误码不含路径或密钥、关时字节与旧实现一致、无钥写入硬拒、坏密文不吞空、草稿本只有一处读写路径、删除会话同删旁车（e2e D0–D2）、管家分级 forbidden 真实生效、零新依赖、依赖图 647 边 / SCC 31、`build --check` 与 `syntax-gate` 通过、doc 未把迁移/UI 写成已完成。

修复后复跑：`work-data-store` 10/10、`work-data-crypto` 7/7、完整单测 2588/2562/26 跳过/0 失败（首轮 Q3 计时抖动一次，复跑通过）、`fast` 静态 81 件全过、`session-scratchpad.e2e` 全过、`syntax-gate` 1136 文件、`build --check` 新鲜、依赖图 `--check` 通过。

## 9. M3-2b：会话头接线（已验）

会话头是第一个"整件 JSON、被大量路径读取"的族，也是 M3-2 里风险最高的一刀，所以单独成批。

**唯一读写口**（`02-session-store.js`）：`sessionHeadStore(id)` → `WorkDataStore.createText`，配套 `readSessionHeadText(id)` / `writeSessionHead(id, payload)`。02 内共 **12 处读写调用点**，其中 **7 处是删掉的旧直读/直写**：

- `loadSession` 的头读取、`saveSession` 的头写入与 `mergeMissionFromDisk` / `diskTurnSeq` 守卫读；
- 索引扫描（重建与 
oteSessionIndexBadHead`）—— 开关开时先解密再判「好头/坏头」，否则密文会被误判成坏头、整库会话从列表消失；
- `readSessionHeadResilient`（`/api/status`、`/api/models`、mission 头读）、`readSessionChangesWithMeta`、`bumpMissionChangeSeq` 的头改写、`journalResolveTurnSeq`、标题覆盖读取。

**三条新合同**：

1. **开关只控制写**。读一个已封的头不需要开关打开；`WorkDataKeys.unlock()` 不再检查开关（创建仍由 `ensure()` 把关）。否则用户一关开关，所有已加密会话立刻读不出来。
2. **ENOENT 照旧冒泡**。`createText.read()` 不把"文件不存在"吞成 null —— `readSessionHeadResilient` 的瞬时锁重试（5/15/25/35ms 退避）和 `loadSession` 的"读不到 = 会话不存在"判据都建立在 ENOENT 上，吞掉它会退化成"看起来没有这个会话"。
3. **解不开的密文必须冒泡**。`loadSession` 对 `work_data*` 错误直接抛出（不是返回 null、不是当坏文件改名 `.corrupt`）；`readSessionHeadResilient` 这类只读路由仍按原有契约返回 null。缺钥的用户提示归 M3-3。

**验证**（`dev-harness/unit/work-data-session-head.test.js`，用**真实 DPAPI** 与真实 `createSession/saveSession/loadSession`）：

- 开关关：头文件是旧字节（含标题明文），没有任何密钥文件；
- 开关开：头是 `workData: 2` 容器，标题与消息正文都不在文件里，`loadSession` 仍能读回；把容器拷成另一个 session id 必须解不开；
- 开关关回去：已封的头仍然可读（写才受开关控制）；
- 篡改密文或移走密钥信封：`loadSession` / 读口**报错**，恢复密钥后数据仍在、可读。

完整单测 2592 项 / 2566 过 / 26 跳过 / 0 失败；`session-head-read` 的瞬时重试与隔离用例全过；`session-scratchpad`、`checkpoint-visibility`、`session-get-etag` 三件 e2e 全过。

**还没接的**（都不损坏数据，但开关打开后会降级，属 M3-2c）：

- 消息与 provider 正文仍是明文 NDJSON；会话索引/搜索索引仍未接线。
- **6 处非 02 的派生读点仍按明文读会话头**：`06-provider-engine.js`（孤儿驱动重置）、`13-http-router.js`（`resetOrphanedMissionDrivers`）、`13d-core-domain-routes.js`（`sessionEnvelopeStamp`）、`13e-pretender-index.js`、`13i-steward-inbox.js`、`13j-steward-tool-base.js`。开关打开时它们读到容器对象，表现为"读不到 → 返回 null / 跳过"（例如孤儿驱动不再被重置、信封戳为空），不会写坏文件、也不会把密文改名 `.corrupt`。

因此**41 个必需族里现在接了 2 个**（会话头、草稿本），不能说"会话已加密"。

**手工打开开关的后果**：本批没有启用流程，直接改 `config.json` 把 `workDataEncryptionV1` 置 true 而没有密钥信封时，会话头读写会以 `work_data_key.absent` 失败（安全方向正确：不静默降级明文），恢复办法是走 M3-3 的启用流程或手工删除该开关。

## 10. M3-2b 独立审查记录（2026-10-22）

审查方式：独立子代理（worker、exec 档、126 次工具调用、DeepSeek `deepseek-flash`），工作树冻结后审查，自己跑了 4 组命令。结论：**需修复**（1 项待定判定 + 1 项重要 + 2 项次要），主体读写契约复核通过。

| 编号 | 严重度 | 问题 | 处理 |
|---|---|---|---|
| D1 | 待定→排除 | 复审时 `session-get-etag.e2e.js` 两次 exit 1 且日志无判定行，与本批"三件 e2e 全过"的说法冲突 | 主会话连跑 5 次全部 `ALL PASS`（exit 0，含判定行）；该件不在 `run-all` 的 flaky 桶里，复审那两次是它自己在多个 shell 里并行跑 e2e 的环境产物。文档改为如实记录"5 次全过 + 复审两次未复现" |
| D2 | 重要 | 02 之外还有 6 处**派生读点**按明文读会话头（`06-provider-engine`、`13-http-router` 的 `resetOrphanedMissionDrivers`、`13d` 的 `sessionEnvelopeStamp`、`13e-pretender-index`、`13i-steward-inbox`、`13j-steward-tool-base`）：开关打开时读到容器对象，表现为"读不到 → null/跳过"，不损坏数据但功能降级 | §9 明确列出这 6 处、说明降级形态与"不写坏文件、不改名 .corrupt"的边界，并归到 M3-2c（92 队列表同步），不再让人误以为会话头所有读路径都已接线 |
| D3 | 次要 | §9 写"替换了 11 处"，实测口径不符（02 内读写调用点 12 处、删掉的旧直读/直写 7 处） | 改成这两个可复核的数 |
| D4 | 次要 | "手工置 true 但无密钥信封"的后果没写 | §9 补明 `work_data_key.absent` 与恢复方式 |

复审复核通过、未改动的点：开关关时头字节与旧路径一致（字符串交给 `atomicWriteJson` 直接落盘）；密文错误全部走 `fail('corrupt')`，没有 `return null`、没有 `.corrupt` 改名；ENOENT 未被吞，`readSessionHeadResilient` 的退避重试与 `loadSession` 的"不存在"判据仍成立；空/非 JSON 头文件按旧契约原样返回；`workData≠2` 的容器对象当损坏处理；未启用用户拿不到密钥材料；`01n` 的 recordId 字符类本来就允许 `-`（本批只加注释）；`13d`/`13j`/`06` 的调用形态会安全降级。

## 11. M3-2c：逐记录格式冻结与派生读点接线（本批范围）

会话头接完之后，94 §9 列出的两件遗留是：正文 NDJSON（消息与 provider 历史）仍是明文，以及 6 处非 02 的派生读点仍按明文读头。本批只做了**可控的那一半**。

### 11.1 逐记录格式已冻结（`01q-work-data-records.js`）

每行一条独立认证的记录：`{"w":2,"e":<WorkDataCrypto v2 容器>}`，绑定 `purpose=session`、`instanceId`、`scopeId=会话 id`、`recordId=<kind>:<ordinal>`、`seq=ordinal`，`kind` 只能是 `messages` / `provider`。这组绑定让下面每一种"读错位置"都失败，而不是被当成内容：

- 行被**调换 / 复制 / 中间挖空**（ordinal 对不上）→ `ordinal_mismatch`；
- 整行**搬到另一条会话**或另一个 kind → `authenticate_failed`；
- 换一个实例/密钥，或**改一个密文字节** → `authenticate_failed`；
- 同一份正文里**混进明文行**、空行、未知版本 → `corrupt` / `format_unsupported`。

两条边界要写清：① 正文行**不得为空**（内部空行视为损坏，`encodeLine` 也拒绝空文本）；② **尾部整行截断检测不到**——AAD 里没有总行数，"行 0..k 的前缀"仍然是可验证的合法块。能拦住的是调换、复制、中间挖空；截断防线在调用方（正文的字节级截断规则），这正是 §11.3 把"字节级截断"列为不接正文的原因之一。

纯模块、不碰文件；6 项单测覆盖上述全部反面（`work-data-records.test.js`）。**这一层故意还没有接进正文快路径**，原因见 11.3。

### 11.2 6 处派生读点已接到唯一解密读口

| 文件 | 用途 | 改法 |
|---|---|---|
| `06-provider-engine.js` | 扫描活引擎转录（孤儿驱动回收） | 逐文件改走 `readSessionHeadResilient(id)` |
| `13-http-router.js` | `resetOrphanedMissionDrivers` 的关键词预筛 | 改走 `readSessionHeadText(id)`（先解密再做 `until-done` 判定） |
| `13d-core-domain-routes.js` | `sessionEnvelopeStamp`（条件 GET 的 ETag） | 头哈希改为哈希**解密后**的文本（同一内容换随机 nonce 不再让 ETag 抖动） |
| `13e-pretender-index.js` | 看板投影 | 改走 `readSessionHeadResilient(sid)` |
| `13i-steward-inbox.js` | `stewardReadTurnHead` | 改走 `readSessionHeadResilient(sessionId)` |
| `13j-steward-tool-base.js` | 管家读会话权限档 | 改走 `readSessionHeadResilient(sid)` + 原有内存覆盖 |

开关打开时这 6 处**能正常解密**了；但它们的容错语义原样保留：`readSessionHeadResilient` 只对瞬时错误（ENOENT/EPERM/EBUSY/EACCES）退避重试，其余错误（**包括缺钥与解不开的密文**）一律 `return null`；`loadSession` 那条权威装载路径仍然抛出。也就是说：**能解密时不再降级；缺钥/密文损坏仍按既有容错返回 null 或跳过**，排障时会被伪装成"会话不存在"。缺钥的用户可见提示归 M3-3——这条边界不藏，也不假装已经做到"永远冒泡"。

### 11.3 正文 NDJSON 为什么还留着明文

正文这条链比头难得多，硬塞逐记录加密会同时踩四个雷：

1. **行哈希是前缀判据**：`sessionLineHash` 对**行原文**算 sha1，用来判断"调用方手里的消息是盘上正文的严格前缀"（并发写者补齐、陈旧副本 rebase）。随机 nonce 让同一条内容每次重写都换字节，前缀判定会失效——必须先解码成明文再哈希。
2. **字节级截断**：撕裂尾行按**字节偏移**截断（`lineEndBytes`、`truncateSessionBody(file, len)`），密文边界与明文不一致，截断点要重算。
3. **崩溃窗口**：快路径 append、慢路径整份重写 + 删 `.prevbody` 快照、头后提交，各有自己的崩溃语义；逐记录解码要在这三条路径上都成立。
4. **性能**：装载是热路径（基线里会话首读 p50 8–10 ms、搜索首查约 800 ms），每行一次 AEAD 解码会把成本乘上行数。

所以正确顺序是**先写故障注入用例**（追加中途崩溃、撕裂尾、慢路径重写中断、并发写者、解密失败不回退明文），再接线快路径。本批只冻格式，不接线。

### 11.4 状态与验证

- 清册 41 个"必须加密"族里，本批（M3-2c）当时接线 2 个（会话头、草稿本）；M3-2c-2 之后是 4 个（另加 messages/provider 正文）。索引族与其余数据族仍明文，不能说"会话已加密"。
- 派生读点 6/6 已接：开关打开时它们能解密；缺钥/密文损坏仍按既有容错返回 null 或跳过（`loadSession` 那条权威路径才抛），缺钥提示归 M3-3。
- 本批验证：`work-data-records` 6/6；完整单测 2603 项 / 2577 过 / 26 跳过 / 0 失败；`session-get-etag`、`checkpoint-visibility`、`steward-conversation`、`interventions-pool`、`mission-index-late-materialize`、`autonomy-durability` 六件 e2e 全过；依赖图 93 模块 649 边、SCC 仍 31（01q 在环外）；facts 557 e2e / 294 unit suite。
## 12. M3-2c-2：正文 NDJSON 接线（已验）

上一节留下的正文快路径这一批接上了。四个雷逐个处理：

| 雷 | 处理 |
|---|---|
| 行哈希是前缀判据 | `readSessionBodyFile` **逐行解码**：行是 01q 记录才解密，明文行原样通过；`lines[]`、`entries[]`、后续的行哈希/前缀比较/JSON 解析全部拿到明文 |
| 字节级截断 | 截断仍按**盘上字节偏移**做（`lineEndBytes` 来自编码后的字节），撕裂尾行照样截到记录边界 —— 单测实测：加密正文追加半行后，`loadSession` 把文件截回最后一个完整记录 |
| 崩溃窗口 | 快路径 append 用「记录数 + 本批偏移」算序号；慢路径整份重写从 0 重编号。写侧失败=抛错（不写半份），`.prevbody` 回滚路径原样 |
| 性能 | 只在**该行是记录**时才解密（`isEncodedLine` 先判），密钥只解锁一次；关开关时零开销 |

三条新合同：

1. **缺钥/解不开 ≠ 坏文件**：`readSessionBodyFile` 返回 `{ locked: true, code }`，`loadSession` 抛 `work_data.body_locked`（503）。绝不走 `bodyBad()` 那条把正文与头一起改名 `.corrupt` 的路径——否则密钥回来数据也没了。
2. **混合正文合法**：开关关时写的明文行与开关打开后追加的加密行可以共存（读侧逐行判定），全量重写时整份重编号。反向迁移归 M3-3。
3. **增量戳的字节优化自动退让**：omit-provider 视图里的 `{buf,lineEndBytes}` 只在 `!body.encoded` 时提供；加密正文退回逐条序列化算戳，结果仍是同一个 sha1 输入。

验证：`work-data-session-body` 6 项（真实 DPAPI + 真实 createSession/saveSession/loadSession）——关时明文逐行、开时逐行封且追加序号连续、撕裂尾截断、缺钥硬错且不产生 `.corrupt`、启用前正文仍可读、编辑后整份重写从 0 重编号。清册 `adapterWired` 现在是 `session-head`、`session-messages`、`session-provider`、`session-scratchpad`（**4/41**）。

**仍未接**：会话索引/搜索索引族（`session-index`、`session-search-index`、`pretender-index`），记忆/队列/任务/日志/备份族，以及附件与媒体派生件；没有迁移器与启用 UI（M3-3）。
## 13. 全面代码审查（M3-1a → M3-2c-2，三路并行）

用户在 M3-2 收尾时要求"全面检查 code review"。三路独立子代理（DeepSeek `deepseek-flash`、exec 档、并行，204 次工具调用）分别从**密码学与存储**、**数据完整性与默认行为**、**仓库约束与文档真实性**审同一段分支（`origin/codex/3.1-completion-plan..HEAD` + 未提交改动）。

**A 路（密码学）结论：底座无绕过。** 实测确认：HKDF 的 purpose+generation 双维隔离；AAD 任一字段变化 → binding_mismatch；容器键集合逐字比对挡住原型注入；数组/null/NaN/超大 seq/非法 recordId 全部拒绝；真实会话 id（含 steward 形态）不会意外不合法；缺钥/坏钥/错位置一律硬抛，不乱隔离。发现：

| 编号 | 严重度 | 问题 | 处理 |
|---|---|---|---|
| A1 | 重要 | `locked` 没进三处正文完备性守卫（`whole()`、omit-provider 视图、`rebaseStaleSessionBody`），lock 态对象没有 `entries` → TypeError（换钥/换实例后保存会炸） | 三处都加 `!body.locked`：保存回落慢路径、只读路径返回 null、`loadSession` 如实报 `work_data.body_locked` |
| A2 | 重要 | 快路径 append 的起始序号只信内存 `record.count`，盘上被别的写者追加过就会撞序号，且一旦错位该正文永久不可读 | 加密态下 append 前比对两个正文的文件戳，不符即降级慢路径（全量重写 + 重编号） |
| A3 | 次要 | `01p` 把容器自带的 `instanceId` 回填给 `open`，该项校验恒真 | 改为从键集取 `instance()`；`seq` 仍固定 1（无外部锚点，M3-3 再收紧） |
| A4 | 次要 | `clear()` 无调用点，解锁后的 master 常驻 | `ensure()` 换代前先 `clear()`；关闭/轮换流程仍归 M3-3 |
| A5 | 次要 | `unlock()` 返回缓存本体，调用方清零会毁掉缓存 | 返回副本 |
| A6 | 次要 | 无法识别正文目标时返回 `corrupt` → 会被改名 `.corrupt` | 改返回 `locked`（配置问题不是坏文件） |
| A7 | 次要 | `decodeBody` 是死导出且语义与 02 的逐行读法相反（拒绝混合正文） | 保留为"严格整块校验器"，头注写明产品走逐行、混合正文合法 |

**B 路（默认行为）结论：开关关闭路径与旧实现字节/语义等价**（头写、正文写、读侧恒等映射、崩溃语义、配置面、i18n、01j 改名均核过）。发现：

| 编号 | 严重度 | 问题 | 处理 |
|---|---|---|---|
| B1 | 中 | `createText.write` 在开关判断**之前**就套 1 MiB 上限 → 关闭态下 >1 MiB 的会话头从"能存"变成"存不了"（读得进写不回） | 上限移进加密分支；读侧判据统一改为字节长度 |
| B2 | 中 | 开关单向棘轮：任何一次配置补丁提到该键都 409，连关闭都不行 | 只拒绝 `true`（开启），关闭放行 |
| B3 | 中 | 正文写裸 `await readConfig()`，配置读失败会让保存整体失败 | 改为 `.catch(() => null)` → 视为关闭 |
| B4 | 低 | 读侧按字符、写侧按字节判 1 MiB | 统一字节 |
| B5 | 低-中 | 草稿本读失败（含解不开）会以裸抛落成 500 | 包装成 `session.scratchpad_unreadable`（503） |
| B6 | 低 | 列表侧把锁定会话 `catch → null`，表现为"消失" | 记为 M3-3 的可见性工作，未在本批改 |
| B7 | 低 | 历史上被写过非法 UTF-8 的头，升级后首次 ETag 会变一次 | 接受（一次性缓存失配） |

**C 路（约束与文档）结论：硬约束与全部门禁通过**（只改 app/src 后重建、零新依赖、生成物重算、SCC 31、语法/构建/依赖图/facts 门全绿）。发现主要是文档读数滞后与一个提交卫生陷阱：

| 编号 | 严重度 | 问题 | 处理 |
|---|---|---|---|
| C1 | 高·阻断 | 新增的 `work-data-session-body.test.js` 未跟踪，而 facts/README 已按 295 suite 计数 → 只提交 facts 会留下缺口 | 本批一并 `git add` |
| C2–C5 | 中/低 | 94 头部仍写 2/41、92 仍写"11 处替换"与旧单测计数、01q 头注仍说"未接线" | 全部按实测回填（4/41、12 处调用点/删 7 处、10 项、2588/2562、01q 注释改写） |

修复后复跑：`work-data-store`(10) + `work-data-session-head`(4) + `work-data-session-body`(6) + `work-data-records`(6) 共 **26/26**；完整单测、`fast` 静态、`syntax-gate`、`build --check`、依赖图与 facts 门见提交说明。**未改**：压缩阈值、provider 配置、索引族与其余数据族的接线、任何用户数据。

## 14. M3-2d：整文件 JSON 适配机制 + 逐族接线配方

M3-2d 的目标是把"其余 36 个必需族"从人工研判变成机械接线。本批先交机制与第一个族，并把每个族归到四种形态之一，后续按表推进。

### 14.1 四类形态与对应适配器

| 形态 | 适配器 | 判据 | 已接 |
|---|---|---|---|
| 整文件 JSON（单条记录） | `WorkDataStore.createJson` | 一个文件一条记录，写入走 `atomicWriteJson` | voice-lexicon |
| 整文件文本（自定义序列化） | `WorkDataStore.createText` | 写入是字符串（会话头） | session-head |
| 逐记录追加（NDJSON） | `WorkDataRecords` + 手写编解码 | append-only、行哈希/戳、字节截断 | session-messages、session-provider；会话草稿本用 `create`（小 JSON） |
| 外部/派生 | 不接 | 外部 CLI 状态、可重建缓存、纯数字记账 | 见清册 29 个 excluded |

`createJson` 的 prepare 管线与 `DurableJsonStore` 完全同序（形状 → schema → sanitize → 盖 schema → capacity → validate），所以"什么算合法记录"不变；`capacity` 在 01p 内本地实现，避免把模块拖进 01-config 的依赖环。

### 14.2 单族接线配方（约 8 行）

1. 把 `DurableJsonStore.create({...})`（或等价的 read/write 助手）换成 `WorkDataStore.createJson({...})`，**原样保留** id/file/schemaVersion/defaultValue/sanitize/validate/capacity/onCorrupt；
2. 补四个加密字段：`purpose`（用 93 的 11 个冻结用途之一）、`scopeId`（全局用 `global`，按会话的用会话 id）、`recordId`（族内稳定键，如 `voice-lexicon`）；
3. 键集二选一：本模块在 02 之前就装载 → 直接 `keys: workDataKeys`；否则 → `keys: { unlock: () => WorkDataStore.requireKeys().unlock(), instance: () => WorkDataStore.requireKeys().instance() }`（未填充时报 `work_data_store.not_initialised`，不是 TypeError）；再补 `writeJson: atomicWriteJson` + `quarantine`（与原 store 一致）；
4. `enabled: () => readConfig().then(c => c.workDataEncryptionV1 === true)`；配置读取失败必须冒泡，不能当作关闭（见 §15 H2/M2）；
5. 跑该族自己的单测，确认开关关闭时字节不变；再加一条"打开后封印 + 读回 + 缺钥拒写"的用例（可抄 `voice-lexicon-work-data.test.js`）；
6. 在清册生成器的 `ADAPTER_WIRED` 里加这个 id。

**为什么用 `WorkDataHooks`**：`workDataKeys` 住在 02-session-store（已在大 SCC 内）。让 05/06/08/10/13 静态引用它会新增环边并把模块拖进 SCC；01p 只依赖 01n，把钩子放 01p、由 02 在装载时填充，既能拿到键集，又保持 SCC = 31。

### 14.3 状态矩阵（41 required）

已接（10）：session-head、session-messages、session-provider、session-scratchpad、voice-lexicon、memory-usage、steward-cursor、engine-transcript-index、steward-memory、agent-instructions-import。

按机制分组待接（36）：

- **整文件 JSON / 单条（先用 createJson，最机械）**：`memory-relations`、`memory-proposals`、`steward-decisions`、`proxy-models-cache`（同步读路径，需先改异步）、`scheduler-tasks`（读状态机：ENOENT/瞬时重试/损坏隔离三个分支必须逐条保留，单独一批）、`personal-workflows`、`external-bots`（自带 strict 校验链）、`steward-visits`。
- **按会话/按 id 的分文件 JSON（`create` + per-record 的 recordId）**：`session-index`、`session-v1-backup`、`journal-index`、`journal-reverts`、`mission-container`、`memory-body`、`memory-meta`、`agent-run-snapshot`、`playbooks`、`skill-import-record`、`migration-skill-backups`、`scheduler-fires`（NDJSON 触发台账，需先转记录格式）。
- **NDJSON（要逐记录 + 行哈希/戳同款改造）**：`steward-inbox`、`agent-run-events`、`background-job-ledger`、`journal-history`（gzip，需分块方案）、`session-interventions`（会话命令台账）、`session-changes`（会话变更审计）——这两族与会话正文同构（append-only + 行戳），批次归 `sessions`。
- **索引/搜索族（要先定覆盖率语义）**：`session-search-index`、`pretender-index`、`web-cache`、`audit-log`、`migration-log`。

### 14.4 本批验证

`voice-lexicon-work-data` 4 项（真实 DPAPI）：开关关时与旧 `DurableJsonStore` 逐字节一致的 pretty JSON、开时封印且读回、关回开关仍可读且新写回明文、缺钥写入硬拒且不回落明文。清册 `adapterWired` 现为 5 项；依赖图 SCC 仍 31（钩子生效）。

**M3-2 尚未完成**：36 个族仍明文，索引族语义未定，M3-3（首次迁移、关闭加密、恢复包、启用 UI）未开始。本批不声称"M3-2 完成"。

## 15. M3-2d 三路审查记录（2026-10-22）

三路独立子代理（crypto / drift / docs，exec 档，DeepSeek `deepseek-flash`）审最新一批。**drift 路抓到两个 HIGH，都是真实的数据安全问题，已修并加回归**：

| 编号 | 严重度 | 问题 | 处理 |
|---|---|---|---|
| H1 | **高** | `voiceLexiconRead` 把所有错误（含解密失败/缺钥）都吞成空词表，紧接着的 `voiceLexiconUpdate` 会拿空表把密文覆盖掉——探针实测永久丢数据 | 读侧只对**明文坏文件**沿用旧契约；加密类错误记 `voice_lexicon_unreadable` 并抛出。新增 `voiceLexiconReadStrict()` 专供写链：读不出来就不写（`voice.lexicon_unreadable` 503）。回归：`voice-lexicon-tamper.test.js`（篡改 keyId 后读抛错、写拒绝、文件逐字节不变） |
| H2 | **高** | 开关关闭（或配置读不出来）时，写入会把**已封的容器重写成明文**——静默降级，违反 93 §4 | 所有写路径先过 `guardWrite`：目标已是容器且开关非 true → `work_data_store.downgrade_refused`；开关读不出来 → `switch_unavailable`（未知不等于关闭）。回归：`voice-lexicon-work-data` 的"关闭开关后写入被拒且文件不变" |
| M1 | 中 | 密封记录认证失败既没有 `.corrupt`（有意不隔离）也没有事件，坏读看起来像"空" | 由 H1 一并解决：加密类错误一律抛出并记事件；`.corrupt` 保持不生成（改名密文更糟） |
| M2 | 中 | `enabled()` 的 `.catch(() => false)` 把"读配置失败"当"关闭"，正是 H2 的降级入口 | 改为 `sealing(host)`：抛 → `switch_unavailable` |
| M3 | 中 | `work_data_store.*` 没有 `statusCode`，路由落成 500 | 形状/校验类 400，其余 503 |
| M4 | 中 | `create` 写侧没有大小上限、读侧按字符比较 | 统一字节上限（1 MiB），写侧在密封前检查 |
| M5 | 中 | 写路径不建目录（旧 DurableJsonStore 写链会建） | `guardWrite` 里 `mkdir -p` |
| M6 | 低 | 每次坏读都复制 `.corrupt` 并重复记事件 | 副本按大小去重、诊断每个 store 生命周期只记一次 |
| M7 | 低 | `Hooks.keys` 未填时是 TypeError | `requireKeys()` → `work_data_store.not_initialised`；宿主自带 `keys` 时优先用它（`keysFor`） |
| M8 | 低 | 05/04j 注释仍写"DurableJsonStore 缓存" | 已改 |
| M9 | 低 | 清册 voice-lexicon 行的写路径描述陈旧 | 已改（03 号清册随生成器重算） |
| C1–C3 | 中/低 | 94 §14.3 漏了 `session-interventions`/`session-changes`（写 36 实际列 34）、配方里写错钩子符号、93/92 仍按 69 面叙述 | 全部回填；历史数字加"当时/今"标注 |

审查者实测：`voice-lexicon-work-data`（含 H2 回归）、`voice-lexicon-tamper`（H1 回归）、`work-data-store`、`work-data-session-head/body`、`work-data-records` 共 39 项全过；`facts`/`graph`/`freeze`/`syntax`/`build` 门全绿。

**未完成（不在本批声称完成）**：剩余 36 个必需族仍按 §14.3 分组待接（会话索引/搜索索引/pretender 索引要先定覆盖率语义；NDJSON 族要逐记录改造；`journal-history` 是 gzip 需要分块方案）；M3-3（首次迁移、关闭加密的反向迁移、恢复包、启用 UI）未开始。

### 14.5 批次 3 的取舍（stage review 之后）

- **账本的 schema 槽指向已有键**：`engine-transcripts.json` 旧格式是 `{version, known}`，适配器原本会无条件再加一个 `"schema":1`，让开关关闭时的字节比旧实现多 15 字节（stage review Q3 实测）。现在 `createJson` 支持 `schemaKey`，该族用 `version` 当 schema 键，字节恢复一致；新用例直接比对整份文件文本，不再只 `JSON.parse` 后看字段。
- **账本解不开 = 本进程内冻结写入**：`engineTranscriptLedgerLoad` 遇到 `work_data*` 错误时置 `engineTranscriptLedgerFrozen`，后续 `engineTranscriptLedgerSave` 直接返回。取舍是"宁可让账本停止增长，也绝不用空账本覆盖解不开的密文"；账本丢失只会让清理器"不碰不认识的转录"（保守方向）。唯一生产调用点是 `saveSession` 里的 fire-and-forget（`.catch(() => {})`），不会连带会话保存。
- **管家记忆读失败分两类**：只读召回类调用点（`13k`、`13o`）本来就 `.catch(() => ({entries: []}))`；直接 await 的（`13g` 面板/导出、`13ab` 忘记记忆、`13j` mutator）会冒泡成失败——缺钥的用户提示归 M3-3。`stewardMutateMemory` 先读后调 mutator，读失败时 mutator 根本没执行，零副作用。
- **`proxy-models-cache` 暂缓**：它走 `fs.readFileSync` + 进程内 memo，适配器是异步的，要先把它改成异步读才能接；已从"整文件 JSON"组里单独摘出来，排在后续批次。


## 16. M3-2d：记忆关系与提议状态（2026-10-23）

本片将 `memory-relations` 与 `memory-proposals` 接到 `06d-memory-domain.js` 的 `WorkDataStore.createText`：关系保留裸数组，提议保留原 pretty JSON。用途固定为 `memory`；关系按 global/project 绑定，提议按 session 绑定；两族有不同 recordId。关闭时原序列化字节不变；已封印数据在关闭后拒绝明文重写，缺钥、认证失败及错作用域均不回空、不覆盖。

提议容量继续按明文 256 KiB 核对，不能把 base64 膨胀后的密文大小当成空状态。独立审查发现适配层对截断容器的坏 JSON 会沿用旧明文容错而回空；本片同时补齐明确容器损坏的硬错与不覆盖回归。关系并发读改写沿用原有语义，本片不声称新增并发合并。

当前已接线 **12/41**：session-head、session-messages、session-provider、session-scratchpad、voice-lexicon、memory-usage、steward-cursor、engine-transcript-index、steward-memory、agent-instructions-import、memory-relations、memory-proposals；余 **29** 族待做。§14/§15的早期读数保留为当时结果。没有迁移用户数据，没有启用 UI，M3-3 仍未实施。

验证及最终源码身份记录到 `evidence/privacy-old-session-and-memory-storage.json`；本片也与用户报告的老会话 privacy 限额/关闭后续聊故障一起进行最终回归。


## 17. M3-2e：大记录与五类存储（2026-10-23）

本批新增 session-interventions、session-changes、mission-container、playbooks、memory-meta 接线，当前 **17/41**，余 **24** 族。仍是适配器接线阶段；默认开关、用户数据、迁移权威和启用 UI 均未切换。

- 两类会话侧日志按物理行序号封印，允许旧明文前缀；先解封再做 CAS/状态折叠。缓存绑定文件戳、实例和解锁密钥身份；新行编码成功后才修复撕裂尾，长密文尾向后查到实际 LF；密钥或认证错误不能压缩成空账本。
- 任务容器及用户 Playbook 使用分块文本适配器，保持 OFF 原序列化和旧文件名。任务内嵌 missionId 必须与目标绑定；Playbook 绑定实际文件名的哈希，保留历史人类可读文件名与 UTF16/BOM 明文兼容。已封印文件坏形状不得隔离、跳过或回退同名内置模板。
- memory-meta 是每个项目桶的 path/label/createdAt 侧文件，并非每条记忆的元数据。已封印元信息的密钥、认证或域形状错误阻止后续记忆修改；旧坏明文和普通 I/O 仍按可选侧文件处理；memory-body 仍待接线。

新增 opt-in workData:3 / chunks-v1：512KiB UTF8 分块，清单加密并认证总字节数、块长度、整文 SHA256 和随机 revision；各块绑定外部实例、用途、scope、record、revision 和序号。原 v2、1MiB 单封包和 11 个用途不变。宿主显式提供明文字节上限，格式工程上限 256MiB；迁移预检遇到超限必须停止切换，不能丢内容。流原子写失败保留旧目标，rename 重试不重消费编码器。

WorkDataChunks/v3 分块 codec 的进程内 FIFO 准入预算为 64MiB 活动明文、最多 4 项；超过预算的合法大记录独占。此预算只约束额外编解码工作量，不约束调用方对象、返回字符串和等待 GC 的内存。最终代码双并发实测：每件 64MiB 时峰值约 697MiB；每件 256MiB 时约 2195MiB，读耗时约 3.0/10.2 秒；因此不能宣称恒定缓冲或整进程 64MiB。更高负载及真实用户全集尚未验证。

独立审查已修复侧日志缓存跨密钥复用、编码失败前修尾两项问题；分块审查补齐 generation 读取、严格 UTF8、sealed JSON 在 sanitize 前验证和并发准入。最终验证、首次失败和限制见 [本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-storage-chunks-and-journals.json)。

收口补充：适配器的一次写操作只采样一次开关，并将同一值用于降级防护和编码，避免 guard 后再次读到关闭值而写出明文；三类适配器均验证 true→false 与 false→true，无额外 OFF 解锁。统一全单测先为2656通过/26跳过/零失败；静态80/81首轮图门失败已通过局部变量重命名修复，最终90项定向及相关集成复验通过。完整 runner 未再宣称一次全绿，详见证据分阶段记录。


## 18. M3-2f：个人工作流与到访归档（2026-10-23）

个人工作流及管家到访归档接入分块文本适配器，当前19/41，余22族。用户工作流按实际文件名hash绑定，保留历史文件名不等于payload id、POSIX反斜杠文件名；builtin和项目声明继续按原所有者处理。模板执行解析链遇已封印文件坏读会失败，不降级执行内置模板。

归档事务按会话串行：读取live→认证既有目标并挑选空闲新名→持久化归档→核generation/prefix后截断live。已有归档绝不覆盖，CAS失败只清本次新档；mutation期间work_data错误在回滚后继续抛，不推进到访。正常OFF文件名及pretty字节不变，200份旧档保留策略继续。首次审查发现的碰撞丢旧档、吞加密错误与跨平台文件名问题均已加针对回归。

源码unit12项和真实Windows DPAPI E2E两遍已过；统一门及独立收口详见[证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-personal-workflows-and-visits.json)。无用户数据迁移，M3-3仍待实施。

## 19. M3-2g：任务快照、网页缓存与外部机器人状态（2026-10-23）

三族接入后为 **22/41**，余 **19** 族。均用分块文本适配器，保留OFF序列化及原业务容量；256MiB只是格式工程上限。没有迁移真实用户数据，也没有开放启用入口。

- 任务快照绑定session/run身份，用途task；唯一保存点保留提交时快照、逐run写链、删除墓碑与降级阈值。完整读取、digest、冷恢复、批准/应用/删除、管家轮询和投影全部走解封；warm digest及projection在返回前重新验证密钥和实例。boot遇锁定快照跳过恢复并保留磁盘，不把它取消或重写。真实PowerShell计数器和第二份生成运行时验证冷恢复只执行未完成节点。
- 网页缓存用途cache，按请求URL哈希绑定；完整抓取文本封印后仍可分页和离线回退，重定向的每个URL各自绑定。旧坏明文及普通I/O沿用cache miss；密钥、认证或URL绑定错误在读侧冒泡。缓存保存继续best-effort：新鲜抓取结果可正常返回，但不写明文、不覆盖旧坏密文，也不在失败保存后清理旧条目。
- 外部机器人状态用途queue，保留无缓存、无隔离、仅ENOENT初始状态及既有串行权威链。40MiB继续约束旧明文磁盘和封印后的紧凑业务JSON，不能把base64膨胀判作业务超限。缺钥/坏块不确认消息、不执行排队任务、不发送回复、不覆盖永久去重证据。验签和本地状态流转使用真实代码，对外HTTPS与模型边界由合成夹具计数和阻断。

本批同时改进长映射匹配：单长值沿用KMP，多长值用共享有界多模式索引，短/长缓存分别失效；同次保护的短/长索引与稳定性多pass仍共用调用方累计比较及match预算，sourceWork沿用原回合累计口径。索引按64MiB工程核算、64项及pattern/map/edge数量共同准入，包含构建临时队列；这是额外索引的核算额度，不是V8堆或RSS硬上限。持有索引不再持有scope闭包。

同源合成测量中，180个5k长别名加300个短别名对200k公开叶，旧版约6.16秒后触限，新版约0.49秒完成；6MiB历史场景只从约1.74秒到1.69秒。不能推导所有会话都提速，也不能声称已解决主线程停止响应。本批 **未抬高** 1MiB叶、8MiB结构、50k节点、32M比较及10k匹配上限；协作式让出与真实Stop验收另片推进。

每个新族的真实Windows DPAPI E2E均两遍通过。独立源码评审、性能口径、首次测试夹具错误及统一验证结果见[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-snapshots-caches-and-indexes.json)。M3-2其余19族、M3-3及M4仍待完成。

## 20. 会话索引、旧备份、模型缓存与密钥生命周期（2026-10-23）

新增session-index、session-v1-backup、proxy-models-cache接线后为 **25/41**，余 **16** 族。索引用途session，旧备份绑定所属session，模型列表用途cache；256MiB是sealed文本工程上限，OFF序列化和各域业务限制保持。

索引失效、去抖写与重建共用写链；OFF只对完整文件戳证明过的旧明文保留原快速写和退出补写，ON退出保留上次完整文件供boot重建。暖缓存复核当前密钥/实例，失效不删密文。旧备份ON先完整封印到staging，再以exclusive hard-link发布，失败不触正文/头；恢复、修尾、退役前分别验证备份身份、可读性、完整文件戳及密钥。普通EIO不能假装没有备份，已存在备份不覆盖；不支持同目录hard-link的文件系统须在M3-3预检拒绝切换。旧明文备份继续原不可变恢复合同，不宣称已全量迁移。

模型缓存改异步读写，sealed每次重新认证；明文memo绑定路径、完整磁盘戳和ON时的密钥/实例。普通旧I/O及坏明文仍cache miss，加密错误不回空。模型选择和任务池物化保持同步，异步入口先取已认证快照，再重查closing/stop/预算后进入原临界区；明确模型、继承及跨引擎排除保持。

共享密钥修复分两片：A缓存绑定完整已验证包装头，unlock/ensure均返回自有副本，ensure串行且失败后可重试；clear仅清缓存，已开始的操作副本不被清零，迟到unprotect不回填旧缓存。B一次存储操作懒取同一key/instance快照，旧修订认证、编码及完整原子消费共用，finally释放；16个late facade和正文/侧日志/快照/digest/投影的特殊调用闭合。兼容旧custom keys时立即复制借用Buffer后才await instance，绝不清零提供方借用值。此快照不等于跨文件轮换事务或跨进程CAS；M3-3仍须实现轮换准入与恢复。

旧session-index E2E首段三条磁盘断言在旧02对照同样失败：测试自然走pending merge快速路径，却假设50ms内必须已落盘。只为首段显式建立冷索引重建前提，既有断言和sleep均未放宽，最终34/34通过。两项新增真实DPAPI E2E在最终B后各两遍，快照/侧日志/工作流归档也复验；首次失败、独审和统一门详见[证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-index-backup-and-key-lifecycle.json)。完整离线总回归留到剩余接线完成后执行，不以本片快门代替。

本片全单测最终2800项：2774过、26项既有跳过；首轮资源耗尽与中间一项观察窗口抖动均保留证据。81静态首轮79过、2失败，已用早声明的模型缓存读取hook去掉新增环边、明确私有sealed-stage命名保留随机排他发布，并分别复验通过；最终58项定向单测及五份生成运行时回归日志全过。索引E2E另补等待既有owner链的屏障，防timer已取走pending而夹具尚未等完落盘；不放宽冷恢复断言。最后的小修未重复宣称整套统一全绿，完整离线回归继续留到隐私接入收口。

## 21. 检查点、记忆正文和派生索引（2026-10-23）

当前31/41，余10族。检查点三族共用操作lease和二进制适配器：OFF保原compact JSON/native gzip及旧容量，ON先预检格式/容量/全部恢复目标，再做破坏性操作。坏gzip伪前缀、转义workData容器、缺钥及超sealed工程cap均不能先恢复/删除文件后才失败。before-image保任意字节，历史/编辑器/观察重建统一解封。撤回在首次配置await前捕获原执行身份，避免A变B时误停B；失败释放原admission。

记忆正文按global/project+id绑定，保原Markdown业务容量，密文膨胀不减注册表准入。原生CLI通过按执行绑定的只读list/read桥取得完整正文，无明文临时副本；完整MCP启用时另用独立reader名字，不覆盖既有服务器；Kimi冷恢复每次带新cap。该桥不提供通用API权限，完成/停止/owner替换后失效。

两派生索引用途search-index，分别绑定recordId；暖缓存区分实际sealed与仅ON期间检查过密钥的plain，OFF普通plain不继承假锁。搜索对加密/混合正文按物理ordinal解封，再保持原逻辑明文头尾覆盖；共享有界词法probe识别转义/重排的保留键，巨型旧plain行不引入新业务帽。所有新lease释放等待完成且保主错误。shared marker对截断转义workData键也拒读写，流式carry改线性扫描，避免长空白回溯。256MiB仍只是sealed格式工程cap；M3-3迁移/启用UI尚未实施，不迁移真实用户数据。

本片独审、实际DPAPI/本地CLI协议夹具、首次测试夹具错误和最终门状态见[证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-storage-consumers-shutdown.json)。源码之外的草稿以小patch留在drafts，未接线NDJSON/scheduler/migration不计本片完成。

## 22. 迁移两族与定时任务定义（2026-10-23）

新增migration-log、skill-import-record、scheduler-tasks后为**34/41**，余7族。日志与技能provenance各用原所有者的WorkDataStore.createText；来源记录保16KiB解封后边界并绑定最终id，日志按实际文件名绑定。OFF序列化不变；sealed错误不回空、不覆盖。外部动作后失败返回已执行的partial回执，拒绝自动重做；预检与回执不等于跨文件原子事务。技能备份尚未接线。

调度器复用原写链完成认证/修改/发布，保存借用本次短lease避免自锁；模型turn之前释放。暖读不能看到失败写入的临时状态，冷读不能用迟到快照覆盖POST；PATCH合并运行态、pause幂等/undo、自动登记状态都在同一owner内重验。执行后收尾失败保留inFlight，恢复落unknown。保留旧明文重试/隔离、opaque定义、身份、manual及late语义；fires与background ledger不计完成。还补齐共享技能注册表对已封印Playbook错误的传播和本片新增错误的apiCode。

独审先后抓到未提交GET读取、排队PATCH覆盖运行态及回执状态问题，均有确定性回归；移除相应保护的负控制精准失败。首次夹具错误保留：OFF元数据字段顺序、HTTP壳误假设key.absent为503、队列探针门序；技能注册表旧E2E有一次启动请求超时，未改产品重跑通过。

首轮完整unit有1项旧备份退役失败（2922项中2895过、26跳过，static未启动）。原生探针确认Windows完整文件戳可在内容改变后不变；本片追加最小修复：读取前后戳不一致不发布proof，退役时用原shared store重新认证当前内容并与原proof比较，再过最终stat检查。坏密文/失钥拒删，有效不同内容保留；不宣称跨进程CAS。新增确定性回归和独审负控制保留原磁盘字节断言。真实DPAPI、最终统一门、首次失败及源码净增长见[证据](evidence/privacy-migration-scheduler-storage.json)。没有真实用户数据迁移、启用UI、完整默认离线回归、实际包或真实平台验收。

最终完整unit2925项中2899过、26跳过、零失败；81静态首轮80过/1换行门失败。只规范前批证据及两份新scheduler测试的工作区换行，1811份文本换行门复验通过，未重跑整轮fast。语法1199文件零错，修复后真实运行时四件回归均过；9份手工产品源码净增301行，生成物单列。

## 23. 辅助日志与调度触发（2026-10-24）

当前**38/41**，新增管家inbox、decisions、agent-run-events及scheduler-fires；余后台job ledger、audit-log、技能备份。四族复用01s有界分类/短lease/阶段编码/故障恢复宿主，kind→purpose只由Records固定表持有。原四kind/w2 AAD保持，长记录沿用Chunks成为单物理行，物理ordinal与业务seq分离。ON/已知sealed按明文逻辑窗口；OFF不新增业务帽。

不以stat当认证证明：warm读写也全扫分类；恢复ack与归档退役重验实际内容。128MiB单旧行cold/warm约0.30–0.34秒，相比旧1MiB尾读2.21ms明显增加，明确保留性能成本。完整sealed无LF尾只读，拒绝悄悄修掉；编码完成才允许修复无效尾。阶段copy与rollback双故障进入不可淘汰的进程门，预留容量避免不同owner竞态绕过上限；业务水位重建后才可确认。decisions门需进程重启恢复，动作不重做。

boot/new/resume及实际决策生产入口预检；archive用createBinary真实写后回读比对，再核当前源认证内容后unlink。fires沿用唯一写链及Tasks→Fires顺序，业务seq仅提交后发布，失败不消耗late/inFlight或重发提醒。独审负控制、两份真实DPAPI各两遍、统一门、源码净增长及首次失败见[证据](evidence/privacy-aux-journals-and-fires.json)。默认仍关，无用户数据迁移或启用UI，不宣称跨进程CAS、峰值内存恒定或完整产品验收。

inbox计数每次真实读取/认证后，按当前逻辑窗口文本摘要、droppedHead与认证身份复用纯计数；保留业务解析复用，额外分类和读取成本单列。首轮完整unit的旧结构锁及成本锁三项失败、旧排空E2的基线对照失败均保留；后者补真实fake provider前提，原时限和队列断言不变。最终门结果以本片证据为准。

完整unit最终2972项中2946过、26跳过、0失败；该轮静态80/81，剩一旧结构断言经独审适配后，全部81静态另行隔离串行复验通过。第二轮两项既有测试失败原因未定，原样隔离58项全过，保留日志而不猜内存归因。语法1204项零错、构建新鲜，DPAPI及旧integrity各最终两遍通过。11手工产品源码净增640行，生成物另计。用户要求本批提交推送后今天暂停，剩3族与未完成草稿恢复见92 §12.11。


## 24. 后台账本、审计日志与技能备份（2026-10-24）

以 b9eba986 的38族为基线，本片接通最后三族，清册为 **41/41**；M3-3尚未实施，encryptionImplemented仍false。三族真实生成运行时的 Windows DPAPI 各两遍通过。统一门、每次首失败、独立复核与源文件身份以[证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-final-storage-wiring.json)为准，不推导完整3.1交付。

后台账本使用共享 chunked text/task codec，绑定实际 session/record；原compact JSON、100条保留与OFF容量不变。整次read→modify→write→merge串行，提交时捕获回执，短lease不跨模型turn。所有load/save、邮件状态、CLI/provider drain、boot与wake consumer等待异步结果；无侧车的纯读不触配置恢复，任何新增写仍先采样开关/获取ON密钥。条件HTTP读取认证当前内容并纳入逻辑摘要，不以完整stat代替证明。交付文本与seen同步确定后再等待可失败的送达状态写，wait结算不会重投。完成过的shell/agent动作只报告persisted:false，不重做；未成功入队的邮件不注入或伪报queued。

删除沿既有用户明确销毁全部载体的合同，墓碑先立，同owner等待后unlink，迟到merge/wake拒绝。撤回持 J→账本同一锁序，借用已载的权限会话视图，callback不递归load或重新取J；账本预检先于文件rollback，forget提交后才截会话正文。文件动作与会话仍不是跨文件原子事务，后续失败如实返回，不自动重放已完成动作。

审计使用固定 audit purpose/day、原JSON+LF与原逻辑2MiB尾窗；audit/metrics全文件过滤后再limit不缩成尾窗。复用一条 Writable backlog，最多64条/1MiB活动batch，原单大OFF事件不加新拒绝帽，也不宣称队列有硬RAM上界。每次访问全文件分类/认证；合成8MiB旧行+32新事件中逐条flush读268462503字节约202.69ms，一次queued两batch读16777272字节约15.35ms；稀疏追加累计读取仍可O(n²)，不是性能门通过。prefix barrier不等待未来事件，跨日失败仅同file真实全扫成功才能恢复；64份失败metadata溢出sticky至重启，不限制新日志准入。配置只读已提交字节，复用归一化并等待现有写链稳定，前后核配置代数/vault戳/import待决状态；未知拒写，不进入恢复/迁移，避免日志反向重入配置恢复。UI不清故障门；保留期删除先预检、同scan内容证明复验，再预检当前源，OFF sealed、恢复门及torn/no-LF sealed均拒删，不冒称跨进程CAS。

技能备份OFF保持整目录rename。ON只接纳认证sealed archive与逐次认证intent，marker/header只作格式前置检查，raw gzip和含嵌套marker的明文不能作为权威。原生桥保留同一NTFS对象/安全描述符、文件和目录DATA/ADS、短名、属性与四时间，不读出再重造SACL；封存后原对象不留明文流。undo沿既有整树发布/释放重锁窗口，先在空目录恢复短名，同名DOS alias在rename前设置，root私有父目录避免wrapper名字碰撞；发布后重开核ID/namespace/streams再最终恢复Basic。22秒延迟、普通/只读+ADS、空/自定短名与中断恢复均有实际原生正向，未知对象/流保留并拒绝完成。unsupported EA/hardlink/reparse/跨卷/能力在clear前拒绝，未把全拒绝当成功。不宣称Windows之外的同等原生能力、恶意同账户防护或跨进程CAS。

V3即时48项通过不足以证明延迟短名忠实，V4普通/只读Win5失败保留；V5独立55项通过后追加探针发现raw carrier绕过，已撤回该接受结论并由V6密文载体双门修复。最终源与真实DPAPI证据分开记录。15手工产品模块+1507/-214净1293，其中13u净1021；生成产物另计。所有旧外发错误ID仍为原76项，新增原生child capability/spawn/stdin仅按真实进程边界登记。

最终门：Node24完整unit3069项，3043通过/26跳过/零失败；1217份语法零错、构建新鲜，全部81静态隔离串行通过；三族当前生成运行时DPAPI各两遍及9份旧业务回归通过。旧HTTP冷夹具补实际boot政策初始化；一次TEMP runner误传数据别名引发的3旧件失败，纠正编排环境后原脚本全过，未改业务断言。完整默认571份离线E2E与实际包验收未运行。
