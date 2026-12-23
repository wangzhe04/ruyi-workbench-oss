# HyperLink 的 core 与模块

HyperLink 记住一个项目里每个本地组件做过的事：提交了什么、文件在哪里、选了哪一个、放在时间轴的什么位置。
它分成两部分：

- **core** 只管任务、回执、引用、选择和时间轴。它不认识动作，也不认识任何工具名。
- **模块** 说明一个组件有哪些工具、文件放在哪里、哪种文件是主件、用什么时间单位。

判断一段代码归哪边，只问一句：换成一个生成配音的组件，这段还用得上吗？用得上归 core。

想让自己的组件接进来，看[组件作者指南](ruyi-hyperlink-components.md)。

## 文件

都在 `ruyi-workbench/app/src/`，按名字分组：

| 组 | 文件 | 内容 |
|---|---|---|
| core | `04k-hyperlink.js` | 调用组件、等待、续查、停止，查询与选择，下载 |
| core | `04ja-hyperlink-modules.js` | 模块表，第三方声明的校验，工具角色，文件的通用种类 |
| core | `04jc-hyperlink-receipts.js` | 项目账本的读写，回执的形状，模块没有特别说明时的默认做法 |
| core | `04jd-hyperlink-tasks.js` | 状态词，排队字段，提交名额，共用显卡，可以中断的等待 |
| core | `04je-hyperlink-files.js` | 从引用找回本机文件，交出之前核对摘要 |
| core | `04jf-hyperlink-timeline.js` | 引用，毫秒时间轴，依赖图，通用列表 |
| core | `04jg-hyperlink-tickets.js` | 分步计划：预算计数、一次性票据、不可改的流水 |
| core | `04jh-hyperlink-threads.js`、`11g-hyperlink-wake.js` | 哪条线程在等哪个作业（只在进程里），作业结束后叫醒它一次 |
| core | `04jb` `04ju` `04jw` `04jx` `04jz` 的 `*-hyperlink-*` | 索引、标签、搬到别的项目、对齐、重建计划 |
| motion | `04kb-motion-module.js` | 动作引擎与视频参考两个模块的入口 |
| motion | `04ka-motion-library.js`、`04jyz-motion-brief.js`、其余 `*-motion-*` | 动作库、拼接与局部重做、编排、引擎报告的核对 |
| media | `04kc-media-modules.js` | 转写、项目里登记的文件、生成的图片视频音频 |

`dev-harness/unit/hyperlink-core-boundary.test.js` 守着边界：core 文件里不能出现动作用语，依赖图里不能有从 core 指向模块的边。

例外只有几个已经写进存盘文件的名字，如 `motionIndex`、`motionRef`。它们指「被移动的那一层」，不改。

## 模块表

内置模块用 `RuyiHyperLinkModules.add(id, core => ({…}))` 登记，从 `core` 参数拿到需要的函数，不去碰 core 内部的状态。
第三方组件在登记文件里交一份 `hyperlink` 声明，校验通过后变成同样形状的对象。core 只面对这一种形状。

| 模块 | 组件 | 时间单位 | 说明 |
|---|---|---|---|
| `motion` | `kimodo` | 帧，30 fps | 专用面板、编排、动作库。多人场景的每个角色、多车型的每条动作各是一个主件 |
| `reference` | `motion-reference` | 帧 | 视频参考的四个产物 |
| `asr` | `asr-shim` | 毫秒 | 转写。引用可以换回对应的声音文件 |
| `asset` | 无 | 毫秒 | `file_read hyperlinkAsset` 登记的文件 |
| `generated` | 无 | 毫秒 | `media_generate` 的结果 |
| 组件 id | 带声明的 MCP 组件 | 由声明决定 | 通用卡片、列表、比较、时间轴 |

一个组件可以只接任务那一半（提交、等待、续查、停止），也可以两半都接。

模块没写的行为由 `04jc` 的 `general` 提供。要改某个模块的做法，就在它的描述里加同名函数，不要在 core 里加判断。

动作引擎可以自己描述新工具：在 `tools/list` 的工具上带 `_meta["ruyi.hyperlink/tool"]`，或在登记文件的 `hyperlink.tools` 里写。
这样引擎加一个新任务，不用等工作台更新。旧引擎不带这些，仍按内置表处理。

## 任务契约

