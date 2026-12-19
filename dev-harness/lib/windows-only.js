'use strict';
// Options for a node:test case about something only Windows has: DPAPI, NTFS identities and streams,
// case-folded paths, System32. Windows CI runs every one of them, so elsewhere they are skipped with
// a reason instead of failing. Do not use it for a case that is merely untested on Linux.
//   test('name', windowsOnly, async () => { … });
const windowsOnly = Object.freeze({ skip: process.platform === 'win32' ? false : 'needs Windows' });
module.exports = { windowsOnly };
