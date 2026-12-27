# 把你的组件接进 HyperLink

[English](ruyi-hyperlink-components_EN.md)

写给用 MCP 做本地组件的人。组件只要多交一份声明，就能得到这些：

- 提交后由工作台等待，断线或重启后按编号续查，可以随时停止
- 和别的组件一起排队用显卡
- 项目里的历史、比较、选择，放上时间轴并与动作对齐
- 页面上的试听、预览和下载

不用写任何工作台代码。声明写错也不会弄坏组件，它照常当普通 MCP 用，设置页会写明哪个字段不对。

## 声明

放在组件的登记文件（`<组件 id>.json`）里，字段叫 `hyperlink`。下面是一个配音组件：

```json
{
  "schema": 1, "id": "my-voice", "kind": "mcp", "name": "本地配音", "version": "0.1.0",
  "run": { "command": "D:\\voice\\python.exe", "args": ["-m", "my_voice"], "cwd": "D:\\voice" },
  "mcp": { "transport": "stdio" },
  "storesText": true, "sendsOut": false,
  "needs": { "workbench": "3.2.0", "contract": [1, 1] },
  "licences": [
    { "part": "code", "name": "my-voice", "licence": "Apache-2.0" },
    { "part": "weights", "name": "My voice model", "licence": "CC-BY-4.0" }
  ],
  "hyperlink": {
    "schema": 1,
    "studio": "D:\\voice\\studio",
    "tools": {
      "voice_generate": { "role": "submit", "gpu": true, "key": "idempotencyKey" },
      "voice_status":   { "role": "status", "id": "id" },
      "voice_cancel":   { "role": "cancel", "id": "id" }
    },
    "files":  { "roots": ["jobs"], "master": ["audio.speech"], "preview": ["image"] },
    "clock":  { "unit": "ms" },
    "checks": { "integrity": ["artifact_integrity"] }
  }
}
```

| 字段 | 写什么 |
|---|---|
| `studio` | 组件自己的作品目录，完整路径。不能是盘符根、用户目录或工作台数据目录 |
| `tools` | 每个工具的角色：`submit` 提交，`status` 查询，`cancel` 停止，`info` 报告显卡状况。没写进来的工具仍是普通工具 |
| `files.roots` | 作品目录下放文件的文件夹名 |
| `files.master` | 主件的类型。类型的第一段决定用什么方式显示：`audio` `video` `image` `model` `text`，其余算 `data` |
| `files.preview` | 预览件的类型，可以不写 |
| `clock` | `{"unit":"ms"}`，或 `{"unit":"frames","fps":24}` |
| `checks.integrity` | 哪些检查证明文件没坏。只有它们失败才会让记录作废 |

只想要等待和续查，就不写 `files`。

工具上还可以写：

| 字段 | 用处 |
|---|---|
| `gpu` | 要占显卡。工作台保证同时只有一个在提交 |
| `cpu` | `{"argument":"device","value":"cpu"}`，带这个参数时不占显卡 |
| `paid` | 要花钱。每次提交都会先问用户，工具叫什么名字都一样。只有用户自己选了「跳过权限」时不问。Claude Code 和 Kimi Code 也一样：带付费工具的组件不交给它们自己启动，只能经工作台调用，没人能问的时候就不提交。为此 `paid` 要写在登记文件里，只写在组件自己的工具清单里，这两个引擎来不及知道 |
| `network` | 会联网 |
| `key` | 哪个参数收请求键，见下文 |
| `id` | 查询和停止工具里，哪个参数是作业编号，默认 `id` |
| `wait` | 查询工具里，哪个参数是组件自己的等待秒数。工作台总是传 0，自己等 |

声明不能调低权限。你的工具仍按普通 MCP 工具授权。

写进 `tools` 的工具只能往 `studio` 里写文件。工作台据此让几个代理同时使用它们，不锁项目文件夹。会改项目文件的工具不要写进来。

没写进来的工具和普通 MCP 工具完全一样。用户按停止时，工作台先发取消通知。你的组件里没有未完成的作业时，程序随即结束。还有作业时程序继续运行，等最后一个作业结束，被停的那次仍没有回答才结束程序。所以这类工具请处理 MCP 的取消通知（`notifications/cancelled`），否则停止键要等作业做完才真正生效。

