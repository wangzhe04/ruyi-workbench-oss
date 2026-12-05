# SR1 · Windows x64 离线包的模型来源与运行库

维护者已接受本次 Windows x64 Slim 和普通 Full 通过 SR1，并跳过干净 Windows x64 的离线安装与搜索验收。打包修正来自 `1e39128e`，最终十行启动说明来自 `57a29995`。两包使用同一份 EmbeddingGemma 2 Q4、分词器和 CPU 运行时。离线部署仍需要在目标机上准备 Microsoft Visual C++ v14 x64 运行库。[两包身份与维护者决定](maintainer-decision.json)

## 模型与随包说明

六个模型资产来自 `onnx-community/embeddinggemma-2-ONNX` 的 `daa72c51`。上游模型卡点名 Google 的原始模型，但没有给出转换时使用的确切 Google 检查点。两包使用 ONNX Runtime 1.30.0、Hugging Face Tokenizers 0.2.0 和 Node 24.14.0。审计记录逐项核对了模型资产、586 个运行时文件、Node 发行校验和及随包许可。[来源及摘要](result.json)

12 月 4 日两份成品已归档逐件读包回执。本轮用当时的构建器和固定输入复建其中的 605 个 Gemma 文件及独立 Node，606 项的路径、大小和 SHA-256 均与原回执一致。路径、字节数和摘要组成的有序清单 SHA-256 为 `9c490e50d5f0c20d0291e5892c2100976a72547702906ee6fd34b96c85eade79`。

旧版项目说明误称 CPU 包带有 DirectML、dxcompiler 和 dxil。新版在 `resources/gemma2/runtime/licenses/NOTICE.txt` 列出实际组件、上游许可的位置和 Windows 前置条件。构建器校验旧输入后写入新说明及其锁定摘要。新旧包的 610 个 Gemma 与 Node 成员中，608 项相同，另两项为这份说明和 `portable-lock.json`。工作台的验证器继续识别旧包。

## 实包与独立复核

最终 ZIP 的全部文件已解压读回。与本轮首次通过真实搜索的成品相比，最后一次修订只更新了根目录的中英文启动说明。两版成员名和目录集合相同，Slim 的其余 984 个文件、普通 Full 的其余 18,669 个文件均逐字节相同。[Slim 读回](slim-final-readback.json) · [普通 Full 读回](full-final-readback.json)

| 最终 Windows x64 候选包 | 字节数 | SHA-256 |
| --- | ---: | --- |
| Slim | 254,921,875 | `b28ae2eff9d0c7ba2792d5c079b4c4d25e3ea7c29418cee08e6b8712b8d58d87` |
| 普通 Full | 1,171,367,177 | `65a10231fa809d1b6592fd711d88aa4002c1f08223241549982304923b44ec6b` |

从最终两个 ZIP 分别解压后，再次用包内 Node 和 Ruyi.exe 运行完整会话搜索用例。四次运行各通过 43 项，包括改述命中、无相关来源时返回空结果、附件来源撤回和索引恢复。[最终搜索日志](final-search.zip) · [范围、文件摘要及未关闭事项](qualification.json)

提交 `1e39128e` 生成的两包还通过冷启、重启、缺权重时的关键词回退和恢复权重后的真实模型检索。服务与模型子进程的外连探针只记录到测试预设的拦截请求。宿主在测试期间保持联网。Slim 的 63 次及普通 Full 的 109 次冒烟请求均可匹配同一模型进程实际返回的查询向量。模块快照显示工作进程加载了包内的 ONNX Runtime 和绑定文件，以及 System32 的五个 `14.51.36247.0` 运行库 DLL。[Slim 的原始检查](slim-checks.zip) · [普通 Full 的原始检查](full-checks.zip)

