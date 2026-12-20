# HyperLink video input and adaptive frame selection

[中文](ruyi-hyperlink-video.md) · **English**

The workbench reads video through the existing `file_read`. By default, first analyze shots and motion changes locally, then select a small number of frames for the vision model. Some questions need consecutive frames or the full audio track. The options are as follows.

| Purpose | Request | Information actually provided |
|---|---|---|
| Locate visual changes in a short video or trimmed clip and prioritize several periods for review | `as:"image", videoMode:"adaptive"` | Still frames sorted by decode time, selection reasons, and missed intervals |
| Inspect join seams precisely | `as:"image", videoMode:"frames", firstFrame:48, endFrame:60` | Frame-by-frame images from frame 48 to 59. You can add `overviewCount` as a reference for the whole video |
| Inspect long videos | `as:"image", videoMode:"overview"` or `videoMode:"window"` | Uniform sampling over time or frame sampling at a specified interval |
| Let a model that supports video input receive the original video directly | `as:"auto", videoMode:"native"` | The full source file, including its audio track, subtitles, and container tags. Original video input must be enabled |
| Read metadata only | `as:"text"` | Dimensions, duration, and frame rate estimated by the decoder |

## Timeline evidence

For example, map join seams and speech emphasis points to the local time of the preview video, then request frames.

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

Intervals are ordered by priority, up to 8. Use relative time after decoding. The start is included and the end is excluded. Frames may include context outside the interval. Use `frames` when the request checks only specific frames. If the source motion and preview have been retimed, trimmed, or had an intro added, first convert to the preview's own clock.

The local decoder scans downscaled frames sequentially, locates motion and abrupt changes based on overall and local color changes between adjacent frames, then allocates frame counts by number of shots, duration, motion intensity, and priority intervals. It first selects representative frames for priority intervals, then adds frames at the start and end and before and after cuts; the remaining budget balances change and time gaps. The second pass decodes the same bytes and verifies the times of the selected frames. No model download is required.

* `frameCount` is an upper limit. The default is 12 and the maximum is 24 in normal mode; the default and maximum are both 4 in privacy mode. A static short video may need only the first and last frames. If the limit is too low or an interval is too short, some periods may have no frames.
* `rlink.frameIndices` and `rlink.timestampUs` correspond one-to-one to the returned still frames and locate variable-frame-rate videos by actual timestamp. `rlink.priorityCoverage` identifies the frame numbers hit in each interval; an empty array means no corresponding frames. `coverage.missedPriorityCount` is the number of intervals not hit.
* `coverage.indexedCount` is the number of locally scanned frames. `changePermille` in `coverage.decisions` is a color change metric in per mille. Use it only to choose inspection positions; do not use it to conclude that motion is smooth, feet are stable, or semantics are correct. The language model can see only the delivered frames; content between frames and audio have not been reviewed.
* In non-privacy mode, adaptive frame selection, exact frame selection, and time-located overview and window frame selection all return `rlink.sourceSha256` (overview and window also include `rlink.strategy`). You can compare it with assets registered in the project. Privacy mode does not return the original video fingerprint and uses the workbench's existing protected image processing path.
* Local decoding requires a validated Windows Full media runtime. It can read MP4, M4V, MOV, MKV, WebM, and AVI. The maximum source file size is 128 MiB. Adaptive frame selection scans at most 6000 frames sequentially and uses the existing 30-second single-decode and output size limits. Adaptive mode decodes the entire file twice and is suitable only for short videos: clips of about two minutes at 1080p or about half a minute or more at 4K may time out. For longer or larger videos, use `overview` (time-located, any length) or `window`. Requests that exceed limits or have abnormal timestamps are explicitly rejected; change the requested time window or use overview. The frame selection parameters suggested by the HyperLink timeline read only the time window of the visible source segment and do not scan the entire source file.

## Original video authorization and fallback

