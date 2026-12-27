# 组件的页面自述：ruyi://page/v1

[English](page-v1_EN.md)

状态：3.4 的格式约定，**程序还没有读它**。本格式说明与示例按 Apache-2.0 发布。
示例：[`page-v1.json`](../../dev-harness/fixtures/components/page-v1.json)。

组件把页面上要用的文字交给工作台：[结论](findings-v1.md)和播放标记的中英文短语、词、分组名、示例要求。
这些字**只给页面，不进模型上下文**（模型读的是登记里的[规则](registration-v2.md)和组件的工具）。

## 怎么给

MCP 服务器声明 `resources` 能力，在 `resources/list` 里列出 `ruyi://page/v1`；`resources/read` 回一段 `application/json` 文本，最大 **256 KB**。
工作台在连上组件时读一次，按组件、版本和内容摘要存一份，版本变了就换。组件停用或卸掉后，旧作品的文字还在。

```json
{ "schema": "ruyi.component.page.v1", "revision": 1,
  "phrases": { "clipping": { "zh": "{part}破音了", "en": "{part} is clipped" } },
  "words":   { "second-line": { "zh": "第二句", "en": "The second line" } },
  "groups":  { "level": { "zh": "音量", "en": "Level" } },
  "wishes":  [ { "zh": "把这段话念给我听", "en": "Read this paragraph to me" } ],
  "forms":   [] }
```

| 字段 | 内容 | 上限 |
|---|---|---|
| `schema` | 固定 `ruyi.component.page.v1`，必写 | |
| `revision` | 组件自己的序号，整数 | |
| `phrases` | 结论或标记的 `code` → 短语。`{名字}` 用同名的 `args` 填 | 256 条 |
| `words` | `args` 里的代号 → 显示的词 | 512 条 |
| `groups` | 结论的 `group` → 组名 | 32 条 |
| `wishes` | 页面上给用户点的示例要求，点了只放进输入框 | 24 条 |
| `forms` | **保留名**，留给以后的受限表单。v1 里不写或写空列表；写了别的也不用 | |

键的写法同结论的 `code`（小写字母开头，最多 48 位）。每段文字是 `{ "zh", "en" }`，一行纯文字，最多 300 字；缺一种语言就显示另一种。

页面找一句话的次序：本语言的短语 → 另一种语言的短语 → 结论的 `text`。短语里有占位而 `args` 没给，也用 `text`。

## 规矩

- 只收纯文字。没有标记语言、网址、脚本、图标、颜色、版面。文字原样当文字显示。
- 一项写错只丢这一项，其余照用；不认识的字段忽略，设置页点名。整份不是合法 JSON、超过 256 KB 或 `schema` 不对，就当作没有。
- 自述改不了权限，启动不了作业，也不能点模块表以外的工具。

## 旧程序怎么做

3.1 到 3.3 的工作台不会自己读这个资源，页面和今天一样（模型如果主动列这个组件的资源，会看到它）。
组件没有这个资源时，新工作台显示结论的 `text` 和标记的原句。