普通 Full 从同版 ACC 的本机离线材料重建，包内 17,595 项安装清单、4,987 项固定媒体输入以及重新制作的 OpenCV/FFmpeg 源码附件均已核对。与 12 月 4 日 Full 相比，ACC 有 4,918 个同名文件的内容变化，其中含 4,869 个 Python 字节码文件及 7 个 wheel，另有一个 Playwright 链接文件换名。逐项来源见 Full 检查包内的 `acc-inputs.json`。这些差异需要纳入后续整包发行验收。

独立审查发现首个试包仍使用旧验证器摘要，正常服务因此未能启动模型。原生产入口测试也复现了相同错误。更新服务绑定并重新生成 `server.js` 后，生产入口、真实旧 profile 打包兼容、篡改拒绝和发布门等 22 项定向检查通过。首次运行模块观察脚本时，PowerShell 二次解析 UTC 时间丢失了时区，修正后重新采到了同一进程的创建时间与 DLL 路径。首轮静态检查发现启动说明超过十行，压回十行后全部 100 项首次通过。

整仓快速回归的前置单测为 6,251 项通过、6 项失败、29 项跳过。相同六项在远端原提交 `4aa81a3e` 与本次产品代码上均可复现，C 盘和 E 盘的独立夹具结果一致。八次 Windows 文件基本信息观测均只有上次访问时间改变，触发了迁移和备份的保护判定。本机 NTFS 配置为系统管理且启用访问时间更新。此兼容问题继续保留。100 项静态结果来自单独执行的静态阶段。[单测基线、逐字段观测和静态复验](regression.zip)

## 复验方法

在包含本记录的 checkout 根目录运行。第一条命令用仓内冻结资料复算旧回执，随后两条直接读新 ZIP，并输出整个 ZIP 的 SHA-256，可与本轮实包记录对照。回放工具输出的 `SR1 pending` 是原始回执生成时的判定。当前候选的 SR1 状态见[发布门](../release-gates.json)。

```powershell
$evidence = 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr1-windows-provenance-20261205'
python "$evidence/verify.py"
python "$evidence/verify.py" --candidate 'ruyi-workbench/dist/sr1-20261205-final/Ruyi-slim.zip'
python "$evidence/verify.py" --candidate 'ruyi-workbench/dist/sr1-20261205-final/Ruyi-full.zip'
```

实包搜索使用解压后的 Node 和 Ruyi.exe。将 `$pkg` 设为一个成品的独立解压目录，逐条运行。

```powershell
node dev-harness/session-search.e2e.js --gemma2-package $pkg
node dev-harness/session-search.e2e.js --gemma2-package $pkg --package-exe
```

在两个 PowerShell 窗口中使用相同的 `$pkg` 和全新的 `$run` 路径。先启动观察脚本，再在另一窗口执行冒烟测试。观察脚本检查模型进程实际加载的 ONNX 模块路径和摘要，并记录操作系统提供的五个 VC DLL 的版本和 SHA-256。冒烟测试将同一进程的向量回复与真实 HTTP 搜索请求配对。

```powershell
& "$evidence/observe-crt.ps1" -Package $pkg -SmokeOutput $run
# 第二个窗口
node dev-harness/bench/sr6-packaged-load.cjs $pkg $run --smoke
```

无外部下载、冷启动、重启、缺权重回退与恢复使用 SR7 原有四阶段探针。每次运行使用新的证据目录。Full 的探针使用硬链接，要求测试目录与解压包在同一卷。

```powershell
$base = Split-Path $evidence
node "$base/sr7-candidate-20261204/slim/sr7-semantic.cjs" . $slim $newSlimRun
node "$base/sr7-offline-packages-20261204/full/sr7-semantic.cjs" . $full $newFullRun
```

## 离线前置条件

本机已装的五个 VC DLL 从 Windows 的 System32 加载。另从微软官方入口下载并验证了独立的 x64 安装程序，版本为 `14.52.37029.0`，签名者为 Microsoft Corporation。干净 Windows x64 上的离线安装、搜索和模块观察由维护者决定跳过，本次没有该场景的运行回执。[微软安装程序来源与签名记录](vc-prerequisite.json)
