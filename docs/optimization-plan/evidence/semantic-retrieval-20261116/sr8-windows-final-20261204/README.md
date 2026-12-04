# SR8 最终树回归与 Windows x64 修正包（2026-12-04）

产品打包提交为 `88669b2313f8d0a7ba6e9d5c357963389c4d5c24`。最终回归提交与该提交共用产品树 `72fe93de2c13051f1fd7aa31ac4757cd3ce3635f`。Slim 与普通 Full 沿用候选阶段的显示版本 `3.0.1`。

## 首轮发现与修复

- 已批准、拒绝或过期的提案可能被落盘稍晚的旧运行快照重新计入。任务详情现在以实际干预状态为准，旧运行快照只补尚未登记的提案。旧稀疏记录依来源兼容，新的到期记录明确写入类型及运行身份。旧、修正版各两次真实 HTTP 对照，分别为 39/45、45/45。[两轮对照与兼容检查](repairs/pool-http-red-green.json)
- 用户选中服务商预设后，设置页收到状态更新可能改回 Ollama。更新后的下拉框保留仍存在的选项。用真实 Edge 复测状态刷新、移除选项的正常回落、连接结果保留以及自定义语音模型的登记。[Edge 首轮与复验](repairs/provider-presets.json)
- 保留记忆查找失败时统一对外提示，为工具现有四个输入补上用途描述。更新过时的菜单项、原生工具计数、原子写计数、回合产物和机器人测试的冻结引用。回合产物验收改用服务重启后的实际请求来核对不可逆操作。[回合产物正反对照](repairs/mission-result-review.json) · [机器人测试固定引用](repairs/external-bots-retry-pins-review.json)
- 首轮隐私网关在四路并行中两次超时，已安排到仓库回归器的独占队列，仍使用 120 秒与原断言。SSE 用例继续按 58.5 秒内最多 2 个请求以及 1,000 毫秒的 UI 更新门槛，用真实请求的启动阶段及会话 ID 来确定测量范围。[隐私网关首轮](repairs/privacy-gateway-timeouts.json) · [SSE 首轮与对照](repairs/event-stream-observations.json)

## 候选包与媒体源码

| Windows x64 离线包 | 验证文件数 | 字节数 | SHA-256 |
| --- | ---: | ---: | --- |
| Slim | 985 | 254,887,408 | `5de90616b8f996d920a674d75a06e54e66771088a4c90659e5717479fbdc9dcc` |
| 普通 Full | 18,670 | 1,171,596,892 | `5d2a2cc2b838ff0df98048c376b10f7327137e438c364451d944f24e6d14fe93` |

独立读回每个 ZIP 成员，与上一轮 SR7 的逐件清单及对应 Git 文件比对。两个包各有 9 个已定位的变化文件，包含两个 EXE 及 7 个可与冻结源码逐字节匹配的文件。605 个 Gemma 文件在两包内部及两次打包之间均一致。普通 Full 继续使用上轮已复建三次的媒体源码附件，SHA-256 为 `ac32408f35c66791b53407c75e3b51f04842afa47c41ef17f8a2edd122e491e7`。448 个清单项通过不同 Git 换行设置的复算。[冻结产品与包绑定](final-bindings/product-binding.json) · [普通 Full 媒体源码复建](../sr7-offline-packages-20261204/README.md)

## 两个成品的实包复测

两包各通过 55 项升级、备份恢复及回退检查，其中五条是对实际 EXE 的双逻辑处理器限制的核对。两个包的四项 API 和六项浏览器体验场景各有 16 次最终通过执行。普通 Full 的 Edge 前两轮观测均出现首页卡片瞬时空列表，第三轮 6/6 通过，Chrome 首轮 6/6。原失败证据与真实冷启动补采都已绑定。[Slim 实包体验](slim/journeys/package-journeys.json) · [Full 实包体验](full/journeys/package-journeys.json) · [Full 冷启动目录响应](repairs/full-playbooks-timing-review.json)

两包均通过普通和加密数据、包内 Node 及原生 EXE 的待办状态检查。两包的 Gemma 冷启动、正常重启、缺权重的关键词回退和放回权重后恢复全部通过。Slim 另用实际运行时复测 HTTP、Agent、管家、CLI 和 Edge 侧栏，共 119 项。离线探针覆盖软件服务和模型进程的外部连接，测试机保持联网。[Slim 验收](slim/package.json) · [Full 验收](full/binding.json) · [最终 Gemma 专项](model-final/model-regression.json)

普通 Full 还通过 ACC 初装、复装、OCR、两个 MCP 启动入口、9 项媒体验收与两套独立 DPAPI 数据目录的像素级遮盖。原生待办首跑在规定时间内未等到合成服务商提案，隔离公共能力探测后同包三次 45/45。媒体工具最初拒绝了模型降级试验留下的硬链接副本，从同一 ZIP 单独解压另一份后完成全部测试。测试后重新核对安装目录，18,670 个文件不变。[ACC](full/acc-install.json) · [包内待办](full/packaged-mission-http.json) · [媒体资格](full/full-media-qualification.json) · [加密遮盖](full/protected-region.json) · [测后文件复核](full/post-test-tree.json)

## 最终回归

| 运行 | 通过 | 失败 | 重试后通过 |
| --- | ---: | ---: | ---: |
| 首轮 660 件 | 648 | 12 | 4 |
| 修正版 660 件 | 658 | 2 | 7 |

第二轮剩下两项。生成路由清册补纳入了回合记录用例，实际路由及权限矩阵无变化，重算后 20 项检查通过。线程仲裁用例保留占位直到三条真实 HTTP 读口都返回，并保留原有 900 毫秒模拟回复延迟。旧、新产品原夹具均可复现占位提前结束，修正后的完整用例 103 项通过。最终提交 `6c9971d9` 产品树与第二轮及两个成品相同，另通过 6,248 项单测、100 项静态检查和 15 次 P0/M2 复验。历史的 7 个真实外部调用、4 个用户排除项，以及各夹具在当前环境下的条件跳过记录在回执中。已接受的显式搜索和自动记忆作为候选默认。SR1、SR2、SR5 的正式发布门沿用现行判定。[验收总表](acceptance.json) · [首轮](first-run/receipt.json) · [复跑](final-run/receipt.json) · [清册复算](repairs/route-inventory.json) · [仲裁对照](repairs/thread-arbiter.json) · [最终快通道](regression/final-fast.json) · [P0/M2 复验](p0-repeat/receipt.json)