- **状态词**：`running` `cancelling` `done` `partial` `failed` `cancelled`。组件也可以回 `queued`，账本记成 `running`，阶段写 `queued`，不会再变成 `unknown`。
- **排队**：看 `queue: {lane, ahead}` 字段。老引擎写在 `stage` 里的那句话仍然认得。
- **作业编号**：动作引擎是 32 位十六进制，其他组件可以用字母、数字、`.`、`_`、`-`，最多 64 位。
- **请求键**：组件收 `key` 参数时，作业编号必须是 `ruyi.hyperlink.v1/<模块 id>/<键>` 的 SHA-256 前 32 位。这样回答丢了也找得到作业。
- **付费与联网**：写在工具上，任何工具名都算，经 `tool_invoke_*` 代叫也算。付费提交总要先问人，管家不会代批，只有用户选了「跳过权限」时不问。判断看实际会调用哪个工具，不看模型写的名字。Claude Code 和 Kimi Code 在智能自动下自己不问人，所以由内部中继来问（`13af` 的 `paidAnswer`），工作流里的命令行助手问不到人就拒绝。带付费工具的组件不写进它们的 MCP 配置。登记、模块表和组件自己，谁说要花钱都算数，谁也不能收回。只影响这个组件自己的工具。
- **显卡**：没有参与 `ruyi.compute.v1` 的作业独占显卡。有人想用时 core 先去问一次（`askHolders`）。只有 `status` 明确说结束了，或回 `…unknown_job`，才立即让出来。取消的回答、被拒绝的请求和一般的错误都不算。程序退出、10 分钟没有明确回答、一小时没有变化，也会让出来。别的线程只会被告知哪个组件在忙，不会得到作业编号和停止工具。用户也能在记录里释放（`action=release`，只有面板能调）。
- **没有描述的工具**：声明里没写的工具原样转交。按停止时，组件里还有别人的作业就不结束它的程序（`openJobs`），等作业都结束再说（`endWhenFree`）。
- **产物**：路径相对作品目录，必须在 `<根目录>/<作业编号>/` 里面，带字节数和 SHA-256。一个文件可以是整段录音里的一截，用 `startMs` 说明位置。
- **回答的长度**：声明的组件交回很多文件或很多时间点时，给模型的回答会缩短，记录里仍是全的。时间点用 `action=observe` 按范围读。

## 账本规则

- 记录按项目放在 `<数据目录>/hyperlink/`。文件名、`run`、`jobId`、`schema` 都和以前一样，旧记录不迁移、不改写。
- 身份是组件 id 加作品目录的真实路径。换启动参数不影响历史。转写和视频参考没有作品目录，按组件和项目认。
- 只有证明文件本身的检查能让记录作废，其余失败的检查是提示。声明的组件更新后多报字段、多交文件，不影响旧记录，只要记过的每个文件原样还在。文件换回原样后再查一次，原来的引用继续有效。
- 记录里不存文件名、提示词和转写正文。声明的组件可以自己写上文件标题和失败原因，见[作者指南](ruyi-hyperlink-components.md)。项目里的文件靠摘要重新找到，改名或挪动位置都不影响。
- 加密工作数据、隐私模式和 `RUYI_HYPERLINK=0` 时停用。

Claude Code 和 Kimi Code 会话调用组件后也会留下记录。工作台不替它们等待，也不改给它们的回答。
由命令行自己启动组件时，工作台先核对作品目录里的文件，对得上才记。

给某个模块的产物多记一个字段时，要同时写 `digestBefore`，让旧记录仍被认作同一份文件。
否则用户升级后再查一次旧作业，记录就会变成「已改动」。

## 安全

- 声明只是数据。工作台不执行组件带来的脚本，也没有第三方面板。
- 声明不能调低权限。档位、授权和隐私规则在别处判断，不看声明。
- 组件不能冒用内置模块的名字，也不能替别的作业认领文件。
- 作品目录不能是盘符根、用户目录或工作台的数据目录。随安装包带来的组件用数据目录旁边的 `<数据目录>-components/<id>/`，登记文件不能自称是这种组件。
- 每次把文件交出去之前都重新核对摘要。
- 声明写错时，组件照常当普通 MCP 用，设置页会写明哪个字段不对。

## 改动时要跑的测试

| 测试 | 管什么 |
|---|---|
| `unit/hyperlink-core-boundary.test.js` | core 与模块的边界 |
| `unit/hyperlink-modules.test.js` | 声明的校验，引擎自带的工具描述 |
| `unit/hyperlink-declared-components.test.js` | 声明的组件不能越过付费确认、不能一直占着显卡，更新后历史还在 |
| `unit/hyperlink-scenes-and-kits.test.js` | 多人场景、多车型、表演修改、听声音四种作业的真实回答 |
| `unit/hyperlink-recorded-receipts.test.js` | 动作引擎的真实回答得到的记录与拆分前逐字节相同 |
| `hyperlink-voice-component.e2e.js` | 一个只有声明的配音组件走完全程 |
| `unit/rlink-*.test.js`、`unit/hyperlink-*.test.js` | 动作这一侧的行为 |

动作引擎仓库的整合包脚本会检查工作台源码。它应该读 `04ja-hyperlink-modules.js` 里的 `RUYI_HYPERLINK_CONTRACT`，不要再找代码片段。

## 还没有做

- 一个引用对应多个作品目录里的同名文件时，不做跨机器查找。
- 跨程序的排队票据仍由各组件自己实现，见[共享资源设计](agent-shared-resources.md)。
- 声明不能指定「会打开哪个程序」。需要时再加字段。
- 含有整场预览影片的选择还不能搬到别的项目，去掉影片那一层就可以。
