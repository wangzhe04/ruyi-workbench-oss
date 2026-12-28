# python split-test.py <test file> <part> <parts> : every parts-th test of one file, so that a slow file runs side by side
import sys, unittest, os
f, k, n = os.path.abspath(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]); os.chdir(os.path.dirname(f)); sys.path.insert(0, os.path.dirname(f))
m = os.path.basename(f)[:-3]; sys.argv = [f]
def flat(s):
    for t in s: yield from flat(t) if isinstance(t, unittest.TestSuite) else (t,)
rows = list(flat(unittest.defaultTestLoader.loadTestsFromName(m)))
r = unittest.TextTestRunner(verbosity=0).run(unittest.TestSuite(rows[k::n])); sys.exit(not r.wasSuccessful())
