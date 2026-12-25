# Counts

Taken with a script in the page (`tools/measure.js`) at 1440x900 unless the name says otherwise. Only what is really visible in the window at that moment counts: clipped, covered and off-screen things are left out. The content is the made-up sample of about 25 threads (`tools/setup-full.js`).

- click: buttons, links, fields, list rows, labels with a box, anything that takes a click or typing
- words: Chinese characters plus Latin words and numbers
- boxes: areas with a border on three or more sides or a shadow, at least 16x14 px; depth = how many are inside each other
- sizes, weights, text, back, radii, spacing: number of different font sizes, font weights, text colours, background colours, corner radii, and margin/padding/gap values
- icons: clickable things with no word on them
- scroll: areas that really scroll now; nested = how many inside each other
- top / foot: pixels above and below the content area
- area: share of the window that is the content area; column: share taken by the messages themselves

The question dialog says 3 clickable: its six choices are labels and were not counted yet when that picture was measured.

## Whole window

| surface | click | words | boxes (depth) | sizes | weights | text | back | radii | spacing | icons | scroll (nested) | top | foot | area | column |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 第一次打开，什么都没有：管家视角 `01-first-start-steward-1440-light` | 24 | 173 | 8 (1) | 4 | 3 | 5 | 9 | 4 | 14 | 8 | 0 (0) | 125 | 66 | 49% | 49% |
| 应用内手册 `03-manual-1440-light` | 15 | 623 | 4 (2) | 4 | 3 | 4 | 4 | 2 | 11 | 1 | 1 (1) |  |  |  |  |
| 工作台，什么都没有 `04-workbench-empty-1440-light` | 55 | 405 | 28 (3) | 5 | 5 | 6 | 11 | 8 | 21 | 6 | 1 (1) | 179 | 85 | 38% | 31% |
| 新线程起始页（1100×760） `09-new-thread-1100-light` | 47 | 429 | 25 (3) | 5 | 4 | 7 | 15 | 7 | 22 | 7 | 2 (1) | 169 | 85 | 50% |  |
| 新线程的起始页（已接好模型） `09-new-thread-1440-light` | 74 | 566 | 38 (3) | 5 | 5 | 7 | 18 | 8 | 23 | 11 | 1 (1) | 169 | 85 | 39% |  |
| 新线程起始页（900×760） `09-new-thread-900-light` | 35 | 288 | 23 (3) | 5 | 3 | 6 | 16 | 7 | 19 | 11 | 2 (1) | 169 | 85 | 62% |  |
| 长对话末尾，右下角「等你处理」小窗自己展开着 `10-workbench-chat-with-dock-1440-light` | 85 | 647 | 43 (3) | 6 | 5 | 14 | 19 | 9 | 24 | 8 | 3 (2) | 204 | 85 | 37% | 32% |
| 对话里的成品文档与本轮变更 `11-workbench-chat-document-1440-light` | 97 | 690 | 50 (3) | 5 | 5 | 9 | 19 | 8 | 23 | 10 | 2 (1) | 204 | 85 | 37% | 32% |
| 长对话末尾：代码、本轮变更、脚注；小窗收起 `11-workbench-chat-end-1440-light` | 92 | 634 | 45 (3) | 6 | 5 | 14 | 19 | 9 | 23 | 10 | 3 (2) | 204 | 85 | 37% | 32% |
| 收起右栏后的对话 `11-workbench-chat-no-right-1440-light` | 54 | 484 | 26 (3) | 5 | 4 | 14 | 17 | 9 | 23 | 8 | 2 (1) | 204 | 85 | 55% | 50% |
| 对话里的图 `11-workbench-chat-picture-1440-light` | 89 | 545 | 43 (3) | 5 | 5 | 9 | 19 | 8 | 21 | 11 | 2 (1) | 204 | 85 | 37% | 32% |
| 长对话开头（1100×760） `11-workbench-chat-top-1100-light` | 44 | 355 | 48 (3) | 4 | 4 | 7 | 16 | 6 | 21 | 8 | 2 (1) | 204 | 85 | 47% | 41% |
| 同一个对话的开头：工具步骤和表格 `11-workbench-chat-top-1440-light` | 85 | 643 | 67 (3) | 5 | 5 | 7 | 18 | 7 | 24 | 10 | 2 (1) | 204 | 85 | 37% | 32% |
| 长对话开头（900×760） `11-workbench-chat-top-900-light` | 31 | 218 | 46 (3) | 4 | 3 | 6 | 17 | 7 | 19 | 11 | 2 (1) | 204 | 85 | 58% | 51% |
| 关掉弹窗以后，等许可的那条线程 `13-permission-thread-behind-1440-light` | 68 | 514 | 39 (3) | 5 | 5 | 9 | 20 | 7 | 21 | 9 | 1 (1) | 169 | 117 | 37% | 32% |
| 关掉弹窗以后，在问你的那条线程 `14-question-thread-behind-1440-light` | 71 | 479 | 34 (3) | 5 | 5 | 9 | 20 | 7 | 20 | 8 | 1 (1) | 169 | 117 | 37% | 32% |
| 出错的线程：服务商不认密钥 `15-thread-error-1440-light` | 64 | 545 | 31 (3) | 5 | 6 | 9 | 18 | 7 | 20 | 11 | 3 (2) | 169 | 85 | 39% | 34% |
| 正在跑的线程 `16-thread-running-1440-light` | 62 | 1044 | 28 (3) | 5 | 6 | 9 | 19 | 7 | 20 | 11 | 3 (2) | 169 | 117 | 37% | 32% |
| 派了帮手的线程 `17-thread-helpers-1440-light` | 68 | 561 | 34 (3) | 5 | 6 | 9 | 21 | 7 | 20 | 11 | 3 (2) | 169 | 85 | 39% | 34% |
| 班组画布 `18-crew-1440-light` | 67 | 550 | 38 (3) | 5 | 7 | 10 | 19 | 5 | 22 | 12 | 4 (2) | 335 | 56 | 31% | 31% |
| 工具步骤全部展开 `19-steps-open-1440-light` | 92 | 532 | 36 (3) | 7 | 5 | 8 | 21 | 7 | 23 | 14 | 4 (2) | 204 | 85 | 37% | 32% |
| 管家视角：刚回来的问候与交付 `20-steward-1440-light` | 57 | 302 | 15 (2) | 4 | 4 | 7 | 17 | 6 | 16 | 13 | 0 (0) | 117 | 66 | 40% | 15% |
| 管家视角（1100×760） `21-steward-busy-1100-light` | 43 | 362 | 16 (2) | 4 | 4 | 11 | 12 | 7 | 21 | 13 | 2 (1) | 121 | 66 | 54% | 53% |
| 管家视角：两件等你、两件在跑，刚问过一句 `21-steward-busy-1440-light` | 73 | 674 | 27 (2) | 4 | 4 | 11 | 15 | 7 | 22 | 13 | 2 (1) | 121 | 66 | 40% | 40% |
| 管家视角（900×760） `21-steward-busy-900-light` | 31 | 192 | 14 (2) | 4 | 3 | 11 | 14 | 7 | 20 | 16 | 2 (1) | 121 | 66 | 67% | 66% |
| 管家对话往上翻：一条线程每个回合一张交付卡 `21-steward-deliveries-1440-light` | 68 | 550 | 40 (2) | 4 | 4 | 6 | 15 | 6 | 21 | 11 | 2 (1) | 121 | 66 | 40% | 40% |
| 管家视角：问答两轮之后 `21-steward-talk-1440-light` | 57 | 399 | 18 (2) | 4 | 5 | 7 | 17 | 7 | 18 | 13 | 0 (0) | 117 | 66 | 40% | 40% |
| 精简界面：长对话末尾 `80-simple-chat-end-1440-light` | 83 | 599 | 40 (3) | 6 | 5 | 14 | 16 | 9 | 26 | 9 | 3 (2) | 220 | 85 | 36% | 32% |
| 精简界面：长对话开头 `80-simple-chat-top-1440-light` | 76 | 602 | 62 (3) | 5 | 5 | 7 | 17 | 7 | 24 | 9 | 2 (1) | 220 | 85 | 36% | 32% |
| 精简界面：新线程 `80-simple-new-thread-1440-light` | 62 | 521 | 32 (3) | 5 | 5 | 7 | 14 | 7 | 23 | 9 | 1 (1) | 179 | 85 | 38% |  |

