# HyperLink 视频输入和自适应取帧

**中文** · [English](ruyi-hyperlink-video_EN.md)

工作台通过已有的 `file_read` 读取视频。默认建议先在本地分析镜头和动作变化，选择少量画面交给视觉模型。有些问题需要连续帧或完整音轨，具体选项如下。

| 目的 | 请求 | 实际提供的信息 |
|---|---|---|
| 在短片或已裁短的片段里定位画面变化、优先检查几个时段 | `as:"image", videoMode:"adaptive"` | 按解码时间排序的静帧、选择原因和未命中区间 |
| 精确检查拼接接缝 | `as:"image", videoMode:"frames", firstFrame:48, endFrame:60` | 第 48 至 59 帧逐帧画面。可加 `overviewCount` 作为全片参照 |
| 检查长片 | `as:"image", videoMode:"overview"` 或 `videoMode:"window"` | 时间均匀采样或指定间隔取帧 |
| 让支持视频输入的模型直接接收原视频 | `as:"auto", videoMode:"native"` | 全部源文件，包括其音轨、字幕和容器标签。必须启用原视频输入 |
| 只读元信息 | `as:"text"` | 解码器估计的尺寸、时长和帧率 |

## 按时间轴取证

例如，将拼接接缝和语音强调点分别映射到预览视频的本地时间，再请求画面。

```json
{
  "path": "review.mp4",
  "as": "image",
  "videoMode": "adaptive",
  "frameCount": 12,
  "priorityRanges": [
    { "startMs": 1600, "endMs": 2000 },
    { "startMs": 2460, "endMs": 2650 }
  ]
}
```

区间按优先级排列，最多 8 个。以解码后相对时间为准，起点计入、终点不计入。画面可以包含区间外的上下文。请求只检查特定帧时使用 `frames`。如果源动作和预览经过变速、裁剪或添加片头，请先换算成预览本身的时钟。

本地解码器顺序扫描缩小后的画面，依据相邻帧整体和局部颜色变化定位运动和突变，再按镜头数量、时长、运动强度及重点区间分配帧数。先给重点区间选代表帧，再补充首尾和切换前后的画面，剩余额度兼顾变化和时间间隔。第二遍以同一份字节解码并核对所选帧的时间。无需下载模型。

* `frameCount` 是上限，普通模式默认 12、最多 24，隐私模式默认和上限均为 4。静止短片可能仅需首尾两帧。上限过低或区间过短时部分时段可能没有画面。
* `rlink.frameIndices` 和 `rlink.timestampUs` 逐一对应返回的静帧，按真实时间戳定位可变帧率视频。`rlink.priorityCoverage` 标明每个区间命中的帧号，空数组代表没有对应画面。`coverage.missedPriorityCount` 为未命中的区间数。
* `coverage.indexedCount` 表示本地扫描帧数。`coverage.decisions` 中的 `changePermille` 是千分制的颜色变化指标。只能据此选择检查位置，不能据此认定动作流畅、足部稳定或语义正确。语言模型只能看到交付的画面，帧间内容和声音没有经过审查。
* 非隐私模式的自适应、精确取帧以及按时间定位的概览和窗口取帧都会返回 `rlink.sourceSha256`（概览和窗口另带 `rlink.strategy`）。可与项目登记素材比对。隐私模式不回传原视频指纹，沿用工作台原有受保护的图像处理路径。
* 本地解码需要通过校验的 Windows Full 媒体运行时。可读 MP4、M4V、MOV、MKV、WebM 和 AVI，源文件最大 128 MiB，自适应取帧最多顺序扫描 6000 帧，沿用 30 秒单次解码和输出大小限制。自适应会把整个文件解码两遍，只适合短片：1080p 约两分钟、4K 约半分钟以上的片段可能超时，更长或更大的视频请用 `overview`（按时间定位，任意长度）或 `window`。超限或时间戳异常会明确拒绝，可改请求时间窗口或概览。HyperLink 时间轴建议的取帧参数只读取可见源片段的时间窗口，不扫描整个源文件。

