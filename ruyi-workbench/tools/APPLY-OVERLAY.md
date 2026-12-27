# 套用 如意 Ruyi 增量覆盖包（overlay）

> 第53波 EC-B 安全更新中心加固版。overlay 增量包不重装整包,只覆盖变化的文件;套用前先 precheck(路径逃逸/完整性/版本兼容/幂等),失败即拒、绝不写入,且全程可审计、可回滚。

## 这份覆盖包做什么

给**同一版本**的 如意 Ruyi 部署打补丁(hotfix):覆盖 `app/server.js`、前端 `app/public/*`、源码 `app/src/*` 等变化的文件。

> **跨版本升级不走覆盖包**(2026-09-19 起的口径):下载新版【完整包】解到新目录。数据目录不在安装目录里，升级前应停机备份完整数据目录；首启自动迁移。退回不支持新数据格式的旧版时，须同时恢复旧程序和升级前的数据备份。
> 覆盖包只能套在与它【版本完全相同】的部署上(precheck 拒绝其他任何版本,读不到宿主版本也拒);启动器(`Start-Workbench.cmd`／`Ruyi.exe`)与桌面控制（Ruyi Computer Control）不在覆盖包里,只随完整包更新。

包内结构:

```
Manage-Overlay.cmd        薄封装(双击/命令行调用)
Manage-Overlay.ps1        受测核心(precheck/apply/rollback/verify/audit)
APPLY-OVERLAY.md          本文档
payload\                  落地文件(相对部署根的路径)
  update-manifest.json    每文件 sha256 + minHostVersion + version
  app\... RuyiDesktop.exe resources\... ...
```

## 两种套用方式

### 方式一:应用内更新中心(推荐,第53波 EC-B)

打开工作台 -> 设置 -> 「更新中心」页签(专家模式可见):

1. **选择 zip** -> 点「选择 zip…」挑本地 overlay 包
2. **预检** -> 点「预检」,展示变更预览(新增/覆盖/未变/移除)+ 版本(宿主必须恰好是包的版本)+ 四类预检结果
3. **应用** -> 预检通过后「应用更新」可用;同版本已应用会提示「强制重装」复选
4. **重启** -> 应用成功后提示重启工作台生效
5. **回滚** -> 「回滚到上一版」恢复最近备份;「刷新」查看当前状态与最近更新记录

失败时(预检拒绝/应用失败)给出失败恢复卡,可一键回滚;包已经换掉 `app/server.js` 时回滚会被拒绝,处理办法见「故障恢复」。CLI 保留为救援路径。

更新中心只运行程序文件夹里的 `tools\Manage-Overlay.ps1`,不运行 zip 里的那份。预检结果旁显示 zip 的 SHA-256:包没有签名,请只用官方下载页上的包,并在应用前与下载页上的值比对。

### 方式二:命令行(救援路径)

```cmd
Manage-Overlay.cmd apply    "C:\...\Ruyi-offline"
Manage-Overlay.cmd rollback "C:\...\Ruyi-offline"
Manage-Overlay.cmd list     "C:\...\Ruyi-offline"
Manage-Overlay.cmd verify   "C:\...\Ruyi-offline"
```

第53波安全原语(GUI/API 编排用,CLI 亦可):

```powershell
# precheck:写入前全检 + 变更预览,不写一字节
Manage-Overlay.ps1 -Action precheck -OverlayRoot <解压包> -Target "C:\...\Ruyi-offline" [-Json] [-Force]
# audit:查看 .overlay-audit.jsonl 审计尾
Manage-Overlay.ps1 -Action audit -Target "C:\...\Ruyi-offline" [-Json] [-Limit 50]
```

`-Json` 输出单 JSON 对象(供 API 消费);`-Force` 跳过幂等拒(同版本重 apply)/ rollback 端口拒。

## precheck 四类写入前拒绝(第53波 EC-B)

apply 前先内联 precheck 全检,失败即拒、绝不写入(backup 目录都不建):

| 类别 | 拒绝条件 | 防什么 |
|---|---|---|
| **路径逃逸** | manifest 条目含 `..`/盘符/绝对路径 | zip-slip 越界写(写到部署目录外) |
| **完整性** | payload 文件缺失或 sha256 != manifest | 篡改包 / 缺文件包 |
| **版本** | 宿主 `package.json` version ≠ 包的 `minHostVersion`(读不到也拒) | 跨版本套用:旧宿主装新包会缺它没带的那些改动,新宿主装旧包是局部降级 —— 覆盖包只打同版本补丁 |
| **幂等** | 同 `version` 已 apply 且无 `-Force` | 重复应用(明确拒绝语义) |

## apply 流程(`Do-Apply`)

1. **预检** 更新和回滚共用程序文件夹的独占锁。预检失败时不覆盖程序文件。
2. **备份** 先将即将覆盖的文件、原清单和标记复制到临时目录。复制完成后才移入 `.overlay-backups`，供回滚使用。
3. **覆盖** payload 文件复制到部署根。桌面壳正在运行时 `RuyiDesktop.exe` / `WebView2Loader.dll` 被占用、不能直接覆盖:这两类文件改为先把旧映像改名挪开(`<名>.old-<时间戳>`,NTFS 允许改名运行中的映像)再放新文件,**重启桌面壳后才载入新版**;回执里的 `replacedInUse` 列出这样处理的文件,以往留下的 `.old-*` 在下一次 apply 时清掉
4. **校验** 逐个核对文件的 SHA-256。校验失败时返回非零退出码，保留备份。
5. **发布** 校验通过后才写入清单和 `.overlay-applied.json`，保留最近 5 份备份。
6. **审计** 将结果追加到 `.overlay-audit.jsonl`。

