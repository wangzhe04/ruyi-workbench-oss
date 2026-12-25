# 回执里的结论列表：findings

[English](findings-v1_EN.md)

状态：工作台从 3.4 起读取并显示。本格式说明与示例按 Apache-2.0 发布。
示例（一次 `status` 回答）：[`findings-v1.json`](../../dev-harness/fixtures/components/findings-v1.json)。回执其余部分见[组件指南](../architecture/ruyi-hyperlink-components.md#工具要回什么)。

做完的作业在 `rlink` 里加一个列表 `findings`，**与 `artifacts`、`checks` 并列**。约定名仍是 `ruyi.hyperlink.v1`。
它让任何组件把「量出了什么、在哪一段、怎么改」交给同一个页面，页面不必认得组件。

```json
{ "of": 0, "code": "clipping", "group": "level", "status": "failed", "frames": [1250, 1410], "at": 1300,
  "value": 7, "limit": 0, "unit": "samples", "args": { "part": "second-line" },
  "text": "The second line is clipped in 7 places.", "fix": "Lower the gain by 3 dB and speak the second line again." }
```

| 字段 | 必写 | 内容 |
|---|---|---|
| `code` | 是 | 结论的代号：小写字母开头，`a-z 0-9 _ . -`，最多 48 位。页面按它找组件的[短语](page-v1.md) |
| `status` | 是 | `passed`、`failed`、`inconclusive`（没能判定）、`measured`（只是量了一个数） |
| `text` | 是 | 一句话，一行纯文字，最多 300 字。没有短语时显示它 |
| `level` | 否 | 只用在 `measured`：`warning`（看得出来，但没有超过任何界限）或 `note`（顺带说明）。不写就是一个普通的数 |
| `group` | 否 | 分组代号，写法同 `code` |
| `of` | 否 | 本次回答 `artifacts` 里第几个文件（从 0 起）。不写 = 说的是整个作业 |
| `source` | 否 | 说的是交进来的文件时用它代替 `of`：本次回答 `sources` 里第几个（从 0 起）。两个不同时写 |
| `frames` | 否 | `[起, 止]`，整数，起 ≤ 止，用组件自己的时钟（`clock` 是毫秒就写毫秒）。要有 `of` 或 `source` |
| `at` | 否 | `frames` 之内最值得看的那一刻 |
| `value`、`limit` | 否 | 有限的数 |
| `before` | 否 | 修改前的同一个数 |
| `unit` | 否 | 最多 12 字 |
| `args` | 否 | 最多 6 项，填短语里的占位。名字写法同 `code`；值是数或最多 80 字的文字 |
| `fix` | 否 | 怎么改，一行，最多 300 字。用户点「让 AI 改这里」时放进输入框；**不自动启动作业** |

分数不是单独字段：写一条 `code: "score"`、`status: "measured"` 的结论，用 `args.rules` 写明按第几版规则。

## 上限

- 最多 **64 条**，写成 JSON 后合计最多 **24 KB**（UTF-8）。组件自己先把最要紧的排在前面。
- 超过时工作台按 `failed`、`inconclusive`、`measured`、`passed` 的次序保留，并在页面上说明有省略。
- 一份回执仍是 128 KB。装不下时**先缩结论，再动文件**。
- 一条写错（缺必写字段、类型不对）只丢这一条；多出的字段忽略。`findings` 不是列表就整个忽略。

- 组件没有把全部结论都写进来时，**最后一条写 `code: "not_everything"`、`status: "inconclusive"`**。这一条不参加上面的取舍，缩短列表时一直留着。
- 给程序看的数另放在 `rlink.findingsInfo`：`{ "schema": 组件自己的格式名, "rules": 规则版本, "more": 没写进来的条数, "missing": 没写全或没能读到的部分的名字（列表）, "complete": true 或 false }`，可以不写，工作台不显示它。

## 要问才给

工作台在查询状态的调用里写 `_meta["ruyi.hyperlink/host"] = { "findings": [1] }`（会读第几版），组件才加这个列表。没有这一句时，回答要和以前**逐字节相同**，这样直接启动组件的命令行程序和旧工作台不受影响。

## 它不是什么

- 不是检查。结论再多、再差，也**不会让记录作废**；证明文件没坏仍靠 `checks` 里的 `integrity` 类检查。
- 不进文件摘要，也不参与「两次回答是否一致」的比较。多一条结论，旧作品不会变成「已改动」。
- 工作台只显示，**不复算任何数值**。给模型的回答带多少条由工作台决定。
- 文字会以明文存在项目记录里，不要放密钥和隐私。

## 做完以后才会算结论的组件

同一份文件，记录里还没有结论、这次回答有，就补上。工作台不会自己去问做完的作业：更新以后，旧作品要等有人再查一次状态才有这个列表，在那之前页面照旧显示原来的框。以后的回答带结论时换成新的，不带时保留记下的。
组件有封存状态的，要在核对封存之后、回答时加结论，不改存盘的那份。

## 工作台怎么要

列表可能和回答的其余部分一样大。工作台 3.4 起在提交和 `status` 的 `tools/call` 里附带 `params._meta["ruyi.hyperlink/host"] = {"findings": [1]}`。
组件可以只在收到它时才加列表，也可以一直加。不认识这个词的组件忽略它。

## 旧程序怎么做

3.1 到 3.3 的工作台做记录时只取认得的字段：`findings` **不存、不显示**；它交给模型的回答用记录重写，里面也没有。文件、检查、记录照常。
组件自己被命令行线程直接启动时，模型会看到原样的回答。
新工作台遇到没有 `findings` 的回答，页面照旧显示原有内容。
