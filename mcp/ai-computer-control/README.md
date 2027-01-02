# 桌面控制（Ruyi Computer Control）

桌面控制基于 MCP (Model Context Protocol)，支持离线部署。见 [1.10.0 更新记录](CHANGELOG.md)。

## 功能概览

| 类别 | 工具数 | 说明 |
|------|--------|------|
| 屏幕截图 | 4 | 全屏/区域截图、屏幕信息、图像定位（find_on_screen） |
| 窗口截图 | 1 | window_screenshot（PrintWindow，可截后台窗口） |
| 鼠标操作 | 6 | 点击、移动、拖拽、滚动、定点滚动（scroll_at）、获取位置 |
| 键盘操作 | 5 | 打字、按键、快捷键、按下/释放 |
| 剪贴板 | 2 | 读取/设置剪贴板 |
| 窗口管理 | 9 | 列表、聚焦、调整大小/位置、最小化/最大化/关闭/置顶 |
| 应用管理 | 3 | 启动应用、进程列表、结束进程 |
| 文件系统 | 7 | 读写文件、目录浏览、复制/移动/删除、文件信息 |
| Shell | 1 | 执行命令行命令 |
| 系统信息 | 3 | 系统信息、等待、环境变量 |
| 浏览器 (可选) | 12 | 默认用系统浏览器打开URL；可选 Playwright/CDP 点击、输入、截图、提取文本、JS执行、导航、标签页与后端状态 |
| 文档读写 | 4 | 读取Word/Excel/PDF、创建Word、创建Excel、导出PDF（中文字体自动内嵌） |
| Office 模板体系 | 4 | excel_beautify / excel_chart / write_pptx / chart_image——模板驱动出「好看」，三套设计系统（青花商务/墨白极简/活力现代），中文字体纪律（w:eastAsia） |
| Office 读取 | 2 | excel_read（结构化读表，含公式）/ pdf_read_pages（分页读大 PDF） |
| 图像工具 | 2 | image_info / image_resize（等比缩放/格式转换） |
| 对话框 | 2 | Toast通知、消息框 |
| 批处理 | 2 | batch_actions / macro_run 一次调用跑多步 |
| 音频提示 | 3 | beep / notify_attention / play_sound |
| 桌面扩展 | 7 | 像素取色、剪贴板图像读写、显示器枚举、DPI、等待窗口/空闲 |
| UI Automation (可选) | 5 | ui_inspect / ui_find / ui_invoke / ui_step（找、按、等、只回变化，一次做完）/ ui_steps（一次几步，步步核对）；无 uiautomation 时优雅降级 |
| OCR (可选) | 5 | ocr_image / ocr_screen / ocr_click / ocr_find_text / ocr_available_languages（无 winsdk 时降级） |
| 视觉匹配 (可选) | 4 | find_template / find_all_templates / wait_for_image / vision_click（无 cv2 时降级） |
| 观察与验证 | 2 | observe（一次拿截图+窗口+UIA+OCR）/ act_and_verify（操作后测量屏幕变化） |
| 宏录制 (可选) | 3 | record_start / record_stop / macro_list（无 pynput 时录制降级） |
| 同步原语 | 1 | wait_for_pixel（轮询像素直到匹配/超时） |
| 诊断与安全 | 4 | diagnostics / version_info / safety_info / audit_tail |
| 局部编辑 (v1.9) | 1 | edit_file（精确字符串替换，唯一性安全闸，进工作台检查点可撤销） |
| 网络抓取 (v1.9) | 1 | fetch（http(s) 抓取 + SSRF 防护：私网/回环拒绝、逐跳重定向重校验、字节预算） |
| 持久记忆 (v1.9) | 4 | memory_save / memory_read / memory_list / memory_delete（独立存储，腐败隔离） |
| 推理辅助 (v1.9) | 1 | sequential_thinking（链式思考记录，支持修订/分支） |

**共计 110 个工具**（v1.10.0；总数与分组由注册表实测导出，`tests/smoke_registry.py` 钉死）

装了虚幻引擎的电脑上另有两个：`unreal_look`（编辑器和正在试玩的游戏现在怎样）和 `unreal_do`（在里面做几步）。不动鼠标、键盘和前台窗口，
编辑器可以在别的窗口后面。没装虚幻的电脑上没有这两个，也没有它们的说明。实测数字和做法见 [docs/unreal.md](docs/unreal.md)。

### v1.9.1 中文 OCR 硬化 + 工具超时/卡死修复（如意工作台第86波，随 Escapade 2.4.1 发布）