## Parts (a dialog, a menu, a column; only what is inside it)

| surface | click | words | boxes (depth) | sizes | weights | text | back | radii | spacing | icons | scroll (nested) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 欢迎引导第 1 步：语言 `02-wizard-1-1440-light` | 4 | 66 | 10 (2) | 4 | 3 | 5 | 3 | 2 | 11 | 1 | 0 (0) |
| 欢迎引导第 2 步：引擎 `02-wizard-2-1440-light` | 8 | 180 | 14 (2) | 5 | 3 | 5 | 5 | 4 | 13 | 1 | 0 (0) |
| 欢迎引导第 3 步：密钥 `02-wizard-3-1440-light` | 14 | 191 | 20 (3) | 5 | 3 | 6 | 5 | 4 | 14 | 2 | 0 (0) |
| 欢迎引导第 4 步：管家 `02-wizard-4-1440-light` | 6 | 158 | 12 (2) | 5 | 3 | 5 | 5 | 4 | 13 | 1 | 0 (0) |
| 欢迎引导第 5 步：文件夹 `02-wizard-5-1440-light` | 9 | 213 | 16 (3) | 6 | 3 | 6 | 5 | 5 | 13 | 1 | 0 (0) |
| 欢迎引导第 6 步：安全 `02-wizard-6-1440-light` | 8 | 254 | 14 (2) | 5 | 3 | 5 | 5 | 4 | 13 | 1 | 0 (0) |
| 欢迎引导第 7 步：完成 `02-wizard-7-1440-light` | 7 | 156 | 14 (2) | 5 | 3 | 5 | 5 | 4 | 13 | 1 | 0 (0) |
| 权限弹窗（1100×760） `13-permission-dialog-1100-light` | 5 | 74 | 4 (2) | 5 | 3 | 6 | 6 | 4 | 12 | 1 | 0 (0) |
| 看着的线程要做危险的事：权限弹窗 `13-permission-dialog-1440-light` | 5 | 74 | 4 (2) | 5 | 3 | 6 | 6 | 4 | 12 | 1 | 0 (0) |
| 权限弹窗（900×760） `13-permission-dialog-900-light` | 5 | 74 | 4 (2) | 5 | 3 | 6 | 6 | 4 | 12 | 1 | 0 (0) |
| 它问你：选项卡片弹窗 `14-question-dialog-1440-light` | 3 | 169 | 18 (4) | 5 | 6 | 5 | 5 | 5 | 10 | 1 | 1 (1) |
| 事项待决 `22-steward-decisions-1440-light` | 7 | 146 | 4 (2) | 4 | 4 | 6 | 6 | 5 | 13 | 1 | 0 (0) |
| 管家右栏（做完的线程）：产物 `24-steward-column-done-artifacts-1440-light` | 29 | 229 | 17 (2) | 4 | 2 | 5 | 10 | 5 | 10 | 1 | 2 (1) |
| 管家右栏（做完的线程）：改动 `24-steward-column-done-changes-1440-light` | 28 | 250 | 16 (2) | 4 | 3 | 7 | 11 | 6 | 10 | 1 | 2 (1) |
| 管家右栏（做完的线程）：概览 `24-steward-column-done-overview-1440-light` | 22 | 218 | 8 (1) | 4 | 2 | 7 | 9 | 5 | 10 | 1 | 3 (2) |
| 管家右栏（做完的线程）：过程 `24-steward-column-done-process-1440-light` | 10 | 204 | 8 (2) | 4 | 2 | 9 | 7 | 6 | 14 | 1 | 3 (2) |
| 管家右栏：等你放行的线程 `25-steward-column-permission-1440-light` | 26 | 228 | 11 (2) | 3 | 2 | 6 | 10 | 5 | 7 | 1 | 0 (0) |
| 管家右栏：在问你的线程 `25-steward-column-question-1440-light` | 26 | 217 | 10 (2) | 3 | 2 | 5 | 11 | 5 | 7 | 1 | 0 (0) |
| 工作台右栏：Agent 工作流 `30-right-agent-runs-1440-light` | 12 | 72 | 5 (2) | 4 | 5 | 5 | 2 | 3 | 10 | 1 | 0 (0) |
| 工作台右栏：产物 `30-right-artifacts-1440-light` | 20 | 101 | 15 (2) | 5 | 5 | 4 | 2 | 3 | 12 | 1 | 0 (0) |
| 工作台右栏：记录 `30-right-audit-1440-light` | 17 | 107 | 11 (2) | 5 | 5 | 3 | 4 | 4 | 13 | 1 | 1 (1) |
| 工作台右栏：改动 `30-right-changes-1440-light` | 19 | 214 | 12 (2) | 5 | 5 | 5 | 3 | 4 | 12 | 1 | 0 (0) |
| 工作台右栏：文件 `30-right-files-1440-light` | 33 | 154 | 12 (2) | 5 | 5 | 5 | 5 | 4 | 13 | 1 | 0 (0) |
| 工作台右栏：记忆 `30-right-memory-1440-light` | 22 | 222 | 28 (2) | 5 | 5 | 6 | 6 | 3 | 14 | 4 | 1 (1) |
| 工作台右栏：用量 `30-right-usage-1440-light` | 15 | 220 | 8 (2) | 4 | 6 | 7 | 3 | 3 | 13 | 1 | 2 (2) |
| 工作流编辑器 `33-workflow-editor-1440-light` | 33 | 240 | 35 (4) | 6 | 4 | 7 | 10 | 5 | 13 | 2 | 2 (1) |
| 新建一条记忆 `34-memory-new-1440-light` | 12 | 108 | 12 (2) | 3 | 4 | 4 | 5 | 3 | 13 | 1 | 1 (1) |
| 齿轮菜单 `40-menu-gear-1440-light` | 8 | 27 | 1 (1) | 1 | 1 | 4 | 1 | 1 | 6 | 0 | 0 (0) |
| 顶栏权限档菜单 `40-menu-permission-top-1440-light` | 5 | 202 | 2 (2) | 2 | 1 | 3 | 1 | 2 | 3 | 0 | 0 (0) |
| 引擎菜单 `41-chip-engine-1440-light` | 4 | 41 | 2 (2) | 2 | 1 | 2 | 1 | 2 | 4 | 0 | 0 (0) |
| 模型菜单 `41-chip-model-1440-light` | 14 | 64 | 3 (3) | 2 | 1 | 2 | 1 | 3 | 4 | 6 | 1 (1) |
| 这条线程的权限菜单 `41-chip-permission-1440-light` | 6 | 206 | 2 (2) | 1 | 1 | 3 | 1 | 2 | 3 | 0 | 0 (0) |
| 对话余量弹层 `41-context-meter-1440-light` | 14 | 119 | 15 (2) | 4 | 2 | 2 | 6 | 4 | 8 | 0 | 0 (0) |
| 工作文件夹选择 `42-workspace-picker-1440-light` | 9 | 103 | 5 (2) | 3 | 2 | 4 | 6 | 3 | 11 | 0 | 1 (1) |
| 技能库 `43-skill-1440-light` | 31 | 332 | 32 (3) | 4 | 3 | 4 | 7 | 5 | 18 | 1 | 1 (1) |
| 命令面板 `44-command-palette-1440-light` | 11 | 114 | 1 (1) | 2 | 2 | 4 | 4 | 2 | 9 | 0 | 1 (1) |
| 清理历史 `46-bulk-cleanup-1440-light` | 4 | 97 | 3 (2) | 3 | 3 | 4 | 4 | 2 | 10 | 1 | 0 (0) |
| 线程操作（批量） `46-thread-batch-1440-light` | 12 | 59 | 9 (2) | 2 | 3 | 2 | 4 | 2 | 9 | 1 | 0 (0) |
| 新建定时任务 `53-schedule-form-1440-light` | 30 | 230 | 13 (3) | 4 | 4 | 3 | 5 | 4 | 11 | 1 | 2 (1) |
| 设置 · 基础（1100×760） `60-settings-01-basic-1100-light` | 37 | 209 | 13 (3) | 4 | 5 | 3 | 6 | 4 | 11 | 4 | 2 (1) |
| 设置 · 通用 · 基础（第一屏） `60-settings-01-basic-1440-light` | 47 | 217 | 16 (3) | 4 | 5 | 5 | 6 | 4 | 12 | 11 | 1 (1) |
| 设置 · 基础（900×760） `60-settings-01-basic-900-light` | 37 | 209 | 13 (3) | 4 | 5 | 3 | 6 | 4 | 11 | 4 | 2 (1) |
| 设置 · 通用 · 权限与安全（第一屏） `60-settings-02-security-1440-light` | 30 | 347 | 10 (3) | 4 | 5 | 4 | 5 | 5 | 13 | 2 | 1 (1) |
| 设置 · 通用 · 用量与限额（第一屏） `60-settings-03-limits-1440-light` | 29 | 349 | 14 (3) | 4 | 5 | 4 | 5 | 4 | 11 | 2 | 1 (1) |
| 设置 · 管家 · 管家（第一屏） `60-settings-04-steward-1440-light` | 29 | 374 | 12 (3) | 4 | 5 | 4 | 5 | 4 | 13 | 2 | 1 (1) |
| 设置 · 模型与服务 · 模型分配（第一屏） `60-settings-05-models-1440-light` | 30 | 502 | 15 (3) | 4 | 5 | 4 | 5 | 4 | 10 | 2 | 1 (1) |
| 设置 · 模型与服务 · 模型服务商（第一屏） `60-settings-06-providers-1440-light` | 28 | 320 | 16 (3) | 4 | 4 | 4 | 5 | 5 | 15 | 3 | 2 (2) |
| 设置 · 模型与服务 · 语音识别（第一屏） `60-settings-07-voice-1440-light` | 28 | 421 | 13 (3) | 4 | 4 | 4 | 6 | 4 | 13 | 2 | 1 (1) |
| 设置 · 模型与服务 · Agent CLI（第一屏） `60-settings-08-claude-1440-light` | 28 | 253 | 10 (3) | 4 | 5 | 4 | 5 | 4 | 13 | 2 | 1 (1) |
| 设置 · 模型与服务 · Agent 角色（第一屏） `60-settings-09-agents-1440-light` | 31 | 277 | 17 (2) | 4 | 4 | 4 | 13 | 5 | 13 | 2 | 1 (1) |
| 设置 · 工具与集成 · 联网搜索（第一屏） `60-settings-10-network-1440-light` | 26 | 308 | 9 (3) | 4 | 5 | 3 | 6 | 4 | 10 | 1 | 1 (1) |
| 设置 · 工具与集成 · 集成与 MCP（第一屏） `60-settings-11-integrations-1440-light` | 31 | 344 | 11 (3) | 4 | 5 | 4 | 6 | 4 | 14 | 1 | 3 (2) |
| 设置 · 工具与集成 · 扩展组件（第一屏） `60-settings-12-toolbox-1440-light` | 24 | 298 | 7 (3) | 4 | 5 | 3 | 6 | 4 | 9 | 1 | 1 (1) |
| 设置 · 工具与集成 · 技能与模板（第一屏） `60-settings-13-skills-1440-light` | 31 | 373 | 19 (3) | 4 | 5 | 4 | 6 | 4 | 9 | 1 | 2 (1) |
| 设置 · 工具与集成 · 迁移中心（第一屏） `60-settings-14-migration-1440-light` | 24 | 358 | 9 (4) | 4 | 4 | 4 | 5 | 4 | 11 | 1 | 2 (1) |
| 设置 · 系统 · 体检（第一屏） `60-settings-15-doctor-1440-light` | 28 | 320 | 18 (3) | 4 | 3 | 5 | 5 | 3 | 13 | 1 | 2 (1) |
| 设置 · 系统 · 存储与数据（第一屏） `60-settings-16-storage-1440-light` | 31 | 303 | 16 (3) | 4 | 4 | 4 | 5 | 4 | 14 | 1 | 2 (1) |
| 设置 · 系统 · 高级（第一屏） `60-settings-17-advanced-1440-light` | 31 | 373 | 13 (3) | 4 | 4 | 3 | 7 | 4 | 12 | 1 | 2 (1) |
| 设置 · 系统 · 更新中心（第一屏） `60-settings-18-update-1440-light` | 27 | 184 | 11 (3) | 4 | 3 | 3 | 6 | 4 | 13 | 1 | 1 (1) |
| HyperLink 作品窗（1100×760） `70-hyperlink-1100-light` | 38 | 152 | 13 (2) | 3 | 4 | 5 | 8 | 5 | 13 | 9 | 1 (1) |
| HyperLink 作品窗：动作（示例数据来自项目自带的测试样例） `70-hyperlink-1440-light` | 38 | 152 | 13 (2) | 3 | 4 | 5 | 8 | 5 | 13 | 9 | 1 (1) |
| HyperLink 作品窗（900×760） `70-hyperlink-900-light` | 34 | 128 | 9 (2) | 3 | 4 | 5 | 8 | 5 | 12 | 9 | 1 (1) |
| 精简界面右栏：AI 工作 `80-simple-right-agent-runs-1440-light` | 12 | 74 | 5 (2) | 4 | 5 | 5 | 2 | 3 | 11 | 1 | 0 (0) |
| 精简界面右栏：文件 `80-simple-right-files-1440-light` | 31 | 149 | 12 (2) | 5 | 5 | 5 | 5 | 4 | 13 | 1 | 0 (0) |