## 每个组件都要说清的几件事

不管是 MCP、服务还是按需运行的程序，也不管接不接 HyperLink，登记文件里都写这四项。它们不在 `hyperlink` 里面，直接放在最外层，工作台只在一处读。

| 字段 | 说的是什么 | 不写会怎样 |
|---|---|---|
| `storesText` | 会不会把用户的文字存到这台电脑的磁盘上。台词、识别出来的字、提示词都算，日志和缓存也算 | 按「会」算 |
| `sendsOut` | 交给它的东西有没有可能离开这台电脑。转给别的服务、上传、把内容写进联网的错误报告都算 | 按「可能」算 |
| `needs` | `workbench` 是需要的最低工作台版本，`contract` 是能用的 HyperLink 约定版本，写成 `[最低, 最高]` | 按「都能用」算 |
| `licences` | 许可，一项一行：`part` 为 `code`（程序）、`library` 或 `embedded`（用到的库）、`weights`（模型权重），加 `name` 和 `licence`。权重另写一行，不能并进程序那一行 | 设置页写明「没有写明许可」 |

`storesText` 和 `sendsOut` 只认 `true` 和 `false`，写 `"no"` 等于没写。写错的字段会在设置页点名，组件照常能用。声明了 `sendsOut: false`，`hyperlink.tools` 里却有 `network: true` 的工具，按「可能外传」算。

这些是你对用户的承诺。工作台检查不了程序内部做了什么，设置页会写「它写明……」。

### 隐私保护开着时

隐私保护会先把文字里的私密内容换成代号再发出去。录音换不了，所以只交给不会让它离开这台电脑的组件。识别组件要同时满足：

- 登记里写了 `"sendsOut": false`。工具箱里 asr-shim 0.2.1 和 asr-stream 0.2.0 发布得比这条规矩早，组件管理器装的这两个版本，工作台按文件夹的样子和程序文件的摘要认得，不用改。用脚本或便携包装的认不出来，要用组件管理器重新装一次，或者更新后重新登记。之后的版本都要自己写
- 只听 `127.0.0.1`，端口就是工作台给的那个
- `/health` 回的 `component` 和 `version` 与登记一致，两边都要写版本。每一段录音之前都会问一次，所以 `/health` 要一直答得快，忙的时候也要。没答上来就不发
- 答完 `/health` 不挂断（HTTP/1.1，不回 `Connection: close`）。录音接着在同一条连接上发，挂断了就不发
- 不回重定向。工作台不跟，也不走代理

少一条，录音就不会交过去，用户会看到原因。登记变了（更新，或只改了声明）而旧程序还在跑时，工作台会先让正在识别的录音做完，再换上新程序，因为旧程序没有说过新的话。隐私保护关着时不换，等下次启动工作台。

识别出来的字仍是用户的话：发给模型之前照常换成代号。

随工作台一起装、又把文字存盘的组件（`storesText` 为真），在隐私保护开着时不提供。

### 版本对不上

工作台太旧或组件太旧时，组件不会被启动，它的工具也不会出现。设置页会说清要先更新哪一个，模型查看有哪些组件时也会看到。更新后不用再做什么，用户原来的选择还在。

版本号只比三段数字，所以 3.2.0 的预览版可以用需要 3.2.0 的组件。

### 处理器和显卡

没有显卡也必须能用。需要显卡时优先选不分厂商的运行时（例如 Vulkan）。只能用某一家显卡的，要在说明里写出来。工作台不检查这一条。

## 工具要回什么

提交工具立刻返回，不要等做完：

```json
{ "ok": true, "id": "3f2a…", "state": "queued", "queue": { "lane": "gpu", "ahead": 2 } }
```

查询工具在做的过程中返回：

```json
{ "ok": true, "id": "3f2a…", "state": "running", "stage": "speaking", "progress": 0.4 }
```

做完后返回，`rlink` 是给工作台的交付单：