- **OCR 中文乱码根治**：`lang` 现接受友好别名并归一化到 Windows.Media.Ocr 实际装包的 BCP-47 标签（`zh`/`chinese`/`zh-CN` -> `zh-Hans-CN`，`zh-TW`/`zh-Hant` -> `zh-Hant-TW`），不再因裸 `zh` 静默回退英文引擎把中文识别成乱码；zh-CN 系统在未指定 `lang` 时自动优先中文引擎；新增 `ocr_available_languages` 工具列出已装 OCR 语言包；小图 LANCZOS 放大提质；结果带 `lang_used`/`lang_fallback`/`confidence`/`upscaled` 透明字段。
- **CJK 跨词短语匹配**：`ocr_find_text` 对中日韩文本按无空格拼接相邻词，`ocr_find_text("系统设置")` 现能命中 OCR 分词 `["系","统","设","置"]`（Windows 把 CJK 切成 2-4 字单元，旧行为按空格拼接永远匹不中）。
- **工具卡死/超时根治**：`recognize_async`、UIA 树遍历、`PrintWindow`、`page.evaluate`、`load_workbook` 等同步 COM/网络调用各自加内部超时（`asyncio.wait_for`/daemon 线程 join），卡死时返回干净错误而非依赖桥 120s 杀全进程（杀进程会丢 ACC 热状态）。`observe` 的 UIA/OCR 每步独立超时，一步卡不死整张快照。
- **桥接 `wait` 契约对齐**：ACC `wait` 上限 300s，桥接超时表给它 310s，不再用默认 120s 杀掉合法 `wait(300)`。
- **回合收尾段清理**：原生工具段（tool/subagent/workflow）在回合被 Stop/看门狗/异常中止时不再以 `running` 落盘永远显示「运行中」--`finalizeAll` 在 `snapshot()` 前把它们标 `cancelled`，`loadSession` 的 `healStalePendingSegments` 兜底修复存量会话。
- **CJK 编码**：`read_file` 默认 UTF-8 解码失败时回退系统 ANSI 代码页（cp936），原生中文应用写的 GBK 文件不再静默变 U+FFFD 乱码；`launch_application(wait=True)` 用 OEM 代码页而非硬编码 UTF-8 解码子进程输出。
- 行为锁：`tests/smoke_v191.py`（30+ 断言，含语言归一化/CJK 短语/放大/超时契约/GBK 回退）、`dev-harness/finalize-segments.static.e2e.js`（段清理 + 桥超时表）。

### v1.9.0 生态工具首批 + 质量战役（如意工作台第49波）

- **新工具 7 件**：`edit_file`（局部精确替换——此前只能整文件 `write_file`，又险又费 token；唯一性安全闸 + 编码回环 + protected 护栏，入工作台检查点快照表天然可撤销）、`fetch`（http(s) 抓取，SSRF 防护镜像工作台原生模式：scheme 白名单 + 私网/回环/保留段/IPv4-mapped 拒绝 + 逐跳重定向重校验 + 字节预算）、`memory_save/read/list/delete`（独立持久记忆库，tmp+rename 防撕裂、腐败隔离 .corrupt，与如意工作台记忆库互补）、`sequential_thinking`（社区契约镜像：链式思考 + 修订 + 分支）。
- **ACC_TOOLSETS 子集注册**：环境变量按能力族裁剪注册（如 `ACC_TOOLSETS=filesystem,shell`），独立部署可裁剪首 token 成本；未设置=全开（向后兼容）。
- **ACC_HIDE_TOOLS 按名摘除**（2026-10 追加）：逗号分隔的**确切工具名**，注册完后从注册表摘掉（`tools/list` 里没有，`batch_actions` / `macro_run` 也转调不到；未知名字忽略；`diagnostics().hidden_tools` 报出摘了哪些）。如意工作台用它把「能力总闸」（命令工具 / 桌面工具开关）落到 CLI 直挂的 ACC 上；`ACC_TOOLSETS` 只能整族开关，粒度不够。未设置或为空 = 什么都不摘。
- **停止键**（2026-12 追加，`utils/hands.py`）：
  - 鼠标键盘的事件只从一个出口发出，每个都带记号（`dwExtraInfo` = `0x52555949`）；位置、布局、节奏仍是 pyautogui / uiautomation 自己的。`SetCursorPos` 没有这个字段，照旧使用。
  - 动手期间和之后 20 秒，用 `RegisterHotKey` 占住停止键（默认 Ctrl+Alt+Esc，被占用时换 Ctrl+Alt+Backspace）。不用键盘钩子，不看也不记别的键；进程没了，Windows 自己收回。屏幕上沿有一行小字，截图里没有它（Windows 10 2004 以前没有这行字）。
  - 按下后：不再发任何事件，松开自己按着的键和鼠标按钮，放回剪贴板文字，丢掉 `batch_actions` / `macro_run` 剩下的步骤，`wait*` 提前结束；工具回 `{ok:false, stopped_by_person:true}`。之后动桌面的工具一律拒绝，直到人允许。
  - 同一台机器上的几个本服务进程一起停。停下记在数据目录的 `hands-stopped.json`：如意工作台收着它，人点「让它继续」才删；没有工作台时，写它的那个进程结束就作废（重启客户端即可）。一时写不进去就一直重试（头 5 秒每 25 毫秒一次），写成之前谁也不会自己再动。停手从不等磁盘：按键的那个进程先停，别的进程从共享内存里听到。杀毒软件正占着这个文件、里面记的又是「人动了鼠标」时，旁边的 `hands-stopped-key.json` 先告诉工作台按的是停止键，文件一空出来就补进去、删掉它。别的进程可能还不知道时（不能共享内存，文件又写不进去），标签上写「正在通知另外几个如意」。数据目录不同的进程按一次也一起停，各记在自己的目录里，各等各的允许。
  - 人一动就停手（`hands.json` 的 `pause_on_person`，默认关）：工具发送事件期间用 Raw Input 听鼠标键盘，没有自己记号的都算人的；按键和鼠标按钮立刻算，移动要在 0.3 秒里超过 25 个计数，避免把抖动当成人；开始时人正按着键也算。不看是哪个键。工具回 `{ok:false, stopped_by_person:true, person_took_over:true}`，之后同样等人允许。
  - 记规矩的文件（`hands.json`、`hands-given.json`、`hands-back.json`）是新的或者改过，又被别的程序占着：最多等 1 秒，还读不到就这一步不做，并说明原因（`held_back: "settings"`）。没改过的不用等，照上次读到的算。
  - 选哪个键：数据目录的 `hands.json`（工作台写）或环境变量 `ACC_STOP_KEY`（`ctrl-alt-esc` / `ctrl-alt-backspace` / `pause` / `off`，优先）。
  - 人的手指按着停止键里的 Ctrl 或 Alt 时，按键和点击最多等 1.5 秒，免得字母变成快捷键。
  - 行为锁：`tests/smoke_stop_key.py`、`tests/smoke_stop_key_together.py`（几个进程一起时；Windows 函数全是假的，不发事件、不占键、不开窗）。
