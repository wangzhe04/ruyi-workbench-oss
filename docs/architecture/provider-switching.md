# 在几家服务商、三种协议之间切换

同一条线程可以随时换服务商、换协议：Chat Completions、Responses、Anthropic Messages。历史只存一份，每次发送前按这一家的规矩改写请求副本，存着的历史不动，所以切回来时原来的内容还在。

代码在 `04ha-provider-history-fit.js`（适配规则）、`04i-provider-wire.js` 与 `04i-provider-anthropic.js`（各协议的编码与解码）、`07-autonomy.js` 的 `openAiStreamOnce`（被拒后的重打）。

## 发送前就处理好的

| 内容 | 怎么做 |
|---|---|
| 签名和思考 | 只还给生成它的那一家、那个模型。包括 Gemini 的 `extra_content.google.thought_signature`、OpenRouter 和 MiniMax 的 `reasoning_details`、Anthropic 的思考块、Responses 里带签名或密文的思考条目。原样带回，不截断。 |
| 写在正文 `<think>` 里的思考 | 界面上分开显示，发送时放回正文原处。 |
| 工具调用编号 | 别家的编号超过 40 个字符或带特殊字符时换成短编号，调用和结果一起换。全对话里重复的编号改成不重复。自己家的编号不动，因为有的网关把签名放在编号里。 |
| 工具名 | 不合规的字符换成下划线。 |
| 空回复 | 停在半路、没有内容的回复不发送。 |
| 参数定义 | 见 `conformingToolSchema`。发给 Messages 时，中文等不合规的参数名改写进说明，模型仍按原名填写。 |

一条回复是哪一家生成的，记在 `meta.replayRoute`。没有记录的旧回复按「上一次用的那一家」补记。

## 被拒之后处理的

先认报文说的是哪里，只改那一处再发一次。成功后按「端点 + 模型」记住，进程重启后重新学。

- 缺签名：给本回合每一步的第一个工具调用填 Google 官方的占位值 `skip_thought_signature_validator`。它会让模型变弱，所以只补必须有的。
- 缺思考内容（Kimi、DeepSeek 的思考模式）：给别的模型写的那几步补一句说明。
- 编号必须是 9 位（Mistral）、工具结果后面不能直接跟用户消息、不认某个字段、不收思考条目：各改各的。
- 点名某一件工具：先简化它的参数定义，还不行就只去掉它。简化有效、接着又点名别的工具时，全部简化。

有的服务只回一句 “Request contains an invalid argument.”，看不出原因。这时逐个退让：补签名、去掉不常见的思考强度、把之前回合的工具往来改写成文字、简化工具参数、最后把本回合的也改写成文字。内容都还在。改写成文字只对这条对话生效。

鉴权、额度、模型名、内容审核这类错误不重打。

全部办法用完、报文说的仍是工具时，这一回合先只带内置工具；还不行就不带工具把话答完，并告诉用户。

## 连着发消息

- 正在跑的时候切模型再发一条：页面上走插话，这句话由正在跑的模型接着处理，下一回合才用新模型。
- 直接调接口顶掉上一条：上一条按「已停止」收尾。如果它还没写进对话，由接替的回合补进去。

## 规则出处

2026-12-22 核对：

- [Google：思考签名](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/thought-signatures)
- [OpenRouter：reasoning tokens](https://openrouter.ai/docs/use-cases/reasoning-tokens)

OpenAI、Anthropic、Mistral、Kimi 的限制按它们返回的报错整理，写在 `dev-harness/lib/strict-wire-rules.js` 的注释里。

## 测试

- `dev-harness/protocol-switch-matrix.e2e.js`：真工作台对着按各家规则校验的假服务商来回切，包括并发发送、插话和不说原因的拒收。
- `dev-harness/unit/provider-history-fit.test.js`、`unit/protocol-review-fixes.test.js`、`unit/conforming-tool-schema.test.js`。

没有验证过的：真的 Google、OpenAI、Mistral、Kimi 端点。真端点只测过 DeepSeek 的三种协议。
