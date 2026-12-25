# MUST BE TRUE BEFORE IT RUNS:
#  - both rounds of the acceptance passed; fill330.py has run and its result is committed and merged (C:/ry/w33 holds the final notes).
#  - C:/ry/publish330 holds the two ZIPs with their public names and Ruyi-v3.3.0-SHA256SUMS.txt.
# body330.py - the text of the GitHub release: the notes of the repository plus one sentence on the upgrade from the published 3.2.1. Only if that run passed.
# Run after the public files and their SHA256SUMS are in C:/ry/publish330. No second sentence if fill330.py already put it into the notes.
import io, json
import os; RY = os.environ.get("RY_ROOT", "C:/ry")   # 工作根目录
q = json.load(io.open(RY + "/pack/qa330b/validation.json", encoding="utf8")); assert q["complete"] and q["failures"] == 0 and q["applicationVersion"] == "3.3.0" and q["baseline"]["tag"] == "v3.2.1" and q["baseline"]["source"] == "released-zip", q["baseline"]
sums = dict(l.split()[::-1] for l in io.open(RY + "/publish330/Ruyi-v3.3.0-SHA256SUMS.txt", encoding="ascii").read().splitlines() if l.strip())
assert all(q["packages"][k]["zipSha256"] == sums[f"Ruyi-v3.3.0-{k}.zip"] for k in ("slim", "full")), "the second run tested other packages"
s = io.open(RY + "/w33/docs/release-notes/v3.3.0.md", encoding="utf8").read(); a = "- 会话搜索按新指标"; assert s.count(a) == 1 and "@@" not in s
if "再用公开发布的 3.2.1 包生成数据" not in s: s = s.replace(a, f"- 签收之后，又用公开发布的 3.2.1 精简包生成数据，把整套验收重做了一遍，包括升级和回退，{len(q['checks'])} 项全部通过。\n" + a)
io.open(RY + "/release/body-3.3.0.md", "w", encoding="utf8", newline="\n").write(s); print(len(q["checks"]), "checks,", len(s), "characters")
