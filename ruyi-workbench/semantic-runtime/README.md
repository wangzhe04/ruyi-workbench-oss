# 工作台本地语义检索

Windows 普通启动使用 EmbeddingGemma 2 CPU Q4（`embeddinggemma-2-text-q4`，768 维）。解压离线包后运行 `Start-Workbench.cmd`。搜索和首次启动均使用包内模型、分词器、CPU 运行时及包内 Node。桌面版和命令行共用同一选择逻辑。语义开关关闭时仍按关键词搜索。

## 打包与验证

用 `tools/package-offline.ps1` 的 `-Gemma2Profile` 参数传入已验证、含 `asset-lock.json` 的构建 profile。旧参数名 `-Gemma2CandidateProfile` 仍可用。打包器核对来源、实现、运行时、许可证和 Node 摘要，写出 `resources/gemma2/portable-lock.json`；解压后的工作台使用实际安装目录重新绑定文件路径。开发运行也可显式指定 `RUYI_SEMANTIC_GEMMA2_ROOT` 和对应的 `RUYI_SEMANTIC_GEMMA2_LOCK_SHA256`。

仓库不含模型。没有本地 profile 时，可从已公开的 Preview 4 精简包生成（下载约 256 MB，核对固定的大小与 SHA-256，再逐文件核对；目标目录必须是新的）。已有该压缩包时加 `--zip <文件>`，不再下载。

```powershell
node ruyi-workbench/tools/fetch-gemma2-profile.cjs C:/test/gemma2
```

生成的 `C:/test/gemma2/profile` 就是 `-Gemma2Profile` 的值。打包时 PATH 上的第一个 `node.exe` 必须是固定版本，可用同时取出的 `C:/test/gemma2/package/runtime/node`。CI 的发布干跑用的是同一个脚本。

在仓库目录执行以下命令，使用解压包的 Node 与服务入口验证实际模型和搜索结果。

```powershell
node dev-harness/session-search.e2e.js --gemma2-package C:/test/ruyi-full-local
```

## 召回行为

历史搜索对完整可见候选池保留一个语义补充。显式工作台记忆搜索可以补充三个不同的记忆，优先按得分排序，同一记忆的重叠文本片段共用一个名额。最高候选已有强词法依据时沿用原有词法结果。两条路径的最低余弦分数均为 0.70；该分数不表示正确概率。查询明确点名大写标记或编号时，核对可见来源中的完整代号。自动记忆注入不从这条显式搜索路径增加新候选。

会话搜索在分批编码后单独核验来源。整库尚未编码完时，已有关键词匹配的正文字段可以先返回，但必须核清候选来源、算完该字段的所有合格窗口，并通过原文与权限复核。响应仍标记为部分覆盖。纯语义补充需要完整候选池。短时可完成的纯语义查询会在同一请求内复用已有向量继续编码，整次请求仍受原截止时间约束。

目录中的 `install.cjs`、`bundle.cjs` 和 `models.lock.json` 用于显式选取其他历史研究对照模型。当前产品由 `tools/bundle-gemma2.cjs` 交付模型与许可证。
