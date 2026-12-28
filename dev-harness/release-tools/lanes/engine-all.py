"""python engine-all.py <engine folder> <out folder> <lanes> : every test file of the engine, the slow ones in parts, below normal priority; reds are repeated once.
Runs each file through unittest, because some files do nothing when they are started directly."""
import os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
root, out, lanes = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), int(sys.argv[3]); os.makedirs(out, exist_ok=True)
split = os.path.join(os.path.dirname(os.path.abspath(__file__)), "split-test.py"); K = os.path.join(root, "kimodo")
PY = os.environ.get("MOTION_PYTHON", "D:/RuyiLab/rm21/RuyiMotion/runtime/python.exe")   # the Python of an installed engine
PARTS = {"test_motion_keys.py": 10, "test_motion_on_clip.py": 4, "test_motion_gait.py": 4, "test_motion_interaction.py": 3}
env = {**os.environ, "PYTHONPATH": os.path.join(root, "motion-reference"), "PYTHONIOENCODING": "utf-8", "TEMP": os.environ.get("MOTION_TMP", r"C:\ry\t1228"), "TMP": os.environ.get("MOTION_TMP", r"C:\ry\t1228")}
files = [f for f in sorted(os.listdir(K)) if f.startswith("test_") and f.endswith(".py") and f not in ("test_offline.py", "test_unreal.py")]
jobs = [(f, k, PARTS.get(f, 1)) for f in sorted(files, key=lambda f: -PARTS.get(f, 1)) for k in range(PARTS.get(f, 1))]
def one(job, again=""):
    f, k, n = job; name = f[:-3] + (f".{k}" if n > 1 else "") + again; t = time.time()
    with open(os.path.join(out, name + ".log"), "wb") as log:
        c = subprocess.run([PY, "-B", "-X", "utf8", split, os.path.join(K, f), str(k), str(n)], cwd=K, env=env, stdout=log, stderr=subprocess.STDOUT, creationflags=0x4000).returncode
    text = open(os.path.join(out, name + ".log"), encoding="utf8", errors="replace").read(); ran = re.findall(r"^Ran (\d+)", text, re.M)
    line = f"{'ok ' if c == 0 else 'RED'} {name} ran {ran[-1] if ran else '?'} {time.time()-t:.0f}s"; say(line)
    if c: [say("     " + r[:200]) for r in re.findall(r"^(?:FAIL|ERROR): .*", text, re.M)[:6]]
    return c == 0, int(ran[-1]) if ran else 0
def say(line):
    with open(os.path.join(out, "result.txt"), "a", encoding="utf8") as f: f.write(line + "\n")
t0 = time.time(); say(f"{len(files)} files, {len(jobs)} jobs, {lanes} lanes")
with ThreadPoolExecutor(lanes) as pool: done = list(pool.map(one, jobs))
red = [j for j, (good, _) in zip(jobs, done) if not good]
say(f"first pass {(time.time()-t0)/60:.1f} min, {sum(n for _, n in done)} tests, {len(red)} red")
with ThreadPoolExecutor(4) as pool: stay = [j for j, (good, _) in zip(red, pool.map(lambda j: one(j, ".again"), red)) if not good]
say(f"DONE {(time.time()-t0)/60:.1f} min, still red: {', '.join(f'{f}.{k}' for f, k, _ in stay) or 'none'}")
