# Slim 导出移交与双实例重启

使用包内 Node、服务脚本和 EmbeddingGemma 2，通过由产品源码编译的 Windows ServerHost 走隐藏控制台入口。两个正式场景各自建立全新的合成数据根和临时目录。所用 Slim 的 SHA-256 以 `0bc5d72d` 开头。测试核对注册服务的内核创建时间、实际 Node 路径、子模型进程身份，以及产品从包内默认配置生成的模型锁。[完整摘要与文件哈希](summary.json)

| 场景 | 实际结果 |
|---|---|
| 成功导出后移交 | 旧服务和模型退出。同一 Windows Job 中的后继服务在原端口启动新的模型进程。本次作业回执为已验证，从后继服务下载的 8,561 字节与磁盘包逐字节一致。正常关闭后原进程及模型私有目录均为 0。 |
| 两个宿主并存，A 两次强退后同根重启 | 每次均核对 A 的旧服务及模型已经退出，新模型达到 ready。B 的原服务和模型身份不变，监听仍可用。正常关闭 A 的最后一个实例与 B 后，两次强退各留下一个私有目录，总数为 2。两份残留的目录身份、所有权标记及内容摘要保持一致。 |
| 较早的源码与显式 profile 首次尝试 | 模型就绪检查报 unavailable，后续在同一服务观察到 cooldown，未进入导出。核对专属测试所有者和已注册服务身份后关闭该 Job，两个原进程均退出，该场景的模型私有目录计数为 0。这一次缺少模型退出诊断，无法确定不可用的原因。 |

在最终隔离场景中逐项核对，两份强退遗留目录各含一个 91 字节的 `OWNER.json` 和四个空子目录 `cache`、`local`、`roaming`、`tmp`。两个所有权标记的内容摘要均与退役检查点一致。该观察只覆盖本次合成场景。[目录清点与检查点摘要](summary.json)

首次尝试使用源码服务及指向前一离线包的等字节模型资产；两个正式场景使用当前包的服务、Node 和模型路径。三个场景均单独留档。模型进程退出、正常关闭后清理和强退目录残留分别计数。归档将临时路径替换为场景标识，对随机模型目录名取摘要，仅保留检查点及测试输出。[脱敏检查点和启动状态转换](checkpoints.json.gz)

复跑时以已解压 Slim 的实际路径设置 `$pkg`，在 Windows 仓库根目录依次执行。

```powershell
node dev-harness/desktop-lifetime.e2e.js --idle --semantic --handoff --require-export --gemma2-package $pkg
node dev-harness/desktop-lifetime.e2e.js --idle --semantic --dual --owner-exit --restart --gemma2-package $pkg
```