- **打字认准窗口**（2026-12 追加，`utils/front.py`）：
  - 每次按键前都检查前台窗口。换到了另一个程序、文档或对话框就停下，返回 `ok:false` 和 `window_changed:true`。`characters` 是已经处理的字符数，`rest` 是剩下的内容。剩余超过 300 字时只给开头 `rest_begins`。`window` 和 `in_front` 分别是原窗口和当前窗口，`then` 列出中途用过的其他窗口。检查与发送之间仍可能切换窗口，请先核对实际输入。
  - 对话框会吃掉剩下的字，后面那个回车会按下它的按钮，所以它一来就停；要往里写，下一次调用用 `window` 指名它。文档的名字不代表它的对话框。菜单、补全列表、输入法窗口不算换窗口：它们不抢键盘，本来就不在前面；自己声明不收键盘的列表即使在前面，字照打，回车不给它。没有窗口在前面时最多等半秒。几个文档共有一个看不见的主窗口时（老的 Delphi 程序），仍算不同的窗口。**同一个窗口里换了标签页，看不出来**：对 Windows 来说那是同一个窗口。
  - 粘贴、回车、快捷键和 `act_and_verify` 的键盘操作也会检查窗口。同一批步骤中，填表后的按键仍指向原窗口。找不到输入框、填写失败或打字中断时，即使 `on_error="continue"` 也停止这一批步骤。
  - 从一开始就不打：前面是桌面本身或任务栏（字母会选中图标，回车会打开它；正在改名的图标除外），或者前面的不是 `window` 指名的窗口（`type_text`、`press_key`，标题的一部分或 `handle`）。一批步骤里按了 Win+R、Win、Alt+Tab、Alt+F4 这类会换窗口的快捷键，下一次打字最多等 1.5 秒，等到另一个窗口来了才打；没等到就不打，回 `window_changed:false` 和原因。
  - 目标程序权限更高或 Windows 拒绝接收按键、点击时，工具报告失败。已发送的内容仍需在程序里核对。
  - 成功的回答也总写着 `window`。行为锁：`tests/smoke_front.py`。
- **动手前核对目标**（`utils/hands.py`、`utils/uia_rows.py`、`utils/pointer.py`）
  - 超时或按下停止键后，后台任务不会再补发操作。如意会尝试松开按住的键和鼠标按钮。已经发出的请求无法撤回，请先检查结果。
  - 按下、勾选、填写前一刻，再读一次那个控件：种类、编号、名字、能不能用，在列表里的还看是不是同一行（行名和行里第一段字，认别的行没有的那个；边下载边变的百分比不算换行）。变了、没了、读不出来，都不动手，说明原因。没有名字、没有编号的控件照常能按，只要读得出它还是它。
  - `nth` 只在上一次回答的那张清单里算数。清单变了，或者这个窗口、这个问题之前没有列过清单，就不动手，把现在的清单给出来（只剩一个也一样，它可能不是原来那一个）；`ui_step` 的每一项还写着它在哪一行（`in:`）。`ui_invoke`、`ocr_click` 同样。
  - 用鼠标点控件时，按下前会再核对指针位置、窗口和控件。只能认出外框，或者指针下是这一行里的另一个按钮，就不点。`mouse_click` 双击时，第一下带出了别的窗口就不再点第二下。`ocr_click`、`ocr_find_text` 和 `vision_click` 会在移动指针前比对目标区域的图像。
  - 填格子的几种办法，前一种已经把字交出去、只是报了错的，不再换一种再写一遍：读回来看，读不出就说不确定。只能靠键盘填的，先确认键盘真的在这个格子里，每打一个字再确认；按钮、标签之类不是格子的不打。
  - 行为锁：`tests/smoke_right_target.py`。
- **变了就回**（2026-12 追加，`utils/changes.py`）：
  - `ui_invoke` 按下、勾选、填写以后不再固定等半秒：从动手前一刻起每 20 毫秒看一眼，有变化、并且安静下来就回来；最多等 1.5 秒，然后照实说没看到变化（`changed:false`）。绝不再按第二次：按下时半路出错，也不改用鼠标补一下，也不劝模型去点。WPF 程序自己的代码做完事再出错时，回来的号码和「不会按」很像（实测 `InvalidOperationException`、`NotImplementedException`），所以只有 Windows 明说「这个控件不支持」才改用鼠标。
  - 看三样：Windows 自己记着的（窗口、每个有句柄的控件的字和能不能用，五百个约 2 毫秒，不问那个程序）；最可能写结果的几个控件；Windows 发来的通知只用来早点看，WPF 不发通知，所以不能靠它。自己画控件的程序，说「没变」之前再数一遍控件。
  - 自己会变的不算：时钟和播放时间（只差三下以内）、动手前刚看过两眼就已经在变的数字。只有它们变时等满 1.5 秒，回 `changed:false` 并说明。`what` 写明变了什么，最多三个。
  - 按下、打勾、填写后弹出的对话框占住调用时，马上回来并在 `opened` 里写明，不再等到超时；同一个程序恰好另开的文档窗口占不住它，照样等。鼠标点击总要等它自己回来，才说点过了；控件上盖着同一个程序的对话框时不点。行为锁：`tests/smoke_changes.py`。
