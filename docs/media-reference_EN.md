# Using video as modeling and animation reference in Ruyi

[中文](media-reference.md) · **English**

Try this instruction in a workbench conversation.

> Generate a 5-second original side-view reference video of a mechanical bird folding its wings and then spreading them, using the motion preset, and save it to refs/bird.mp4. Check the full video first, then mark the three key poses: wing fold, pause, and wing spread. Give a keyframe table at 24 fps. Wait for me to select the poses before changing the project.

## Configure generation services

In "Settings → Model Assignment → Reference Image, Video, and Audio Generation", select an existing provider, then select the corresponding ID from the model list. The list places potentially matching models first. You can manually enter a new ID offered by the provider. The change takes effect after saving and does not modify the chat model. To update the address, key, or model list, use the provider page.

Each purpose can enable one model. First select the provider, model, and generation interface, then click "Save media settings". Ruyi remembers the selected interface by purpose, provider, and model ID. It restores it when you switch back to the same model. Turning generation off still keeps the protocol record. Selecting automatic mode again and saving removes the manual override for the auto-matched model. Model IDs are case-sensitive. The key is read only from the original provider.

**The fact that the chat model works does not mean the same gateway supports generation.** For example, even if Veo and Nano Banana appear in an aggregator provider list, that provider must still explicitly support the generation interface. On a gateway without explicit routing, Ruyi requires you to select the generation protocol separately. Select these two interfaces only when the gateway explicitly supports returning media through Chat or Responses. Switching the protocol does not change the provider's chat settings and does not transfer the key to another provider.

The current tool input is text. Models that require images, motion video, or source footage to edit do not directly start text-only generation. Start with a text-to-video model and omit duration to use the adapter default. When checking a task again, keep the same provider, model, and interface.

- `media.empty_output` means no usable media was returned with the response. First check the task record and charges.
- `media.unsupported_endpoint` means the gateway rejected the selected interface path. Consult the gateway documentation.
- For 401 or 403, check credentials and authorization. For 404, check the base address and generation interface. The tool does not automatically switch to another protocol to resubmit the prompt.