```json
{
  "ok": true, "id": "3f2a…", "state": "done",
  "rlink": {
    "schema": "ruyi.hyperlink.v1", "profile": "my-voice", "operation": "voice_generate",
    "artifacts": [{
      "path": "jobs/3f2a…/take-1.wav", "role": "master", "type": "audio.speech",
      "bytes": 30924, "sha256": "64cb…", "durationMs": 1930
    }],
    "checks": [
      { "name": "artifact_integrity", "status": "passed" },
      { "name": "loudness", "status": "failed", "reason": "The line is very quiet. Raise the gain and try again." }
    ],
    "timeline": { "unit": "ms", "precision": "segment", "durationMs": 1930,
      "segments": [{ "startMs": 0, "endMs": 1100 }, { "startMs": 1250, "endMs": 1930 }] }
  }
}
```

规则：

- **状态词**：`queued` `running` `cancelling` `done` `partial` `failed` `cancelled`。`partial` 表示只交了一部分主件。
- **编号**：字母、数字、`.`、`_`、`-`，最多 64 位。同一个作业从头到尾用同一个。
- **路径**：相对作品目录，用 `/`，必须在 `<roots 之一>/<作业编号>/` 里面。不能有链接，也不能有空格。
- **摘要**：小写的 SHA-256。每次回答 `done` 之前都要重新核对文件。对不上就回 `state: "failed"` 和以 `artifact_changed` 结尾的 `code`。
- **检查**：`reason` 写成一句人能照着做的话，会直接给用户看。
- **失败**：`state: "failed"` 时把原因写进 `error`，一句话。`ok` 写 `true` 或 `false` 都可以。面板的记录里会显示它。
- **失败的代号**（3.5 起读）：旁边可以再写 `cause: {"code", "value", "limit", "unit"}`。`code` 的写法同检查名，`value`、`limit` 是有限的数，`unit` 最多 12 字。认得的代号（`gpu_memory`、`gpu_out_of_memory`、`gpu_busy`、`gpu_queue_full`、`cuda_unavailable`、`disk_full`、`quality_rejected`、`worker_not_started`、`worker_never_started`、`worker_stopped`、`prompt_batch_failed`、`prompt_batch_timeout`）页面用自己的话说，再做一次有用的还会给「再试」；不认得的照旧显示 `error`。
- **提醒**：答案里可以带 `warnings`，最多 24 句、每句 300 字的纯文字。模型看到的是 `{"kind":"component","reason":"…"}`，它们不进项目记录。
- **组件的名字**：`name` 是中文界面用的，`nameEn` 是英文界面用的，可以不写。
- **标题**：文件可以带 `name`，最多 80 字，例如这句台词的开头。没有标题时面板只写「声音」。换标题不算换文件。
- **更新以后**：同一个作业可以多报字段，也可以多交文件。以前交过的每个文件都要原样还在，否则那条记录会作废。
- **存下来的字**：`name`、`error` 和未通过检查的 `reason` 会以明文留在项目记录里。不要放密钥和隐私。
- **时间**：`segments` 是每句的起止。有了它，时间轴能把某一句对到动作的某一帧。`precision` 可以是 `segment` `word` `cue` `chunk`。
- **分段文件**：整段录音之外还可以每句交一个文件。给它写上 `startMs` 和 `durationMs`，表示它是整段里的哪一截。放上时间轴后它只带自己那几句，句子的编号不变。
- **拒绝**：请求不合格、什么也没做时，回 `{"ok": false, "code": "voice.refused", "executed": false, "error": "…"}`。工作台就知道没有作业要找。

## 让丢了的作业找得回来

提交途中断线时，工作台要知道作业编号才能续查。做法是给提交工具加一个参数，在声明里用 `key` 指出它的名字。
工作台会放进一个 32 位十六进制的键，你的作业编号必须是：

```python
hashlib.sha256(f"ruyi.hyperlink.v1/my-voice/{key}".encode()).hexdigest()[:32]
```

同一个键再来一次，要返回原来那个作业，不要重做。

不支持 `key` 也能用，只是提交途中断线后，用户要自己去组件里看有没有做。

## 作业比对话长

一轮对话结束时作业还没做完，工作台会接着替它看：大约每 15 秒用你的 `status` 工具问一次，声明了 `wait` 的话传 0。
回答作业已结束，文件就会核对并记进作品，那条对话也会被叫醒一次，把结果告诉用户。所以 `status` 要在作业做完之后仍然答得出来，并带上同一份 `rlink`。
连续 10 分钟问不到明确的回答，工作台就不再等，并告诉那条对话没问到结果。

