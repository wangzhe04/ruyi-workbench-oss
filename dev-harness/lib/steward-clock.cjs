'use strict';
// Preload for a test server that lives through several days in a minute (steward-long-run.e2e.js):
//   node --require lib/steward-clock.cjs app/server.js serve …   with an ipc channel to the parent.
// The parent moves the clock forward with { advance: ms }; { id, gc } asks for the time and the memory. Three waits of the steward
// (it looks again after 400 and 2500 ms, it collects events for 5000 or 1000 ms) are short here. The product code is not changed, and
// the clock of the computer is not touched: only `Date` of this one process is.
const RealDate = Date;
let offset = Number(process.env.STEWARD_CLOCK_OFFSET_MS) || 0;
class ShiftedDate extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + offset); }
  static now() { return RealDate.now() + offset; }
}
globalThis.Date = ShiftedDate;

const realTimeout = globalThis.setTimeout, SHORT = { 400: 30, 2500: 200, 5000: 60, 1000: 40 };
function setTimeoutShort(fn, ms, ...rest) {
  if (SHORT[ms] && /stewardScheduleInboxDrain|stewardScheduleWake/.test(new Error().stack)) ms = SHORT[ms];
  return realTimeout(fn, ms, ...rest);
}
Object.defineProperties(setTimeoutShort, Object.getOwnPropertyDescriptors(realTimeout));   // util.promisify asks for its own version
globalThis.setTimeout = setTimeoutShort;

process.on('disconnect', () => process.exit(1));   // the test is gone, also when it was ended from outside: nothing is left over
process.on('message', message => {
  if (message?.advance) offset += message.advance;
  if (!message?.id) return;
  if (message.gc && globalThis.gc) globalThis.gc();
  const memory = process.memoryUsage();
  process.send({ id: message.id, now: ShiftedDate.now(), rss: memory.rss, heap: memory.heapUsed });
});
