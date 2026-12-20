# 如意 3.1 Preview 3 · Media.5 给 Agent 的接手说明

> 本文记录内部 Preview 3 的叠加包。Windows [Preview 4](release-notes/v3.1.0-preview.4.md) 已含这些更新，请直接安装新 ZIP，勿复用 media.5、media.6 或 media.7。

本次为 Windows x64 累计更新。宿主 package.json 保持 3.1.0-preview.3，update-manifest.json 的版本为 3.1.0-preview.3.media.5。Full 和 Slim 使用相同的模型协议、生成工具、播放器和 Tower 登录组件。Full 另带桌面控制运行环境。参考动作 Toolbox 保持独立安装，本轮未更改其运行时。

## 先确认用户要什么

只有用户要求新生成时才提交可能计费的请求。用户提供现有文件、主题链接或 taskId 并希望取回、分析、建模或 K 动画时，应读取原文件或续查。不要因为输出为空、登录失效、工具超时或 Agent 重启就再次提交提示词。不要把登录资料、Cookie、Token、临时签名链接或带用户数据的日志写到工程、补丁或聊天中。

## Tower 路由与设置

1. 在「设置 → 模型分配 → 参考图、视频与音频生成」按用途选择相应服务商、模型和「Tower AI · 网页登录」。对话使用的 Chat、Responses、Anthropic 协议保持独立。生成工具只接收当前工作区内未被占用的目标路径。
2. 公网基础地址为 `https://tower-ai.yottastudios.com/zi/proxy/v1`，双击 `RuyiTower.exe` 登录。内网使用 `http://tower-ai-private.yottastudios.com/zi/proxy/v1`，双击 `RuyiTower-Private.cmd` 登录。HTTP 默认 80，支持显式 :80，明文连接只用于可信内网。已有 HTTPS 内网部署使用 `RuyiTower.exe --private-https`。三种站点登录资料隔离。依赖 Windows WebView2、WebView2Loader.dll 和命令工具权限。
3. 参考图使用 `gemini-nano-banana-2.1`，视频使用 `veo-3.1-fast-generate`。不填写媒体后缀。默认每次确认。只有用户在目标行明确保存「后台自动提交」后，主对话可按每轮每种素材 1、2、3、5 次中的选定上限自动执行。工具执行权限仍然生效。请勿为了免弹窗修改全局权限。自动提交次数是本轮尝试数，无法代表账户金额或跨轮预算。切换服务商或模型后要重新核对授权。
4. 网页模式由 WebView2 操作站内表单，选择模型和选项，提交一次后从地址栏读取主题 ID，再查询 generationBatch.getGenerationBatches。自动模式无需额外鼠标点击，站点登录过期仍需用户登录。独立 API 模式通过 tRPC 调用 generationTopic.createTopic、image.createImage 和状态接口。现有代理凭据查询绘画接口实测 401，通用 /v1/videos 被网关拒绝。请勿把此实现描述成已连通 Tower 的无登录 REST 接口。
5. 内网按同页面、同协议路径适配。仅允许同源素材或相对路径，网页模式支持同源分块取回。禁止自动兜底到公网。遇到外部存储地址应请服务端提供内网同源代理地址。

## 工具调用模板

下面每行都是独立调用。前两行会触发新生成，第三行只查已有任务，使用时替换占位符。不要把这些示例当作执行授权。

```json
{"kind":"image","dest":"refs/prop.png","prompt":"原创橙色玩具潜水艇，三个圆形舷窗，侧前方产品参考图"}
{"kind":"video","dest":"refs/prop.mp4","duration":4,"preset":"turntable","prompt":"原创橙色玩具潜水艇，三个圆形舷窗，浅蓝影棚"}
{"kind":"video","dest":"refs/existing.mp4","taskId":"gt_example~gen_example"}
```

