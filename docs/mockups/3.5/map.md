# The map of Ruyi today

3.3 line, commit d18541db5, 25 December 2026. From the pictures in `shots/`, the page itself and a walk through a new installation. Names in 「」 are what stands on the screen. Dashed arrows are second, third, … ways to a thing that has another way already.

**What there is, counted from this map**

| Kind | How many | Which |
|---|---:|---|
| Views | 2 | 管家, 工作台. Each looks different again in 精简 and 专家, so four variants |
| Columns | 3 | left (shared), middle, right (a different one in each view) |
| Tabs in the workbench | 2 + 7 | 对话, 班组 · 文件, 产物, 改动, 记忆, Agent 工作流, 用量, 记录 (5 on the right in 精简, one of them renamed 「AI 工作」) |
| Tabs in the steward's column | 4 | 概览, 过程, 产物, 改动 |
| Pages of settings | 18 | in 5 groups; 4 of them can be entered from the lower left or the top without anybody saying “settings” |
| Windows in front of the page | 21 | listed under diagram 5 |
| Menus and small pop-ups | 15 | listed under diagram 5 |
| Things that appear by themselves | 4 | 「等你处理」 pill, quiet cards, toasts, the permission or question window |

## 1. The whole thing

```mermaid
flowchart LR
  START(["Start"]) --> S["View 管家"]
  START -. "启动默认视角 = 工作台" .-> W["View 工作台"]
  S <-->|"switch in the top line, Ctrl+`"| W
  subgraph TOP["Top line, both views"]
    PILL["N 在跑 · M 等你"]
    SHIELD["智能自动 = permission for new threads"]
    POWER["一键停机, 管家 only"]
    GEAR["Gear menu, 8 entries"]
  end
  subgraph LEFT["Left column, both views"]
    SEARCH["搜索线程"]
    NEW["新线程 or 另起一件"]
    LIST["Tasks and threads in 7 groups"]
    BOARD["Wide form = board"]
    POCKET["定时任务 · 行动流水 · 记得的关于你 · 体检 · 用量"]
  end
  S --- LEFT
  W --- LEFT
  S --- FOCUS["Right: the thread in focus"]
  W --- PANE["Right: 项目与进度, 7 tabs"]
  GEAR --> SET["设置, 18 pages"]
  POCKET --> SET
  POCKET -. "only 体检 · 用量, only in 工作台" .-> PANE
  KEY["Ctrl+K 命令面板"] -.-> SET
  KEY -.-> LIST
```

## 2. The workbench

```mermaid
flowchart TB
  W["工作台"] --> H1["Head, line 1: task › thread, path, state, 交给管家盯, 回到管家, folder, briefcase"]
  W --> H2["Head, line 2: 权限, 模型, 引擎, battery, 已连上本地服务"]
  W --> T["Tabs 对话 / 班组"]
  W --> BARS["Up to three bars: 已完成 3/3, task, 自主性授权书"]
  W --> TALK["The talk"]
  W --> INPUT["Input: text, Agent 团队, 技能, clip, microphone, 发送"]
  H1 --> FOLD["Folder menu"]
  H1 -. "回到管家" .-> S["View 管家"]
  H2 --> MP["Menu 权限, 6 choices"]
  H2 --> MM["Menu 模型"]
  H2 --> ME["Menu 引擎"]
  H2 --> CTX["Pop-up 对话余量: ceiling, 压缩模型, 压缩"]
  T --> CREW["Crew canvas"] --> NODE["One member"]
  CREW -. "查看用量看板" .-> USE["Tab 用量"]
  TALK --> TURN["Card 本轮变更: 打开, 定位, 查看改动, 撤销"]
  TALK --> MSG["At a message: 复制, 朗读, 存为一键任务, 存为记忆, more"]
  TALK --> MEMB["带上了 N 条记忆"]
  INPUT --> LIB["技能库: 技能 / 命令 / 一键任务"]
  INPUT -. "type /" .-> LIB
  W -->|"new thread"| HOME["Start page: 6 of 17 一键任务"] --> PB["Form of a 一键任务"]
  LIB -.-> PB
```

## 3. The right column of the workbench

```mermaid
flowchart LR
  R["项目与进度"] --> F["文件"] --> FP["Preview, under the tree"]
  R --> A["产物"] --> AP["Preview, under the list"]
  A --> HL["HyperLink 作品: 作品, 时间轴, 记录, 做新动作, 更新计划, 设置"]
  R --> C["改动"] --> D["Difference, under the list"]
  R --> M["记忆"] --> MN["新建工作台记忆, 10 fields"]
  R --> AG["Agent 工作流"] --> ED["工作流图形编辑器"]
  AG --> RL["已有线程接力"]
  AG -. "in 精简" .-> U
  AG -. "in 精简" .-> L
  R --> U["用量"]
  R --> L["记录 = 审计时间线"]
