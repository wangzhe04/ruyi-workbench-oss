# 首轮冻结源码、模型和离线包复核

本轮使用 `2392f25dfa880db15398c612313b14ca99d722b9` 的 Windows x64 候选。打包提交为 `29de2513`，两者的产品 Git 树均为 `2e567f2ae4ff586dce8b5a293167a00f92719fde`。回归工具树为 `ed834790054192712910c7be0621be4e8d3834e1`。

从冻结提交检出产品目录的全部 448 个受跟踪文件，分别验证 Git 自动转换行尾开启、关闭时的落盘字节。逐个解压两个离线包，比对 CRC、字节数与 SHA-256，再用包内合同计算 Gemma 指纹。Slim 的 985 个文件、普通 Full 的 18,670 个文件及两包共同的 605 个 Gemma 文件均与 SR7 记录一致。复核同时涵盖随包 Node、EXE、普通 Full 的源码附件以及其在包内的实际内容。[完整包与源码绑定](product-binding.json)

上一份清单的 168 项中，73 项摘要仍匹配，93 项需要更新，2 个路径在历史提交中已被删除。另有 282 个现行文件通过本轮核验并首次纳入。第二位复核者从 Git 原始对象和两个实际 ZIP 重新计算，还核对了冻结时各门的 122 项既有证据引用及 SR7 的 46 份原始材料。[独立复核](independent-package-and-gate-review.json)

## 复算

在冻结提交的仓库根使用 Python 3.11 或更高版本。将 `$slim`、`$full` 设为 SR7 的原 ZIP 绝对路径，`$out` 设为新的输出目录，`$tools` 指向本记录旁两个脚本所在的目录。第一条命令生成 `product-binding.json` 和 `release-bindings.json`，第二条命令独立核对证据与实包。

```powershell
python "$tools/verify-product-binding.py" --repo . --slim $slim --full $full --out $out
python "$tools/review.py" --commit 2392f25dfa880db15398c612313b14ca99d722b9 --slim $slim --full $full --output "$out/independent-review.json"
```