## Settings

18 pages in 5 groups of the list on the left; 107 titled groups; 246 different settings (469 fields on screen, because a folder, a service, a role or a skill repeats its fields); 192 buttons; 289 explaining texts, 62 of them longer than 60 characters; 16625 characters of text. Counted with two services, six folders, four remembered things and two timed tasks. Closed folds are counted too (role editor, advanced parts). The height is that of the page, the window shows 669 px of it.

| group | page | titled groups | different settings | fields | buttons | explaining texts | over 60 | longest | text (chars) | height px | screens |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 通用 | 基础 | 9 | 18 | 35 | 28 | 12 | 1 | 210 | 1147 | 2170 | 3.2 |
| 通用 | 权限与安全 | 17 | 32 | 32 | 27 | 39 | 8 | 302 | 1541 | 3160 | 4.7 |
| 通用 | 用量与限额 | 10 | 34 | 34 | 9 | 34 | 7 | 110 | 1657 | 2643 | 4.0 |
| 管家 | 管家 | 13 | 25 | 28 | 35 | 25 | 6 | 125 | 1880 | 3341 | 5.0 |
| 模型与服务 | 模型分配 | 2 | 25 | 25 | 1 | 10 | 5 | 85 | 1625 | 1320 | 2.0 |
| 模型与服务 | 模型服务商 | 6 | 20 | 53 | 11 | 30 | 15 | 241 | 1799 | 2233 | 3.3 |
| 模型与服务 | 语音识别 | 1 | 7 | 7 | 9 | 10 | 4 | 94 | 376 | 639 | 1.0 |
| 模型与服务 | Agent CLI | 5 | 18 | 18 | 6 | 7 | 3 | 93 | 1016 | 1685 | 2.5 |
| 模型与服务 | Agent 角色 | 10 | 2 | 151 | 13 | 2 | 1 | 87 | 379 | 684 | 1.0 |
| 工具与集成 | 联网搜索 | 2 | 3 | 3 | 2 | 3 | 1 | 128 | 343 | 447 | 0.7 |
| 工具与集成 | 集成与 MCP | 4 | 12 | 14 | 15 | 12 | 4 | 104 | 1411 | 1946 | 2.9 |
| 工具与集成 | 扩展组件 | 1 | 3 | 3 | 0 | 5 | 1 | 110 | 293 | 298 | 0.4 |
| 工具与集成 | 技能与模板 | 3 | 1 | 20 | 6 | 29 | 1 | 76 | 1008 | 1943 | 2.9 |
| 工具与集成 | 迁移中心 | 3 | 2 | 2 | 3 | 9 | 2 | 101 | 534 | 748 | 1.1 |
| 系统 | 体检 | 10 | 1 | 1 | 6 | 2 | 0 | 42 | 464 | 983 | 1.5 |
| 系统 | 存储与数据 | 2 | 5 | 5 | 11 | 17 | 0 | 45 | 497 | 1243 | 1.9 |
| 系统 | 高级 | 7 | 37 | 37 | 5 | 40 | 3 | 107 | 526 | 885 | 1.3 |
| 系统 | 更新中心 | 2 | 1 | 1 | 5 | 3 | 0 | 59 | 129 | 446 | 0.7 |
| | **all** | 107 | 246 | 469 | 192 | 289 | 62 | | 16625 | 26814 | 40.1 |