- 新建工具为 `media_generate`。两个文生任务独立执行，不保证几何一致。不要宣称已把静帧作为 Veo 的首帧。需要一致性时对照轮廓、部件数量、遮挡和镜头运动。
- 返回 pending、失败或超时且有 taskId 时，保留原服务商、模型和协议，用原 kind、dest 和 taskId 续查，省略 prompt。已存在文件优先读取。只有一个匹配结果时可直接使用网页 topic 参数值。多个匹配项需完整主题与生成编号。没有编号时先打开绘画历史确认，不自动重试。
- media.auto_limit、media.auto_duplicate、media.auto_unavailable 均代表自动提交未获准。不要通过改写提示、拆子任务或切换会话规避限制。media.auth_failed、media.web_unavailable 时核对站点和登录。若阶段为 submitted，可能已有计费任务。若阶段为 controls、model、setting 或 verify，请核对网页改版。关闭窗口和撤销本地文件都无法撤销远端账单。
- 提示含 `No job was sent` 表示助手没有收到提交，例如 RuyiTower.exe 未启动或另一个 Tower 窗口正在运行。这类尝试不计入自动次数。助手收到提交后发生的失败仍计入次数。新的付费生成不带 taskId，管家在任何权限档都不会代批，须由用户确认。续查已有 taskId 不受此限制。
- 结果文件名以返回的 `output_path` 为准：返回格式不同或目标名已被占用时会改名，例如 `cube-2.jpg`，不会覆盖已有文件。失败结果带 `recoverable_path` 时，生成的文件完整保留在该处，用 `file_move` 移到最终名字，不要重新生成。
- 成功后用返回的 inspect 参数调用 `file_read`。对视频先取 overview 再按时间窗口查看关键姿势。人体动作且已安装对应 Toolbox 时可运行 `motion_build`，用 review.mp4 和 report.json 检查误差，再按用户要求修正 Blender 工程。静物转台应走几何观察和建模路线。

## 相对旧版的代码变更

| 文件 | 行为 |
| --- | --- |
| app/src/01-config.js、app/public/js/provider-settings.js、app/public/locales | 按用途、服务商和模型保存协议。autoLimit 只保留在当前网页登录路线，切换协议后回到手动确认。 |
| app/src/07-autonomy.js、12-tool-dispatch.js、13f-native-tool-schemas.js | 工具发现、权限、工作区路径和生成参数。自动授权只从主对话上下文读取，工具参数不能授权自己。 |
| app/src/11e-media-generation.js | 独立媒体协议、任务编号、轮询、素材校验、同源保护、自动次数上限和重复提示拦截。 |
| desktop/TowerWindow.cs、tower-transport.js、build-tower.ps1 | 原生 WebView2 登录器。--job 显示确认，--auto 后台提交，--read 只查，--check 离线自测。表单改版优先检查模型项、提示框、生成按钮和主题地址。 |
| app/src/09-workflow.js、10-context-governance.js、04i-provider-wire.js、04i-provider-anthropic.js | 将本轮临时提示固定在发起消息，给录音和视频保留首次发送的位置。历史压缩或工具配对修复后重新定位。签名思考仍按真实最后用户消息判断。 |
| app/public/js/reference-player.js、chat-render-primitives.js | 内联预览、播放、逐帧、关键姿势附图及动作工作流入口。 |
| app/server.js、app/src/manifest.json、Ruyi.exe、RuyiTower.exe | 由源码构建的交付物。勿只改 server.js 或只替换单个 EXE。 |

## 核验与边界

公网实测使用独立测试配置、真实 deepseek-flash 对话模型和已登录的 Tower 窗口。Agent 分别自动生成并取回一张 1376×768 图片、一段 1280×720、24 fps、4 秒、96 帧的 H.264 视频。使用真实文件通过如意播放器、逐帧和附图测试。内网只完成模拟验证，必须在部署机器先用已有主题做只读检查。外网和内网密钥不互用。

混合输入回归覆盖视频、图片、音频、并行工具和带图插话。三次续接完整保留 2/2、7/7、10/10 个先前输入项。这是输入稳定性指标，不能换算成实际节省的费用。预算、权限、模型或工具表改变时应以当前上下文为准。

在完整开发仓库执行下列离线回归。发行源码归档是构建所需子集，测试依赖以完整开发仓库为准。

```powershell
node ruyi-workbench/app/build.js --check
node dev-harness/tower-generation.e2e.js
node dev-harness/native-recordings.e2e.js
node dev-harness/media-generation.e2e.js
node dev-harness/media-generation.browser.e2e.js
node dev-harness/i18n.static.e2e.js
.\ruyi-workbench\RuyiTower.exe --check
```
