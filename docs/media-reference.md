# 在如意里用视频做建模和动画参考

**中文** · [English](media-reference_EN.md)

在工作台对话里试试这条指令。

> 生成一段 5 秒的原创机械小鸟收拢翅膀再展开的侧视参考视频，使用 motion 预设，保存到 refs/bird.mp4。先检查全片，再标出收翅、停顿、展开三个关键姿势。按 24 fps 给出关键帧表，等我选定姿势再改工程。

## 配置生成服务

在「设置 → 模型分配 → 参考图、视频与音频生成」选择已有服务商，再从模型列表选择对应 ID。列表把可能匹配的模型排在前面，可手动填写服务商提供的新 ID。保存后生效，不修改对话模型。需要更新地址、密钥或模型列表时，请在「服务商」页面操作。

每一种用途可以启用一个模型。先选服务商、模型、生成接口，再点「保存生成设置」。如意按用途、服务商和模型 ID 记住已选择的接口。切换回同一模型时会恢复。关闭生成仍然保留协议记录。选回自动模式并保存可移除自动匹配型号的手动覆盖。模型 ID 区分大小写，密钥只从原服务商读取。

**对话模型能用，并不代表同一个网关支持生成。** 例如，Veo 和 Nano Banana 出现在聚合服务商列表里，仍需要该服务商明确支持的生成接口。在没有明确路由的网关上，如意会要求单独选择生成协议。只有网关明示支持通过 Chat 或 Responses 返回媒体时，才选这两种接口。协议切换不会更改服务商的对话设置，也不会把密钥转交给另一家服务商。

当前工具输入为文本。需要图片、动作视频或编辑源片的型号不会直接发起纯文字生成。建议先使用文生视频型号，省略时长以使用适配器的默认值。续查任务时请保持相同服务商、模型与接口。

- `media.empty_output` 表示请求返回后没有可用媒体。请先核对任务记录和费用。
- `media.unsupported_endpoint` 表示网关拒绝所选接口路径。请查阅网关文档。
- 401 或 403 请核对凭据和授权，404 请核对基础地址及生成接口。工具不会自动改用另一种协议重交提示词。

