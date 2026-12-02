# SR4 消息向量复用实包复验

在同一台 Windows 主机上依次测试上一份 Slim 和提交 `476dcbb3` 的新 Slim。固定题沿用上轮的三条自然改写。聊天与摘要由本机脚本化提供方驱动，查询和文档编码使用包内 Gemma。每次运行单独创建合成会话和目录。[逐文件包绑定](package.json) · [汇总与证据哈希](summary.json)

## 正式 EXE

用上一轮的原始场景脚本直接启动新包 `Ruyi.exe serve`，未注入计数器。两个连续 L2 之间加入一轮工具读取，估算 token 分别从 3787 降至 435、3553 降至 503。把恢复索引列出的第一个引用交回工具可得到原值；旧工具快照引用也可重读。另一会话复用工具和消息引用均被拒绝。[原始回执](candidate-exe/observations.json)

三道题每题只发一次。三次均得到完整覆盖，每条结果都带可验证的消息引用，按引用与偏移重读出原用户消息中的 `6417.35 CNY`。题组标注的纯语义判定要求语义分数为正、没有词法分数并且重读结果逐字匹配。此轮三题均达到该条件，语义分数依次为 0.78270、0.74206、0.75277。上一包正式首答为 0/3。[固定题和预先定义的成功条件](../sr4-accepted-search-20261202/meaning-fixtures.json) · [上一包首轮](../sr4-accepted-search-20261202/final-package/summary.json)

## 缓存诊断

另用各自包内 Node 加载同包服务，三个固定问句各在同一提供方回合调用三次。测试进程只增加计数、集合重合比较和耗时采样；源码绑定和观察边界见探针。完整池的片段数依次为 19、21、23。下表汇总九次完整消息池调用，工具的其他来源、专门重验单条消息和预热阶段单列或排除。[旧包逐次计数](baseline-profile/summary.json) · [新包逐次计数](candidate-profile/summary.json)

| 观测 | 上一包 | 修正版 |
|---|---:|---:|
| 完整消息池就绪次数 | 4/9 | 9/9 |
| 按工具引用重读准确原文 | 6/9 | 9/9 |
| 初始文档缓存命中次数合计 | 0 | 183 |
| 实际发给 worker 的文档片段数 | 173 | 6 |
| 每题第 2、3 次调用的准入阶段耗时范围 | 883–961 ms | 11–14 ms |

两个包中，每轮完整消息池的 epoch 和 revision 都相对上一次完整扫描变化，绑定证明的窗口身份重合均为零。同题重复扫描里，序号、行身份、原文与隐私投影摘要、窗口起止位置全部相同的片段数依次为 19、21、23。新版每个新问首次仅提交两个新增片段；同题后两次均无需向 worker 提交文档。计数器仅导出比较结果和数量。跨运行的总耗时受主机负载影响。[基线原始计数](baseline-profile/counts.ndjson) · [候选原始计数](candidate-profile/counts.ndjson)

## 复跑

在仓库根目录设置 `$repo` 为仓库绝对路径，`$pkg` 为候选解压目录，`$output` 为已有的临时目录。两条运行命令按顺序执行并分别使用全新目录。旧包计数可用上一包解压目录和服务 SHA `5dabf11971048da7188eda9fcc0d8c84b45ace259716e8f1496913b309b55889` 复跑。

```powershell
$evidence = Join-Path $repo 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr4-observation-reuse-20261202'
$server = '1c066bb56e26e7a5c784fcaa2e319239638663dd512db1223d5cea162609122b'
node "$evidence/run-stage.cjs" exe $repo $pkg "$output/exe" $server
node "$evidence/run-stage.cjs" profile $repo $pkg "$output/profile" $server
node "$evidence/summarize-reuse.cjs" "$output/profile"
python "$evidence/verify-package.py" $repo $baselineZip $candidateZip $pkg 476dcbb3e3781001def606323f2a60c1df2e6460
```

包绑定脚本逐一比较新 ZIP 的 981 个文件与解压目录，并把服务脚本、149 个源文件和 126 个界面文件与 Git 提交、工作树字节核对。复跑需要保留与提交对应的产品工作树。605 个 Gemma 模型和运行时资源文件及包内 Node 均与上一包一致。[包与源码指纹](package.json)
