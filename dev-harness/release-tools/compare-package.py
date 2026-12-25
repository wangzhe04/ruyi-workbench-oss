"""Compares two workbench ZIPs by name and content: python compare-package.py <older.zip> <newer.zip>"""
import collections, sys, zipfile
a, b = (zipfile.ZipFile(p) for p in sys.argv[1:3])
A, B = ({i.filename: (i.CRC, i.file_size) for i in z.infolist() if not i.is_dir()} for z in (a, b))
top = lambda names: dict(collections.Counter("/".join(n.split("/")[:2]) for n in names).most_common(12))
gone, new = sorted(set(A) - set(B)), sorted(set(B) - set(A)); changed = sorted(n for n in A if n in B and A[n] != B[n])
print(len(A), "->", len(B), "files"); print("only in the older:", len(gone), top(gone), gone[:15]); print("only in the newer:", len(new), top(new), new[:25]); print("changed:", len(changed), top(changed))
print("changed outside app/ and docs/:", [n for n in changed if not n.startswith(("app/", "docs/"))][:40])