- **一步做完**（2026-12 追加，`tools/ui_step.py`、`utils/uia_rows.py`）：
  - 找控件、动手、等变化、只回变了什么，一次调用。名字对得上几个，或者窗口对得上几个，就一个也不动，列出来让人选；整个名字相同的优先。只给了名字的开头也行；给的字只在名字中间或末尾（`Save` 对 `Don't Save`，`保存` 对 `不保存`），即使只有这一个也先问。填格子时只对得上旁边那几个字、没有格子叫这个名字的，不写，列出格子让人按号选。`expect` 写上该出现的字，就等到它出现（最多 2 秒），原来就有、只是那个控件别处变了的不算；窗口关了而字没出现，也不算出现；刚弹出的窗口隔四分之一秒再读，等它把字写上。弹出的窗口连同里面的控件一起回。
  - 普通程序的控件清单留三分钟。哪些控件来了、走了、变了，由 Windows 说，只重读那几个；格子的名字来自它前面的字，那几个字变了，格子也重读。自己画控件的程序谁也不通知，清单只够接连填几个格子（两秒内），按过一次就整张重读，窗口大、读得慢也一样：可能又来了一个同名的。动手前总要核对那一个控件。有没有对话框占住窗口，每次现问 Windows。换页超过 12 个控件、窗口号换了主人，都整张重读。
  - 程序没有及时说出一个控件会什么，就不动手，不拿「按下」顶替要做的事。
  - 只能用鼠标点的控件，上面盖着别的窗口时不点。密码框里的字从不读、也不回。
  - 行为锁：`tests/smoke_ui_step.py`；`tests/smoke_ui_windows.py` 用自己开的小窗口真跑一遍（不进 CI，窗口一直在别的窗口后面）。
- **一次几步**（4.0，`tools/ui_steps.py`）：
  - 最多十步，每步就是一次 `ui_step`。做完一步核对一步，第一步对不上就停：该出现的字没出现、格子说不出自己现在是什么、没人提过的窗口弹了出来、前面填好的格子又变了，都算对不上。没有一步会自己重来。
  - 回答分三份：`done`（做好的，不要再发一遍）、`stopped`（停在哪一步、为什么、动过手没有）、`left`（还剩哪些），加上窗口现在的样子 `there`。
  - 发送、删除、付款、提交这一类（中英文按钮名，包括「要删除吗」下面的「是」）从不放在中间：前面的都做完，停在它前面，要单独用 `ui_step` 做。
  - 不用真鼠标、真键盘。只能那样做的控件也停下来说明。`ui_step`、`ui_invoke` 退到真鼠标、真键盘时，回答里用 `used` 写明。
  - 写错的调用（步数太多、没有名字、不认识的参数）一步也不做。不能放进 `batch_actions`。
  - 行为锁：`tests/smoke_ui_steps.py`。
- **和人共用一张桌面**（4.0，`utils/sharing.py`）：
  - 只在工作台往 `hands.json` 写了 `sharing: true` 时起作用。没有它，除了停止键，什么都不拦：别的程序里没有地方能点「交给如意」。
  - 人交出什么，由工作台写进 `hands-given.json`：`{desktop: {at}, windows: [{handle, pid, born, at}], screen: {id, arrangement}}`。
    这边只读，没有工具能改它。`at` 是交出的时刻，`born` 是那个进程启动的时刻，免得 Windows 把同一个号给了别的窗口。
  - 窗口归人、归如意、交出来的、空着的，四种。不确定就算人的：组件刚启动时，看得见的窗口都先算人的。
    「最近五分钟」只算人在电脑前的时间，人走开了不算。
  - 空着的窗口可以按控件、填内容；关窗口要是如意自己的或交出来的；真鼠标、真键盘、把窗口叫到前面，都要交出来。
  - 不该动时不发任何事件，回答带 `held_back`：`window`、`desktop`、`screen` 要人交出来；`busy` 人正在用；`locked` 有程序锁住了鼠标；
    `look_first` 先看一眼；`presenting` 人在演示；`own` 是如意自己的窗口；`not_lent` 那是人的屏。`window` 里写明是哪个窗口。
  - 交出来以后一直在听：人按键、点鼠标就停，动鼠标只在如意正动手时算。说话键写在 `hands.json` 的 `talk_key`（虚拟键码的列表），只比对，不记。
  - 窗口自己跳到前面，会放回后面，一次动作里每个窗口只放一次；第二次出现在前面，就当是人叫出来的。
  - `presenting: true` 不需要 `sharing`。Windows 说不准别人看到的是哪块屏，所以除了借来的那块，哪里都不动。
  - 行为锁：`tests/smoke_hand_over.py`、`tests/smoke_whose_window.py`、`tests/smoke_lent_screen.py`（三千多种随机排列）。
