# 多代理协作

**中文** · [English](agent-coordination_EN.md)

## 并发与预算

| 设置 | 默认值 | 可设范围 | 作用 |
| --- | ---: | ---: | --- |
| `subagentMaxConcurrent` | 16 | 1–64 | 每个工作流同时在执行的节点数 |
| `subagentMaxPerTurn` | 64 | 0–256 | 一个对话回合累计派出的节点数，0 关闭模型编排 |
| `agentWorkflowMaxNodes` | 128 | 1–256 | 一个工作流的节点总数，含任务池追加的节点 |
| `agentTaskPoolAutoCap` | 3 | 0–64 | 仅在启用自动审批时生效，每个工作流最多接收 64 条提案 |

并发按工作流分别计算。多个后台工作流同时运行时，合计请求数可能超过单个工作流的并发值。根据服务商的限流和机器负载调整设置。超出工具结果预算时，交付结果会标记 `compact:true`，保留每个节点的 ID 和状态。用 `agent_result({runId,nodeId})` 读取具体内容和产物路径。

## 同工作区分工

同一会话中，主对话和工作目录相同的活跃工作流共享原生文件工具的变更记录。记录按工作流和节点区分，两个工作流可以使用相同的节点 ID。提醒只包含经过隐私检查的相对路径和操作信息。最后一个工作流或主回合结束后，临时记录随之释放。独立会话仍须显式加入共享组，隔离的 Git 工作树单独工作。

编辑不同文件时分别声明 `resources`，例如 `file:src/server.js` 和 `file:src/client.js`。需要先后修改同一文件时使用 `dependsOn`。收到 `workspace_file_changed` 后，先用 `file_read` 完整读取再合并，或用 `file_edit` 匹配当前原文做局部修改。外部脚本和 CLI 的写入没有逐文件回执，涉及整目录时应声明 `workspace:目录` 资源。

## 查询与通信

`list` 每页最多列出 16 个节点，包括角色、工具档位、工作区模式、前 8 个依赖及待收消息数。若 `nextOffset` 有值，用 `send_to_agent({action:"list",runId,offset:nextOffset})` 继续。

同组消息可单发或群发。主对话指定 `runId`，子节点自动绑定本组。

```js
send_to_agent({runId, targetNodeKey: "review", message: "接口定义已更新，请核对兼容性。"})
send_to_agent({action: "broadcast", runId, targetNodeKeys: ["client", "tests"], message: "返回值新增可选字段 cursor。"})
send_to_agent({action: "status", runId, messageId})
```

省略 `targetNodeKeys` 会发给全组可收件节点，排除发件人和主对话。指定名单时自动去重，空名单会被拒绝。查看 `queued` 中的单条回执 ID 和 `skipped` 中的未入队原因，避免整组重发。每个节点最多积压 12 条，每条最多 2000 字符。每名发件人的额度为 32 和当前组节点数两者中的较大值，全组最多 1024 条，群发按入队人数扣减。消息仅供参考，`delivered` 表示已注入接收方上下文。

`send_to_agent({action:"list",runId?})` 查询当前会话的活跃运行，或指定运行的节点快照。子节点只能查询所属运行及不透明的 `parent`。`queued` 表示节点已接纳、可排队收件，不表示正在执行。`canReceive` 与 `reason` 来自发送使用的资格判定；快照不保证稍后发送仍能送达。历史运行显示 `live:false`，所有节点不可接收。消息不会复活已结束节点；父会话空闲时消息等待下次模型调用，不自动唤醒。

## 续派与任务池

`orchestrate_agents({followup:{previousRunId,previousNodeId,task},background?,poolPolicy?})` 对当前会话同工作目录的终态模型节点明确续派。旧运行仍可有其他节点在执行。每次续派创建独立运行，复用原角色 ID、引擎、模型、工具档、资源锁及迭代预算，并由当前角色库与当前权限重新校验。旧结果仅注入有界参考摘要及产物引用，完整文本用 `agent_result` 获取。续派不复制旧对话、邮箱、依赖或重试状态。`retry_node` 仍用于修复原工作流。

模型启动的任务池默认 `off`；显式 `poolPolicy:"manual"` 开放 `propose_task`，提案须用户审批，不自动扩展。初始节点和以后审批物化节点共享原发起回合的节点预算，重试不重复计数。后台运行跨后续回合审批仍扣原预算。模型发起且有原回合限额的 manual 任务池冷恢复后无法恢复原计数器时，新增物化返回 `turn_budget_unavailable`，已接纳节点照常恢复；HTTP 发起、未绑定模型原回合预算的运行不要求该计数器。配置 `subagentMaxPerTurn:0` 仍表示关闭模型编排工具，不是无限预算。工具注册与能否继续物化是不同能力，名单/信封分别报告。
