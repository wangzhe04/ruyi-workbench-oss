# MUST BE TRUE BEFORE IT RUNS:
#  - both rounds of the acceptance passed; fill350.py has run and its result is committed and merged (C:/ry/w35 holds the final notes).
#  - C:/ry/publish350 holds the two ZIPs with their public names and Ruyi-v3.5.0-SHA256SUMS.txt (public350.ps1).
# body350.py - the text of the GitHub release: the notes of the repository with links that work outside it, plus one sentence on the upgrade from the
# published 3.4.0 if fill350.py ran before that round had ended. Only if that run passed and tested these very packages.
import io, json, os, re; RY = os.environ.get("RY_ROOT", "C:/ry")   # 工作根目录
q = json.load(io.open(RY + "/pack/qa350b/validation.json", encoding="utf8")); assert q["complete"] and q["failures"] == 0 and q["applicationVersion"] == "3.5.0" and q["baseline"]["tag"] == "v3.4.0" and q["baseline"]["source"] == "released-zip", q["baseline"]
sums = dict(l.split()[::-1] for l in io.open(RY + "/publish350/Ruyi-v3.5.0-SHA256SUMS.txt", encoding="ascii").read().splitlines() if l.strip())
assert all(q["packages"][k]["zipSha256"] == sums[f"Ruyi-v3.5.0-{k}.zip"] for k in ("slim", "full")), "the second run tested other packages"
s = io.open(RY + "/w35/docs/release-notes/v3.5.0.md", encoding="utf8").read(); assert "@@" not in s and "[DATE]" not in s and all(h in s for h in sums.values())
if "再用公开发布的 3.4.0 包生成数据" not in s:
    a = "- 会话搜索的程序有几处改动"; assert s.count(a) == 1; s = s.replace(a, f"- 又用公开发布的 3.4.0 精简包生成数据，把整套验收重做了一遍，包括升级和回退，{len(q['checks'])} 项全部通过。\n" + a)
s = re.sub(r"\]\((v3\.[\w.]+\.md)\)", r"](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.5.0/docs/release-notes/\1)", s); assert not re.search(r"\]\((?!https?://)", s), "a link that only works in the repository"
io.open(RY + "/release/body-3.5.0.md", "w", encoding="utf8", newline="\n").write(s); print(len(q["checks"]), "checks,", len(s), "characters")
