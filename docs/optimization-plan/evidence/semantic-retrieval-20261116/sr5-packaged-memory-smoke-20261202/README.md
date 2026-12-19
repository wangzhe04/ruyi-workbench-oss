# SR5 记忆消费实包预检

使用单模型 Slim `70e7b1ee…`，产品提交 `476dcbb3`。输入均为已有开发夹具。此次复验覆盖主动记忆，以及三个自动发送例子的最终请求。独立验收集未运行。[归档总表](summary.json)

## 主动记忆

在临时项目通过实际工作台接口写入七条合成记忆，用包内 Node、包内 Gemma 和现有 `workbench_memory_list` 查询。发布、差旅报销、照片归档三道题各命中两条相关记忆，6/6 命中，错误条目为零。盆栽和天文两道空题均返回空。夹具在覆盖完整后判分。[五次结果和输出](explicit.log)

## 自动发送

从 36 条已有合成记忆的开发库固定选择三道题。q003 是此前能补回正确记忆的改写，q006 是此前曾误补的近主题查询，q145 是库外查询。每个配置使用新的临时目录、同一份记忆文件和同一条固定预热查询，各题通过独立的普通会话实际调用本地聊天提供方。发送端使用包内服务的 `runSessionTurn`，接收端从收到的 HTTP 请求中解析记忆链接，并记录该请求字节摘要。默认组配置文件省略开关，读取后为 true；对照组显式写 false。[默认组](default.json) · [关闭组](off.json)

| 开发查询 | 默认组实际新增 | 显式关闭后实际新增 |
|---|---|---|
| q003，平常如何去办公室 | 通勤方式 z01，命中正确记忆 | 0 |
| q006，每月通勤多少钱 | 通勤方式 z01，只说明乘地铁和时长，缺少费用，计误注入 | 0 |
| q145，解释什么是闭包 | 0 | 0 |

同一问题的两臂对比以实际发送的记忆 ID 为准，参与关键词或规则补位的记忆也记录在逐项结果里。三个问题默认组分别补入 1、1、0 条，关闭组均为 0。无主题两臂都发送了八条原有规则补位。另一次相同配置的串行复跑留取了提供方收到的合成记忆原行，q003、q006 的提示中均有“我平时坐地铁上班，单程大约四十分钟。”，关闭组没有 z01。这三个定向例子不足以估计总体误注入率。[原行复读](line-default.json) · [关闭组原行复读](line-off.json)

## 复跑

从仓库根目录设置 `$repo`、`$pkg`（候选解包目录）、`$out`（已有的临时输出目录）。以下各命令依次运行。两个自动发送探针都会从包内 Node 验证运行路径，以全新临时数据驱动测试。传入新的输出文件名，以保留每次采样。显式回归夹具和开发库文件的 Git 路径与 SHA-256 见总表。

```powershell
$evidence = Join-Path $repo 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr5-packaged-memory-smoke-20261202'
$node = Join-Path $pkg 'runtime/node/node.exe'
& $node "$repo/dev-harness/gemma2-memory-quality.cjs" $pkg
& $node "$evidence/wire.cjs" $repo $pkg "$out/default.json" default
& $node "$evidence/wire.cjs" $repo $pkg "$out/off.json" off
& $node "$evidence/capture-line.cjs" $repo $pkg "$out/line-default.json" default
& $node "$evidence/capture-line.cjs" $repo $pkg "$out/line-off.json" off
```

回执中运行脚本的字节指纹对应 [首次运行脚本原件](wire-original.cjs.gz)。可读版 wire.cjs 去除了一处行尾空格。
