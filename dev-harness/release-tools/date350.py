"""Puts the day of the release into every place that names it. python date350.py <repo> <YYYY-MM-DD> [the day that stands there now]
The marker is [DATE]. A second run with another day needs the old one as third argument; only the places of 3.5.0 are touched.
Run it before the product commit P is made or, at the latest, before fill350.py. No file in ruyi-workbench/ holds the day."""
import io, os, re, sys
repo, day = sys.argv[1:3]; old = sys.argv[3] if len(sys.argv) > 3 else "[DATE]"; os.chdir(repo)
assert re.fullmatch(r"\d{4}-\d\d-\d\d", day), "the date is YYYY-MM-DD"
places = [("docs/release-notes/v3.5.0.md", "发布日期：%s", 1), ("docs/release-notes/v3.5.0_EN.md", "Release date: %s", 1),
  ("CHANGELOG.md", "## [3.5.0](docs/release-notes/v3.5.0.md) · Windows x64 · %s", 1),
  ("docs/README.md", "当前稳定版为 [3.5.0](release-notes/v3.5.0.md)（%s）。", 1), ("docs/README.md", "| [3.5.0 发布说明](release-notes/v3.5.0.md) | %s 正式版", 1),
  ("docs/README_EN.md", "The current stable version is [3.5.0](release-notes/v3.5.0_EN.md) (%s).", 1), ("docs/README_EN.md", "| [3.5.0 release notes](release-notes/v3.5.0_EN.md) | Final version of %s |", 1)]
text = {}
for p, form, times in places:
    s = text.get(p) or io.open(p, encoding="utf8", newline="").read(); assert s.count(form % old) == times, (p, form % old, s.count(form % old)); text[p] = s.replace(form % old, form % day)
for p, s in text.items(): assert "[DATE]" not in s, p; io.open(p, "w", encoding="utf8", newline="").write(s)
print(day, "in", len(places), "places of", len(text), "files")