- **只发给一个窗口**（4.0，`utils/behind.py`）：
  - `mouse_click`、`press_key` 的 `behind` 写窗口的标题或编号：点击和按键作为消息只给它，它可以被挡住，光标和前台都不动。给游戏和自己画界面的程序用，
    有名字的控件还是用 `ui_step`。
  - 按键最长 30 秒，点击最多 3 次；被 Windows 放大的窗口不点。按键把窗口关掉了，回答里写 `closed`。
  - 程序听不听，从外面看不出来，所以回答总要人再看一眼。带 Ctrl、Alt、Shift 的组合键发不了：程序会去问系统那些键按着没有。
  - 停止键、归属、演示这些规矩和别的工具一样管它。按着的键，停下来时一定松开。
  - 截图和移动窗口不再让别的窗口抢走前台：打开以后自己跳到前面的程序，马上重新最小化，并说明原因。
  - 行为锁：`tests/smoke_behind.py`。
- **几块屏幕**（2026-12 追加，`utils/screens.py`、`utils/pointer.py`）：
  - 只有一种单位：整个桌面上的真实像素。主屏从 (0, 0) 开始，它左边和上边的屏幕是负数。进程一启动就对 Windows 声明「每块屏幕按自己的像素看」，抢在 pyautogui 前面；以前两块屏缩放不同时，Windows 会悄悄换算其中一部分坐标，点击就偏。
  - 认屏幕认设备本身。`index` 还是从 0 数起，但跟着设备走：别的屏幕插上、拔掉，它不变；拔掉的那块报「不在了」，不会指到别的屏幕上。`monitor=` 也可以给 `list_monitors` 里的 `screen`（型号加四位字符）。
  - 让人看到屏幕内容的工具（截图、`observe`、OCR、找图、`ui_inspect` / `ui_find`，还有带图回答的 `act_and_verify`）在回答里带 `arrangement`：由每块屏幕的位置、大小、缩放和方向算出来的六位数，设备和任务栏不算在内。点击时带上它（`mouse_click(…, arrangement=)`），屏幕变过就一下也不点，回 `{ok:false, arrangement_changed:true}`。没带的（写 0、-1 的也算没带），按本进程最后一次看屏幕时的编号算；进程刚启动、还没看过时不核对。搬窗口、切窗口、问指针在哪，都不算看过。
  - `batch_actions` / `macro_run` 先核对所有步骤，有一个位置过时就一步也不做。中途有一下没点到位，或者屏幕变了，就到此为止，`on_error="continue"` 也一样，免得后面的按键打进别的窗口。提前结束时，这一批按住没放的键会松开。
  - 录下来的宏带编号，屏幕变过就不回放：重新录，或者去掉编号再放。没有编号的宏（以前存的、手写的）按开始那一刻的屏幕算，照旧能放。
  - 没有屏幕的空地、指针没有真的到位，都不点、不拖、不滚；以前是点完才说。拖到终点时指针没到位，就回到起点再松手，回 `ok:false`。
  - `act_and_verify` 截所有屏幕来核对，两个比率只看动手的那一块；`changed_on` 写明哪几块变了，别的屏幕可能是自己在变，`note` 会提醒。核对不了时比率是 `null` 并说明「已经做过一次」，不再写成 0。
  - `screenshot`、`observe`、`ocr_screen` 和找图工具不说哪一块时仍是主屏；有别的屏幕时，回答里的 `other_monitors` 列出它们，`not_shown` 提醒在那边做过的事要去那边看。`observe` 发现前台窗口在别的屏幕上时，用 `look_at` 说是哪一块。
  - 搬窗口、改大小、置顶、给窗口截图都不再把它抢到前面（所以先最大化再最小化的窗口，截图以后是普通大小）。窗口自己不画、又被完全挡住时给错误，不给别人窗口的图；挡住一部分时 `covered` 写明多少。`maximize_window` 照旧会到前面。
  - 行为锁：`tests/smoke_screens.py`（13 种常见排列加 3000 种随机排列，固定种子）、`tests/smoke_screens_tools.py`（其中一项把看、插拔、点、拖、批处理按随机顺序混着做）；屏幕、指针、截图、窗口全是假的。
- **读取栈收敛**：`read_document` 的 .pdf/.xlsx 分支标记弃用（响应带 `deprecated`/`successor`），分别指向 `pdf_read_pages`/`excel_read`；.docx 分支保留。
- **读出来的就是人看到的**（2026-12）：
  - Word：内容控件、域、修订、超链接、嵌套表里的字照读，文本框各自成行，页眉页脚、脚注尾注、批注列在正文后面各自的标题下。有修订时给【全部接受之后】的文字。自动编号只在数得准时给出，数不准写成「- 」并在 `note` 里说明。
  - 数字不粘在一起：上标写成 `10^6`，下标写成 `x1_3`，字母后面照旧（`m2`、`H2O`）；PowerPoint 的换行是换行；网页里划掉的旧价和新价分开。
  - 划掉的旧价和旁边的新价之间隔一个空格（`199 99`，不是 `19999`）；域套着域时只给显示出来的结果。
  - 没读的点名：`not_read`（机器词，与工作台 `file_read` 相同：`tracked-changes` / `comments` / `embedded-objects` / `drawings` / `form` / `annotations-unreadable` …，另有 `charts`，以及 `fields`：没有存结果的符号域或公式域，正文里是 `�`）加一句 `note`。`form` 是表单里填的、勾选的内容（PDF 表单、Word 旧式下拉框和勾选框）。坏了的部件单独点名，不连累正文。
  - Excel：图表页跳过并点名；隐藏的表、行、列标出来（`hidden_rows` / `hidden_columns`）；文件里没存结果的公式见 `unsaved_formulas`。声明的大小不可信，读到有东西的最后一行为止；总行数没数完（表太大、写法少见，或文件在半路断了）时 `rows_total` 是 `None`，`next_range` 一直给到第 1048576 行，照着读到 `truncated` 为空就是读完了。
  - `read_document` 读 .xlsx：每张表 500 行，停在哪见 `cut_sheets`；`truncated` 只表示「用 `next_offset` 接着读」。
  - PDF：有页被切时最上层给 `truncated` 和 `cut_pages`，每页给 `total_chars`；没有文字层的页见 `no_text_pages`。
  - 别的程序占着的文件说「正被占用」，不说它坏了。
