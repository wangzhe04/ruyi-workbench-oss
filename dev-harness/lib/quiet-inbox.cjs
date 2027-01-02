'use strict';
// Preloaded into a server under test (node -r): the steward does not look into his inbox by himself.
// He does so some seconds after a thread has ended, and may then set a failed one going again. A test about something
// else is over by then on a fast computer and in the middle of it on a slow one. Tests about those visits do without this.
const start = globalThis.setTimeout;
globalThis.setTimeout = Object.defineProperties((fn, ms, ...rest) => {
  const visit = ms >= 1000 && /\bstewardScheduleInboxDrain\b/.test(String(new Error().stack).split('\n')[2]);
  return start(visit ? () => {} : fn, ms, ...rest);
}, Object.getOwnPropertyDescriptors(start));