## 原视频授权和回退

在设置中打开当前服务商，在“按模型设置原生媒体输入”选中实际调用的模型，将“视频输入”设为“启用”并保存。这样会授权当前模型接收 `file_read` 读取的原视频，包括带声音的原始文件。请先确认本次任务允许将整个文件交给所选端点。离线机器应配置支持该格式的本地模型服务。

* `videoMode:"native"` 只接受 `path` 和可选的 `as:"auto"`。不能同时要求限定时间、抽帧、忽略音频或只读字幕。旧版无 `videoMode` 的文件读取调用继续可用，但仅靠自动检测到视频模型不再授权上传工作区中的原视频。用户主动添加的附件继续使用原有模型能力设置。
* Chat 兼容模型使用 `video_url` 携带内联数据，单回合内联音视频合计上限为 36 MiB。Responses 兼容模型使用同一端点的 Files 接口和 `input_video_reference`，上限受所有录音和视频合计 128 MiB 限制。客户端请求文件一小时后过期，并在回合结束时请求删除。实际保留期限取决于服务商。
* 如果未开启原视频输入或原文件超出通道限制，显式原视频请求可以在视觉模型上降级为本地概览取帧（`overview`，按时间定位最多 4 帧，不受片长限制）。服务商拒绝视频时，同样用原快照按概览取最多 4 帧。触发这两种降级的多是长片或大文件，因此都不使用需要整片解码两遍的自适应取帧。解码不可用时只返回限制说明。权限或目标变化会扣留已准备的视频。隐私模式明确拒绝原视频请求，需使用受保护的 `as:"image"` 读取。
* `video.original` 的 `prepared` 只说明本回合已准备原文件。模型是否实际收到视频，要以最终请求中的媒体或回退说明为准。不能据此声称已经检查全部帧或听取音频。

### 排查原视频未送达

1. 查看 `workbench_self_status` 的 `capabilities.modalities`。本轮请求模型的 `video` 表示附件可以尝试走原视频通道，`fileVideo` 表示允许发送工作区原视频。`audio` 是独立音频输入设置。这些字段都不能证明服务商已读取文件。隐私模式下禁止发送原始音视频。
2. 在已授权的模型上调用 `file_read` 时可传 `{"path":"clip.mp4","as":"auto","videoMode":"native"}`。Responses 的 `file_read` 显式使用 `strict:false`，只要求 `path`。不要填充抽帧或字幕参数，`subtitleStream:0` 代表明确请求第一个字幕流。
3. 本地附件写入成功后，Responses 还要单独上传至同一服务商的 Files 接口，再通过 `input_video_reference` 和 `video_read` 引用。回退提示和工作台警告中的代码可区分以下情况。

| 提示 | 含义 |
| --- | --- |
| `attachment_read_failed_or_over_limit` | 工作台无法重新打开附件或本轮大小超限 |
| `video_input_disabled_or_unsupported` | 当前模型未启用原视频输入或适配器不支持 |
| `files_http_404` 等 | 服务商 Files 接口返回对应 HTTP 状态码 |
| `files_invalid_id` | Files 成功响应中没有可安全引用的文件 ID |
| `files_timeout` 或 `files_transport_error` | 上传超时或网络传输失败 |
| `model_http_400` 等 | 携带媒体的模型请求遭拒，工作台按状态码或错误内容触发了回退 |

## 回归测试

```powershell
node --test dev-harness/unit/media-video-sampling.test.js dev-harness/unit/media-local-python-startup.test.js dev-harness/unit/provider-wire-protocols.test.js
node dev-harness/native-recordings.e2e.js
node dev-harness/protected-document-video.e2e.js --full-components --video-only
```

最后一项需要设置本地 Full 的 `RUYI_MEDIA_RUNTIME_ROOT` 和 `RUYI_MEDIA_SOURCES_ROOT`。测试通过真实解码器读取测试视频，并将请求发送到回环测试端点，检查实际载荷和权限回退。测试没有调用收费模型评价画面质量。