```

## 4. The steward

```mermaid
flowchart TB
  S["管家"] --> SH["Head: 如意, state, 去处理, 事项待决, 新对话"]
  S --> ST["Talk: his sentences, cards 它交付的原文"]
  S --> SI["Input: @ whom, +, microphone, send"]
  S --> SF["Column: focus thread, other running ones, 接下来"]
  SH --> DEC["Window 事项待决"]
  SI --> PLUS["+ 添加文件 / 另起一件 / 隐私保护"]
  SI --> AT["@ list of threads"]
  ST --> FULL["展开全文"]
  SF --> TABS["概览 / 过程 / 产物 / 改动"]
  SF --> SAY["Second input: directly to the thread"]
  SF --> ANS["Answer or allow on the spot"]
  SF --> OPEN["在工作台打开"] --> W["View 工作台"]
  SF --> MORE["更多: 接力关系, 三问, 验收项, 现场"]
  SF -.-> THR["Other threads of the task, + 线程"]
```

## 5. Settings, windows, menus

```mermaid
flowchart LR
  SET["设置"] --> G1["通用"]
  SET --> G2["管家"]
  SET --> G3["模型与服务"]
  SET --> G4["工具与集成"]
  SET --> G5["系统"]
  G1 --> P1["基础 18"]
  G1 --> P2["权限与安全 32, with backup inside"]
  G1 --> P3["用量与限额 34"]
  G2 --> P4["管家 25"]
  P4 --> P4a["定时任务: list and form"]
  P4 --> P4b["行动流水: a log"]
  P4 --> P4c["管家记得的关于你: a list"]
  G3 --> P5["模型分配 25"]
  G3 --> P6["模型服务商 20"]
  G3 --> P7["语音识别 7"]
  G3 --> P8["Agent CLI 18"]
  G3 --> P9["Agent 角色 2, 151 fields"]
  G4 --> P10["联网搜索 3"]
  G4 --> P11["集成与 MCP 12"]
  G4 --> P12["扩展组件 3"]
  G4 --> P13["技能与模板 1"]
  G4 --> P14["迁移中心 2"]
  G5 --> P15["体检 1"]
  G5 --> P16["存储与数据 5"]
  G5 --> P17["高级 37"]
  G5 --> P18["更新中心 1"]
```

The number behind a page is how many different settings it holds. Pages 9 and 12 to 16, 18 and the three branches of 管家 are places, lists or acts rather than settings.

**Windows (21):** 设置 · 命令面板 · 技能库 · 新建／编辑记忆 · 快捷键 · 使用手册 · 欢迎向导 (7 steps) · 等你同意 · 模型提问 · 事项待决 · 工作流图形编辑器 · 已有线程接力 · HyperLink 作品 · 图里选一块 (picture region) · 图片放大 · 图表放大 · 线程操作 · 批量清理历史 · 一键任务的填写单 · 存为一键任务 · confirmation (one shape, many texts).

**Menus and small pop-ups (15):** gear · 帮助 · 能力矩阵 · 新线程权限 (top) · 权限 · 模型 · 引擎 · 对话余量 · 工作文件夹 · 管家「＋」 · 管家「@」 · 等你处理 (open) · ※ 依据与回执 · ⋯ at a message · 细节 (at the steward's picture).

## 6. One question, all its doors

A thread asks: “which picture for the start page?” This is where it shows, and where each door leads.

```mermaid
flowchart LR
  Q(["A thread asks"]) --> A1["Top: 2 等你"]
  Q --> A2["Left: group 等你 2"]
  Q --> A3["Left: second line of the task"]
  Q --> A4["Left: chip 它在问你 and a line"]
  Q --> A5["Quiet card"]
  Q --> A6["Pill 等你处理 2"]
  Q --> A7["管家: a sentence and 去处理"]
  Q --> A8["管家: button 事项待决"]
  Q --> A9["管家, column: 需要你, 就地回答"]
  Q --> A10["Windows notice, if on"]
  A1 --> LEFTG["scrolls the left column"]
  A5 -->|"去看"| TH["the thread"]
  A6 -->|"回答"| WIN["Window 模型提问"]
  A4 --> TH
  TH --> WIN
  A8 --> W2["Window 事项待决"]
  A9 --> W3["Card in the column"]
  W3 -->|"在窗口里回答"| WIN
```

Three different forms for the same answer (模型提问, 事项待决, the card in the steward's column), and one more card in the talk itself.

## 7. How it could be (structure only)

```mermaid
flowchart LR
  L["Left: 新任务, search, tasks, 等你 on top"] --> T["One task: talk"]
  T --> R["Right, only when there is something: 成果 / 过程"]
  T --> I["Input: model · folder · asks or not"]
  L --> MORE["更多"]
  MORE --> M1["定时任务"]
  MORE --> M2["它记得的"]
  MORE --> M3["技能库"]
  MORE --> M4["做过的事"]
  MORE --> M5["设置, 5 pages and 全部选项 with search"]
  T -. "only when helpers work" .-> H["帮手"]
```
