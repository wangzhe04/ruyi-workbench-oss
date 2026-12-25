"""Turns the documents of the repository from 3.2.1 to 3.3.0. python freeze330.py <repo> [date YYYY-MM-DD] [notes folder]. Run after set-workbench-version.js."""
# MUST BE TRUE BEFORE IT RUNS:
#  - <repo> is the release worktree of 3.3.0 (C:/ry/w33, branch release/3.3.0) with everything merged, the removal included, and a clean tree
#    apart from what set-workbench-version.js changed.
#  - notes/v3.3.0.md and notes/v3.3.0_EN.md exist (the reviewed drafts): no "[REMOVAL" mark left, every such paragraph checked against the
#    merged program. [SEARCH FIGURES], @@SLIM@@, @@FULL@@ and @@QA@@ stay: fill330.py puts them in.
#  - DAY below is the release date (or give it as the second argument).
#  - CHANGELOG.md has exactly one "## 未发布 · Unreleased" section above 3.2.1. It is REPLACED by the parts of the notes that say what is new.
import io, os, re, sys
import os; RY = os.environ.get("RY_ROOT", "C:/ry")   # 工作根目录
DAY = ""  # YYYY-MM-DD
repo = sys.argv[1]; day = sys.argv[2] if len(sys.argv) > 2 else DAY
N = os.path.abspath(sys.argv[3] if len(sys.argv) > 3 else RY + "/release/notes"); os.chdir(repo)
assert re.fullmatch(r"\d{4}-\d\d-\d\d", day), "set DAY"
pending = []
def edit(p, pairs):
    s = io.open(p, encoding="utf8", newline="").read(); nl = "\r\n" if "\r\n" in s else "\n"
    for a, b in pairs:
        a, b = a.replace("\n", nl), b.replace("\n", nl); assert s.count(a) == 1, (p, s.count(a), a[:80]); s = s.replace(a, b)
    pending.append((p, s))   # written at the very end, so that a failed check leaves every file as it was
def line(p, start):
    found = [l for l in io.open(p, encoding="utf8").read().splitlines() if l.startswith(start)]; assert len(found) == 1, (p, start, len(found)); return found[0]
notes = {}
for n in ("v3.3.0.md", "v3.3.0_EN.md"):
    t = notes[n] = io.open(os.path.join(N, n), encoding="utf8").read()
    left = set(re.findall(r"@@\w+@@", t)); assert left <= {"@@SLIM@@", "@@FULL@@", "@@QA@@"}, (n, left)
    assert "[REMOVAL" not in t, n + ": a paragraph about the removal is not checked yet"
    assert t.count("[SEARCH FIGURES]") == 1, n + ": the place for the search figures"
    assert "SR2" in t and "SR2-groups" in t, n + ": the release gate asks for both names"
def parts(text, skip):
    sections = [x.strip() for x in re.split(r"(?m)^(?=## )", text)[1:]]; heads = [x.split("\n", 1)[0][3:].strip() for x in sections]
    for h in skip: assert heads.count(h) == 1, ("heading", h, heads)
    kept = [x for x, h in zip(sections, heads) if h not in skip]; assert kept, heads
    return "\n\n".join("#" + x for x in kept)
body = parts(notes["v3.3.0.md"], ("下载与升级", "已知限制", "Windows x64 验收"))
ebody = parts(notes["v3.3.0_EN.md"], ("Download and upgrade", "Known limitations", "Windows x64 acceptance"))
for n in notes: pending.append(("docs/release-notes/" + n, notes[n]))
edit("README.md", [("> **如意 Ruyi 3.2 · Windows x64**", "> **如意 Ruyi 3.3 · Windows x64**"),
 ("[升级说明与已知限制](docs/release-notes/v3.2.1.md)", "[升级说明与已知限制](docs/release-notes/v3.3.0.md)"),
 (line("README.md", "- **3.2 的已知限制**："), "- **3.3 的已知限制**：会话搜索的「可能相关」是按意思猜的，不一定含有答案；更换服务商和协议只用 DeepSeek 真实测过；没有在全新安装的 Windows 和 NVIDIA 显卡上测过；自动记忆比以前更谨慎，跨语言时更容易不带；HyperLink 的动作生成和语音识别依赖另行安装和授权的组件，第三方媒体服务可能收费。完整说明见[发行说明](docs/release-notes/v3.3.0.md)。"),
 ("| 3.2 发行说明 | [3.2.1 发行说明](docs/release-notes/v3.2.1.md) | [3.2.1 release notes](docs/release-notes/v3.2.1_EN.md) |", "| 3.3 发行说明 | [3.3.0 发行说明](docs/release-notes/v3.3.0.md) | [3.3.0 release notes](docs/release-notes/v3.3.0_EN.md) |\n| 3.2 发行说明 | [3.2.1 发行说明](docs/release-notes/v3.2.1.md) | [3.2.1 release notes](docs/release-notes/v3.2.1_EN.md) |")])
