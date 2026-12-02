"""Set the synthetic profile's turn allowance without restarting any formal turn."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import tempfile
import time

from run_matrix import SCHEDULE


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--runs", required=True, type=Path)
    runs = p.parse_args().runs.resolve()
    for cell, arm in SCHEDULE:
        folder = runs / cell / arm
        log = folder / "raw.jsonl"
        while not log.exists() or not log.stat().st_size:
            time.sleep(1)
        with log.open(encoding="utf-8") as stream:
            if json.loads(stream.readline())["event"] != "ready":
                raise ValueError("Expected a ready event from the isolated runner")
        sandbox = Path(json.loads((folder/"runtime-location.json").read_bytes())["dir"]).resolve()
        if sandbox.parent != Path(tempfile.gettempdir()).resolve() or not sandbox.name.startswith("sr5-wire-cell-"):
            raise ValueError("Not the formal runner's temporary profile")
        path = sandbox/"data/config.json"
        config = json.loads(path.read_bytes())
        if config["activeProvider"] != "wire" or config["providers"][0]["model"] != "fixture":
            raise ValueError("Expected the local measurement provider")
        old = config.get("stewardGlobalMaxTurnsPerHour")
        if old not in (None,120,200):
            raise ValueError("Unexpected turn allowance")
        config["stewardGlobalMaxTurnsPerHour"] = 200
        with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as tmp:
            tmp.write(json.dumps(config,ensure_ascii=False).encode())
        os.replace(tmp.name,path)
        if json.loads(path.read_bytes()) != config:
            raise RuntimeError("Quota setting did not persist")
        record={"cell":cell,"arm":arm,"at":datetime.now(timezone.utc).isoformat(),
                "originalValue":old,"testValue":200,"attemptsAtChange":len(list((folder/"claimed").glob("*.json")))}
        with (runs/"fixture-quota.jsonl").open("a",encoding="utf-8") as out:
            out.write(json.dumps(record)+"\n")
        print(f"{cell} {arm} fixture quota applied",flush=True)


if __name__ == "__main__":
    main()
