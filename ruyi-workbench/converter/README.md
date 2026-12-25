# 转换程序：把加密的数据转成普通数据

如意 3.1 的预览版和候选版有过一个实验功能「工作数据加密」，它已经取消；从 3.3 起，如意不再打开加密的数据，只显示一页说明。这个程序把那样的数据转成普通数据。
它单独运行，不需要先打开如意，也不联网。**原来的文件夹只读取，一个字节都不改。**

## 怎么用

- 双击安装文件夹里的 `Convert-Encrypted-Data.cmd`，按提示操作。3.3 的说明页可以开着；3.2 或更早的版本要先退出。只有一个旧的恢复包时，在它问数据文件夹的地方填恢复包文件。
- 以前关掉过加密，数据里还留着个别加密的旧文件，备份因此停下来：设置 → 通用 → 权限与安全 → 备份与恢复 → 「转成普通数据」，用的也是这个程序。
- 密钥打不开时，要有以前导出的「完整恢复包」和它的口令。没有恢复包，这样的数据谁也打不开。

命令行（可以不提问直接运行）：

```
Convert-Encrypted-Data.cmd --yes [--from 数据文件夹] --to 新文件夹 [--key-package 恢复包 --password-file 口令文件]
                                 [--accept-unreadable] [--switch]
Convert-Encrypted-Data.cmd --yes --package 恢复包 --to 新文件夹 --password-file 口令文件
```

`--package` 直接打开一个恢复包，不需要原来的数据文件夹。旧的恢复包里没有HyperLink 记录、代理的工作副本和组件做出的作品，所以原来的文件夹还在时，优先转换文件夹。`--switch` 让如意下次启动时用新的文件夹。结束代码：0 = 完整，2 = 做完了但有缺口（屏幕和报告里逐项写明），1 = 没有做成。口令只从键盘或文件读取，不接受写在命令行里。

## 转完以后

- 每个文件写完后都从磁盘重新读出来核对过，全部对上才会出现目标文件夹。中途关掉或断电只会留下 `目标.incomplete`，重新运行即可。
- `conversion-report.txt` 写明转了多少、有没有缺口。磁盘没有接上、附件目录缺失、内容损坏时会先停下来说明；接上磁盘再试，或者选择跳过。解不开的原件放在 `not-converted`。
- **有缺口时，请留着原来的文件夹**：没能带过来的内容和唯一的密钥都在那里。
- 有两种情况谁也看不出来：聊天或日志末尾整行被删掉，以及某条记录被换成它自己更早的样子。
- 指向别处的文件夹链接会照样建好；指向旧数据文件夹里面的，把内容复制过来。模型密钥锁在原来的 Windows 账户时：恢复包里有钥匙就改锁到当前账户，没有就放到 `locked-from-backup`，以后重新填写。以前机器人的密钥也会改锁，没有钥匙就原样留着。
- 搜索索引和网页缓存没有带过来，如意会自己重建。
- 原来的文件夹还在。确认新数据没有问题以后，由你自己删除。里面除了密文，也可能有启用加密以前留下的明文旧文件。

---

## For developers: what was sealed, and how

This folder needs nothing from `app/`. 3.3 deletes the old machinery; this description and `lib/formats.cjs` stay.

**Which data counts.** `<data>/.work-data/active-v1.json` = `{activeRoot, generation, id, mode, schema}`: the data is in
`.work-data/generations/<id>`, `mode` is `plain` or `encrypted`. Without this file the data folder itself counts and
`workDataEncryptionV1` in `config.json` says whether it is encrypted. `.work-data/maintenance-v1.json` is an unfinished job.
The manifest is written in one step, so in every phase of a job exactly one folder counts. A program that hung while it handed
over to its helper refuses to start (`handoff_pending`); its note about that lies outside the data folder, and the data is unchanged.

**What is noticed.** Every change of a record, a record in another place, a missing piece. Not noticed: whole rows that were cut off
at the end of a log-like file, and a record that was replaced by an older state of the same record.

**Other locked keys.** `credential-vault-v1.json` (model keys, entropy `ruyi.credential-vault.v1:<instanceId>`) and
`external-bot-credentials.json` (entropy `ruyi.external-bot-credentials.v1:<binding as JSON>`) are locked to the Windows account on
their own. `lib/locks.cjs` locks them again with what the recovery package holds. Without that the vault is set aside in
`locked-from-backup`; the bot file stays as it is, because 3.3 has no bots any more and reads it nowhere.

**Key.** 32 random bytes and an `instanceId` for each data folder. `work-data-key-v1.json` = `{schema:1, instanceId,
protectedKey}`; `protectedKey` is Windows DPAPI (current user) with the additional entropy `ruyi.work-data.v1:<instanceId>`.
Key of a purpose: HKDF-SHA256(master, salt `ruyi.work-data.v1`, info `purpose:<purpose>:k<n>`), `n` from `keyId` `work-data-v2.k<n>`.

**Container.** `{version:2, keyId, purpose, instanceId, schema, scopeId, recordId, seq, envelope}`; the envelope is
AES-256-GCM `{version:1, algorithm:'A256GCM', keyId, nonce, ciphertext, tag}` (base64). Additional data: the JSON text of
`['ruyi-privacy', 1, keyId, instanceId, purpose, recordId, schema, scopeId, seq]`. So every record says what it is, and that is authenticated.

| Form | Looks like | Used for |
|---|---|---|
| whole record | `{"workData":2, …container}` (often with line breaks) | small JSON and text files, up to 1 MiB |
| record in pieces | line 1 `{"workData":3, format:'chunks-v1', …, revision, manifest: container}`, then a line `{i, e: container}` for each piece | large files; the manifest has lengths and the SHA-256; ids of the pieces are `chunks:<sha of the identity>:<revision>:m` and `…:c:<i>` |
| row | `{"w":2,"e":container}`, large ones `{"w":3,"h":line 1,"b":[pieces]}` | `*.ndjson`; `recordId` ends in the row number, plain rows can be mixed in |
| compressed file | a record in pieces whose text is `{"encoding":"gzip-base64-v1","data":…}` | `checkpoints/*/*.gz`; `agent-runs/*/*.events.ndjson.gz` (its rows are sealed once more) |
| attachment | `uploads/_catalog-attachments-v1.json` / `_catalog-tool-images-v1.json` (records in pieces) name `uploads/<opaque>/<revision>/manifest.json` and `part-000000.json` … (whole records, base64 of 256 KiB) | uploads and tool pictures |
| skill version | `archive` (compressed file) in `<…>/<time>/<skill>/`: gzip of `{entries:[{rel, dir, streams:[{name,size,hash,data}]}]}` | `migrations/skill-backups`, `.work-data/skill-backups/{objects-v1, representations-v1, plain-v1}` |
| recovery package | `{"kind":"ruyi-work-data-recovery", version:1|2, exportId, kdf, cipher, nonce, tag, data}`: scrypt N=32768 r=8 p=1, AES-256-GCM, additional data = JSON of the first five fields | exported by the user; holds all files and the key |

Which identity belongs to which file is in `lib/places.cjs`. Only those places are opened. The folder lock is the one of the
server: the named pipe `\\.\pipe\ruyi-serve-<sha256 of the lower case real path>`.

`--job`: one JSON line on standard input (`from`, `to`, `works`, `worksFrom`, `extra`, `keyPackage`, `password`, `acceptUnreadable`,
`lockHeld`, `purpose`), JSON lines on standard output (`progress`, then `done` or `error`). Closing standard input cancels.
