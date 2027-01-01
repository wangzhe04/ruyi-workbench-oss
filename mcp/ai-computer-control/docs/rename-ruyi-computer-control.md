# 服务编号改成 `ruyi-computer-control`：要改的地方

只有清单，没有代码。写在 4.0 的手做完以后，按那时的源码查的（`git grep` 三个写法：`ai-computer-control`、`ai_computer_control`、
`AI_COMPUTER_CONTROL`，一共 299 个文件；去掉历史文档和验收记录，约 200 个）。

## 先定的几件事

| 名字 | 现在 | 以后 | 旧的怎么办 |
|---|---|---|---|
| 服务编号 | `ai-computer-control` | `ruyi-computer-control` | 当别名认两个版本 |
| 工具名前缀（如意自己的模型） | `ai_computer_control__` | `ruyi_computer_control__` | 同上。多两个字符，离 64 的上限还远 |
| 工具名前缀（Claude Code） | `mcp__ai-computer-control__` | `mcp__ruyi-computer-control__` | 同上 |
| Python 包 | `ai_computer_control` | **这次不改** | 50 个源文件和 45 个测试都 import 它。改它不给用户带来什么，却会让旧的启动命令全部失效。等单独分仓库时再改 |
| 安装文件夹 | `%LOCALAPPDATA%\ai-computer-control` | `%LOCALAPPDATA%\ruyi-computer-control` | 搬一次，见下 |
| 数据文件夹 | `…\ai-computer-control\data` | **先不搬** | 见「最容易出事的一处」 |
| 仓库里的文件夹 | `mcp/ai-computer-control` | **这次不改** | 分仓库时一起 |
| 环境变量 | `AI_COMPUTER_CONTROL_HOME`、`ACC_*`、`WCW_DATA_DIR` | 加一个 `RUYI_COMPUTER_CONTROL_HOME`，先读它 | 旧的照读；`ACC_*` 不动 |

**做法有先例**：3.0 把如意自己的编号从 `win-claude-workbench` 改成 `ruyi`，靠 `00b-ruyi-names.js` 的一个常量、一份旧名表和一个归一函数。
这次照抄：`DESKTOP_MCP_SERVER_ID`、`LEGACY_DESKTOP_MCP_SERVER_IDS`、`canonicalDesktopMcpServerId(id)`，从 `07-autonomy.js` 搬到 `00b`。

## 最容易出事的一处：停止键

`hands.json`、`hands-stopped.json`、`hands-given.json` 都在数据文件夹里。用这台电脑的几个桌面组件（如意的、Claude Code 的、装着的旧版）靠
**同一个文件夹**才能一起停。如果新版换了数据文件夹，旧版还在别的程序里跑着，按一次停止键就只停一半。

所以数据文件夹在别名还有效的两个版本里不搬。安装文件夹搬走以后，旧文件夹里只剩 `data`。别名取消的那一版再搬，搬之前确认没有旧组件在跑。

## 要改的地方

### 一、工作台（`ruyi-workbench/app/src`，20 个文件）

1. **`00b-ruyi-names.js`**：新常量、旧名表、归一函数。
2. **把写死的字符串换成常量**：`01-config`（3017 行一带的保留名、生成给命令行的清单）、`04-permission-runtime`（`resolveExternalMcpServers`、
   连接器列表的 `builtin`、三处「不可在此启停」、目录缓存的键）、`06-provider-engine`（探测和审计）、`06g`、`06ga`、`07`（`DESKTOP_MCP_SERVER_ID`）、
   `12`、`12b`、`12f`、`13-http-router`、`13b`（`ocr_image`、`image_resize` 两处桥接名）、`13bx`。
3. **认旧名**：
   - `isEquivalentDesktopAccServer`（04）：命令名多认 `ruyi-computer-control`；`-m ai_computer_control.server` 不变，所以旧登记仍认得出。
   - `resolveBridge`（04）：模型照着旧对话叫 `ai_computer_control__press_key` 时，先换成新前缀再找。**这是旧线程能接着用的关键**：
     历史里全是旧名，模型会学着叫。
   - `03-bridge-guard.js:1697、1700` 和 `06i:860、887`：判断「会不会删东西」「读的是哪个路径」时，旧前缀和新前缀都算桌面控制。
     **漏掉一处，就等于用旧名绕过了闸**。要有一条测试：每个判断用两种前缀各跑一遍，答案必须一样。
   - `13by-desktop-hands.js`、`13ae`、`10c`：认命令行引擎报上来的工具名，两种都认。
4. **白名单**：角色文件和线程里的 `mcpServers: ['ai-computer-control']`（`07`、`08`、`04`、`04k`、`12:4461`、`13k:932`）。读的时候归一，
   和 `canonicalRuyiMcpServerId` 用在同一处。
