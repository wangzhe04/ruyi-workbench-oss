// A browser opens six connections to one address, for all windows together. Every window holds one for its events, every turn
// started here holds one until it ends, and a followed turn (thread-follow.js) holds one. If they take all six, nothing else
// gets through, not even Stop or a permission. So they share four lines, counted over all windows with the locks of the browser:
//
//   hold()      takes a line if one is free and gives it back when the returned function is called. The connection is opened in
//               any case: these are the ones that must exist.
//   run(work)   only if a line is free: does the work and holds the line meanwhile. Otherwise 'none', and nothing is opened.
//
// Without locks in the browser nothing is counted.
const LINES = 4;
export function createLongConnections({ locks = globalThis.navigator?.locks, count = LINES } = {}) {
  const able = typeof locks?.request === 'function';
  // Asks one line after the other; `use(lock)` keeps the line as long as it runs. -> false: all are taken
  async function take(use) {
    for (let n = 0; n < count; n++) {
      let had = false;
      await locks.request('wcw.line.' + n, { ifAvailable: true }, lock => { if (!lock) return undefined; had = true; return use(); });
      if (had) return true;
    }
    return false;
  }
  function hold() {
    if (!able) return () => {};
    let release; const until = new Promise(done => { release = done; });
    take(() => until).catch(() => {});
    return release;
  }
  async function run(work) {
    if (!able) return work();
    let how = 'none';
    await take(async () => { how = await work(); });
    return how;
  }
  return Object.freeze({ hold, run });
}