| 用途 | 服务商配置 | 调用及产物 |
| --- | --- | --- |
| 参考图和视频 | Chat Completions 或 Responses 兼容网关 | 接收内嵌图片、媒体链接或带链接的 Markdown。Chat 使用版本化路径，Responses 在配置的基础地址后拼接 `/responses`。 |
| 参考图 | Gemini API 或 `/images/generations` | 支持 Base64 和下载链接。请求路径用 .png，实际保存按返回格式使用 .png、.jpg 或 .webp。 |
| 参考视频 | Gemini API 或兼容网关的 JSON `/videos` | 异步查询后保存 MP4。Veo 预设 4 秒，可指定 6 或 8 秒。JSON `/videos` 按 OpenAI Videos（Sora）的请求形状提交，预设 4 秒，可指定 8 或 12 秒。Chat 和 Responses 只在提示词中描述时长与画幅。 |
| 参考视频 | [百炼万相文生视频](https://help.aliyun.com/zh/model-studio/legacy-wan-text-to-video-api-reference)。使用所在地域的业务空间根地址，可带 `/compatible-mode/v1` 或 `/api/v1`，模型 `wan2.6-t2v` | 异步提交，按任务 ID 查询，下载 MP4。横屏 1280×720，竖屏 720×1280 |
| 参考视频 | [腾讯 TokenHub](https://cloud.tencent.com/document/product/1823/135738)，基础地址以 `/v1` 结尾 | 支持文生视频的 [Kling](https://cloud.tencent.com/document/product/1823/135742)、[Vidu](https://cloud.tencent.com/document/product/1823/135756)、[PixVerse](https://cloud.tencent.com/document/product/1823/135325)、[混元](https://cloud.tencent.com/document/product/1823/137202)、[MiniMax](https://cloud.tencent.com/document/product/1823/135737) 指定型号。可从 `hy-video-1.5` 或 `kling-video-v3` 开始。 |
| 参考视频 | [火山方舟 Ark](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh)，选择可用的 Seedance 模型或接入点 ID | 使用 `/api/v3/contents/generations/tasks` 创建和查询任务。 |
| 参考视频 | DashScope 的 [Wan 2.7](https://help.aliyun.com/en/model-studio/text-to-video-api-reference) 与 [HappyHorse](https://help.aliyun.com/en/model-studio/happyhorse-text-to-video-api-reference) | 使用 `resolution`、`ratio` 和时长参数，默认 720P。 |
| 配音 | [OpenAI 兼容语音合成](https://developers.openai.com/api/reference/python/resources/audio/subresources/speech/methods/create)。选择支持 `/v1/audio/speech` 且可返回 MP3 的服务商，填写其可用模型 ID | `voice` 默认 `alloy`，须按所选模型调整。输入是要朗读的台词 |
| 音效 | [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert)，基础地址 `https://api.elevenlabs.io/v1`，模型 `eleven_text_to_sound_v2` | 输入声音描述，保存 MP3 |

生成服务默认关闭。开启后，生成工具会发送提示词或台词给指定服务商，按服务商规则计费。视频预设会在提示词前加上镜头和动作要求。工具不自动上传本地工程或参考图。隐私保护开启时禁用生成。工具遵循执行级权限，完全放行档可能直接发起计费请求。工作区检查点可用于撤销成功记录的文件创建，无法退回服务费用。生成结果不会覆盖已有文件。保存时目标名已被占用（例如上次同名请求已存为 .jpg，或生成期间别处写入了同名文件），结果改存为带编号的新名字，如 `cube-2.jpg`，以返回的 `output_path` 为准。其他原因导致保存失败时，完整的结果文件保留在返回的 `recoverable_path`（同目录下的 `.part` 文件），移到最终名字即可，不需要重新生成。

## Tower AI 网页登录

1. Windows 上先运行如意目录里的 `RuyiTower.exe`，在 [Tower AI 绘画页](https://tower-ai.yottastudios.com/image) 登录并点「登录后关闭」。如意使用独立的 WebView2 用户目录。登录信息保存在本机用户资料里，不需要填写浏览器 Cookie。
2. 在生成设置中选择地址为 `https://tower-ai.yottastudios.com/zi/proxy/v1` 的已有服务商。参考图选 `gemini-nano-banana-2.1`，参考视频选 `veo-3.1-fast-generate`。两行都选「Tower AI · 网页登录」并保存。需要启用命令工具。建议在自动提交前完成一次登录。
3. 默认每次在如意窗口里确认。需要无人值守时，在目标行选「后台自动提交」，为参考图和视频分别选择每轮最多 1、2、3 或 5 次，再保存。仅适用于如意主对话的原生工具，仍遵守执行权限。每轮指一次用户发起的 Agent 回合，图片与视频分别计数。次数限制不等同于费用限制。自动模式无需额外点击 Tower 的生成按钮。登录过期时需要在独立窗口重新登录。
4. 任务处理较久时，把返回的 `taskId`、原 `kind` 与 `dest` 交回 `media_generate`，省略提示词。若只知道网页链接中 `topic=` 后的主题 ID，也可仅传 `gt_…`。同一主题有多个相同模型的结果时，须使用完整的 `gt_…~生成ID`。查询已有任务只读取结果，不提交生成。选择工作区内未占用的新路径。

```json
{"kind":"image","taskId":"gt_example","dest":"refs/still.png"}
{"kind":"video","taskId":"gt_example","dest":"refs/turntable.mp4"}
```

将示例里的 `gt_example` 替换为实际主题 ID。视频使用 720p，默认 4 秒、横屏、关闭配音。图片使用自动比例和 1K。两次文生任务独立运行，当前不会把图片上传给视频模型。

「Tower AI · API」尝试使用原服务商密钥直接调用绘画站点的 tRPC 接口。实测普通代理密钥查询绘画主题返回 401，建议使用网页登录。两个模式都固定访问绘画站点，网页模式不接收服务商密钥。站点的内部接口可能调整。网页登录模式通过绘画页表单提交一次，读取页面分配的主题 ID，再用 `generationBatch.getGenerationBatches` 轮询和取回素材。API 模式通过 `generationTopic.createTopic` 与 `image.createImage` 创建任务，使用 `generationBatch.getGenerationBatches` 与 `generation.getGenerationStatus` 续查。本站未验证通用 REST 生图或视频接口。工具只把本地路径和任务标识返回给 Agent。失败时先查网页记录，避免重复计费。

### 只能访问 Tower 内网的环境

- 在内网电脑上双击程序目录里的 `RuyiTower-Private.cmd`，或运行 `RuyiTower.exe --private`。核对窗口标题里的「内网」和站点域名，登录后关闭。此窗口独立于公网登录，补丁不携带任何登录资料。
- 内网快捷方式默认使用 HTTP 80，明文连接仅适用于可信内网。也支持显式写入 `:80`。仍使用 HTTPS 的独立部署请用 `RuyiTower.exe --private-https` 登录，各站点的登录资料相互隔离。公网仅允许 HTTPS。
- 选择已有内网服务商，或设置单独的服务商。若路径与公网一致，基础地址为 `http://tower-ai-private.yottastudios.com/zi/proxy/v1`。生成设置的参考图与参考视频均选该内网服务商、上面的模型 ID 和「Tower AI · 网页登录」。如意只按域名选站，绘画接口统一使用 `/zi/trpc/lambda/`。
- 先在内网绘画页打开已有任务，复制链接中 `topic=` 后的 ID，按上面的示例让 Agent 只取回素材。预览成功后再新建付费任务。没有主题 ID 或图片与视频属于不同主题时，请分别核对链接。
- 内网模式要求站点直接提供同协议、同域名、同端口的素材或相对路径。网页模式可用本站登录状态分块读取。外部对象存储链接、跳转到其他域名和另一套登录服务可能无法使用。遇到 `media.tower_asset_origin`，请让内网服务端返回同域代理地址，随后用原编号续查。工具不会切到公网重试。
- 内网和公网共用同一套协议适配，内网按同路径假设完成模拟测试。若内网部署修改了接口或依赖外部静态资源，需在内网核对。离线环境需要本机已安装 WebView2 运行时。

## 混合上下文与缓存

如意会在一次任务中尽量保持已发送的内容顺序。文字插话、附图插话和工具截图会出现在已完成的工具结果之后。先前收到的视频和音频会留在第一次发送的位置。每轮临时提示会跟随发起请求的用户消息，结束后随本轮释放。缓存位置只记录偏移和摘要，不把临时上传 ID、媒体副本或账号凭据写入会话。

压缩历史、撤销权限、图片超出预算、调整工具表、切换模型和服务端拒绝某种媒体格式都可能改变可复用前缀。此时如意优先使用当前可见的上下文，重新定位素材。可复用的消息条数与实际计费缓存命中量是不同指标。只有服务商回报的缓存 token 才能用于核算费用。

## 从素材继续工作

1. 展开对话中的生成工具卡，点「播放参考素材」。也可以从「产物」或「文件」点预览。没有生成服务时，同样可以打开已有的本地视频或音频。
2. 选用 0.25× 或 0.5× 慢放、循环，按目标工程选择 24、25、30 或 60 fps。显示帧号从 1 开始，按时间折算，前后步进使用目标工程的帧间隔。可变帧率视频的解码帧不一定一一对应。
3. 点击「附上当前帧」截取选中姿势，或「附上九宫格」等间隔采样全片并标注时间及目标帧号。截图在浏览器本地生成，进入如意附件托盘。检查附件与草稿后再发送。建议使用支持看图的对话模型。
4. 「用此帧建模」「拆解动作」「标记声音时间点」会向现有草稿追加指令。建模可先检查不同角度下的轮廓与结构，K 动画可先列帧号、姿势、接触点和缓动。生成视频里不同视角的尺寸、关节、遮挡可能不一致，需根据工程约束校核。
5. 在支持视频的模型或安装了可用离线解码器的环境里，Agent 可以用 `file_read` 继续检查。没有解码器时可发送播放器截图。创建或修改真实工程还需要相应软件、脚本或 MCP 工具和工程写权限。

## 工具示例

以下每行是一组独立的 `media_generate` 参数。

```jsonl
{"kind":"image","prompt":"青绿色圆角陶瓷方块，白色背景，正交侧视","dest":"refs/cube.png"}
{"kind":"video","preset":"turntable","prompt":"陶瓷水壶，带弧形提手，壶嘴和盖子清晰可见","duration":4,"dest":"refs/pot.mp4"}
{"kind":"video","preset":"motion","prompt":"机械小鸟收拢双翼再展开","duration":5,"dest":"refs/bird.mp4"}
{"kind":"speech","prompt":"准备，展开。","voice":"alloy","dest":"refs/guide.mp3"}
{"kind":"sound","prompt":"A brief flutter of small mechanical wings and a gentle click","duration":2,"dest":"refs/wings.mp3"}
```

- 视频和音效时长为 2 到 15 秒的整数，默认 5 秒。视频还可用 `portrait: true` 和 `preset: "custom"`。输出必须是当前工作区内尚不存在的文件。视频下载上限 100 MiB，音频上限 24 MiB，播放器上限 128 MiB。能否播放取决于浏览器编解码支持。
- 若视频返回 `pending: true`，只传 `kind`、原 `dest` 和返回的 `taskId` 继续查询，不要再带 `prompt`。查询期间保留相同服务商。手动停止本地等待不保证远端任务取消。遇到超时先到服务商核对任务，避免重复计费。
- 音频用于语音和音效，不含歌曲创作。播放器不会把视频自动转换为三维网格或骨骼数据。

## 从动作参考生成 Blender 工程

这部分是按需安装的本地功能。工作台保持零 npm 运行时依赖。需要配套版本的 [ruyi-toolbox](https://github.com/wangzhe04/ruyi-toolbox) 和 uv，在工具箱根目录运行以下命令。

```powershell
.\motion-reference\scripts\install.ps1 -Register
```

脚本创建组件自己的 Python 3.11 环境并自检，安装 MediaPipe、OpenCV、bpy 和 FFmpeg。首次安装需要联网和数 GB 可用空间。工作台通过组件登记发现它，设置中可逐项停用。模型 API 与本地动作组件可以分别启用。使用本地视频无需生成服务密钥。

### 在如意里操作

1. 使用已有视频，或明确要求 Agent 先调用 `media_generate` 生成固定镜头、全身无遮挡的单人动作视频。生成可能计费。先在如意播放器中检查片段。
2. 选择 24、25、30 或 60 fps，暂停在希望重点处理的姿态，按「生成 Blender 动画」。这会把路径、时间和帧率写进输入草稿，确认后发送。工具依赖扩展自动发现、命令工具开关和正常的执行权限。未启用时可继续逐帧查看、截图或制作九宫格。
3. `motion_build` 将源文件复制到临时目录，调用登记的短时工作进程。它提取、对齐并平滑 15 个身体关节，估计身材比例，生成带骨架和蒙皮的分段人形模型，按父子关系把世界方向转为局部四元数并插帧。低置信度间隙短时插值，长时间丢失关节会报错。结果只写入新的工作区目录。
4. 打开结果卡片播放左右对比。点击「复核 F…」可跳到姿态误差较高的帧。Blender 工程在选定帧打开，时间线上有源时间标记。在视频序列编辑器可查看同帧对比。序列使用相对路径，移动工程时一并保留 review.mp4。两端以帧号和源时间对应，无需常驻 Blender 服务，不会远程操纵正在打开的工程。
5. 需要修正时，请 Agent 使用原视频和报告里的 `worstFrames[].seconds` 再算一版，减小 step 或指定起始朝向，改用新目录。比较同一输入、时间区间、视场与置信度下的误差和轮廓重合度，再决定保留哪版。单目深度、手脚接触和遮挡需要查看视频。

### 工具示例

以下是三次独立调用的参数，依次用于 `motion_build`、`motion_search` 和再次 `motion_build`。

```json
{"path":"refs/wave.mp4","dest":"motions/wave","description":"左手抬起挥动后放下","fps":24,"start":0,"seconds":4,"focusSeconds":0.75,"facing":"front","step":6,"passes":2}
```

```json
{"query":"抬手打招呼","path":"motions"}
```

```json
{"path":"motions/wave/motion.json","dest":"motions/wave-compact","description":"短肢角色挥手","rig":"compact","fps":30,"step":3}
```

- 支持 MP4/WebM（128 MiB）、NPZ（32 MiB）和 motion.json（4 MiB）。单次最多 10 秒或 240 帧，取较小值。默认 30 fps、最多 8 秒。视频按标称帧率定位。源时间与 Blender 帧号的关系为 `start + (frame - 1) / fps`。focusSeconds 指原视频时间，超出区间会钳制到首尾帧。
- rig 可选 reference、hero 或 compact，分别使用实测、加长和短肢比例。facing 可选 auto、front 或 back，后两者用来校正第一帧的左右识别。工具箱里的 blender_import.py 可将轨迹导入已有简单 FK 角色的副本。不会重建任意物体、原人物脸部、衣物或复杂绑定。
- passes 取 0–3。每轮在误差较高的位置试补关键帧，只保留降低平均置信度加权投影误差的方案。视频模式还在三个时点试渲染不同身体宽度，按分割轮廓 IoU 选优。最终每帧用 Cycles 渲染。report.json 中 beforePx 和 afterPx 基于 384×384 对齐视图，逐帧 poseErrorPx 为有效关节均值，deltaToTargetPx 为最大偏差关节的目标减投影，向右和向下为正。低置信度比例与轮廓重合度应一起检查。没有原视频时，轮廓目标仅为骨架代理。
- motion_search 只查指定工作区文件夹下一级的已生成项目，最多扫描 512 个目录项，对最近 16 份报告按动作描述、运动特征、骨架和目录名排序。复用本地 EmbeddingGemma 的文本向量接口，未配置、关闭、超时或未就绪时用关键词，结果中的 mode 与 semanticStatus 说明实际路径。它不训练权重，也不把原始视频输入文本编码器。

### Kimodo 评估与兼容范围

[Kimodo](https://github.com/nv-tlabs/kimodo) 提供由文本和时空条件生成动作的专用模型。[动作表示](https://research.nvidia.com/labs/sil/projects/kimodo/docs/key_concepts/motion_representation.html)与普通文本向量不同。当前选择在输出文件处接入，使 Agent 可以导入已有动作，搜索并重定向。将来若有文本直接生成三维动作的需求，可再给独立推理环境增加专用组件，继续复用相同的渲染和评估流程。

使用 Kimodo 的原始单样本 NPZ，数组名须为 `posed_joints`，形状为 `[T,J,3]`。支持 SOMA 77/30、SMPL-X 22、G1 34 关节顺序，读取浮点坐标并将 Y 向上转换为 Blender 的 Z 向上，G1 头部为估算值。请按实际速率设置 sourceFps，默认 30。只导入躯干与四肢运动，不保留全部扭转、手指和接触约束。不要使用 AMASS 导出或含 pickle 对象的数组。

本次用合成数组验证格式，没有运行 Kimodo 生成推理。其代码为 Apache-2.0，检查点与数据需分别核对授权，例如 [SOMA-RP v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2)。考虑[上游运行环境](https://research.nvidia.com/labs/sil/projects/kimodo/docs/getting_started/installation.html)与权重分发要求，当前组件不捆绑 Kimodo、PyTorch 或其权重。

## 本地验证

在仓库根目录使用 Node.js 24，依次运行以下命令。两项测试仅访问本机模拟服务。

```powershell
node ruyi-workbench/app/build.js --check
node dev-harness/native-recordings.e2e.js
node dev-harness/tower-generation.e2e.js
node dev-harness/media-generation.e2e.js
node dev-harness/media-generation.browser.e2e.js
```
