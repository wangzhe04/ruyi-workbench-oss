# Ruyi HyperLink v1 工作台接入

本模块把已获授权的长任务、素材来源、可检验的结果和项目选择关联起来。组件侧的[协议与 JSON Schema](https://github.com/wangzhe04/ruyi-toolbox/blob/hyperlink-v1.0.0/docs/10-ruyi-hyperlink.md)由 Toolbox 仓库维护。运行不依赖在线文档。

## 使用

1. 正常安装 Motion Engine 或登记本地 ASR shim。启用工作台自动发现。在限制了 MCP 的会话中选择 `toolbox-kimodo`。ASR 在设置中选择本机 Toolbox 的语音识别服务。
2. 在固定项目目录工作。可以让 Agent “生成两个 SOMA 候选，检查完整动作，选择第二个，保留这次选择记录”。任务结果在对话卡片中显示骨架与接缝信息、未核验项或转写时间范围。详细数据可展开。重新打开相同项目后，可说“查找本项目最近的 HyperLink 任务，按原 ID 继续检查未完成的任务”。
3. 未安装增强版引擎时仍能调用旧工具。为避免未知精度进入自动剪辑，旧文件允许手工选择和普通 MCP 操作，无法直接作为已核验来源。视频取帧可独立使用。

### Agent 工具

`hyperlink` 和 `hyperlink_select` 属于按需装载的 `hyperlink` 工具包，普通的读写文件回合不携带它们的说明。用户提到 HyperLink、rlink、时间轴或选择候选时自动装载。启用 Motion Engine（Kimodo）、ASR shim 或动作参考组件中的任意一个后，涉及文件读写的回合也会装载。其他时候 Agent 可通过 `tool_search`、`tool_load` 或 `tool_invoke_*` 代理调用。`file_read` 的 `hyperlinkAsset` 登记素材不需要任何组件，所以默认安装同样可以使用这两个工具。Claude Code 和 Kimi Code 会话的工具清单按每回合消息套用同一分包规则，`toolLoadingMode` 为 `full` 时全部列出。设置 `RUYI_HYPERLINK=0` 或关闭 Toolbox 自动发现后，所有入口都会拒绝调用。模型服务商引擎同时不再提供这两个工具，Claude Code 和 Kimi Code 的工具清单仍会列出它们。

| 调用 | 行为 |
|---|---|
| `hyperlink {action:"capabilities"}` | 检查当前登记和会话允许的类型。运行时模型、资源和约束请继续使用 `kimodo_info` |
| `hyperlink {action:"list",profile:"motion",offset:0}` | 每次最多 20 条本项目摘要，可省略类型筛选 |
| `hyperlink {action:"inspect",run}` | 读取历史记录、摘要、帧段、证据和可复用引用。需要核验实际文件时重新调用 `kimodo_status` |
| `hyperlink {action:"compare",run,other}` | 比较两个同类任务的主文件和已检查项目 |
| `hyperlink {action:"observe",run,seam:0}` | 根据接缝提出 `file_read` 取帧参数。超过 20 帧会标明部分覆盖。用户或 Agent 需选择对应版本、帧率和画面范围的预览 |
| `hyperlink {action:"observe",run,startMs:0,endMs:2000}` | ASR 按毫秒查询有交集的解码窗口。只返回时间、校验值和正文的 UTF-8 字节范围 |
| `hyperlink {action:"compose",clips:[{ref},{ref,blendFrames:12}],expectedFrames:108}` | 从可验证的 30 fps 主文件产生待执行参数。可选源区间 `startFrame` 和 `endFrame`。参数必须通过正常权限入口交给 `motion_compose` |
| `hyperlink {action:"selected",track:"walk"}` | 查询轨道的当前选择和修订号，可用 `revision` 回查历史 |
| `hyperlink_select {track:"walk",expectedRevision:0,run,digest,ref}` | 仅更改项目所选版本，属于 edit 权限。需带当前期望修订号，多候选需带具体引用。冲突时不自动覆盖 |

## 实现与边界

- `04k-hyperlink.js` 维护工作台记录，通过 `00-boot.js` 的接口供主会话、子 Agent 和工具代理调用。只有确认来自登记的本地 Kimodo 项才增强。MCP 客户端对该组件请求 `2025-11-25`，其他服务器保持原协商方式。当前使用工具层任务适配器，不声明支持 MCP 2026 Tasks 或 Apps 扩展。
- 生成、转换、评分、审片、拼接默认由工作台在该调用内等待 120 秒。`rlinkWait` 可选 0–300 秒。传 0 立即取回任务，显式状态查询默认不额外等待。`kimodo_status` 的 `wait` 仍是引擎单次等待参数。工具完成前可能被权限、超时或会话停止打断。等待预算不会限制提交、首次查询或文件校验自身的耗时。工作台不会重复提交作业。后台进程的进度仍由引擎维护，重启后按需对账，不会在没有会话授权时后台重连。
- 只允许同一服务器、同一身份和授权范围内继续查询状态。用户需要取消时使用 `kimodo_cancel`。任务待定不能计入工作流的成功调用要求。文件核验失败会使旧记录失效。历史记录保留来源类型与不确定性，例如低精度姿态映射后的完整骨架仍需标明估算。未实施 UE 编辑器自动导入或运行脚本。
- 原生精确取帧继续使用已有本机解码器、图片通道和隐私限制。`videoMode=frames` 必须显式选择 `as=image`。解码时间与帧号分开保存。既有音视频整段传输由供应商适配和权限管理，HyperLink 不主动将工具产生的 MP4 上传。旧 ASR 服务只提供文本时仍可使用，时间精度显示不可用。
- `06g-resource-leases.js` 为不同 Agent 组的重型动作、动作参考和本地文件 ASR 工具调用申请 `toolbox-compute` 排他资源。查状态和取消不加这把锁。它只覆盖工作台管理的调用期。独立程序、已返回的后台作业、语音输入和第三方模型进程不受其约束。引擎自己的锁继续保留。没有实现显存自动换入换出。
- 普通模式下按工作区真实路径摘要隔离，路径为 `<工作台数据目录>/hyperlink/<项目键>`。同一用户在相同工作区的会话可复用有权限的记录。只保留摘要、相对的作业产物名、时间和检查项，不存转写正文、原始媒体或密钥。元数据记录需自行随项目清理。选择历史采用独占方式建立新修订，在不支持硬链接的工作台数据盘上拒绝更新。素材可在独立磁盘。开启工作数据加密时本版不写入或查询明文历史，已存在的文件不自动迁移。隐私模式下增强记录功能停用。`RUYI_HYPERLINK=0` 可用于退回原任务处理方式。
- 工作台有权检查的数据和模型可接收的数据仍受既有授权约束。不要把本地组件登记或哈希核验当作隔离未知程序的措施。命令行、受管 MCP 与没有会话上下文的入口可能只获得原有工具能力。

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

- `hyperlink {action:"timeline",track:"shot",startMs:1600,endMs:2000}` 读取当前窗口，可用 revision 指定旧版本。返回值中的声画层起点与字幕区间使用项目毫秒，sourceFrames 标识原始帧范围。预览层建议的取帧参数使用原视频时钟，另需提供视频路径。
- `hyperlink {action:"patch",ref,startFrame:15,endFrame:45,prompt:"Wave slowly."}` 生成用于 kimodo_generate 的局部请求。引擎可按数值阈值自动换种子复试。用 `hyperlink {action:"rebuild",ref,replacement}` 获得受影响的直接下游操作和可复用结果，按标准 MCP 执行授权逐层处理。
- 本地 ASR 和 Motion 通过同一台电脑上的跨进程 GPU 排队及显存预检协作，详见 Toolbox 的 docs/11-ruyi-compute.md。工作台现有短期资源锁仍负责组间调度。第三方推理进程不受管理。
- 在 Motion Engine 本机授权具体工程后，`motion_editor_inspect` 读取版本，`motion_editor_import` 按原文件摘要和项目版本写入新资产并启动另一个进程回读。该操作最低为 exec 权限。独立测试见 dev-harness/ruyi-hyperlink-editors.e2e.js。
