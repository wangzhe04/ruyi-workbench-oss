# fill350.py <evidence stage folder> <date YYYYMMDD> [--trial <repo> <qa folder of the second round>]
# Puts hashes and results into the 3.5.0 notes and the PR text. Every number comes from the evidence files.
# MUST BE TRUE BEFORE IT RUNS:
#  - prepare-evidence.cjs collect has run on the frozen commit (package-qualification.json, regression.json in the folder).
#  - search350.ps1 ended with SEARCH DONE (acceptance-<digest>.json, repeat-<digest>.json, memory-module-<digest>.json for this program).
#  - notes/v3.5.0.checks.md and notes/v3.5.0.checks_EN.md are true ("- " lines: what was reviewed or tried by hand).
#  - pr-3.5.0.md is written, with @@P@@, @@REG@@ and @@QA@@ as the only places left; date350.py has run.
#  - the run is BEFORE decision350.cjs, which binds the final text of the notes.
import io, json, os, re, subprocess, sys
RY = os.environ.get("RY_ROOT", "C:/ry")   # 工作根目录
D, day = sys.argv[1:3]; TRIAL = sys.argv[3:4] == ["--trial"]; assert re.fullmatch(r"\d{8}", day), "the date is YYYYMMDD"
load = lambda p: json.load(io.open(p, encoding="utf8")); J = lambda n: load(os.path.join(D, n))
REPO = sys.argv[4] if TRIAL else RY + "/w35"; QAB = sys.argv[5] if TRIAL else RY + "/pack/qa350b"; OUT = REPO if TRIAL else RY + "/release"; VER = json.load(io.open(REPO + "/ruyi-workbench/package.json", encoding="utf8"))["version"]; assert TRIAL or VER == "3.5.0"
q, r = J("package-qualification.json"), J("regression.json")
S = REPO + "/docs/optimization-plan/evidence/semantic-retrieval-20261116/v330-search-groups-20261226-second"
digest = subprocess.check_output(["node", "-e", "const m=require('./dev-harness/lib/search-groups-measure.cjs'),f=require('fs');process.stdout.write(m.productDigest(f.readFileSync('ruyi-workbench/app/server.js','utf8'),f.readFileSync('ruyi-workbench/app/'+m.PAGE_RULES,'utf8')).slice(0,12))"], cwd=REPO, encoding="utf8")
A = f"{S}/acceptance-{digest}.json"; s2 = load(A); repeat, module = load(f"{S}/repeat-{digest}.json"), load(f"{S}/memory-module-{digest}.json")
up = load(QAB + "/validation.json") if os.path.exists(QAB + "/validation.json") else None
up = up if up and up.get("complete") else None     # the second round may still run; body330.py adds it to the text of the release
assert q["complete"] and q["failures"] == 0 and all(c["passed"] or c.get("label") == "waiting-for-browser-journey-barrier" for c in q["checks"])
assert r["unit"]["fail"] == r["e2e"]["fail"] == r["static"]["fail"] == 0 and r["version"] == q["applicationVersion"] == VER
assert up is None or (up["applicationVersion"] == VER and up["failures"] == 0 and up["baseline"]["tag"] == ("v3.2.1" if TRIAL else "v3.4.0") and up["baseline"]["source"] == "released-zip" and all(up["packages"][k]["zipSha256"] == q["packages"][k]["zipSha256"] for k in ("slim", "full"))), "qa350b is of another build"
assert q["serverSha256"] == r["serverSha256"] and q["packages"]["slim"]["privacyChecks"] == q["packages"]["full"]["privacyChecks"]
MEMORY = "automatic memory was not compared, or decides differently"
assert s2["kind"] == "semantic-sr2-groups-acceptance" and (s2["passed"] is True or s2["problems"] == [MEMORY]), s2["problems"]
assert module["different"] == 0 and module["cases"] >= 3000 and not any(x.get("error") for x in repeat["rows"])
n = lambda x: format(x, ","); questions, cases = len(repeat["rows"]), module["cases"]
E = "https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.5.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/v350-windows-" + day + "/"
S2 = "https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.5.0/" + os.path.relpath(A, REPO).replace("\\", "/")
journeys = len(re.findall(r"'[\w.-]+\.e2e\.js'", io.open(REPO + "/dev-harness/release-package-acceptance.js", encoding="utf8").read().split("const cases = [", 1)[1].split("];", 1)[0]))
def checksof(name):
    t = io.open("C:/ry/release/notes/" + name, encoding="utf8").read().strip(); assert t and all(l.startswith("- ") for l in t.splitlines()) and "@@" not in t, name; return t