- **pyproject 修正**：playwright/uiautomation/python-pptx/matplotlib 等可选依赖移入 extras（`browser`/`uia`/`pptx`/`charts`），硬依赖只剩真必需 9 件——依赖声明与「可选优雅降级」的实际行为对齐；`requirements_offline.txt` 保持全量不受影响。
- **description 规范**：新工具全部遵守「何时用 + 何时别用 + 参数约定」；`tests/smoke_descriptions.py` 审计 110 件并硬锁新约定。
- 行为锁：`tests/smoke_v19.py`（53 断言）、`tests/smoke_toolsets.py`、`tests/smoke_descriptions.py`。

### v1.8.3 评审修复批（如意工作台 v1.7）

- `read_file` 的 `max_bytes` 修正为真**字节**预算（原先按字符读取却按字节判截断,中文文件误报/超额）。
- `list_directory` 递归分支 1000 条封顶硬停,并如实标注 `capped: true`。
- `ocr_click` 的 `nth` 越界包络自洽：`ok:false`（执行拒绝）+ `found:true`（查询有果）,不再 `ok:true` 与 `error` 并存。
- `launch_application` 新增独立 `wait_timeout`（默认 120s,钳 [1,600]）,`wait=true` 不再被 2 秒 `ready_timeout` 卡死。
- 审计日志对字符串**值**脱敏（`password=`/`Bearer`/`sk-`/JWT/`ghp_`）,命令行里的口令不再原文落盘。
- `window_screenshot` / `get_clipboard_image` 的输出路径补系统保护目录护栏（`allow_protected` 覆盖）。
- `installer/update.bat` 支持新旧两种安装布局（`runtime\python` 优先,`venv\` 兜底）。
- 行为锁：`tests/smoke_v183.py`（29 断言,真文件往返 + 包络 + 等待预算 + 脱敏 + 护栏 + 布局静态锁）。

### v1.8.2 浏览器与视觉可靠性

- `browser_open` 默认在用户实际浏览器的新标签页/窗口打开，不再默认启动 Chrome for Testing；不会复用或导航检测到的 Ruyi/Workbench 标签页。可用 `ACC_BROWSER_MODE=managed|custom|cdp|bundled` 自定义；`bundled` 才会显式使用隔离测试浏览器。
- `browser_backend_status` 返回当前浏览器目标、连接状态和 CDP 地址。系统浏览器不受本工具所有，`browser_close` 不会关闭它。
- Chromium 管理模式加入 renderer accessibility 参数；如果 Direct3D/硬件加速页面仍只暴露浏览器外壳，`ui_inspect`、`ui_find` 和 `observe` 会返回 `accessibilityLimited`，提示直接切换 DOM/CDP、OCR 或截图坐标，不再反复重试 UIA。
- OCR 统一接受 `bytes`、`bytearray`、`memoryview` 与二进制流，并兼容不同 winsdk 的 `DataWriter.write_bytes` 参数形态，修复 `TypeError: bytes-like object required`。

### v1.6–v1.8 新增工具（Office 模板体系 + 读取与图像）

| 工具 | 版本 | 说明 |
|------|------|------|
| `excel_beautify` | v1.6 | 对已有 .xlsx 落样式：表头/斑马纹/边框/数字格式启发式（千分位/货币/百分比）/格式化感知列宽，幂等 |
| `excel_chart` | v1.6 | 在 .xlsx 内嵌原生图表（柱/条/折/饼），v1.7.1 起支持 X/Y 轴标题（缺省自动推导自表头） |
| `write_pptx` | v1.6 | 16:9 演示文稿：封面/内容（≤3 条大字居中、6–10 条自动两栏）/数字亮点卡（stats）/表格/图片/结尾版式 |
| `chart_image` | v1.6 | matplotlib 出 .png 制图（Agg 后端、DPI150、中文字体链），带轴标题 |
| `excel_read` | v1.8 | 结构化读表：单元格值+公式+数字格式，标出隐藏的表/行/列、图表页和没存结果的公式，供「读回再加工」 |
| `pdf_read_pages` | v1.8 | 分页读 PDF（页码范围），大文件不撑爆上下文 |
| `image_info` | v1.8 | 图像元数据（尺寸/格式/EXIF 摘要） |
| `image_resize` | v1.8 | 等比缩放/格式转换，输出走 output_path（进工作台检查点，可回撤） |

> **模板驱动设计**：Office 产出的美观由 `office_style.py` 的三套设计令牌保证（business 青花商务=藏蓝+鎏金/古铜金、minimal 墨白极简、vibrant 活力现代），AI 只填内容——不赌模型审美。Word 经样式表级 `w:eastAsia` 字体纪律根治中英混排字号不一。
> **文件回撤边界（2026-10-16 核对）**：经如意工作台桥接、已纳入快照表且具备会话上下文和有效路径的文件操作进入检查点，可尝试撤销并报告失败。独立运行 MCP、终端脚本及浏览器/桌面/外发等非文件副作用不因此具备自动撤销能力。

### v1.5 新增工具

| 工具 | 说明 | 关键参数 |
|------|------|----------|
| `write_pdf` | 由 markdown-lite 文本导出 PDF（周报/汇总/归档摘要等）；中文字体自动解析并内嵌（微软雅黑→宋体→内置 STSong-Light CID→Helvetica 兜底），段落 CJK 断行；可附一张表 | `path`, `content`, `title`, `table_headers`, `table_data`, `page_size='A4'\|'letter'` |

> **中文渲染**：`write_pdf` 按 微软雅黑(`msyh.ttc`) → 宋体(`simsun.ttc`) → reportlab 内置 `STSong-Light`(零外部文件，阅读器侧 CID) → Helvetica(仅拉丁，兜底) 的顺序注册一次并全局缓存；返回的 `font` 字段标明实际所用字体。**可选依赖 reportlab** 缺失时返回 `{error: 'PDF 导出需要 reportlab…'}` 优雅降级，不影响其它工具。

### v1.4 新增工具

| 工具 | 说明 | 关键参数 |
|------|------|----------|
| `observe` | 一次调用返回预算后截图 + 焦点窗口 + UIA 元素(≤80) + OCR 词(≤200)；坐标为未缩放物理屏幕坐标 | `max_width=1280`, `window_title`, `include_uia`, `include_ocr`, `format`, `quality` |
| `act_and_verify` | 前截图 → 执行 click/type/key → 轮询区域直到变化并稳定（最多 2×`settle_ms`）→ 后截图 → 区域像素 diff 比率；默认只在内存 diff，`save_shots` 或「无变化」时才落盘缩小的 JPEG（保留最新 40 张） | `action{type,...}`, `region`, `settle_ms=500`, `save_shots=false`, `return_image=""\|after\|diff` |
| `record_start` | 开始录制真实鼠标/键盘为可回放宏（需 pynput） | — |
| `record_stop` | 停止录制，返回 macro_run 兼容步骤，可存 `<data>/macros/<name>.json` | `save_as` |
| `macro_list` | 列出已存宏（无需 pynput，仅读目录） | — |

> **截图预算**：`screenshot` / `screenshot_region` / `window_screenshot` 新增 `max_width`（>0 等比缩放，0=原尺寸）、`format`（png/jpeg）、`quality`（jpeg）；返回 `scale` 和 `origin` 供坐标回映（`x_screen = origin.x + x_in_image / scale`）。**注意**：observe 的 uia_elements/ocr_words 及 ocr_find_text/ui_find 的 rect/center 始终为**未缩放**物理屏幕坐标（可直接点击），仅截图字节受 `scale` 影响。
> **ocr_click 消歧**：新增 `nth`（0 基读序索引）、`nearest_to{x,y}`（就近点击）、`return_candidates`（只返候选不点击）。
> **diagnostics.optional**：顶层新增紧凑布尔 `{ocr,uia,cv2,playwright,pynput}`，与工作台 `probeDesktopMcp` 扫描字段对齐（沿用 `optional_modules` 完整导入级映射不变）。
> **浏览器目标与降级**：默认 `system` 模式无需 Playwright，通过用户默认浏览器打开后使用桌面截图/UIA/OCR；DOM 工具会明确提示切换到 `managed`、`custom` 或 `cdp`。这些模式缺少 Playwright 时返回安装提示；`bundled` 是显式兼容/测试选项。

### v1.3 新增工具

| 工具 | 说明 | 关键参数 |
|------|------|----------|
| `diagnostics` | 版本 / Python / 管理员 / 显示器 / DPI / 可选模块可用性 / 工具数 / `load_errors`（导入失败的工具模块，其余工具照常） | — |
| `version_info` | 精简版本 + 工具数 | — |
| `safety_info` | 生效护栏（内置 + 数据目录 safety.json 覆盖）及来源标注 | — |
| `audit_tail` | 读取最近 n 条改动型工具审计记录（NDJSON；含 ok/error/ms，args 为已脱敏对象；按 5MB 轮转、保留最新 30 个文件） | `n=50` |
| `window_screenshot` | 按标题模糊匹配截取指定窗口，优先 PrintWindow，失败回退裁剪 | `title_substring`, `output_path` |
| `ocr_find_text` | OCR 屏幕/区域，跨相邻词定位文本，返回中心坐标；可点击（需 winsdk） | `text`, `region`, `click` |
| `vision_click` | 多尺度模板匹配定位并可点击中心（需 cv2） | `template_path`, `threshold`, `click` |
| `wait_for_pixel` | 轮询 (x,y) 像素直到匹配 color_hex 或超时（超时上限 120 s，超出会返回 `capped`） | `x`, `y`, `color_hex`, `timeout_ms`, `tolerance` |
| `scroll_at` | 在 (x,y) 处滚轮滚动 amount | `x`, `y`, `amount` |

> 说明：所有工具统一返回带 `ok` 布尔字段的字典（任何存在的 `error` 键都算失败，常见失败附 `hint`；`run_command` 的子进程无 stdin、每流默认最多 16000 字符头尾）；改动型工具（键鼠/文件/进程/剪贴板/命令/窗口/宏等）自动写入数据目录审计日志 `logs/audit-YYYYMMDD.ndjson`。可选依赖（uiautomation / winsdk / opencv / **playwright / pynput**）缺失时对应工具返回 `{ok:false, error:...}` 并附安装提示，不会导致服务崩溃。护栏可通过数据目录 `safety.json` **仅加严**（额外保护路径 / 禁止命令 / 禁杀进程名）。

## 快速开始 (开发模式)

```bash
# 安装依赖
pip install -e .

