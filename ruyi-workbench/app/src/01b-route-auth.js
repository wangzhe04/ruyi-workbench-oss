// 01b-route-auth.js - 110-2a: 从 01-config.js 搬出的 ROUTE_AUTH 路由鉴权表(纯搬家,零行为变更)。
const ROUTE_AUTH = [
  { m: 'POST', p: '/api/composer-drafts', auth: 'token' },
  // 3.2:备份、恢复与数据位置(13bp)。整棵都要接口令牌:读得到本机路径,写得动整份数据。
  { m: 'GET', p: '/api/data-backup/status', auth: 'token' },
  { m: 'POST', p: '/api/data-backup/scan', auth: 'token' },
  { m: 'POST', p: '/api/data-backup/inspect', auth: 'token' },
  { m: 'POST', p: '/api/data-backup/jobs', auth: 'token' },
  { m: 'POST', p: '/api/data-backup/cancel', auth: 'token' },
  { m: 'POST', p: '/api/data-backup/undo-switch', auth: 'token' },
  { m: 'POST', p: '/api/data-backup/exit', auth: 'token' },
  { m: 'POST', p: '/api/mcp/internal/request', auth: 'internal-mcp' },
  { m: 'POST', p: '/api/mcp/consumer', auth: 'mcp-consumer' },
  { m: 'POST', p: '/api/mcp/consumers', auth: 'token' },
  { m: 'POST', p: '/api/mcp/internal/verify', auth: 'token' },
  { m: 'GET', p: '/api/privacy/status', auth: 'token' },
  { m: 'GET', p: '/api/privacy/settings', auth: 'token' },
  { m: 'POST', p: '/api/privacy/settings', auth: 'token' },
  { m: 'POST', p: '/api/privacy/encryption', auth: 'token' },
  { m: 'POST', p: '/api/privacy/rules/test', auth: 'token' },
  { m: 'POST', p: '/api/privacy/use-native', auth: 'token' },
  { m: 'POST', p: '/api/privacy/backup/export', auth: 'token' },
  { m: 'POST', p: '/api/privacy/export', auth: 'token' },
  { m: 'POST', p: '/api/privacy/backup/preview', auth: 'token' },
  { m: 'POST', p: '/api/privacy/backup/import', auth: 'token' },
  // open: 低敏读(host 门已过,无 token 需求)
  { m: 'GET', p: '/api/status', auth: 'open' },
  { m: 'GET', p: '/api/capabilities', auth: 'open' },
  { m: 'GET', p: '/api/models', auth: 'open' },
  // 47c(S1):bootstrap 握手 —— 浏览器拿 token 的【唯一】通道(HTML 不再明文下发)。open 级的安全性 =
  // 顶层 host 门(rebinding 的 Host 是攻击域,直接被拒)+ 与旧 GET / 明文下发完全同等的信任面。
  { m: 'POST', p: '/api/bootstrap', auth: 'open' },
  // body-token: MCP 子进程 / 跨源 loopback(handler 自查 body token,豁免 originOk)
  { m: 'POST', p: '/api/permission/request', auth: 'body-token' },
  { m: 'POST', p: '/api/question/request', auth: 'body-token' },
  { m: 'POST', p: '/api/todo', auth: 'body-token' },
  { m: '*', p: '/api/mission', auth: 'body-token' },
  // 第70波(EC-E):/api/missions 聚合只读投影 —— 内容型 GET,与 /api/sessions 同门(token-browser)。
  { m: 'GET', p: '/api/missions', auth: 'token-browser' },
  { m: 'GET', p: '/api/missions/', auth: 'token-browser', prefix: true },
  // 第 116 波 116g(§3.1 事项跨会话升格):事项容器的写面。新建事项是裸路径 POST(上面那条 GET 是
  // 精确匹配、下面那条 POST 是带尾斜杠的前缀,两条都盖不到它),PATCH 走既有的方法改写双通道 ——
  // 原生 PATCH 由这条前缀条兜,POST + x-http-method:PATCH 由下面那条 POST 前缀条兜。写面一律 token 级。
  { m: 'POST', p: '/api/missions', auth: 'token' },
  { m: 'PATCH', p: '/api/missions/', auth: 'token', prefix: true },
  // 第75b波:统一跨会话决策契约。批准/物化可触发高风险动作,始终要求 header token;
  // handler 再校验 missionId/interventionId 归属与 expectedVersion CAS。
  { m: 'POST', p: '/api/missions/', auth: 'token', prefix: true },
  // 第71波(EC-E):/api/interventions/:sessionId 只读派生 -- 内容型 GET,同 /api/missions 门(token-browser)。
  { m: 'GET', p: '/api/interventions/', auth: 'token-browser', prefix: true },
  // 第56波(Pretender 立项门):/api/interventions 全局「需要你」聚合 -- 内容型 GET,同门(token-browser)。
  // (前缀条目带尾斜杠,按 startsWith 匹配不到本裸路径,两条不冲突。)
  { m: 'GET', p: '/api/interventions', auth: 'token-browser' },
  { m: 'POST', p: '/api/agent-workflow/launch', auth: 'body-token' },
  { m: 'POST', p: '/api/thread-relays', auth: 'body-token' },
  { m: 'GET', p: '/api/thread-relays', auth: 'token' },
  // 代理模式 v2:MCP 子进程(Claude/Kimi)的 wait_agents / agent_result 回环 —— 同 launch 的 body-token 门(handler 内
  // 另接受 UI 头 token,供管理面/测试直调)。
  { m: 'POST', p: '/api/agent-workflow/wait', auth: 'body-token' },
  { m: 'POST', p: '/api/agent-workflow/result', auth: 'body-token' },
  // token-browser: 敏感内容型 GET + UI 变更型(浏览器须 token;loopback 非浏览器须同源,无需 token)
  { m: 'GET', p: '/api/sessions', auth: 'token-browser' },
  // 113b: 会话内容搜索。比 /api/sessions 严一档（token 而非 token-browser）：它返回的是会话正文摘录，
  // 不只是列表元数据。须排在下面 '/api/sessions/' 前缀条之前，否则会被它先匹配。
  { m: 'GET', p: '/api/sessions/search', auth: 'token' },
  { m: 'GET', p: '/api/sessions/', auth: 'token-browser', prefix: true },
  { m: 'GET', p: '/api/skills', auth: 'token-browser' },
  { m: 'GET', p: '/api/agent-roles', auth: 'token-browser' },
  { m: 'GET', p: '/api/agent-workflows', auth: 'token-browser' },
  { m: 'GET', p: '/api/playbooks', auth: 'token-browser' },
  { m: 'POST', p: '/api/chat/stream', auth: 'token-browser' },
  // 3.2:两个视角发话的唯一入口(13br)。它也能插进正在跑的回合,所以与 /api/steer 同档(token),不比原来任何一条松。
  { m: 'POST', p: '/api/chat/say', auth: 'token' },
  // 3.3:从中途看一个正在跑的回合(13bs)。只读,下发的就是发起它的那条流上的同一批事件,所以与那条流同档。
  { m: 'GET', p: '/api/chat/follow', auth: 'token-browser' },
  // 第121波 K2a(34 号文 §6.1):服务端推送(SSE)。与上面那条写流【同档】—— 它下发的是同一批
  // 会话事实(哪条线程在跑、在调什么工具、有什么等你),只是方向反过来。浏览器须带 token;
  // 非浏览器 loopback 须同源。**后果**:`EventSource` 不能设请求头,所以客户端(K2b)要用
  // fetch + ReadableStream 读这条流(前端本来就是这么发 /api/chat/stream 的),不用 EventSource。
  { m: 'GET', p: '/api/events/stream', auth: 'token-browser' },
  { m: 'POST', p: '/api/upload', auth: 'token-browser' },
  { m: 'POST', p: '/api/media/images/prepare', auth: 'token-browser' },
  { m: 'GET', p: '/api/media/images/', auth: 'token', prefix: true },
  { m: 'DELETE', p: '/api/media/images/', auth: 'token-browser', prefix: true },
  // 图片/附件回显:聊天里已发送附件的原字节只读读取。内容型 GET,token 级同 /api/file/preview;
  // handler 内再做 uploads 目录 realpath 包含校验(只服务 makeAttachmentRecord 写下的文件)。
  { m: 'GET', p: '/api/upload/content', auth: 'token' },
  { m: 'POST', p: '/api/sessions', auth: 'token-browser' },
  { m: 'POST', p: '/api/session/thread-batch', auth: 'token' },
  { m: 'POST', p: '/api/session/workspace-group', auth: 'token' },
  { m: 'POST', p: '/api/session/seen', auth: 'token' },   // 13cd
  { m: 'POST', p: '/api/session/archive', auth: 'token' },   // 13cg
  { m: 'POST', p: '/api/session/remove', auth: 'token' },    // 13cg
  { m: 'GET', p: '/api/session/branch', auth: 'token' },   // 13bt: which branch stands checked out in the folder of a thread
  { m: 'GET', p: '/api/session/second-folder', auth: 'token' },   // 13ca. The path itself never comes in a request: the person picks it in a window of Windows
  { m: 'POST', p: '/api/session/second-folder', auth: 'token' },
  // Clears many threads at once: the token from everybody, like the other routes that change much. Before the prefix below.
  { m: 'POST', p: '/api/sessions/bulk-delete', auth: 'token' },
  { m: 'POST', p: '/api/sessions/', auth: 'token-browser', prefix: true },
  { m: 'PATCH', p: '/api/sessions/', auth: 'token-browser', prefix: true },
  { m: 'DELETE', p: '/api/sessions/', auth: 'token-browser', prefix: true },
  { m: 'POST', p: '/api/session/skills', auth: 'token-browser' },
  // v2.5: 删除用户技能(写盘 paths.skills/<id>)。token 级同 /api/mcp/connectors DELETE(配置变更)。
  { m: 'DELETE', p: '/api/skills', auth: 'token' },
  { m: 'POST', p: '/api/session/memories', auth: 'token-browser' },
  { m: 'GET', p: '/api/session/memory-view', auth: 'token' },   // what a thread is given to remember (13k1): words of notes
  { m: 'POST', p: '/api/session/memory-pins', auth: 'token' },
  { m: 'GET', p: '/api/memory/folder', auth: 'token' },   // names and folders of every project; a program without the token may not join them
  { m: 'POST', p: '/api/memory/folder', auth: 'token' },
  { m: 'POST', p: '/api/memory', auth: 'token-browser' },
  { m: 'POST', p: '/api/memory/', auth: 'token-browser', prefix: true },
  { m: 'DELETE', p: '/api/memory/', auth: 'token-browser', prefix: true },
  { m: 'POST', p: '/api/stop', auth: 'token-browser' },
  { m: 'POST', p: '/api/desktop-hands/give', auth: 'token' },     // 13by: the person hands a window, the desktop or a screen over, or takes it back
  { m: 'POST', p: '/api/desktop-hands/resume', auth: 'token' },   // 13by: after the stop key, the button of the page that lets Ruyi use the desktop again
  { m: 'POST', p: '/api/provider/compact', auth: 'token-browser' },
  { m: 'POST', p: '/api/agent/compact', auth: 'token-browser' },
  { m: 'POST', p: '/api/permission/decision', auth: 'token-browser' },
  { m: 'POST', p: '/api/chat/answer', auth: 'token-browser' },
  // 提问续时心跳:弹窗打开期间前端周期调用,把挂起提问的超时重新上满(打字多也不被掐断)。
  { m: 'POST', p: '/api/question/heartbeat', auth: 'token-browser' },
  // origin: UI 变更但仅同源基线(现状保持,不收紧)
  // token: 始终 tokenOk(敏感变更 + 内容型 GET,handler 多有自查作纵深)
  { m: 'POST', p: '/api/tools/', auth: 'token', prefix: true },
  { m: 'POST', p: '/api/hyperlink/project', auth: 'token' },
  { m: 'POST', p: '/api/hyperlink/preview', auth: 'token' },
  { m: 'POST', p: '/api/hyperlink/master', auth: 'token' },
  { m: 'POST', p: '/api/hyperlink/drag', auth: 'token' },
  { m: 'POST', p: '/api/config', auth: 'token' },
  { m: 'POST', p: '/api/provider/test', auth: 'token' },
  { m: 'POST', p: '/api/provider/address', auth: 'token' },
  // 127-114b(26 号文 §3): ASR 语音转写 —— 全波唯一出网面(用户音频字节出网到所配 ASR 端点),
  // 写面且内容敏感,一律 token 级(不给 token-browser,与 /api/steward/* 同一档)。
  { m: 'POST', p: '/api/audio/transcribe', auth: 'token' },
  // 130(51 号文 §2.3):实时识别的代理路由(开会话／喂音频／收尾／关会话)—— 同一条出网面的流式形,同档 token 级。
  { m: 'POST', p: '/api/audio/stream/sessions', auth: 'token', prefix: true },
  { m: 'DELETE', p: '/api/audio/stream/sessions/', auth: 'token', prefix: true },
  // 131b(52 号文 §5):句尾改错 —— 一句的第一遍文字(＋音频)送去重听／大模型改字。同一条出网面,同档 token 级。
  { m: 'POST', p: '/api/audio/correct', auth: 'token' },
  // 133f:开录之前的预热闸(本地识别模型装着没有／现在装)。会让本机组件加载模型、占显存,与转写同档 token 级。
  { m: 'POST', p: '/api/audio/warmup', auth: 'token' },
  // 59 号文:语音词库(个人词里有人名、项目名 —— 内容敏感)。读写同档 token 级。
  { m: 'GET', p: '/api/audio/lexicon', auth: 'token' },
  { m: 'POST', p: '/api/audio/lexicon', auth: 'token' },
  { m: 'POST', p: '/api/audio/lexicon/observe', auth: 'token' },
  // 13ce, live talk: words from the microphone, and to whom they were said (names of threads go into the answer)
  { m: 'GET', p: '/api/talk/ear', auth: 'token' },
  { m: 'POST', p: '/api/talk/hear', auth: 'token' },
  { m: 'POST', p: '/api/talk/aim', auth: 'token' },
  { m: 'POST', p: '/api/talk/quiet', auth: 'token' },
  { m: 'POST', p: '/api/talk/line', auth: 'token' },
  { m: 'POST', p: '/api/talk/line/sound', auth: 'token' },
  { m: 'POST', p: '/api/talk/line/act', auth: 'token' },
  { m: 'POST', p: '/api/workspace/resolve', auth: 'token' },
  { m: 'POST', p: '/api/pick-folder', auth: 'token' },
  { m: 'POST', p: '/api/workspace/dedicated', auth: 'token' },  // 体验走查 #7:建（或复用）专用工作文件夹「文档\如意工作区」
  { m: 'POST', p: '/api/pick-file', auth: 'token' },  // 第53波 EC-B(53d):原生文件选择器(选 overlay zip)
  { m: 'POST', p: '/api/plan/decision', auth: 'token' },
  { m: 'POST', p: '/api/steer', auth: 'token' },
  { m: 'DELETE', p: '/api/steer', auth: 'token' },
  { m: 'POST', p: '/api/session/rewind', auth: 'token' },
  { m: 'POST', p: '/api/checkpoints/', auth: 'token', prefix: true },
  { m: 'POST', p: '/api/file/reveal', auth: 'token' },
  { m: 'POST', p: '/api/mcp/import-folder', auth: 'token' },
  // 48c:MCP 配置导入器(scan 发现+冲突检测 / apply 勾选写回),token 级同 import-folder。
  { m: 'POST', p: '/api/mcp/import-config/scan', auth: 'token' },
  { m: 'POST', p: '/api/mcp/import-config/apply', auth: 'token' },
  // 第55波 EC-C(55a):MCP 运维闭环 -- 统一连接器读模型 + 健康探针。token 级(只读清单 + 探针,不改配置)。
  { m: 'GET', p: '/api/mcp/connectors', auth: 'token' },
  { m: 'POST', p: '/api/mcp/connectors/health', auth: 'token' },
  // 55b:启停/删除持久化 -- 写配置路径,token 级同 import/apply。
  { m: 'POST', p: '/api/mcp/connectors/toggle', auth: 'token' },
  { m: 'DELETE', p: '/api/mcp/connectors', auth: 'token' },
  { m: 'GET', p: '/api/mcp/claude-component', auth: 'token' },
  { m: 'POST', p: '/api/mcp/claude-component', auth: 'token' },
  // W2 迁移中心:scan 回本机各处配置里的路径与指令文件摘要(内容型 GET);apply/undo 改写外部配置文件;
  // recycle 把老包目录移进回收站(handler 另要 body.confirm === body.root)。一律 token 级,同 import/apply。
  { m: 'GET', p: '/api/migration/claude-left-behind', auth: 'token' },
  { m: 'POST', p: '/api/migration/claude-left-behind', auth: 'token' },
  { m: 'GET', p: '/api/migration/scan', auth: 'token' },
  { m: 'POST', p: '/api/migration/apply', auth: 'token' },
  { m: 'POST', p: '/api/migration/undo', auth: 'token' },
  { m: 'POST', p: '/api/migration/recycle', auth: 'token' },
  // W8:把外部技能整目录复制进 dataRoot/skills(写盘),token 级同 apply。
  { m: 'POST', p: '/api/migration/skills/copy', auth: 'token' },
  { m: 'POST', p: '/api/playbooks/draft', auth: 'token' },
  // 127-A-S02:自然语言服务入口匹配 —— 只读计算(评既有清单,零持久化),与 GET /api/playbooks 同档
  // token-browser;必须排在下一条 /api/playbooks/ 前缀 token 规则【之前】,否则被它抢先吞成 token 级。
  { m: 'POST', p: '/api/playbooks/service-match', auth: 'token-browser' },
  { m: 'POST', p: '/api/playbooks', auth: 'token' },
  { m: 'POST', p: '/api/playbooks/', auth: 'token', prefix: true },
  { m: 'DELETE', p: '/api/playbooks/', auth: 'token', prefix: true },
  { m: 'POST', p: '/api/agent-roles', auth: 'token' },
  { m: 'POST', p: '/api/agent-workflows', auth: 'token' },
  { m: 'POST', p: '/api/agent-workflows/', auth: 'token', prefix: true },
  { m: 'DELETE', p: '/api/agent-workflows/', auth: 'token', prefix: true },
  { m: 'POST', p: '/api/autonomy/', auth: 'token', prefix: true },
  { m: '*', p: '/api/autonomy/grants', auth: 'token' },
  { m: 'POST', p: '/api/agent-runs/', auth: 'token', prefix: true },
  { m: 'DELETE', p: '/api/agent-runs/', auth: 'token', prefix: true },
  { m: 'GET', p: '/api/agent-runs', auth: 'token', prefix: true },
  // Two reads that are gone (3.5, memory relations without a page). They keep their row, so that the old address answers 404 and not the 403 of an unknown GET.
  { m: 'GET', p: '/api/memory/relations', auth: 'token' },
  { m: 'GET', p: '/api/memory/maintenance', auth: 'token' },
  { m: 'GET', p: '/api/memory', auth: 'token' },
  { m: 'GET', p: '/api/memory/item', auth: 'token' },
  { m: 'GET', p: '/api/usage/summary', auth: 'token' },
  { m: 'GET', p: '/api/ops/metrics', auth: 'token' },
  { m: 'GET', p: '/api/checkpoints', auth: 'token' },
  { m: 'GET', p: '/api/checkpoints/', auth: 'token', prefix: true },
  { m: 'GET', p: '/api/file/preview', auth: 'token' },
  { m: 'GET', p: '/api/file/office', auth: 'token' },
  // 118a-fix: 应用内手册阅读器的取文端点。只服务源码里写死的白名单文档(docs/manuals/*),
  // 客户端只能传 id/lang 两个受控枚举,永不把用户输入拼进文件路径;token 级同 /api/file/preview。
  { m: 'GET', p: '/api/help/doc', auth: 'token' },
  // 118d: 帮助菜单的两条真动作通道。
  //   open-path:只接受 data/logs/workspace/manuals 四个源码枚举,绝不接受客户端传路径,
  //             服务端映射到绝对目录后用 /api/file/reveal 同款方式打开资源管理器;token 级同 file/reveal。
  //   logs/tail:只读工作台自己的当天日志尾部(行数上限 2000),路径来自服务端常量;token 级同 /api/audit。
  { m: 'POST', p: '/api/open-path', auth: 'token' },
  { m: 'GET', p: '/api/logs/tail', auth: 'token' },
  { m: 'GET', p: '/api/audit', auth: 'token' },
  { m: 'GET', p: '/api/storage/summary', auth: 'token' },
  { m: 'POST', p: '/api/storage/policy', auth: 'token' },
  { m: 'POST', p: '/api/storage/clean', auth: 'token' },
  { m: 'GET', p: '/api/metrics', auth: 'token' },
  // 第53波 EC-B(53b): overlay 离线更新 -- 破坏性档(同 checkpoints/rollback),token 级把门。
  { m: 'POST', p: '/api/overlay/precheck', auth: 'token' },
  { m: 'POST', p: '/api/overlay/apply', auth: 'token' },
  { m: 'GET', p: '/api/overlay/status', auth: 'token' },
  { m: 'POST', p: '/api/overlay/rollback', auth: 'token' },
  // 第116波116b(27号文§11.3): 管家收件箱。start/stop 是控制面(起停后台轮询),state/inbox 返回跨会话
  // 的待决与失败摘要 —— 内容敏感度同 /api/audit 与 /api/missions 的写面,一律 token 级(不给 token-browser)。
  { m: 'POST', p: '/api/steward/start', auth: 'token' },
  { m: 'POST', p: '/api/steward/stop', auth: 'token' },
  { m: 'GET', p: '/api/steward/state', auth: 'token' },
  { m: 'GET', p: '/api/steward/inbox', auth: 'token' },
  // 第116波116f(27号文§11.3): 管家回合与到访。visit 会归档并清空管家对话、message 直接起一个管家回合、
  // act 替用户执行一条按钮 —— 三条都是写面,内容敏感度同上,一律 token 级(不给 token-browser)。
  { m: 'POST', p: '/api/steward/visit', auth: 'token' },
  { m: 'POST', p: '/api/steward/reset', auth: 'token' },
  { m: 'GET', p: '/api/steward/talks', auth: 'token' },   // 「新对话」收起来的旧对话:只读
  { m: 'GET', p: '/api/steward/agreements', auth: 'token' },
  { m: 'POST', p: '/api/steward/agreements/remove', auth: 'token' },
  { m: 'POST', p: '/api/steward/message', auth: 'token' },
  { m: 'POST', p: '/api/steward/act', auth: 'token' },
  { m: 'GET', p: '/api/steward/delivery', auth: 'token' },
  // 第117波117l(27号文§11.9 D2): 递话通道的单口。抽屉「直接对这条线程说」与问答卡的自由回答都走它;
  // 它会按目标线程状态选「答/批/插/新」四条通道之一,写面(能回答一条待决、能起一个回合),token 级。
  { m: 'POST', p: '/api/steward/relay', auth: 'token' },
  // 116h(27 号文 §3.1 116h 行 / §8.10):线程间仲裁的只读状态与插队。
  { m: 'GET', p: '/api/steward/arbiter', auth: 'token' },
  { m: 'POST', p: '/api/steward/arbiter/prioritize', auth: 'token' },
  { m: 'POST', p: '/api/steward/arbiter/together', auth: 'token' },
  { m: 'POST', p: '/api/steward/arbiter/elsewhere', auth: 'token' },
  // 第116波116-2e(27号文§4「面板」): 管家记忆面板。读面透出的是「管家记得的关于你」的全部原文
  // (身份/偏好/习惯),写面能改能清 —— 敏感度同上,六条一律 token 级(不给 token-browser)。
  { m: 'GET', p: '/api/steward/memory', auth: 'token' },
  { m: 'GET', p: '/api/steward/memory/export', auth: 'token' },
  { m: 'POST', p: '/api/steward/memory/edit', auth: 'token' },
  { m: 'POST', p: '/api/steward/memory/veto', auth: 'token' },
  { m: 'POST', p: '/api/steward/memory/restore', auth: 'token' },
  { m: 'POST', p: '/api/steward/memory/clear', auth: 'token' },
  // 第117波117e第0步(27号文§8.6「行动流水」): 管家决策日志的只读面。透出的是「管家替你做过什么」
  // 的全部依据(目标线程、线程权限、undoRef、费用) —— 敏感度同记忆面板,token 级(不给 token-browser)。
  { m: 'GET', p: '/api/steward/decisions', auth: 'token' },
  { m: 'GET', p: '/api/steward/rights', auth: 'token' },
  // 第123波 M1(37 号文 §3.3;设计权威 29 号文 §10 红线三「任务定义只能由 token 级 API 或管家工具写入」):
  // 定时任务六条。**一律 token,一条 body-token 都不给** —— body-token 是 MCP 子进程与跨源 loopback 的档,
  // 那条路上的调用方是【模型驱动的子进程】;让它写得动任务定义,等于把「以后每天替我做这件事」
  // 这种最长效的授权交给一次工具调用。读面也不给 token-browser:任务定义里带着载荷正文与目标线程,
  // 敏感度同 /api/steward/*。
  // 六条的形状:两条精确(裸路径的读与建)+ 四条带尾斜杠的前缀(改/删/立即运行/最近几次)。
  // 前缀条盖不到裸路径(startsWith 带尾斜杠),所以两组不冲突,顺序也不敏感。
  { m: 'GET', p: '/api/scheduler/tasks', auth: 'token' },
  { m: 'POST', p: '/api/scheduler/tasks', auth: 'token' },
  // GET 前缀 = /api/scheduler/tasks/:id/runs;POST 前缀 = /:id/run-now 与方法改写(x-http-method)双通道。
  { m: 'GET', p: '/api/scheduler/tasks/', auth: 'token', prefix: true },
  { m: 'POST', p: '/api/scheduler/tasks/', auth: 'token', prefix: true },
  { m: 'PATCH', p: '/api/scheduler/tasks/', auth: 'token', prefix: true },
  { m: 'DELETE', p: '/api/scheduler/tasks/', auth: 'token', prefix: true },
  // 75a-2: test-only CAS primitive probe (failure-injection matrix). token-gated (ROUTE_AUTH -> 403) AND
  // env-gated in handler (RUYI_TEST_HOOKS=1 -> 404 when off). No mutation in production. Not user-facing.
  { m: 'POST', p: '/api/_test/intervention-cas', auth: 'token' },
  { m: 'POST', p: '/api/_test/pretender-maintenance', auth: 'token' },
];