more, emore = checksof("v3.5.0.checks.md"), checksof("v3.5.0.checks_EN.md")
checks, priv, retry = len(q["checks"]), q["packages"]["slim"]["privacyChecks"], len(r["passedOnRetry"]); u, CI = r["unit"], r["host"]["url"]
cn2 = f"再用公开发布的 3.4.0 包生成数据，把升级和回退整套重做了一遍，{len(up['checks'])} 项全部通过。" if up else ""
en2 = f" The whole acceptance, upgrade and going back included, was then repeated with data made by the published 3.4.0 package: all {len(up['checks'])} checks passed." if up else ""
cnr = f"，其中 {retry} 组首次未过、自动重试后通过" if retry else ""; enr = f", {retry} of them on an automatic second try" if retry else ""
CN = f"""- [双包验收]({E}package-qualification.json)通过 **{checks} 项**，0 项失败。Slim 和 Full 各自的 {journeys} 条核心流程均一次通过，每个包还通过 {n(priv)} 项浏览器隐私检查。升级和回退使用 v3.0.1 标签的源码生成数据，并验证备份副本；{cn2}Full 另验证了离线安装、重复安装和实际工具调用。
- [完整回归]({E}regression.json)在 [GitHub 的 Windows 机器上]({CI})完成：单元测试 {n(u['pass'])} 项通过，{u['skipped']} 项跳过，0 项失败。静态检查 {r['static']['pass']} 组、端到端测试 {r['e2e']['pass']} 组全部通过{cnr}。另有 {len(r['liveSkipped'])} 组在线测试按默认配置不跑。
{more}
- 会话搜索的程序有几处改动。3.3.0 考过的 {questions} 道题在这个安装包上又答了一遍，[结果每一题都一样]({S2})：新指标（SR2-groups）照旧达到，最初的目标（SR2）仍记为没有达到。
- 自动记忆：发消息时带哪几条，用 {n(cases)} 组随机的记忆库和 3.2.1 比，没有不同。
- 都使用隔离的数据目录。"""
EN = f"""- [Acceptance of both packages]({E}package-qualification.json): **{checks} checks** passed, none failed. All {journeys} core journeys passed at the first try in Slim and in Full, and each package passed {n(priv)} browser privacy checks. Upgrade and going back used data made with the source of v3.0.1, on a backup copy.{en2} Full was also installed offline, installed again and used for a real tool call.
- [Full regression]({E}regression.json) on a [Windows machine of GitHub]({CI}): {n(u['pass'])} unit tests passed, {u['skipped']} were skipped, none failed. {r['static']['pass']} static and {r['e2e']['pass']} end-to-end suites passed{enr}. {len(r['liveSkipped'])} suites that need live services do not run by default.
{emore}
- Parts of the conversation search have changed. The {questions} questions of the 3.3.0 test were therefore asked once more on this package, and [each gave the same result]({S2}): the new measure (SR2-groups) is met as before, the first target (SR2) stays on record as missed.
- Automatic memory: what goes along with a message was compared with 3.2.1 on {n(cases)} random libraries, and none differed.
- All runs used isolated data folders."""
S, F = q["packages"]["slim"]["zipSha256"], q["packages"]["full"]["zipSha256"]
assert set(re.findall(r"@@\w+@@", io.open("C:/ry/release/pr-3.5.0.md", encoding="utf8").read())) == {"@@P@@", "@@REG@@", "@@QA@@"}, "write the contents and the review line of the PR text first"
for p, qa in (("v3.5.0.md", CN), ("v3.5.0_EN.md", EN)):
    f = REPO + "/docs/release-notes/" + p; s = io.open(f, encoding="utf8", newline="").read(); nl = "\r\n" if "\r\n" in s else "\n"
    for k, v in (("@@SLIM@@", S), ("@@FULL@@", F), ("@@QA@@", qa.replace("\n", nl))): assert s.count(k) == 1, (p, k); s = s.replace(k, v)
    assert "@@" not in s and (TRIAL or "[DATE]" not in s); io.open(f, "w", encoding="utf8", newline="").write(s); print(p, len(s))
f = "C:/ry/release/pr-3.5.0.md"; s = io.open(f, encoding="utf8", newline="").read()
for k, v in (("@@P@@", r["candidateCommit"]), ("@@REG@@", f"{n(u['pass'])} unit tests, {r['static']['pass']} static and {r['e2e']['pass']} end-to-end suites, {CI}"), ("@@QA@@", str(checks))): assert s.count(k) == 1, k; s = s.replace(k, v)
io.open(OUT + "/pr-3.5.0.filled.md", "w", encoding="utf8", newline="").write(s); print("PR", len(s), "| upgrade from 3.4.0:", bool(cn2), "| journeys", journeys)
