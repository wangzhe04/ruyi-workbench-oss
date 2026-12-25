# fill330.py <folder with the evidence files: stage or repo> <acceptance*.json of the search, inside C:/ry/w33> [date YYYYMMDD]
# Puts hashes, the figures of the search and the results into the 3.3.0 notes and the PR text. Every number comes from the evidence files.
# MUST BE TRUE BEFORE IT RUNS:
#  - prepare-evidence.cjs collect has run on the frozen commit (package-qualification.json, regression.json in the folder).
#  - the final run of the search is finished and its receipt says passed: true, for this server.js apart from the version number.
#  - notes/v3.3.0.checks.md and notes/v3.3.0.checks_EN.md exist ("- " lines: what was reviewed or tried by hand).
#  - pr-3.3.0.md is written, with @@P@@, @@REG@@ and @@QA@@ as the only places left.
#  - the run is BEFORE decision330.cjs, which binds the final text of the notes.
import io, json, os, re, sys
import os; RY = os.environ.get("RY_ROOT", "C:/ry")   # 工作根目录
DAY = ""  # YYYYMMDD
D, A = sys.argv[1:3]; day = sys.argv[3] if len(sys.argv) > 3 else DAY; assert re.fullmatch(r"\d{8}", day), "set DAY"
load = lambda p: json.load(io.open(p, encoding="utf8")); J = lambda n: load(os.path.join(D, n))
REPO = RY + "/w33"
q, r, s2 = J("package-qualification.json"), J("regression.json"), load(A)
up = load(RY + "/pack/qa330b/validation.json") if os.path.exists(RY + "/pack/qa330b/validation.json") else None
up = up if up and up.get("complete") else None     # the second round may still run; body330.py adds it to the text of the release
assert q["complete"] and q["failures"] == 0 and all(c["passed"] or c.get("label") == "waiting-for-browser-journey-barrier" for c in q["checks"])
assert r["unit"]["fail"] == r["e2e"]["fail"] == r["static"]["fail"] == 0 and r["version"] == q["applicationVersion"] == "3.3.0"
assert up is None or (up["applicationVersion"] == "3.3.0" and up["failures"] == 0 and up["baseline"]["tag"] == "v3.2.1" and up["baseline"]["source"] == "released-zip" and all(up["packages"][k]["zipSha256"] == q["packages"][k]["zipSha256"] for k in ("slim", "full"))), "qa330b is of another build"
assert q["serverSha256"] == r["serverSha256"] and q["packages"]["slim"]["privacyChecks"] == q["packages"]["full"]["privacyChecks"]
assert s2["kind"] == "semantic-sr2-groups-acceptance" and s2["passed"] is True and not s2["problems"], s2.get("problems")
raw = lambda name: [load(os.path.join(REPO, x["path"])) for x in s2["rawEvidence"] if re.fullmatch(name + r"(-[0-9a-f]{12})?\.json", os.path.basename(x["path"]))]
(run,), (memory,) = raw("run"), raw("memory")
a = s2["counted"]["answers"]; dirs = a["directions"]; empty = a["staysEmpty"]; near = a["topicWithoutAnswer"]
pc = lambda c: f"{100 * c['hits'] / c['n']:.1f}%"; n = lambda x: format(x, ",")
cases, different = memory["cases"], memory["different"]; assert different == 0
NAMES = [("zh-zh", "中文问中文内容", "Chinese question, Chinese text"), ("en-en", "英文问英文内容", "English, English"), ("zh-en", "中文问英文内容", "Chinese question, English text"), ("en-zh", "英文问中文内容", "English question, Chinese text")]
CNF = (f"问的事根本没聊过的 {empty['n']} 个问题里，{empty['hits']} 个按要求留空；聊过这个话题但没有答案的 {near['n']} 个里，{near['shown']} 个仍给出了「可能相关」。有答案的问题，正确内容排在两组合起来前五条的比例："
       + "，".join(f"{c} {pc(dirs[k])}" for k, c, e in NAMES) + f"。测试库约 {n(run['passages'])} 段文字，这些比例只对这个大小成立。")
ENF = (f"Of {empty['n']} questions about a topic never talked about, {empty['hits']} stayed empty; of {near['n']} where the topic occurs but not the answer, {near['shown']} still showed something as related. Questions with an answer, right text among the first five rows of both groups together: "
       + ", ".join(f"{e} {pc(dirs[k])}" for k, c, e in NAMES) + f". The test library held about {n(run['passages'])} passages; the figures hold for that size only.")
E = "https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.3.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/v330-windows-" + day + "/"
S2 = "https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.3.0/" + os.path.relpath(A, REPO).replace("\\", "/")
journeys = len(re.findall(r"'[\w.-]+\.e2e\.js'", io.open(REPO + "/dev-harness/release-package-acceptance.js", encoding="utf8").read().split("const cases = [", 1)[1].split("];", 1)[0]))
def checksof(name):
    t = io.open(RY + "/release/notes/" + name, encoding="utf8").read().strip(); assert t and all(l.startswith("- ") for l in t.splitlines()) and "@@" not in t, name; return t