## Over all whole-window pictures together (light)

- font sizes: 12 — 12.6px, 12px, 13.5px, 13.8px, 13px, 14px, 15px, 16px, 17px, 18px, 21px, 28px
- font weights: 7 — 400, 500, 550, 600, 650, 700, 750
- corner radii: 10 — 10px, 14px, 26px, 2px, 4px, 50%, 5px, 6px, 8px, 999px
- text colours: 16 — rgb(0, 92, 197), rgb(161, 101, 15), rgb(168, 130, 47), rgb(180, 35, 24), rgb(201, 100, 66), rgb(215, 58, 73), rgb(227, 98, 9), rgb(255, 255, 255), rgb(26, 20, 4), rgb(27, 36, 54), rgb(3, 47, 98), rgb(32, 80, 200), rgb(34, 121, 78), rgb(36, 41, 46), rgb(51, 64, 90), rgb(95, 108, 133)
- background colours: 38 — color(srgb 0.105882 0.141176 0.211765 / 0.04), color(srgb 0.137255 0.313726 0.658824 / 0.12), color(srgb 0.25098 0.34902 0.847059 / 0.12), color(srgb 0.372549 0.423529 0.521569 / 0.08), color(srgb 0.788235 0.392157 0.258824 / 0.12), color(srgb 0.861333 0.915922 0.888941), color(srgb 0.884314 0.910196 0.967843), color(srgb 0.94102 0.903373 0.849412), color(srgb 0.947294 0.960471 0.985569), color(srgb 0.96502 0.972549 0.991373), color(srgb 0.968627 0.976471 0.988235 / 0.48), color(srgb 0.968627 0.976471 0.988235 / 0.88), color(srgb 1 1 1 / 0.82), rgb(156, 73, 58), rgb(161, 101, 15), rgb(168, 130, 47), rgb(198, 209, 227), rgb(201, 215, 241), rgb(231, 237, 250), rgb(237, 241, 248), rgb(238, 242, 248), rgb(242, 244, 248), rgb(243, 245, 249), rgb(246, 237, 216), rgb(247, 249, 252), rgb(255, 255, 255), rgb(26, 67, 171), rgb(32, 80, 200), rgb(34, 121, 78), rgb(58, 143, 156), rgb(58, 156, 96), rgb(64, 89, 216), rgb(86, 58, 156), rgb(95, 108, 133), rgba(0, 0, 0, 0.62), rgba(255, 255, 255, 0.46), rgba(255, 255, 255, 0.58), rgba(255, 255, 255, 0.72)
- spacing values: 61 — 1.5px, 1.6px, 10.1px, 10.5px, 10.8px, 10px, 11.2px, 11px, 12px, 13px, 14px, 15px, 16px, 17.4px, 18.8px, 18px, 1px, 2.8px, 20px, 21.9px, 21px, 22.5px, 22px, 23.1px, 23.5px, 23.8px, 24px, 25.5px, 29px, 2px, 33.7px, 37.8px, 3px, 40.6px, 40px, 43.7px, 44.8px, 44px, 45px, 48px, 4px, 5.4px, 53.7px, 54px, 56px, 5px, 60.8px, 64.1px, 6px, 7.5px, 71px, 72px, 75px, 76px, 77.1px, 77px, 7px, 8.4px, 8px, 9.8px, 9px