edit("README_EN.md", [("> **Ruyi 3.2 · Windows x64**", "> **Ruyi 3.3 · Windows x64**"),
 ("[Upgrade notes and known limitations](docs/release-notes/v3.2.1_EN.md)", "[Upgrade notes and known limitations](docs/release-notes/v3.3.0_EN.md)"),
 (line("README_EN.md", "- **Known limitations of 3.2**:"), "- **Known limitations of 3.3**: \"May be related\" in the session search is a guess by meaning and may not contain the answer; changing provider and protocol was tested for real only with DeepSeek; nothing was tested on a freshly installed Windows or with an NVIDIA card; automatic memory is more careful and adds nothing more often across languages; HyperLink motion generation and speech recognition depend on components that are installed and authorized separately, and third-party media services may charge. See the [release notes](docs/release-notes/v3.3.0_EN.md)."),
 ("| 3.2 release notes | [3.2.1 release notes](docs/release-notes/v3.2.1_EN.md) | [3.2.1 发行说明](docs/release-notes/v3.2.1.md) |", "| 3.3 release notes | [3.3.0 release notes](docs/release-notes/v3.3.0_EN.md) | [3.3.0 发行说明](docs/release-notes/v3.3.0.md) |\n| 3.2 release notes | [3.2.1 release notes](docs/release-notes/v3.2.1_EN.md) | [3.2.1 发行说明](docs/release-notes/v3.2.1.md) |")])
edit("docs/README.md", [("当前稳定版为 [3.2.1](release-notes/v3.2.1.md)（2026-12-25）。", f"当前稳定版为 [3.3.0](release-notes/v3.3.0.md)（{day}）。"),
 ("| [3.2.1 发布说明](release-notes/v3.2.1.md) |", f"| [3.3.0 发布说明](release-notes/v3.3.0.md) | {day} 正式版；[English](release-notes/v3.3.0_EN.md) |\n| [3.2.1 发布说明](release-notes/v3.2.1.md) |")])
edit("docs/README_EN.md", [("The current stable version is [3.2.1](release-notes/v3.2.1_EN.md) (2026-12-25).", f"The current stable version is [3.3.0](release-notes/v3.3.0_EN.md) ({day})."),
 ("| [3.2.1 release notes](release-notes/v3.2.1_EN.md) |", f"| [3.3.0 release notes](release-notes/v3.3.0_EN.md) | Final version of {day} |\n| [3.2.1 release notes](release-notes/v3.2.1_EN.md) |")])
log = io.open("CHANGELOG.md", encoding="utf8", newline="").read(); nl = "\r\n" if "\r\n" in log else "\n"
a, b = "## 未发布 · Unreleased", "## [3.2.1]"; assert log.count(a) == 1 and log.count(b) == 1 and log.index(a) < log.index(b), "CHANGELOG sections"
section = f"## [3.3.0](docs/release-notes/v3.3.0.md) · Windows x64 · {day}\n\n{body}\n\n<details><summary>English</summary>\n\n{ebody}\n\n</details>\n\n".replace("\n", nl)
pending.append(("CHANGELOG.md", log[:log.index(a)] + section + log[log.index(b):]))
for p, s in pending: io.open(p, "w", encoding="utf8", newline="" if p != "docs/release-notes/v3.3.0.md" and p != "docs/release-notes/v3.3.0_EN.md" else "\n").write(s)
print("documents name 3.3.0. Compare the replaced Unreleased section in the diff of CHANGELOG.md: nothing a user needs may be lost.")