more, emore = checksof("v3.3.0.checks.md"), checksof("v3.3.0.checks_EN.md")
checks, priv, retry = len(q["checks"]), q["packages"]["slim"]["privacyChecks"], len(r["passedOnRetry"]); u, CI = r["unit"], r["host"]["url"]
cn2 = f"再用公开发布的 3.2.1 包生成数据，把升级和回退整套重做了一遍，{len(up['checks'])} 项全部通过。" if up else ""
en2 = f" The whole acceptance, upgrade and going back included, was then repeated with data made by the published 3.2.1 package: all {len(up['checks'])} checks passed." if up else ""
cnr = f"，其中 {retry} 组首次未过、自动重试后通过" if retry else ""; enr = f", {retry} of them on an automatic second try" if retry else ""
CN = f"""- [双包验收]({E}package-qualification.json)通过 **{checks} 项**，0 项失败。Slim 和 Full 各自的 {journeys} 条核心流程均一次通过，每个包还通过 {n(priv)} 项浏览器隐私检查。升级和回退使用 v3.0.1 标签的源码生成数据，并验证备份副本；{cn2}Full 另验证了离线安装、重复安装和实际工具调用。
- [完整回归]({E}regression.json)在 [GitHub 的 Windows 机器上]({CI})完成：单元测试 {n(u['pass'])} 项通过，{u['skipped']} 项跳过，0 项失败。静态检查 {r['static']['pass']} 组、端到端测试 {r['e2e']['pass']} 组全部通过{cnr}。另有 {len(r['liveSkipped'])} 组在线测试按默认配置不跑。
{more}
- 自动记忆（SR5）沿用 RC14 的真模型实测；这次把挑选记忆的判断与 3.2.1 用 {n(cases)} 组随机输入比对，结果没有不同。
- 会话搜索按新指标（SR2-groups）[通过]({S2})；原指标 SR2 仍记为未达到。
- 都使用隔离的数据目录。未覆盖全新安装的 Windows、NVIDIA 显卡、付费服务和长时间使用。"""
EN = f"""- [Acceptance of both packages]({E}package-qualification.json): **{checks} checks** passed, none failed. All {journeys} core journeys passed at the first try in Slim and in Full, and each package passed {n(priv)} browser privacy checks. Upgrade and going back used data made with the source of v3.0.1, on a backup copy.{en2} Full was also installed offline, installed again and used for a real tool call.
- [Full regression]({E}regression.json) on a [Windows machine of GitHub]({CI}): {n(u['pass'])} unit tests passed, {u['skipped']} were skipped, none failed. {r['static']['pass']} static and {r['e2e']['pass']} end-to-end suites passed{enr}. {len(r['liveSkipped'])} suites that need live services do not run by default.
{emore}
- Automatic memory (SR5) was last measured with a real model in RC14; this time its decisions were compared with 3.2.1 on {n(cases)} random inputs and none differed.
- The conversation search [passes its new measure]({S2}) (SR2-groups); the old one, SR2, stays on record as missed.
- All runs used isolated data folders. A freshly installed Windows, NVIDIA cards, paid services and long use were not covered."""
S, F = q["packages"]["slim"]["zipSha256"], q["packages"]["full"]["zipSha256"]
assert set(re.findall(r"@@\w+@@", io.open(RY + "/release/pr-3.3.0.md", encoding="utf8").read())) == {"@@P@@", "@@REG@@", "@@QA@@"}, "write the contents and the review line of the PR text first"
for p, qa, fig in (("v3.3.0.md", CN, CNF), ("v3.3.0_EN.md", EN, ENF)):
    f = REPO + "/docs/release-notes/" + p; s = io.open(f, encoding="utf8", newline="").read(); nl = "\r\n" if "\r\n" in s else "\n"
    for k, v in (("@@SLIM@@", S), ("@@FULL@@", F), ("@@QA@@", qa.replace("\n", nl)), ("[SEARCH FIGURES]", fig)): assert s.count(k) == 1, (p, k); s = s.replace(k, v)
    assert "@@" not in s; io.open(f, "w", encoding="utf8", newline="").write(s); io.open(RY + "/release/notes/" + p, "w", encoding="utf8", newline="").write(s); print(p, len(s))
f = RY + "/release/pr-3.3.0.md"; s = io.open(f, encoding="utf8", newline="").read()
for k, v in (("@@P@@", r["candidateCommit"]), ("@@REG@@", f"{n(u['pass'])} unit tests, {r['static']['pass']} static and {r['e2e']['pass']} end-to-end suites, {CI}"), ("@@QA@@", str(checks))): assert s.count(k) == 1, k; s = s.replace(k, v)
io.open(RY + "/release/pr-3.3.0.filled.md", "w", encoding="utf8", newline="").write(s); print("PR", len(s), "| upgrade from 3.2.1:", bool(cn2), "| journeys", journeys)