| Purpose | Provider configuration | Calls and outputs |
| --- | --- | --- |
| Reference images and video | Gateway compatible with Chat Completions or Responses | Accepts embedded images, media links, or Markdown with links. Chat uses a versioned path. Responses appends `/responses` to the configured base address. |
| Reference image | Gemini API or `/images/generations` | Supports Base64 and download links. The request path uses .png. The saved file uses .png, .jpg, or .webp according to the returned format. |
| Reference video | Gemini API or the JSON `/videos` endpoint of a compatible gateway | Polls asynchronously, then saves MP4. Veo defaults to 4 seconds and can specify 6 or 8 seconds. JSON `/videos` is submitted in the OpenAI Videos (Sora) request shape. It defaults to 4 seconds and can specify 8 or 12 seconds. Chat and Responses describe duration and aspect ratio only in the prompt. |
| Reference video | [Bailian Wan text-to-video](https://help.aliyun.com/zh/model-studio/legacy-wan-text-to-video-api-reference). Use the business workspace root address for the region. It may include `/compatible-mode/v1` or `/api/v1`. Model `wan2.6-t2v` | Submits asynchronously, queries by task ID, and downloads MP4. Landscape 1280×720; portrait 720×1280. |
| Reference video | [Tencent TokenHub](https://cloud.tencent.com/document/product/1823/135738). The base address ends with `/v1` | Supports specified text-to-video models from [Kling](https://cloud.tencent.com/document/product/1823/135742), [Vidu](https://cloud.tencent.com/document/product/1823/135756), [PixVerse](https://cloud.tencent.com/document/product/1823/135325), [Hunyuan](https://cloud.tencent.com/document/product/1823/137202), and [MiniMax](https://cloud.tencent.com/document/product/1823/135737). You can start with `hy-video-1.5` or `kling-video-v3`. |
| Reference video | [Volcengine Ark](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh). Select an available Seedance model or endpoint ID | Use `/api/v3/contents/generations/tasks` to create and query tasks. |
| Reference video | DashScope's [Wan 2.7](https://help.aliyun.com/en/model-studio/text-to-video-api-reference) and [HappyHorse](https://help.aliyun.com/en/model-studio/happyhorse-text-to-video-api-reference) | Use the `resolution`, `ratio`, and duration parameters. The default is 720P. |
| Voiceover | [OpenAI-compatible speech synthesis](https://developers.openai.com/api/reference/python/resources/audio/subresources/speech/methods/create). Select a provider that supports `/v1/audio/speech` and can return MP3. Enter an available model ID from that provider | `voice` defaults to `alloy` and must be adjusted for the selected model. The input is the line to read aloud. |
| Sound effects | [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert), base address `https://api.elevenlabs.io/v1`, model `eleven_text_to_sound_v2` | Enter a sound description and save MP3. |

Generation services are off by default. When enabled, the generation tool sends prompts or dialogue to the specified provider and charges according to the provider's rules. Video presets prepend camera and motion requirements to the prompt. The tool does not automatically upload local projects or reference images. Generation is disabled when privacy protection is enabled. The tool follows execution-level permissions. The full-allow tier may directly initiate billable requests. Workspace checkpoints can be used to undo file creation recorded as successful but cannot refund service charges. Generation results do not overwrite existing files. If the target name is already occupied when saving (for example, the previous request with the same name was saved as .jpg, or a file with the same name was written elsewhere during generation), the result is saved under a new numbered name, such as `cube-2.jpg`. Use the returned `output_path` as the final path. If saving fails for another reason, the complete result file is kept at the returned `recoverable_path` (a `.part` file in the same directory). Move it to the final name. No need to regenerate.

## Tower AI · Web sign-in

1. On Windows, first run `RuyiTower.exe` in the Ruyi directory. Sign in on the [Tower AI drawing page](https://tower-ai.yottastudios.com/image) and click "Close after sign-in". Ruyi uses a separate WebView2 user directory. Sign-in information is saved in local user data. You do not need to enter browser cookies.
2. In the generation settings, select an existing provider whose address is `https://tower-ai.yottastudios.com/zi/proxy/v1`. Select `gemini-nano-banana-2.1` for reference images and `veo-3.1-fast-generate` for reference videos. Select "Tower AI · Web sign-in" in both rows and save. The command tool must be enabled. We recommend completing one sign-in before automatic submission.
3. By default, confirm in the Ruyi window each time. For unattended operation, select "Background auto-submit" on the target row, choose at most 1, 2, 3, or 5 times per round for reference images and videos respectively, then save. This applies only to native tools in the Ruyi main conversation and still obeys execution permissions. A round means one user-initiated Agent turn; images and videos are counted separately. The count limit is not the same as a cost limit. Automatic mode needs no additional click on Tower's generate button. When sign-in expires, sign in again in the separate window.
4. When a task takes a long time to process, pass the returned `taskId`, original `kind`, and `dest` back to `media_generate`, and omit the prompt. If you know only the topic ID after `topic=` in the web link, you can also pass only `gt_…`. When a topic has multiple results for the same model, you must use the full `gt_…~generation ID`. Querying an existing task only reads results and does not submit a generation. Select a new path in the workspace that is not already in use.

```json
{"kind":"image","taskId":"gt_example","dest":"refs/still.png"}
{"kind":"video","taskId":"gt_example","dest":"refs/turntable.mp4"}
```

Replace `gt_example` in the example with the actual topic ID. Video uses 720p, with defaults of 4 seconds, landscape, and voiceover off. Images use automatic aspect ratio and 1K. The two text-to-media tasks run independently. Currently, images are not uploaded to the video model.

"Tower AI · API" attempts to use the original provider key to call the drawing site's tRPC interface directly. In testing, a normal proxy key returned 401 when querying drawing topics; web sign-in is recommended. Both modes always access the drawing site; web mode does not accept provider keys. The site's internal interfaces may change. Web sign-in mode submits once through the drawing page form, reads the topic ID assigned by the page, then uses `generationBatch.getGenerationBatches` to poll and retrieve assets. API mode creates tasks through `generationTopic.createTopic` and `image.createImage`, and continues polling with `generationBatch.getGenerationBatches` and `generation.getGenerationStatus`. Generic REST image or video generation interfaces have not been verified on this site. The tool returns only local paths and task identifiers to the Agent. On failure, check the web records first to avoid duplicate billing.

### Environments that can access only the Tower intranet

- On an intranet computer, double-click `RuyiTower-Private.cmd` in the program directory, or run `RuyiTower.exe --private`. Verify "Intranet" and the site domain in the window title, sign in, then close. This window is independent of public web sign-in. The patch does not carry any sign-in data.
- The intranet shortcut uses HTTP 80 by default. Plaintext connections are only for trusted intranets. Explicitly writing `:80` is also supported. For standalone deployments that still use HTTPS, sign in with `RuyiTower.exe --private-https`. Sign-in data for each site is isolated. The public network allows only HTTPS.
- Select an existing intranet provider, or set a separate provider. If the path matches the public network, the base address is `http://tower-ai-private.yottastudios.com/zi/proxy/v1`. In the generation settings, select this intranet provider, the model IDs above, and "Tower AI · Web sign-in" for both reference images and reference videos. Ruyi selects the site only by domain. Drawing interfaces uniformly use `/zi/trpc/lambda/`.
- First open an existing task on the intranet drawing page. Copy the ID after `topic=` in the link, and ask the Agent to retrieve only the assets according to the example above. Create a new paid task only after the preview succeeds. If there is no topic ID, or the image and video belong to different topics, verify the links separately.
- Intranet mode requires the site to directly provide assets or relative paths with the same protocol, domain, and port. Web mode can read in chunks using the site's sign-in state. External object storage links, redirects to other domains, and a different sign-in service may not work. If `media.tower_asset_origin` occurs, ask the intranet server to return a same-domain proxy address, then continue polling with the original ID. The tool will not switch to the public network to retry.
- Intranet and public network share the same protocol adapter. Intranet mock tests are completed under the same-path assumption. If the intranet deployment changes interfaces or depends on external static resources, verify on the intranet. Offline environments require the WebView2 runtime to be installed locally.

## Mixed context and cache

Ruyi tries to preserve the order of content already sent within a task. Text interjections, image interjections, and tool screenshots appear after completed tool results. Previously received video and audio remain at the position where they were first sent. The temporary prompt for each round follows the user message that initiates the request and is released with the round after it ends. Cache locations record only offsets and digests. Temporary upload IDs, media copies, and account credentials are not written to the session.

Compressing history, revoking permissions, images exceeding the budget, adjusting the tool table, switching models, and the server rejecting a media format may all change the reusable prefix. At this point, Ruyi prioritizes the currently visible context and relocates assets. The number of reusable messages and the actual billed cache hit volume are different metrics. Only cache tokens reported by the provider can be used for cost accounting.

## Continue working from assets

1. Expand the generation tool card in the conversation and click "Play reference asset". You can also open a preview from "Artifacts" or "Files". Without a generation service, you can still open an existing local video or audio file.
2. Use 0.25× or 0.5× slow motion and loop. Select 24, 25, 30, or 60 fps for the target project. Displayed frame numbers start at 1 and are converted from time. Stepping forward and back uses the target project's frame interval. Decoded frames of variable frame rate video do not necessarily correspond one to one.
3. Click "Attach frame" to capture the selected pose, or "Attach 3×3 sheet" to sample the whole clip at equal intervals and label the time and target frame number. Screenshots are generated locally in the browser and enter the Ruyi attachment tray. Check the attachments and draft before sending. A chat model that supports image viewing is recommended.
4. "Model from frame", "Plan keyframes", and "Mark audio cue" append instructions to the existing draft. For modeling, first check the silhouette and structure from different angles. For keyframe animation, first list frame numbers, poses, contact points, and easing. In generated video, size, joints, and occlusion may be inconsistent across views and must be checked against project constraints.
5. In a model that supports video or an environment with a working offline decoder installed, the Agent can use `file_read` to continue checking. With no decoder, you can send a player screenshot. Creating or modifying a real project also requires the corresponding software, script, or MCP tool and project write permission.

## Tool examples

Each line below is a separate set of `media_generate` parameters.

```jsonl
{"kind":"image","prompt":"Teal rounded ceramic cube, white background, orthographic side view","dest":"refs/cube.png"}
{"kind":"video","preset":"turntable","prompt":"Ceramic kettle with an arched handle, spout and lid clearly visible","duration":4,"dest":"refs/pot.mp4"}
{"kind":"video","preset":"motion","prompt":"Mechanical bird folds its wings then spreads them","duration":5,"dest":"refs/bird.mp4"}
{"kind":"speech","prompt":"Ready, unfold.","voice":"alloy","dest":"refs/guide.mp3"}
{"kind":"sound","prompt":"A brief flutter of small mechanical wings and a gentle click","duration":2,"dest":"refs/wings.mp3"}
```

- Video and sound effect durations are integers from 2 to 15 seconds, default 5 seconds. Video also supports `portrait: true` and `preset: "custom"`. The output must be a file that does not already exist in the current workspace. Video download limit 100 MiB, audio limit 24 MiB, player limit 128 MiB. Playback depends on browser codec support.
- If video returns `pending: true`, pass only `kind`, the original `dest`, and the returned `taskId` to continue querying. Do not include `prompt` again. Keep the same provider during querying. Manually stopping the local wait does not guarantee cancellation of the remote task. On timeout, check the task with the provider first to avoid duplicate billing.
- Audio is for speech and sound effects, not song creation. The player does not automatically convert video into 3D mesh or skeleton data.

## Generate a Blender project from motion reference

This is an optional local feature installed on demand. The workbench keeps zero npm runtime dependencies. It requires a matching version of [ruyi-toolbox](https://github.com/wangzhe04/ruyi-toolbox) and uv. Run the following command in the toolbox root directory.

```powershell
.\motion-reference\scripts\install.ps1 -Register
```

The script creates the component's own Python 3.11 environment and runs a self-check, and installs MediaPipe, OpenCV, bpy, and FFmpeg. The first installation requires network access and several GB of free space. The workbench discovers it through component registration. Each item can be disabled separately in settings. The model API and the local motion component can be enabled separately. Using local video does not require a generation service key.

### Working in Ruyi

1. Use an existing video, or explicitly ask the Agent to first call `media_generate` to generate a single-person motion video with a fixed camera and the full body unobstructed. Generation may incur charges. First check the clip in the Ruyi player.
2. Select 24, 25, 30, or 60 fps, pause at the pose you want to focus on, and click "Build Blender animation". This writes the path, time, and frame rate into the input draft. Confirm and send. The tool depends on automatic extension discovery, the command tool switch, and normal execution permissions. If not enabled, you can continue to view frame by frame, take screenshots, or make a 3×3 sheet.
3. `motion_build` copies the source file to a temporary directory and calls the registered short-lived worker process. It extracts, aligns, and smooths 15 body joints, estimates body proportions, and generates a segmented humanoid model with a skeleton and skinning. It converts world directions to local quaternions according to the parent-child hierarchy and interpolates frames. It briefly interpolates gaps of low confidence. Missing joints for a long time cause an error. Results are written only to a new workspace directory.
4. Open the result card and play the side-by-side comparison. Click "Review F…" to jump to a frame with higher pose error. The Blender project opens at the selected frame, with source time markers on the timeline. You can view the same-frame comparison in the Video Sequence Editor. The sequence uses relative paths. Keep review.mp4 with the project when moving it. Both sides correspond by frame number and source time. No persistent Blender service is required, and it does not remotely control an open project.
5. When corrections are needed, ask the Agent to compute another version using the original video and `worstFrames[].seconds` from the report, reduce step or specify the starting orientation, and use a new directory. Compare error and silhouette overlap under the same input, time range, field of view, and confidence, then decide which version to keep. Monocular depth, hand and foot contact, and occlusion require viewing the video.

### Tool Example

The following are the parameters for three separate calls, used in order for `motion_build`, `motion_search`, and `motion_build` again.

```json
{"path":"refs/wave.mp4","dest":"motions/wave","description":"Raise the left hand, wave, then lower it","fps":24,"start":0,"seconds":4,"focusSeconds":0.75,"facing":"front","step":6,"passes":2}
```

```json
{"query":"raise hand to greet","path":"motions"}
```

```json
{"path":"motions/wave/motion.json","dest":"motions/wave-compact","description":"Short-limbed character waving","rig":"compact","fps":30,"step":3}
```

- Supports MP4/WebM (128 MiB), NPZ (32 MiB), and motion.json (4 MiB). A single call allows at most 10 seconds or 240 frames, whichever is smaller. The default is 30 fps, with a maximum of 8 seconds. Video is indexed by nominal frame rate. The relationship between source time and Blender frame number is `start + (frame - 1) / fps`. focusSeconds refers to the original video time; values outside the range are clamped to the first or last frame.
- rig can be reference, hero, or compact, using measured, lengthened, and short-limb proportions respectively. facing can be auto, front, or back; the latter two correct left/right identification on the first frame. The toolbox's blender_import.py can import the trajectory into a copy of an existing simple FK character. It does not reconstruct arbitrary objects, the original character's face, clothing, or complex rigs.
- passes takes 0–3. Each round tries adding keyframes at positions with higher error, and keeps only candidates that reduce the mean confidence-weighted projection error. Video mode also test-renders different body widths at three time points and selects the best by segmentation contour IoU. Each frame is finally rendered with Cycles. In report.json, beforePx and afterPx are based on a 384×384 aligned view; per-frame poseErrorPx is the mean over valid joints; deltaToTargetPx is target minus projection for the joint with the largest deviation, positive to the right and downward. Check the low-confidence ratio together with contour overlap. Without the original video, the contour target is only a skeleton proxy.
- motion_search searches only generated projects one level below the specified workspace folder, scans at most 512 directory entries, and ranks the 16 most recent reports by motion description, motion features, skeleton, and directory name. It reuses the local EmbeddingGemma text vector interface; when it is not configured, is disabled, times out, or is not ready, it uses keywords. The mode and semanticStatus in the results indicate the actual path. It does not train weights, nor does it feed raw video to the text encoder.

### Kimodo Evaluation and Compatibility Scope

[Kimodo](https://github.com/nv-tlabs/kimodo) provides a dedicated model for generating motion from text and spatiotemporal conditions. The [motion representation](https://research.nvidia.com/labs/sil/projects/kimodo/docs/key_concepts/motion_representation.html) differs from ordinary text vectors. The current option integrates at the output file, so the Agent can import existing motion, search, and retarget. If direct text-to-3D motion generation is needed in the future, a dedicated component can be added to a separate inference environment, continuing to reuse the same rendering and evaluation flow.

Use Kimodo's raw single-sample NPZ; the array name must be `posed_joints`, with shape `[T,J,3]`. It supports SOMA 77/30, SMPL-X 22, and G1 34 joint orders, reads floating-point coordinates, and converts Y-up to Blender's Z-up; the G1 head is an estimated value. Set sourceFps to the actual rate; the default is 30. It imports only torso and limb motion and does not retain all twist, finger, and contact constraints. Do not use AMASS exports or arrays containing pickle objects.

This time, synthetic arrays are used to verify the format; Kimodo generation inference was not run. Its code is Apache-2.0; checkpoints and data require separate license checks, for example [SOMA-RP v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2). Considering the [upstream runtime environment](https://research.nvidia.com/labs/sil/projects/kimodo/docs/getting_started/installation.html) and weight distribution requirements, the current component does not bundle Kimodo, PyTorch, or their weights.

## Local Verification

At the repository root, use Node.js 24 and run the following commands in order. The two tests only access the local mock service.

```powershell
node ruyi-workbench/app/build.js --check
node dev-harness/native-recordings.e2e.js
node dev-harness/tower-generation.e2e.js
node dev-harness/media-generation.e2e.js
node dev-harness/media-generation.browser.e2e.js
```