## 和别人共用显卡

写了 `gpu` 就会排队。没有参与 `ruyi.compute.v1` 时，你的作业没结束，别的组件就用不了显卡。工作台这样判断它是否结束：

- 有别的作业想用显卡时，工作台先用你的 `status` 工具问一次。回答已结束，显卡就让出来。
- 不认得这个作业时，请回 `{"ok": false, "code": "voice.unknown_job", "error": "…"}`，`code` 以 `unknown_job` 结尾。显卡也让出来。只写一句 `error` 不算，因为那也可能是别的故障。
- `cancel` 的回答不释放显卡，要等 `status` 说作业已结束。
- 连续 10 分钟问不到明确的回答，或者一小时里状态、阶段、进度都没有变化，也让出来。耗时长的作业请报 `progress`。
- 你的程序退出了，就当作业也没了。
- `status` 请在 4 秒内回答。更晚的回答也算数，但那一次想用显卡的人已经被请回去了。
- 用户可以在面板的记录里手动释放显卡。

如果你的组件参与 `ruyi.compute.v1`，再给一个 `role: "info"` 的工具，在回答里带上 `compute`。
工作台看到它，就允许几个组件同时排在同一条队里。没有它，工作台一次只放一个。

## 工具可以自己带说明

工具清单里的条目可以带 `_meta`，写法与 `tools` 里一样：

```json
{ "name": "voice_clone", "inputSchema": { }, "_meta": { "ruyi.hyperlink/tool": { "role": "submit", "gpu": true } } }
```

这样以后加工具不用改登记文件。登记文件里要先有 `hyperlink` 字段。

## 只给工作台用的工具

从 3.4 起，工作台每次读工具清单（`tools/list`，包括重读和重连）都向扩展组件说明自己是谁：

```json
{ "_meta": { "ruyi.hyperlink/host": { "preflight": [1] } } }
```

认得这个词的引擎，可以只在收到它时多列出只给工作台的工具，并在该条目上写 `_meta["ruyi.hyperlink/preflight"]`，
例如 `{ "protocols": [1], "kinds": ["single"] }`。带这个标记的工具和别的工具分开放，不进模型的工具表，模型也不能调用。
不认识这个词的引擎忽略 `_meta`，什么都不变。用户自己接的 MCP 服务收到的请求和以前一样。
调用时工作台可以在 `params._meta` 里附带自己的话，模型和审计记录都看不到。
要让工作台什么都不说，设环境变量 `RUYI_MOTION_PREFLIGHT=workbench` 后重启。
即使这样，扩展组件自己照样列出的带标记工具，仍然不进模型的工具表。

## 以后的字段

3.4 起，做完的作业可以带一个[结论列表](../components/findings-v1.md)：量了什么、在哪、怎么改。
另外两样格式已定、程序还没有读：[登记的三个新字段](../components/registration-v2.md)、[页面自述](../components/page-v1.md)。

## 试一试

工作台仓库里有一个完整的假配音组件，照着改最快：

- 组件：`dev-harness/lib/fake-voice-component.js`
- 全程测试：`node dev-harness/hyperlink-voice-component.e2e.js`

模型可以这样用：

- `hyperlink {"action":"library","profile":"my-voice"}` 看做过的东西
- `hyperlink {"action":"compare","ref":"…","otherRef":"…"}` 比较两个
- `hyperlink {"action":"file","ref":"…"}` 拿到本机路径
- `hyperlink_select` 选一个，或放上时间轴

## 常见的错

| 现象 | 原因 |
|---|---|
| 设置页说 `studio` 不对 | 用了相对路径，或者写成了盘符根 |
| `The report of the component is not usable: …` | 交付单有问题，后半句写明了哪一项 |
| 一直显示「在做」 | `state` 没有变成结束的词，或 `id` 前后不一致 |
| 隐私保护开着时语音识别被拒 | 登记里没有 `"sendsOut": false`，或者 `/health` 的 `version` 与登记不同 |
| 组件一直显示「暂不提供」 | 看设置页那一行：它会说先更新如意还是先更新组件 |
| 试听不了 | 文件在回执之后被改过，或扩展名不是常见的媒体格式 |
