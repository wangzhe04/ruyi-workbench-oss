# 普通 Full 的 ACC 与媒体复核

2026-12-05 在 Windows x64 上验收产品提交 `57a29995` 对应的普通 Full。ZIP 共 1,171,367,177 字节，SHA-256 为 `65a10231fa809d1b6592fd711d88aa4002c1f08223241549982304923b44ec6b`。两份独立解压副本分别用于 ACC 安装与原生应用测试。两条 MCP 启动路径、加密会话的媒体处理和普通 Full 的媒体源码附件均通过。[运行回执](runtime.json) · [安装与实包原始日志](runtime-logs.zip)

### 与 SR8 的逐件比较

两个版本各有 18,670 个文件。对照 12 月 4 日 SR8 的包内清单，13,743 个同路径文件内容相同，4,926 个同路径文件变化，另有一个 Playwright 本机缓存链接换名。ACC 以外的八项为启动指南、两个 EXE、服务产物及对应的模块、Gemma 可携锁、CPU 说明和验证器。ACC 内同路径变化共 4,918 项。[复算脚本](verify-delta.py) · [差异、原生模块摘要和每份 wheel 的结果](delta.json)

| ACC 变化 | 项数 | 核验结果 |
|---|---:|---|
| Python 字节码 | 4,869 | 使用包内 Python 3.12，按每个缓存的编译文件名和优化级别重编包内源码，比较全部代码对象，通过 4,869 项 |
| 缓存 wheel | 7 | 验证内部文件集合、大小和 RECORD 摘要。六个第三方 wheel 的 Python 模块与安装目录一致。ACC 自身 wheel 中的 37 个模块由打包器覆盖，安装字节均与冻结 Git 源一致 |
| 已安装发行版的 RECORD | 17 | 2,588 条摘要匹配。37 条指向上述 ACC 源码覆盖。另有 2,145 条未声明摘要 |
| Python 命令入口 | 23 | 22 个 EXE 的启动器前缀均与上轮相同的 pip distlib x64 启动器匹配，逐个读取内嵌入口。一个 Python 脚本的正文与 uiautomation wheel 一致 |
| 安装器嵌套副本、离线清单 | 2 | 嵌套安装器的文件摘要与新旧包的正式根入口以及 Git 源一致。新清单中的 17,595 项与 ZIP 内容完全匹配 |

上述 23 个 Python 辅助入口写有构建时解释器的绝对路径，直接执行 EXE 或按脚本首行启动依赖该路径。正常安装在用户目录注册自己的 `runtime/python/python.exe` 与 `-m ai_computer_control.server`。实测首次 `--ensure` 完成安装，二次执行保留安装状态及既有注册。安装后的两个模块入口都能通过 stdio 握手并列出 108 个工具。测试禁用 pip 索引，HTTP 代理指向回环。[安装回执](runtime.json)

### 媒体实测

- 4,987 个媒体依赖共 413,946,142 字节，全部与产品固定清单一致。OpenCV wheel、`cv2.pyd` 和 FFmpeg DLL 与旧 SR8 字节一致，后两者另与 wheel 成员逐件匹配。源码附件的 SHA-256 为 `ac32408f35c66791b53407c75e3b51f04842afa47c41ef17f8a2edd122e491e7`，内含清单及 57 个核准文件。移除源码输入的对照得到 `media.component_missing`。[材料与对照](runtime.json)
- 新装 ACC 实际载入安装目录下的 `opencv_videoio_ffmpeg500_64.dll`。以 FFmpeg 后端分别写入、读回 VP8、VP9、AV1，各 5 帧。读取时核对 FOURCC、尺寸、帧数和每帧亮度。WebM 写入器提示 VP80、VP90 容器标签兼容性，实际解码读回对应的 FOURCC。[读回数据](runtime.json) · [复测脚本](codec-roundtrip.py)
- 真实 `Ruyi.exe` 在普通和加密数据根完成服务启动、本地模拟提供方调用、文件工具执行和历史续办。加密会话使用包内默认媒体处理器，通过鉴权制作 PNG，模拟接收方仅收到处理后的 PNG，原 BMP 保持完整。两次执行后，解压目录仍与 ZIP 的 18,670 项逐件一致，合计通过九项检查。[原生应用日志](runtime-logs.zip)

### 复现

从仓库根目录运行，以下五个输入均使用绝对路径。`$zip` 指向上述普通 Full。将该 ZIP 分别完整解压到两个新的独立目录，路径设为 `$install`、`$media`。`$out` 指向新建的测试输出根。`$sidecarInput` 指向构建输入中的对应源码附件目录。Python 主机工具使用 3.11 或更高版本，字节码和编解码核验使用包内及安装后的解释器。

~~~powershell
$ev = 'docs/optimization-plan/evidence/semantic-retrieval-20261116'
$old = "$ev/sr7-offline-packages-20261204/full"
$here = "$ev/sr7-package-requalification-20261205/acc"
$head = '57a29995'
$server = '5902ec96ddc6ecf4b47552366b4692cfcedd81f1dc2233b958c27ff6616ba264'
$python = (Get-Command python.exe).Source
$pkgPython = Join-Path $install 'mcp/ai-computer-control/python_embed/python.exe'

& $pkgPython -I -B "$here/verify-delta.py" $zip
& $python "$old/verify-acc.py" --installed $install --output "$out/acc" --head $head
& "$out/acc/profile/AppData/Local/ai-computer-control/runtime/python/python.exe" -I -B "$here/codec-roundtrip.py"
node "$old/verify-material.cjs" $media "$out/material" $sidecarInput $head
& $python "$old/verify-inner.py" --installed $media --report "$out/inner.json" --head $head
node dev-harness/lib/offline-package-qualification.cjs --stage $media --zip $zip --output "$out/application" --expected-server-sha $server --python $python --full-media
~~~

本次另向 `verify-delta.py` 传入 `--donor-manifest <ACC 输入目录/offline-manifest.json>`，校验原始输入清单的 SHA-256 `bd23819d2942f520fd184ba73557cf8fc8034ea48ea7f775266312027656143e` 以及发生变化或新增的 donor 成员。未提供该参数时，复算结果中 `donorManifestVerified` 为 `null`。对旧 SR8 的逐件对照使用仓内冻结清单。
