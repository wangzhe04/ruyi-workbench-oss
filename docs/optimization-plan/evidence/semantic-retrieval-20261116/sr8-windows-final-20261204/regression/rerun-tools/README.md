# SR8 候选复验

四个脚本放在同一目录。运行时显式传入完整 40 位受测提交 SHA。下例中 `$rev` 已由操作人指定，须与准备测试的仓库 HEAD 一致。归档可使用已前移的仓库，依据传入的 Git 对象核验当时的源码。

```powershell
python qualify.py plan --repo $repo --commit $rev
python qualify.py full --repo $repo --commit $rev --python $py --out $fullResults
python qualify.py p0 --repo $repo --commit $rev --out $p0Results
python qualify.py spot --repo $repo --commit $rev --case ia.e2e.js --out $diagnosticResults
python archive-sr8.py --repo $repo --commit $rev --input $fullResults --out $newFullArchive --expect-mode full
python archive-sr8.py --repo $repo --commit $rev --input $p0Results --out $newP0Archive --expect-mode p0
python archive-sr8.py --repo $repo --commit $rev --input $diagnosticResults --out $newDiagnosticArchive --expect-mode spot --case ia.e2e.js
```

输出目录必须是仓库外的新目录。执行前核对 HEAD、追踪索引标记、所有追踪改动、未忽略的新增内容。运行前后记下所有追踪文件实际字节和四个外部工具摘要，另记 Git 产品、MCP、语义运行时、测试树及生成服务的标识。若产品树与首轮候选不同，`productMatchesPreviousCandidate` 会记录该差异。

完整模式使用原仓库的 `dev-harness/run-all.js --parallel 4` 和首轮同一份 660 项清单，包含 runner 原有全量单测门、超时预算与一次失败重试。P0 用独立入口串行执行 13 个不同用例、15 个预定执行。显式诊断只执行每个列出项一次，重复 `--case` 可保留多个具名用例或多个预定执行。P0 与诊断都使用每件独立临时家、原浏览器 profile 限制、仓库配置的单件预算，不运行全仓单测、不自动重试。完整模式的 `unitStageObserved` 以实际保存的单测原始输出为准，避免在单测前中断时误记通过。

`archive-sr8.py` 核对指定提交、已存快照、四个同版本工具的实际字节及所有受测双流，归档中保留执行范围。诊断包的 `run.scope` 为 `explicit-diagnostics-only`。旧候选的归档继续使用上一层的原始脚本。