# 对齐 Full 包的完整桌面/OCR 能力：在 CPython 3.12 环境中，用完整离线包的
# offline_packages 作为 wheel 缓存安装 requirements_offline.txt；其中包含 winsdk，
# 默认 OCR 使用 Windows.Media.Ocr，不需要 Tesseract。
pip install --no-index --find-links <Full包路径>\offline_packages -r requirements_offline.txt

# 安装 Playwright 浏览器（可选：仅 managed/custom/CDP/bundled DOM 自动化需要；system 模式不需要）
playwright install chromium

# 启动 MCP Server
python -m ai_computer_control
```

## MCP 配置

在 Claude Desktop 或其他支持 MCP 的工具中添加如下配置。桌面控制原名 ai-computer-control，配置里的服务名和安装目录沿用原名。

```json
{
  "mcpServers": {
    "ai-computer-control": {
      "command": "python",
      "args": ["-m", "ai_computer_control"]
    }
  }
}
```

## 离线部署

### 第一步：构建离线安装包（需联网）

```bash
python installer/build_offline_package.py
```

生成 `ai-computer-control-offline.zip`，构建过程会先执行一次严格的 `--no-index` 空目录安装回放，产物包含：
- 已预装并通过导入检查的 Python 3.12 嵌入式运行时
- 所有 Python 依赖的纯 wheel 修复缓存（不含 sdist，不在目标机编译）
- Playwright Chromium 浏览器
- SHA-256 完整性清单和安装脚本

### 第二步：离线安装（无需联网）

将 zip 文件拷贝到目标机器，解压后双击运行 `install.bat`。

安装脚本会自动：
1. 校验离线包内全部文件的大小和 SHA-256
2. 原子部署已预装的 Python 运行时并再次检查能否导入桌面控制模块
3. 配置 Playwright 浏览器
4. 注册 MCP Server 配置并生成手动启动脚本

目标机无需系统 Python、pip、编译器或网络。旧的自定义包仍可使用系统 Python ≥3.12 回退安装，但安装器会明确拒绝任何 `.tar.gz` / sdist，防止再次出现离线构建依赖失败。

## 项目结构

```
ai-computer-control/
├── src/ai_computer_control/
│   ├── server.py          # MCP Server 入口
│   ├── tools/
│   │   ├── screen.py      # 屏幕截图工具
│   │   ├── mouse.py       # 鼠标操作
│   │   ├── keyboard.py    # 键盘操作
│   │   ├── clipboard.py   # 剪贴板
│   │   ├── window.py      # 窗口管理
│   │   ├── application.py # 应用管理
│   │   ├── filesystem.py  # 文件系统
│   │   ├── shell.py       # Shell命令
│   │   ├── system.py      # 系统信息
│   │   ├── browser.py     # 浏览器自动化（可选 playwright，优雅降级）
│   │   ├── document.py    # 文档读写
│   │   ├── dialog.py      # 对话框/通知
│   │   ├── observe.py     # observe：一次拿截图+窗口+UIA+OCR（v1.4）
│   │   ├── act_and_verify.py # 操作后测量屏幕变化（v1.4）
│   │   ├── record.py      # 宏录制（可选 pynput，优雅降级）（v1.4）
│   │   ├── office_style.py   # 三套设计令牌（青花商务/墨白极简/活力现代）+ 中文字体链探测（v1.6+）
│   │   ├── office_excel.py   # excel_beautify / excel_chart（v1.6+）
│   │   ├── office_pptx.py    # write_pptx 多版式演示文稿（v1.6+）
│   │   ├── office_chart.py   # chart_image matplotlib 制图（v1.6）
│   │   ├── office_read.py    # excel_read / pdf_read_pages（v1.8）
│   │   ├── office_text.py    # 段落、表格、自动编号读成人看到的样子（read_document / excel_read 共用，不含工具）
│   │   └── image_tools.py    # image_info / image_resize（v1.8）
│   └── utils/
│       ├── screens.py     # 屏幕在哪、是哪一块、位置还算不算数
│       ├── sharing.py     # 窗口、鼠标键盘、屏幕现在归谁
│       ├── pointer.py     # 指针到位了才点
│       └── image.py       # 截图与编码（含 encode_with_budget 截图预算）
├── installer/
│   ├── build_offline_package.py  # 离线包构建脚本
│   ├── install.py                # 安装逻辑
│   └── install.bat               # 一键安装入口
└── pyproject.toml
```

## 系统要求

- Windows 10/11 (64位)
- Python 3.12（离线 Full 包自带已验证的 CPython 3.12 与纯 wheel 缓存；`winsdk` 的 OCR wheel 以 cp312 提供，默认 OCR 不使用 Tesseract）
