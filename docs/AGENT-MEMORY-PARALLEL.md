# 如意 Preview 3 · 记忆召回与同工作区并发

> 本文记录内部 Preview 3 的叠加包。Windows [Preview 4](release-notes/v3.1.0-preview.4.md) 已含这些更新，请直接安装新 ZIP，勿复用 media.5、media.6 或 media.7。

适用于 3.1.0-preview.3 的 media.6 累计覆盖包，包含 media.5 的媒体生成和混合消息缓存改动。旧版媒体接入详见 [AGENT-MEDIA-UPDATE.md](AGENT-MEDIA-UPDATE.md)。制作 media.6 时仓库分支沿用上游版本字段，部署补丁按 Preview 3 宿主构建。请勿跨版本安装。

## 使用与排查

- 在「设置 → 并发」调整「同时最多跑几条线程」，默认 5。新增「允许同一工作区的服务商会话并行」，默认打开。关闭后新回合按工作区排队。以上仲裁由管家开关控制。
- 内置服务商普通会话可同时请求模型、读文件、处理不同文件。同一文件的读写、写写互斥，脚本运行的头 5 秒占用工作区，之后别的线程可以存点了名的文件、开始别的命令，Git、安装和编译除外（见[多代理协作](agent-coordination.md)「命令一起跑」）。读写相同目录树、操作同一桌面或同一浏览器配置时仍可能等待。CLI、团队、线程转交和委派计划继续按目录独占。路径别名按保守规则处理。工具租约只覆盖工具执行阶段，不能保证不同回合的多步修改具有事务性，也无法持续跟踪所有脱离工具运行的外部进程。多个任务要改同一份工程时，先划分输出目录，必要时关闭并行。
- 打开或新建普通会话后，项目记忆头开始后台预热。固定选择、关闭记忆、关闭语义检索时不走自动语义注入。无需发送占位消息。刚启动立即发送可能走原有词法与离线稀疏向量融合。检查回合 meta 事件或 turn_start 日志的 memoryCheck.semantic，汇总状态即可，无需导出用户正文、密钥、目录或记忆内容。
- reranked 表示经过 Gemma 重排，是否额外加入记忆看 semanticOnlyMatches。queryExcerpt 表示只用首尾摘录重排已有命中，全文仍参与基础召回。budgetLimited 表示只重排保证放得下的前部，尾部保持原顺序。两种情况都不会靠片段额外补入内容。
- loading 代表模型尚未就绪，partial 代表向量或回验覆盖不足，overloaded 和 timeout 分别对应繁忙和期限耗尽。budget 代表无法保证提示预算，unavailable 要检查本地运行时和资产完整性。权限、加密、撤销、过期、排除、取代关系仍在发送前回验。
- 大库的基础召回扫描全库。自动语义层仍按前 128 条合格的非核心记忆头和最多 512 个分片准入。没有给全部正文建向量索引。未覆盖的旧条目仍依赖基础召回，显式检索与按 ID 读取可作补充。

## 维护入口

- 06d-memory-domain.js 将已验证的显式头字段跟随当前条目保存，避免全局 FIFO 淘汰破坏活跃查询。头缓存上限从 2,000 调整到 8,192，两个热项目分别复用稀疏语料。权限和配置允许时，只合并实际读盘前同时到达的请求。大库扫描分批，每次最多 4 个常规扫描，最多 32 个排队，等待上限 2.4 秒，超出后直接继续。使用记录变化只重算核心候选的席位。
- 06ha-semantic-retrieval.js、06hc-memory-semantic.js 和 13d-core-domain-routes.js 负责预热、缺头快速返回、并发预算及过长查询处理。普通短消息语义窗口 400 毫秒，繁忙或长消息最高 1.2 秒。读取、排队及最终回验还会占用时间。模型实际限制为 512 token，摘录采用启发式估算，极端输入仍可能回退。
- 01-config.js、10-context-governance.js、13n-steward-arbiter.js 和 06g-resource-leases.js 分别处理开关 stewardWorkspaceParallelV1、引擎判断、线程排队和工具锁。保持独占请求的队列顺序，不能让新共享请求一直越过它。
- 前端入口为 index.html、steward-settings.js 和中英文语言包。覆盖包同时更新打包的 Ruyi.exe 和 app/server.js，重启后生效。

## 本地复测

使用 Windows 上 Preview 3 Slim 自带的 CPU Gemma，在隔离数据目录生成合成记忆。测试直接调用服务端发送前检查，用不同会话和不同查询，不调用远端模型。两项目使用相同记忆 ID 和各自的描述，用于检测串库。下表记录单次预热后跑数，不代表真实工作负载的成功率。

| 每项目记忆数 | 同项目完成重排 | 两项目混合完成重排 | 混合中位耗时 | 混合最大耗时 |
| ---: | ---: | ---: | ---: | ---: |
| 1,024 | 8/8 | 16/16 | 731 ms | 1,165 ms |
| 4,096 | 12/12 | 24/24 | 1,787 ms | 2,809 ms |
| 4,096 | 16/16 | 31/32 | 2,610 ms | 4,351 ms |

原 media.5 在同一套 1,024 条、16 会话混合测试中没有完成重排，7 次繁忙、6 次超时、2 次不完整、1 次预算不足。修复后这轮 32 路混合中仍有 1 次繁忙。未预热时的即时首问均触发 partial，合成库的预热耗时约 12–15 秒。不要将回退解释为没有记忆，也不要自动重发用户请求。

从仓库根目录复测，第一参数指向带 resources/gemma2 和 runtime/node 的已解压宿主。第四参数可换成当前构建的服务端源码。此脚本使用独立临时目录。

```powershell
node dev-harness/semantic/gemma-memory-contention.cjs "D:\Ruyi\app\server.js" 4096 24 ruyi-workbench/app/server.js
node dev-harness/thread-arbiter.e2e.js
node dev-harness/resource-awareness.e2e.js
node dev-harness/memory-recall-injection.e2e.js
```
