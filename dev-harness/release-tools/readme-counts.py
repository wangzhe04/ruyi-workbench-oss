# Puts the counts of facts.json into both READMEs. python readme-counts.py <repo>
import io, json, re, sys, os
os.chdir(sys.argv[1]); f = json.load(open("facts.json", encoding="utf8")); e, l, u = f["e2eCount"], f["e2eCount"]-f["e2eLiveSkipped"], f["unitSuites"]
def edit(p, rows):
    s = io.open(p, encoding="utf8", newline="").read()
    for a, b in rows:
        s, n = re.subn(a, b, s); print(p, n, b.replace("\\g<1>", ""))
        assert n >= 1, a
    io.open(p, "w", encoding="utf8", newline="").write(s)
edit("README.md", [(r"\d+ 项 e2e", f"{e} 项 e2e"), (r"默认回归收录 \d+ 项", f"默认回归收录 {l} 项"), (r"(\D)\d+ 组 unit", rf"\g<1>{u} 组 unit")])
edit("README_EN.md", [(r"\*\*\d+ e2e cases\*\*", f"**{e} e2e cases**"), (r"\(\d+ listed in the default regression", f"({l} listed in the default regression"), (r"(\D)\d+ unit suites", rf"\g<1>{u} unit suites")])