## rollback(可恢复)

`rollback` 恢复最近一次备份。CLI 默认拒(服务在跑别覆盖,先停进程);`-Force` 跳过(API 路径自动带,因 API 跑在服务内,文件覆写后 restart 加载恢复的旧文件)。本次 apply【新增】的文件(apply 时记在备份目录的 `.overlay-added.json`)会被删掉,回到套用前的样子(更早版本打出的备份没有这份清单,新增文件照旧留下)。`.overlay-applied.json` 标记同步回到套用前:备份里存着上一份就放回原处,没有(此前没套过覆盖包)就清掉 —— 所以回滚掉的版本可以再套,不会被幂等预检当成「已应用」。

回滚的顺序:先确认备份里的每个文件都能打开(备份本身读不出来就什么都不动,标记、程序文件、新增文件原样留着);再恢复文件,再删本次新增的文件,最后才还原或清掉 `.overlay-applied.json`。中途哪一个文件失败(例如被别的程序占着)会在结果与审计里点名它,这次记 `failed`、退出码非零,标记保持原样;把占着它的程序关掉后再 `rollback` 一次,就从停下的地方接着做完。上一次被中途杀掉(超时、关窗)的 apply 留在程序文件夹顶层的半份 `.overlay-pending-<时间>` 会在下次 apply/rollback 持锁后先清掉。

程序回滚不等于数据格式降级。涉及 `app/server.js` 时，回滚前用部署自带 Node 对当前和备份程序做只编译、不执行的检查；注释或字符串中的能力名称不算支持，空实现也不能靠名称冒充兼容。当前程序包含加密凭据和隐私能力时，无论当前脱敏开关是否关闭，凭据都可能已经迁移，因此自动回滚仅接受整个 `server.js` 字节的 SHA256 与当前程序完全一致的备份，不尝试静态证明不同实现具有相同数据格式。即使命名空间相同，配置读取与外围绑定也可能改变，因此任何服务程序字节差异均以“无法核验存储兼容性”保守拒绝，不断言对方必然不兼容。程序为空、损坏、能力不完整、备份缺失或无法核验时同样拒绝。`-Force` 不能跳过此检查。完全相同的服务程序及不替换服务程序的前端补丁，仍可按原流程回滚；不同程序版本需走完整备份恢复。

升级前应停机备份完整数据目录，包括配置、凭据库、隐私映射、会话、记忆、附件和相关历史文件；DPAPI 包装的密钥与 Windows 身份绑定。若确需使用不支持新加密格式的旧版本，必须同时恢复该旧版本和升级前的完整数据备份，不能让旧程序直接读取升级后的目录。口令保护的便携恢复包只恢复凭据与连接配置，不包含隐私规则、完整会话、映射和历史，不能替代完整数据备份。

## 故障恢复

- **apply 中途失败**:审计记 `failed` 与 backup 路径。文件是逐个覆盖的,此时部署里可能新旧文件混在一起。先排除原因(文件被占用、磁盘已满),再把**同一个包**重新 apply 一次即可补全(失败的那次没有写「已应用」标记,一般不需要 `-Force`);**补全之后不要再对它用「回滚」/ `rollback`**:补全那一次的备份里已经混有新文件,回滚会报成功,却留下新旧混合的程序。补不全或要退回,就重新解压同版本的完整包,数据目录不受影响。`rollback` 只有在 `app/server.js` 还没被换掉、或这个包不含它时才能恢复;已经换掉时会被上一节的数据格式检查拒绝,`-Force` 也跳不过
- **verify 失败**(copy 成功但写入损坏):审计记 `verify_failed`。经数据格式兼容检查后可 rollback；涉及不兼容降级时须恢复完整旧数据备份。
- **审计可追溯**:`.overlay-audit.jsonl` 记录每次 apply/rollback 的结果,故障->恢复链完整可查

## 套用后验证

浏览器打开 `http://127.0.0.1:<端口>/health` 应返回 `{"ok":true,...}`;「体检」页签的 `overlay-integrity` 应为 `verified`。

## 出包要求(发布方)

- 产物新鲜:`build-overlay.js` 内部强制 `build --check`(产物==拼接 src),陈旧产物拒入包
- sha256 完整:`gen-manifest.js` 逐文件算 sha256 写 manifest,apply 前 precheck 校验
- 版本号:`node tools/build-overlay.js <version>`,**`<version>` 必填**(不带参数直接报用法并退出,不再有默认值);每包用不同 `version`(幂等预检);`minHostVersion` 自动从 `package.json` 注入
- 新增文件登记:`app/src/*` 经 `src/manifest.json` 自动纳入;非 src 新文件(如新 `public/js/*`、`resources/*`)必须手动加到 `build-overlay.js` 的 `PAYLOAD_FILES`,否则 overlay 不覆盖 -> 存量部署停在旧版;启动器与开发替身(`Start-Workbench.cmd`、`tools/fake-claude.js`、`tools/dev-serve.cmd`)不进载荷
- PS1 UTF-8 BOM:含中文注释,PS5.1 在中文系统上读 no-BOM 会破坏解析

发布前跑 `node dev-harness/release-dryrun.js --pkg`(含 overlay 包装配 + manifest sha256 对账 + Ruyi.exe 冒烟)。
