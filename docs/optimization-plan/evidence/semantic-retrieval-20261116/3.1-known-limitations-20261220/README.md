# 3.1 已知限制（SR2）：待签记录

**这是未签的草稿，现在没有任何效力。** 维护者于 2026-12-20 决定把 SR2（会话搜索质量）作为已知限制接受，不为它推迟 3.1。正式记录必须绑定最终构建，所以版本、摘要、日期和签字栏都是空的；发布门会拒绝这份草稿。

- [草稿](known-limitations.draft.json)
- [原因与数字](../../../153-semantic-gates-sr2-sr5-20261220.md)

SR5 已在它自己的构建上通过。它仍列在 `gates` 里，只因为发布门只接受同时写明 SR2 和 SR5 的文件；说明文字已写清这一点。

## 什么时候填

合并完成、`server.js` 已重新生成、两个安装包已打好并验收之后。之后再改任何受绑定的文件，都要重新核对和确认。

## 第一步：另存为正式文件并填写

把草稿另存为 `known-limitations.json`（放在最终构建的证据目录里），填写下列字段。发布门逐项核对：

| 字段 | 填什么 | 发布门怎么核对 |
|---|---|---|
| `kind` | 候选版填 `semantic-rc-release-exception`；预览版填 `semantic-preview-release-exception` | 必须与版本类型一致 |
| `version` | 与 `ruyi-workbench/package.json` 的版本完全相同 | 逐字相等。**只认 `3.1.0-rc.N` 与预览版 1、2、4；正式版号 `3.1.0` 一律拒绝** |
| `serverSha256` | 最终 `ruyi-workbench/app/server.js` 的 SHA-256 | 必须等于 `release-gates.json` 的绑定值，也等于文件的实际摘要 |
| `decision` | 维护者看过最终摘要并确认后，填 `maintainer-accepted-known-limitations` | 逐字相等。**这就是签字栏，只有维护者能决定** |
| `date` | 确认的日期 | 不核对 |
| `packages.slim`、`packages.full` | 两个最终压缩包的 SHA-256 | 预览版必须与验收记录一致；候选版不由这里核对，仍须如实填写 |
| `knownLimitations.SR5.status` | `pass` 或 `failed`，与 `release-gates.json` 一致 | 不核对 |
| `knownLimitations.SR5.regressionOnFinalBuild` | 最终构建的 SR5 回归结果文件 | 不核对 |

`schema`、`scope` 和 `gates` 已经填好，不要改动。

## 第二步：更新 `release-gates.json`

| 位置 | 改什么 |
|---|---|
| `releaseException` | `path` 指向正式文件，`sha256` 为它的摘要 |
| `bindings` | 每个受绑定文件的摘要按最终文件重算，包括 `app/server.js`；合并后新增的产品文件也要补上 |
| `gates` 中的 SR2 | `status` 保持 `failed`；把本轮证据加入 `evidence` |
| `gates` 中的 SR5 | 若维护者确认回归结果，改为 `pass` 并加入本轮证据；否则保持 `failed`，由同一份文件覆盖 |
| `gates` 中的 SR1、SR7、SR8 | 换成最终构建的验收与回归证据。**SR8 必须是 `pass`**：旧的豁免只对 `3.1.0-rc.1` 有效 |
| `currentWork.finalWindowsCandidate` | 最终提交、安装包验收和回归记录。预览版会逐项核对（失败数为 0、两个压缩包的摘要、提交号一致） |

每个 `evidence` 条目都是路径加 SHA-256，文件改动后必须重算。

## 第三步：检查

```powershell
node dev-harness/lib/semantic-release-gates.cjs
```

通过时退出码为 0，并列出 `acceptedExceptions`。

**候选版要多做一次人工核对。** 对 `3.1.0-rc.N`，发布门不会发现 SR1、SR7、SR8 的证据还停留在 Preview 4，也不核对两个安装包的摘要。这两项必须由填写的人确认已换成最终构建的记录。

填写方法已在一份临时副本上试过：候选版填全后通过；草稿原样、签字栏空着、只写 SR2、摘要不符、版本为 `3.1.0` 时都被拒绝。试填用的是假值，没有留下任何已签文件。

## 在最终构建上重跑 SR5 题集

题集已经用过，所以这是回归，不是新的正式验收。冻结的脚本只接受当时的构建；[regression.py](../sr5-top1-wire-20261220/regression.py) 把它们复制到新目录，为新的安装包重新冻结，再运行并评分，不改动原有文件。在仓库根目录执行：

```powershell
python -X utf8 -B docs/optimization-plan/evidence/semantic-retrieval-20261116/sr5-top1-wire-20261220/regression.py --repo . --baseline C:/test/before --baseline-commit <对照版本的提交> --candidate C:/test/after --candidate-commit <最终提交> --out C:/test/sr5-regression
```

- 需要 Windows 和 Python 3.11 以上；Node 用安装包自带的，不联网，也不需要模型密钥。
- `--baseline` 与 `--candidate` 是解压后的 Slim 或 Full 包。脚本会核对包内的 `server.js` 与所写提交一致，且两边不是同一个构建。对照可用已公开的 Preview 4 包，或合并前的构建。
- `dev-harness/lib/release-checks.js` 与 `fake-openai-provider.js` 必须与原运行时相同，否则脚本会停下。
- 上次运行用时约 13 分钟，共 2,432 次发送。其中有时延上限（128 条库的预检 p95 最多增加 20 毫秒），所以要在安静的机器上运行。
- 候选在四个库全部通过时退出码为 0。结果在 `scored/summary.json`。
