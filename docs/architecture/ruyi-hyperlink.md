# Ruyi HyperLink 2.0 工作台接入

**中文** · [English](ruyi-hyperlink_EN.md)

本模块把已获授权的长任务、素材来源、可检验的结果和项目选择关联起来。产品版本 2.0 沿用 `ruyi.hyperlink.v1`。组件侧的回执和 JSON Schema 由 Toolbox 仓库维护，原版协议见[历史说明](https://github.com/wangzhe04/ruyi-toolbox/blob/hyperlink-v1.0.0/docs/10-ruyi-hyperlink.md)。2.0 候选包内的 `Offline/docs` 收录同版本说明。打开[动作项目面板指南](ruyi-hyperlink-project.md)可按步骤审片、对齐和保存计划。

## 2.0 的行为边界

- 候选使用源路径和 SHA-256 匹配预览、评分、分析和工程结果。`kimodo_status` 的 `scope=masters` 会产生独立的主件回执。丢失辅助文件后可重新生成独立审片。主件核验失败则同时撤销原来的完整交付。支持显式选择部分批次中已通过的单个主件。
- `POST /api/hyperlink/project` 接收当前会话及受支持的项目动作。编辑遵循会话权限，写入时再次核对项目和修订号。`/api/hyperlink/preview` 与 `/api/hyperlink/master` 只接受本地已登记的引用及预期摘要，按实际字节核对。两者均要求 POST、工作台令牌和可见的引擎，单份文件最多 128 MiB。后者仅下载 NPZ。网页不能指定本机路径或触发工程写入。
- 计划保存依赖图快照和输入指纹。重算结果要和预期源摘要、帧区间、参数及长度一致。即便直接裁剪落在编辑区间以外，只要还有一条受影响的文件依赖就不能跳过。跨计划复用成功任务时先重新查询状态。参数不足、旧资产失效或工程写入需要人工处理。
- 摘要查询使用进程内索引。每次请求都重新枚举项目并检查文件身份、大小和时间戳。最近修改的记录直接读取。索引受 16,384 条及 48 MiB 原始 JSON 字节上限约束。关闭工作台后可以重建。计划执行仍按作业 ID 和原始记录核对，时间戳不能证明模型文件完好。
- 剪辑清单只迁移时间关系和素材指纹。目标项目必须已登记可访问文件。缺失、匹配不唯一或候选与审片不一致时要求补充绑定。保存使用当前修订号，成功产生新版本。清单不包含工程写权限、模型凭据或对话内容。

## 使用

1. 正常安装 Motion Engine 或登记本地 ASR shim。启用工作台自动发现。在限制了 MCP 的会话中选择 `toolbox-kimodo`。ASR 在设置中选择本机 Toolbox 的语音识别服务。
2. 在固定项目目录工作。可以让 Agent “生成两个 SOMA 候选，检查完整动作，选择第二个，保留这次选择记录”。任务结果在对话卡片中显示骨架与接缝信息、未核验项或转写时间范围。详细数据可展开。重新打开相同项目后，可说“查找本项目最近的 HyperLink 任务，按原 ID 继续检查未完成的任务”。
3. 未安装增强版引擎时仍能调用旧工具。为避免未知精度进入自动剪辑，旧文件允许手工选择和普通 MCP 操作，无法直接作为已核验来源。视频取帧可独立使用。

### Agent 工具

`hyperlink` 和 `hyperlink_select` 属于按需装载的 `hyperlink` 工具包，普通的读写文件回合不携带它们的说明。提到 Ruyi HyperLink、HyperLink 任务、rlink、项目时间轴、选择候选，或直接写出下表的调用时会自动装载。普通网页超链接或时间轴组件不会单独触发这个工具包。启用 Motion Engine（Kimodo）、ASR shim 或动作参考组件中的任意一个后，涉及文件读写的回合也会装载。其他时候 Agent 可通过 `tool_search`、`tool_load` 或 `tool_invoke_*` 代理调用。`file_read` 的 `hyperlinkAsset` 登记素材不需要任何组件，所以默认安装同样可以使用这两个工具。Claude Code 和 Kimi Code 会话的工具清单按每回合消息套用同一分包规则，`toolLoadingMode` 为 `full` 时全部列出。设置 `RUYI_HYPERLINK=0` 或关闭 Toolbox 自动发现后，所有入口都会拒绝调用。模型服务商引擎同时不再提供这两个工具，Claude Code 和 Kimi Code 的工具清单仍会列出它们。

| 调用 | 行为 |
|---|---|
| `hyperlink {action:"capabilities"}` | 检查当前登记和会话允许的类型。运行时模型、资源和约束请继续使用 `kimodo_info`。`query` 可取 `summary`、`motion`、`actions`、`edits`、`sequence`、`assets`，其他名称返回可用列表 |
| `hyperlink {action:"list",profile:"motion",offset:0}` | 每次最多 20 条本项目摘要，可省略类型筛选 |
| `hyperlink {action:"library",query:"SOMA",framesMin:30}` | 每次返回一页候选及匹配的预览和诊断。可按骨架、帧长、起止支撑状态筛选。智能体得到的是只含选择所需字段的短行，加 `run` 返回该作业的完整行 |
| `hyperlink {action:"compare",ref,otherRef}` | 对比两个不同主件，同一次生成的候选也可比较 |
| `hyperlink {action:"plans"}` 或 `hyperlink {action:"plan",planId}` | 恢复已保存计划，展示可执行、等待、复核、已完成及失效的节点 |
| `hyperlink_select {track:"walk",expectedRevision:1,planFrom,run,digest,ref}` | 保存从当前选择到新主件的重建计划，轨道保持原样 |
| `hyperlink {action:"inspect",run}` | 读取历史记录、摘要、帧段、证据和可复用引用。需要核验实际文件时重新调用 `kimodo_status` |
| `hyperlink {action:"compare",run,other}` | 比较两个同类任务的主文件和已检查项目 |
| `hyperlink {action:"observe",run,seam:0}` | 根据接缝提出 `file_read` 取帧参数。超过 20 帧会标明部分覆盖。用户或 Agent 需选择对应版本、帧率和画面范围的预览 |
| `hyperlink {action:"observe",run,startMs:0,endMs:2000}` | ASR 按毫秒查询有交集的解码窗口。只返回时间、校验值和正文的 UTF-8 字节范围 |
| `hyperlink {action:"compose",clips:[{ref},{ref,blendFrames:12}],expectedFrames:108}` | 从可验证的 30 fps 主文件产生待执行参数。可选源区间 `startFrame` 和 `endFrame`。参数必须通过正常权限入口交给 `motion_compose` |
| `hyperlink {action:"selected",track:"walk"}` | 查询轨道的当前选择和修订号，可用 `revision` 回查历史 |
| `hyperlink_select {track:"walk",expectedRevision:0,run,digest,ref}` | 仅更改项目所选版本，属于 edit 权限。需带当前期望修订号，多候选需带具体引用。冲突时不自动覆盖 |

跨项目转移选择由项目面板完成：在源项目导出选择清单，在接收项目绑定已核验的本地文件后保存。工具没有这两个动作，也不要让模型转抄清单。

## 实现与边界

- `04k-hyperlink.js` 维护工作台记录，通过 `00-boot.js` 的接口供主会话、子 Agent 和工具代理调用。只增强内置模块对应的登记组件，以及登记文件里带 `hyperlink` 声明的组件，见 [core 与模块](ruyi-hyperlink-core-modules.md)。MCP 客户端对这些组件请求 `2025-11-25`，其他服务器保持原协商方式。当前使用工具层任务适配器，不声明支持 MCP 2026 Tasks 或 Apps 扩展。
- 生成、转换、评分、审片、拼接默认在调用内等待最多 120 秒。引擎报告前方已有其他任务时，默认等待提前返回，结果带 `pending`、`rlink.queue`（`lane` 为 `gpu` 或 `studio`，`ahead` 为前方任务数）及 `rlink.resume`。仅收到 `queued` 不能推断前方有多少任务。`rlinkWait` 可选 0–300 秒。传 0 立即取回任务，显式状态查询默认不额外等待。`kimodo_status` 的 `wait` 仍是引擎单次等待参数。工具完成前可能被权限、超时或会话停止打断。直接调用和 `tool_invoke_*` 代理两条路线的等待都能被停止或插话打断，并在每个等待边界复核会话执行授权；打断后结果标为待定（`reason:"interrupted"`），不再继续查询。打断只停止等待：发往 Motion Engine 的请求从不携带会话的中止信号，因为中止 MCP 调用会结束引擎整个进程树，连同所有会话正在运行的 GPU 作业。请求在途时被打断返回 `rlink.interrupted`，请求仍在引擎内完成；作业 ID 可预知（新版提交或状态查询）时一并返回并标为待定，按 ID 续查而不是重新提交。其他代理到桥接工具的调用保持原有中断方式。等待预算不会限制提交、首次查询或文件校验自身的耗时。工作台不会重复提交作业。提交前的最后一次中止和授权检查通过后才写入“提交中”记录；检查失败时不发送请求，也不留下记录；记录写入时恰好被中止则标为 `not_submitted`。后台进程的进度仍由引擎维护，重启后按需对账，不会在没有会话授权时后台重连。
- 作业比回合长时，这条线程不算做完（`RuyiHyperLink.openJobs(线程)`）。回合结束后，工作台每 15 秒看一次组件自己的状态文件，没有状态文件的组件就问一次它的状态工具；状态文件一直写着在做、却超过 3 分钟没有更新或已经不在时，也问一次（引擎的后台进程意外退出，只有问了才知道）。只走已有的连接，不启动组件，也不重新提交或取消。作业一结束，结果经核对写进记录，再经后台任务那本账叫醒线程一次，沿用同样的限制：用户按过停止、关掉了「后台任务跑完后自动唤醒对话」、或已经连续叫醒 5 次，就等用户下一句话时再送达。提交它的那一轮被撤回时，不再叫醒。面板打开作品或记录时也会补问一次，页面最多等 3 秒；模型自己查 `hyperlink` 不会触发。这份“谁在等哪个作业”只在进程里，重启后不再叫醒，记录照旧由面板补齐。
- 单份记录最大 128 KB。放不下时保留状态、全部文件和摘要，按固定步骤省掉测量细节，并标上 `reduced`；文件极多、名字又极长时，放不下的文件只留编号，主文件优先；同一份报告再来一次仍是同一次交付。
- 作品的名字（3.5）：会做出文件的提交工具多收一个 `rlinkWork {name, change, from}`，分别是叫什么、和以前差在哪、从哪件（`rlink` 引用）来。工作台自己留下，**不传给组件**，也不进记录，放在标签那一份（`04ju`、`04jbn`）；人改过的名字不会被盖掉。记录只多两个编号 `thread`、`round`（哪条线程、第几轮），不存任何原话，给模型的回答里也没有；页面显示和搜索时到那一轮去取。没起名字的，先用人以前贴的第一个标签，再按规则从那句话里取，不问模型。页面的按钮写进输入框的那句不是人说的，只取他自己写的部分，要改的是哪件、重做的是哪件也从那句里认（`04jbm`）。一轮里做了几件，而那句话没有正好列出这么多样，就不起名，只写他说的话。页面和模型按同一份数编号，「挥手 2」指的是同一件；从别的线程的话里来的名字不给模型看，但照样算数。没做成的记 `cause`（代号，可带 `value`、`limit`、`unit`），引擎的原句不存；3.5 以前的没有记原因，只留在记录里，不摆上作品页。页面画好的小图放在同一目录的 `covers/`，动作引擎卸掉以后，记录、名字和小图仍能看，文件不能打开。
- 只允许同一服务器、同一身份和授权范围内继续查询状态。用户需要取消时使用 `kimodo_cancel`。带 `rlinkWait` 的 `kimodo_status` 续查（含 `tool_invoke_*` 代理形式）先照常计入相同调用连击护栏，只有结果表明工作台确实在调用内等满了预算（仍待定，`reason:"wait_budget"`）时才撤销这次计数，与 `wait_agents` 一样视为节流轮询；立即返回的续查（隐私模式、此上下文未启用增强、作业已结束）和不带等待的查询仍照常计数，第 5 次相同调用会被拦下。任务待定不能计入工作流的成功调用要求，但也不记为失败：断点续跑清单把它列为“已提交未完成”并附作业 ID，节点按失败策略重试时把仍未完成的作业 ID 带进新一轮提示，要求按 ID 续查而不是重新提交。历史记录保留来源类型与不确定性，例如低精度姿态映射后的完整骨架仍需标明估算。未实施 UE 编辑器自动导入或运行脚本。
- 记录归属由组件 ID 和工作室目录（`<组件工作目录>/studio` 的真实路径）决定，与启动命令、参数和环境变量无关。旧版把全部启动细节算进归属，因此同一工作室可能有多种旧归属。旧归属的记录只有在本工作室的 `jobs/<作业 ID>/status.json` 指向同一作业和相同摘要的文件时才会接管，其他工作室的记录仍不可见。磁盘上的旧文件不改写，接管后的轨道、计划、标签和预检可以继续保存。
- 只有这几种情况会使记录失效：文件的大小或摘要变了、少了文件、来源摘要或作业编号对不上、证明文件本身的检查失败、导入或播放的工程和来源与请求不同。引擎给出的候选顺序、推荐编号、分数与工作台自己核对的不同时，作业保持完成，记录写明差在哪里（`differs`），`warnings` 里有 `assessment_differs`，质量结论不给通过；顺序照引擎的，没通过检查的候选不会成为推荐。报告里看不懂或对不上的部分不作证据，也不影响作业：那一段不记，`differs` 里写 `report`，这样的动作不会被自动选用，也不会被直接重用。以后的版本看得懂了，再查一次就补上，提醒消失，编号、摘要和选择不变。后来的报告多说了或少说了一些，不算矛盾。两次都看得懂、说法却不同时，保留先记下的，并一直带提醒。一份报告最多记 24 条检查，证明文件的检查一定在内；最多 512 个文件，前 128 个之外的和放在更深文件夹里的只记大小和摘要，不能打开。工作台不认识的检查失败时，作业保持完成，`quality_gate` 为 `fail`，`conflicts` 列出检查名，当次回答另带引擎给出的 `reason`，面板显示“检查未通过”加检查名。这样的主件不会被自动选用，点名使用时会注明。失效记录在文件恢复原样、并由 `kimodo_status` 重新核验出相同摘要后恢复可用，编号和选择不变。来源对不上的记录不恢复。在 Kimi Code 或 Claude Code 自己调用引擎的线程里，工作台只是旁听到回答，这时工作台自己核对文件，逐字节都在才恢复。
- 原生精确取帧继续使用已有本机解码器、图片通道和隐私限制。`videoMode=frames` 必须显式选择 `as=image`。解码时间与帧号分开保存。既有音视频整段传输由供应商适配和权限管理，HyperLink 不主动将工具产生的 MP4 上传。旧 ASR 服务只提供文本时仍可使用，时间精度显示不可用。
- `06g-resource-leases.js` 为 `audio_transcribe` 保留源文件读锁，为 `motion_build` 保留输入读锁及目标目录写锁。`motion_editor_import`、`motion_editor_playback` 与 `motion_editor_inspect` 不占工程租约：同一工程的写入由组件排队，并用 `expectedRevision` 拒绝过期请求；工程名不合法时仍按通用规则保守占用工作区。生成、转换、评分、审片、拼接、关键姿态（`motion_keyframe`）及 `kimodo_status`、`kimodo_cancel`、`kimodo_info`、`motion_plan`、`motion_guide` 均不锁工作区。`tool_invoke_*` 按解析后的目标获取相同的资源。未登记的执行工具仍按通用规则保守占用工作区。
- `04jd-hyperlink-tasks.js` 在调用组件时检查容量。Motion Engine 提交、本地动作参考工作进程、本地 ASR shim 各有一个独立名额。语音输入和文件转写共用同一个 shim 名额。Motion Engine 的提交名额在实际 RPC 应答后释放，轮询不占名额，停止等待不会提前释放仍在途的提交。其他会话的提交占用名额时，新提交在工作台内按到达顺序等待最多 20 秒，停止会话立即结束等待。轮询由工作台自己间隔 0.5–2 秒发出，不让引擎在共用连接上等待。引擎以 `motion.refused` 且 `executed:false` 拒绝请求时记录为 `not_submitted`，不要求查询不存在的任务。容量不足时工具返回 `resource_busy`，其中 `executed:false` 表示此次请求未发出，`holder`、`queueAhead` 和 `retryAfterMs` 用于安排其他工作。已提交的任务按 ID 查询，不能重复提交。
- 普通模式下按工作区真实路径摘要隔离，路径为 `<工作台数据目录>/hyperlink/<项目键>`。项目键是 `realpath` 返回的磁盘原样拼写的 SHA-256，不做大小写折叠，因此区分大小写的目录里仅大小写不同的两个工作区互不可见；8.3 短名、`\\?\` 前缀和目录联接仍归到同一个键。预发布版本在 Windows 上用小写路径作键：只有当本项目还没有新键目录、且整条路径的大小写变体都解析到同一文件夹时，才把旧键目录改名接管；可能混有两个工作区历史的旧目录保持原样。同一用户在相同工作区的会话可复用有权限的记录。只保留摘要、相对的作业产物名、时间和检查项，不存转写正文、原始媒体或密钥。带 `hyperlink` 声明的组件可以另外给文件起一个标题（最多 80 字），给失败和未通过的检查写一句原因（最多 300 字），这几句按组件写的存。元数据记录需自行随项目清理。
- 该目录登记在 `durable-state-inventory`（`hyperlink-receipts`）中，内容不加密。收据按文件串行写入（`runKeyedChain` + `atomicWriteJson`）。选择历史先以独占方式（`wx`）建立新修订号的空占位，再把内容写入同目录的临时文件、落盘后原子替换占位，全程不使用硬链接；内容未能完整发布时撤回占位并返回 `rlink.unpublished`，从不报告成功。下一次选择会清理 10 分钟前遗留的临时文件。单个损坏的文件（链接、非普通文件、空文件、超限、坏 JSON 或未知格式）只影响它自己：列表和依赖图跳过它并以 `unreadable` 计数；依赖图、影响分析和重建遇到损坏的最新修订时同样计数，并退回该轨道最新的可读修订，不会悄悄丢掉整条轨道的选择关系。坏 JSON 只在原文件旁复制一份 `<文件名>.corrupt` 留作排查，每个文件名最多一份。数据目录体检把整个 `hyperlink` 目录当作一个排除项报告文件数和字节数，不单独列出或清理这些副本，它们随项目记录由用户删除。损坏或中断的修订号在直接查询时返回 `rlink.damaged`，新的选择会越过它继续编号。素材可在独立磁盘。
- 备份和搬家会带上该目录，见 [data-backup.md](data-backup.md)。隐私模式下增强记录功能停用。`RUYI_HYPERLINK=0` 可用于退回原任务处理方式。
- 工作台有权检查的数据和模型可接收的数据仍受既有授权约束。不要把本地组件登记或哈希核验当作隔离未知程序的措施。主会话和子 Agent 的原生回合都运行在受管 MCP 的回合绑定内，这不影响增强功能；命令行、供外部 Agent 引擎调用的工作台内部 MCP 与没有会话上下文的入口只获得原有工具能力。Claude Code 和 Kimi Code 会话调用组件后会留下作业记录，工作台不代为等待，也不改动回答；由命令行自己启动的组件，要先在作品目录里核对到同样的文件才记录。

## 复核

在仓库根目录执行以下命令，测试使用临时用户目录。运行真实程序前请确认组件目录可信。

```powershell
node ruyi-workbench/app/build.js --check
node dev-harness/module-dependency-graph.js --check
node --test dev-harness/unit/rlink-boundary.test.js dev-harness/unit/rlink-asr.test.js dev-harness/unit/rlink-view.test.js dev-harness/unit/media-video-sampling.test.js
node dev-harness/ruyi-hyperlink.e2e.js
node dev-harness/toolbox-discovery.e2e.js
node dev-harness/agent-resource-wait-stop.e2e.js
```

真实动作测试可追加参数 `<RUYI_TOOLBOX_HOME> <已完成的双候选生成任务ID>`。每个源至少 60 帧，测试会在该测试引擎内新建一个拼接任务。旧版只有历史状态时只做兼容性检查。语音测试在 Toolbox 仓库使用 `asr-shim/scripts/verify-hyperlink.cjs`。完整视频检查另需本机 Full 媒体运行时及 `dev-harness/protected-document-video.e2e.js --full-components --video-only`。

源模块修改后运行 `node ruyi-workbench/app/build.js` 和 `node dev-harness/module-dependency-graph.js --write`，再检查生成结果。隐私出口清单按实际改变的边界逐项复核，不得批量认可未经核查的基线变化。

## 1.0 正式版工作流

- `file_read {path:"shot.mp4",hyperlinkAsset:true}` 返回项目内素材引用。视频和音频的摘要只标识内容，时间轴需用 `outMs` 指明实际使用范围。登记输入不发送原件。按模型选择原生视频或自适应静帧的方式见[视频接入](ruyi-hyperlink-video.md)。
- `hyperlink {action:"graph",run}` 查询项目中的上下游。`impact` 可使用 `ref,startFrame,endFrame` 缩小初始改动范围。只信任内容和组件匹配的引用，依赖关系的类型见 Toolbox 协议文档。
- 以选中的动作作为锚点，调用 `hyperlink_select` 时可附以下 layers（将占位符换成实际引用）。依赖指向同一修订中前面的媒体层。选择记录与时间轴同时更新，并发写入失败时重新读取选择，不覆盖新版本。

```json
[
  {"lane":"voice","ref":"<audio>","atMs":0,"outMs":3600},
  {"lane":"words","ref":"<transcript>","atMs":0,"dependsOn":[0]},
  {"lane":"caption","ref":"<subtitle>","atMs":0},
  {"lane":"action","ref":"<master>","atMs":0,"dependsOn":[1]},
  {"lane":"preview","ref":"<video>","atMs":0,"outMs":3600,"dependsOn":[3]},
  {"lane":"marks","event":"beat","atMs":1700}
]
```

- `hyperlink {action:"timeline",track:"shot",startMs:1600,endMs:2000}` 读取当前窗口，可用 revision 指定旧版本。返回值中的声画层起点与字幕区间使用项目毫秒，sourceFrames 标识原始帧范围。预览层建议的取帧参数是对可见源片段的 `videoMode:"window"` 读取（原视频时钟，最多 8 帧，间隔 0.25–30 秒），不会扫描整个源文件；另需提供视频路径。非隐私模式下该读取返回 `rlink.sourceSha256`，可与该层的 `sha256` 比对，确认读到的仍是登记的素材。窗口内的重点区间另列在 `priorityRanges`，需要细看时把窗口缩到该区间。
- `hyperlink {action:"patch",ref,startFrame:15,endFrame:45,prompt:"Wave slowly."}` 生成用于 kimodo_generate 的局部请求。引擎可按数值阈值自动换种子复试。用 `hyperlink {action:"rebuild",ref,replacement}` 获得受影响的直接下游操作和可复用结果，按标准 MCP 执行授权逐层处理。
- 本地 ASR 与 Motion 通过同一台电脑上的 `ruyi.compute.v1` 共享一条跨进程 GPU 队列，详见 Toolbox 的 `docs/11-ruyi-compute.md`。工作台只信任对应连接的 `kimodo_info.compute` 和已登记本机 shim 的 `/health.compute`。两方都报告有效的 v1 能力时才允许交给同一后端调度。队列含持有者最多 64 张票，工作台只使用 5 秒内的满队列信号提前拒绝新请求。实际 GPU 独占和显存预检由组件取得设备票后执行，工作台不根据历史空闲显存推断可并发加载的模型数。仅在工具明确支持 `device:"cpu"` 时，指定 CPU 的生成与评分才跳过 GPU 检查。独立第三方进程和其他用户不受本机队列约束。
- 设备信号不完整时，工作台对可能使用 GPU 的调用保守地一次只放行一个。异步作业即使返回待定，仍计入这项保护，直到同一引擎确认终态，或通过同一连接的 `kimodo_info` 补齐共享调度能力。再次提交发生冲突时，原会话可在同一项目、同一连接且仍获准轮询的条件下用 `wait:0` 核查一个此前的作业。不能核实时请原会话按 ID 查状态。不会因超时擅自认定设备空闲，也不会代其他会话查询。
- 在 Motion Engine 本机授权具体工程后，`motion_editor_inspect` 读取版本，`motion_editor_import` 按原文件摘要和项目版本写入新资产并启动另一个进程回读。该操作最低为 exec 权限。独立测试见 dev-harness/ruyi-hyperlink-editors.e2e.js。
