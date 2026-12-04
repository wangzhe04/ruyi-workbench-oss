# SR6 托管 Windows 净机验收

2026-12-04 的完整运行在 Windows Server 2025 x64 和 Windows 11 Enterprise ARM64 两端均通过 11 项隐私检查。发布包携带 Windows x64 Node；Server 是原生 x64 验收，ARM64 使用同一 x64 二进制，属于补充兼容性覆盖。原生存储生命周期及跨机 DPAPI 恢复也通过。各次失败均保留在时间线上。[完整运行](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47267589271) · [逐机断言及输出 SHA-256](privacy-slices.json)

## 测试输入及边界

候选产品提交为 `f83bccc505a9932e5a5f8aa4fcd828454f4927dc`，本地实际核验 Slim ZIP 的 SHA-256 为 `cf1aae6b4bf93e20a348c5566bd3935dba847290279ad3685d991583361cf666`。每台托管机使用全新系统，从固定 QA 提交重建隐私测试所需的 283 个文件，包括 app、config、package.json 和外部 bot 网关。本地逐个对照同一 ZIP 成员后，按文件名排序得到的清单摘要为 `36b0796ae4006db6b0f121fa8179fa60921fa7ba9bd0f21bcc4a0c260d95cd00`。托管机另取 Node 24.14.0，并校验与包内 x64 Node 完全相同。该流程覆盖上述应用输入和运行时，桌面 Shell、模型文件、原始整包安装及长时间驻留另有专门测试。[构建输入、镜像及各次托管任务](hosted-runs.json) · [完整包绑定](../sr6-slim-soak-20261203/package-binding.json)

隐私测试使用合成历史、真实应用服务、受控本机 HTTP provider 和实际存储。脚本响应使同一套工况可重复。主运行分别验证 PIN 和姓名投影、实际压缩请求与四种 provider 请求、消息及观察引用、凭据库、合成保护器恢复和 Windows 原生恢复。每份套件回执中的逐文件 SHA-256 已与下载的输出字节复算，各下载包也与 GitHub API 提供的独立 artifact digest 核对。归档采用字段白名单，公开内容限于测试断言、判定、环境及摘要。[逐项回执](privacy-slices.json) · [15 个验收项及测试方法](../sr6-privacy-closure-20261204/README.md)

## 原生加密及跨机器恢复

三个独立托管运行均通过 x64 密钥生命周期及 owner 切换测试 19/19，以及加密启用、双上传面密封、导出并冷恢复、反向迁移、解封及再次导出六项断言。跨机测试在 Server 2025 导出，用新建 Windows 11 runner 的不同 Windows SID 和主机恢复。导出与导入的密封备份 SHA-256 一致。生产恢复入口重用原始 master 和 instance，并以目标用户的 DPAPI 重新保护。目标端通过两个新 Node 进程打开备份前的同一条引用，观察到了跨会话、回退、改写三个产品拒绝码；恢复原消息后可再次读取。[原生存储与跨机回执](native-and-portable.json) · [测试工作流](https://github.com/wangzhe04/ruyi-workbench-oss/blob/be60beda81de82bb9eab82909f4993dd3fbe3290/.github/workflows/sr6-clean-windows.yml)

## 托管运行时间线

| 运行 | 原生 x64 | 补充 ARM64 及定位 |
| --- | --- | --- |
| [47265027747](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47265027747) | 真实外部凭据测试通过。恢复 seed 返回 `work_data_journal.switch_unavailable`，随后测试拿到空 owner。 | 同样结果。此前夹具使用 runner 默认临时目录；后续改用规范化私有临时目录。两次执行环境和夹具同时改变，无法据此单独确认短路径是唯一原因。 |
| [47265681695](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47265681695) | 10/10 | 9/10。投影夹具第一次写配置，凭据库返回 `credential_vault.unlock_timeout`（503），未执行 PIN/姓名比较。 |
| [47266478510](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47266478510) | 已取消 | 无完整验收结论。 |
| [47266507426](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47266507426) | 11/11 | 10/11。工具重放的第一份请求触发了整包四位字符串断言；当时没有保存匹配字段，根因未定。 |
| [47267589271](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47267589271) | 11/11 | 原流程 11/11，另起独立 ARM 诊断作业 11/11。跨机恢复、原生存储均通过。 |
| [47268511428](https://github.com/wangzhe04/ruyi-workbench-oss/actions/runs/47268511428) | 11/11 | 原流程 10/11，同一配置写入的冷启解锁超时重现；独立诊断 11/11，另外 20 次工具重放全部通过。整体 run 为 failure。 |

首轮每台只有 **1 次**旧恢复脚本 seed，两机均在导出前结束，成功导出计数均为 0。每机此前的外部凭据测试分别完成 8 个计时操作；原生 x64 最长 2,479 ms，ARM 最长 11,358 ms。后续三次采用完整 11 项的原生 x64 套件均为 11/11。ARM 的 `credential_vault.unlock_timeout` 位于独立投影夹具，记录到两次；历史工具重放的四位字符串断言记录到一次。[首轮日志摘要、阶段和计时](hosted-runs.json)

本地另以同一 Slim 应用、同一打包 Node、合成保护器做了 6 组对照。Windows 长路径与 8.3 短路径通过 `os.path.samefile` 核对为同一目录。旧夹具在长路径通过，在 8.3 别名重现相同的两条错误。只将旧夹具的临时目录表达式从 `path.resolve(os.tmpdir())` 改为 `fs.realpathSync.native(os.tmpdir())`，短路径即可通过。当前夹具在长路径、8.3 别名和本机系统默认 TEMP 下均通过且读回成功。这个单变量实验确认了本地触发条件；首轮托管日志没有打印当时的 TEMP 表记，云端根因仍未直接证实。[同目录六组对照](local-temp-spelling.json)

## 四位字符串断言

归档夹具对序列化后的整份 HTTP 请求执行 `includes('3141')`。历史红回执只证明该请求包含这四个字符，未保存命中字段。专门的补充 ARM 运行用同一归档夹具在独立数据根连续复测 20 次，每次有两份真实 provider 请求及 12 项通过的断言。接收器的分类观察在这 40 份请求中均未捕获该字符串。[ARM 复测](arm-replay.json)

在本地 x64 上用相同候选、夹具和接收器另做了 20 次串行复测。40 份请求同样没有匹配。首份请求的工具参数和工具结果在全部 20 次均包含长度为 144 的 `history:v2` 认证引用。产品的 `01o-work-data-keys.js` 用 16 个随机字节生成 32 位十六进制 instance ID，`10-context-governance.js` 将该 ID 写入引用。仅计算一个独立均匀 ID，包含固定四位字符串的概率为 0.04424%。重复传输同一 ID 的事件有关联。此计算说明原始断言可能被正常的认证引用触发；历史请求实际匹配原文、ID 或其他字段依然未知。[本机逐次回执及字段形状](local-replay.json)