5. **登记在 `~/.claude.json` 里的那份**（`01-config.js:2795–2902`）：
   - 如意登记过、内容和当初写的一样的：换成新编号，删掉旧的。先写新的，读回来确认，再删旧的。
   - 用户自己改过的：不动，按别名认，在设置里说一句。
   - 换的时候用已有的那条路：`rewriteClaudeDesktopEntry` 和 `restoreClaudeDesktopEntry`（写之前先存一份，断了下次补回来）。它们现在认一个编号，要改成认两个。
   - 旧的和新的同时在：Claude Code 会起两个组件，工具出现两遍。所以两步之间断掉时，下次启动要能接着做完。
   - `13u-migration-center.js` 把旧名的登记当成搬家要处理的：旧编号还是别名的时候，它不能提议移除。
6. **找组件的地方**（`01-config.js:3640、3869–3928`、`00-boot.js:431`、`13be`、`06d:572`）：先找新安装文件夹，再找旧的。
7. **`04-permission-runtime.js:3951` 一带的连接器中心**：同一件东西只列一行。

### 二、页面（7 个文件）

- `chat-render-primitives.js:1054`、`interaction-prompts.js:395`：工具名前缀两种都认，否则旧对话里的桌面步骤会变成不认识的工具。
- `settings-operations.js:289`、`settings-catalog.js:334`、`index.html:1727`（「文件夹与服务名仍叫……」这一句改掉）、两份语言文件。

### 三、组件自己

- `server.py`：`FastMCP(...)` 报的名字；`paths.py`：`_APP_NAME`（**数据文件夹先不动**，把它和安装文件夹的名字分成两个常量）。
- `pyproject.toml`：命令 `ruyi-computer-control`，旧命令留着指向同一个入口。
- `installer/install.py`（安装文件夹、写配置、`:462` 看旧登记）、`update.bat`、`build_offline_package.py`、`mcp_config_template.json`、
  `APPLY-PYTHON-UPDATE.md`。
- **搬安装文件夹**：组件在跑时文件占着，搬不动。做法：装到新文件夹，验证能起，改登记，旧文件夹留到下次启动时没人占用再清。
  清之前看清里面，只删自己装的（`runtime`、`venv`、`offline_packages`），`data` 不动。

### 四、打包和发布

- `ruyi-workbench/tools/package-offline.ps1`（16 处）、`.github/workflows/e2e.yml:113–129`、`.gitignore:25`：仓库文件夹和包名不改，所以只有
  安装脚本里检查的文件夹名要看一遍。
- `dev-harness/release-package-acceptance.js`、`lib/release-checks.js:14`（`ACC_INSTALL_DIR`）。

### 五、测试和假件

- 约 45 个单测、60 件 e2e 里写着旧名。**不要全部替换**：断言默认名字的换成常量，另外留一组专门用旧名的（上面第一节第 3、4、5 条）。
- `dev-harness/fake-mcp.js`、`lib/fake-desktop-component.js`、`lib/fixture-home.js:74`。
- 生成物重算：`facts.json`、`route-inventory`、`module-dependency-graph`、`privacy-egress-inventory`（184 处，来自
  `dev-harness/privacy-m1/egress/manifest.json`）。

### 六、文字

`README` 两份、`mcp/README` 两份、`ADMIN-GUIDE` 两份、`ARCHITECTURE_CN.md`、`ENGINEERING-SPEC.md`、`CONTRIBUTING.md`、`CLAUDE.md`、
`THIRD-PARTY-NOTICES.md`、`offline-packaging/SKILL.md`。`docs/archive` 和 `docs/optimization-plan/evidence` 是当时的记录，不改。

## 不归我们管、只能认的

用户在别的程序（Claude Desktop、Cursor、自己写的脚本）里登记的那份，还有 Claude Code 权限设置里的 `mcp__ai-computer-control__…`。
这些我们不去改。只要包名和旧启动命令不变，它们照常能用；这也是这次不改包名的理由。

如意登记换成新编号以后，用户写在 `~/.claude/settings.json` 里的旧权限行会对不上，Claude Code 会重新来问。这一条要写进更新说明。

## 怎样算好

1. 装着 3.5 的机器升级后：旧线程能接着用桌面；角色白名单、权限照旧；`~/.claude.json` 里只有一份；停止键同时停住新旧两个组件。
2. 用旧前缀叫任何一个工具，闸门给的答案和新前缀一样（逐个工具比，不抽样）。
3. 升级做到一半断电，再启动能做完，不会留下两份登记，也不会两份都没有。
4. 退回 3.5：旧版只认旧编号。新版改登记时留一份原样，退回时如意 3.5 会自己重新登记一次（它发现没有就会写）。

## 次序和大小

先做「认旧名」（第一节 1、3、4 和页面），单独提交，这时编号还没变，什么都不会坏。再换编号和登记。最后搬安装文件夹。
三步可以分开发布；第一步先走一个版本最稳。