In Settings, open the current provider, under “Native media inputs by model” select the model actually called, set “Video input” to “Enable”, and save. This authorizes the current model to receive original videos read by `file_read`, including original files with audio. First confirm that this task allows the entire file to be sent to the selected endpoint. Offline machines should be configured with a local model service that supports this format.

* `videoMode:"native"` accepts only `path` and optional `as:"auto"`. You cannot also request time limits, frame extraction, ignoring audio, or reading subtitles only. Older file read calls without `videoMode` remain available, but auto-detecting a video model alone no longer authorizes uploading original videos from the workspace. Attachments added by the user continue to use the existing model capability settings.
* Chat-compatible models use `video_url` to carry inline data. The combined inline audio and video limit per turn is 36 MiB. Responses-compatible models use the Files API of the same endpoint and `input_video_reference`; the limit is constrained by the combined 128 MiB limit for all audio recordings and videos. Client-requested files expire after one hour, and deletion is requested at the end of the turn. The actual retention period depends on the provider.
* If original video input is not enabled or the original file exceeds the channel limit, an explicit original video request can fall back on a vision model to local overview frame selection (`overview`, time-located, up to 4 frames, with no duration limit). When the provider rejects the video, likewise use the original snapshot to select up to 4 overview frames. These two fallbacks are mostly triggered by long videos or large files, so neither uses adaptive frame selection, which requires decoding the entire video twice. When decoding is unavailable, only a limitation message is returned. Permission or target changes withhold the prepared video. Privacy mode explicitly rejects original video requests; use the protected `as:"image"` read.
* `prepared` in `video.original` only means the original file was prepared for this turn. Whether the model actually received the video must be determined from the media or fallback note in the final request. Do not claim based on this that all frames were checked or audio was listened to.

### Troubleshoot original video not delivered

1. Check `capabilities.modalities` in `workbench_self_status`. For the model requested in this turn, `video` means attachments can attempt the original video channel, and `fileVideo` means sending workspace original video is allowed. `audio` is a separate audio input setting. None of these fields proves that the provider has read the file. In privacy mode, sending original audio and video is prohibited.
2. When you call `file_read` on an authorized model, you can pass `{"path":"clip.mp4","as":"auto","videoMode":"native"}`. The Responses `file_read` explicitly uses `strict:false` and requires only `path`. Do not populate frame extraction or subtitle parameters; `subtitleStream:0` explicitly requests the first subtitle stream.
3. After the local attachment is written successfully, Responses must also upload it separately to the same provider's Files API, then reference it through `input_video_reference` and `video_read`. The codes in fallback notices and workbench warnings distinguish the following cases.

| Notice | Meaning |
| --- | --- |
| `attachment_read_failed_or_over_limit` | The workbench cannot reopen the attachment, or this turn exceeds the size limit |
| `video_input_disabled_or_unsupported` | Original video input is not enabled for the current model, or the adapter does not support it |
| `files_http_404` etc. | The provider's Files API returns the corresponding HTTP status code |
| `files_invalid_id` | The Files success response contains no file ID that can be safely referenced |
| `files_timeout` or `files_transport_error` | Upload timed out or network transfer failed |
| `model_http_400` etc. | A model request carrying media was rejected; the workbench triggered fallback based on the status code or error content |

## Regression tests

```powershell
node --test dev-harness/unit/media-video-sampling.test.js dev-harness/unit/media-local-python-startup.test.js dev-harness/unit/provider-wire-protocols.test.js
node dev-harness/native-recordings.e2e.js
node dev-harness/protected-document-video.e2e.js --full-components --video-only
```

The last item requires setting `RUYI_MEDIA_RUNTIME_ROOT` and `RUYI_MEDIA_SOURCES_ROOT` for local Full. The test reads a test video through the real decoder and sends requests to a loopback test endpoint, checking the actual payload and permission fallback. The test does not call a paid model to evaluate visual quality.
