'use strict';
// Permanent offline HTTP/protocol/current-model/original-consumer regression.
// Default executes all five types/nine actions. Direct runs must be serial;
// run-all gives this file 300s instead of the usual 120s (TIMEOUT_OVERRIDES).
// Each action owns a fresh complete fixture and case evidence directory; its
// original business and known close finish before the next action starts.
// The answered question and the finished pool run also survive a real restart
// of their server.
// --browser repeats question, pool and a stale offer with the real page;
// --sealed-browser does the same on an encrypted folder.
require('./lib/self-isolate-home.js');
const { runJourneys } = require('./lib/external-bots-c2/run-journeys.cjs');
const flags = process.argv.slice(2);
const staleBrowserOffer = flags.includes('--stale-browser-offer');
const sealedBrowser = flags.includes('--sealed-browser');
const browserSet = sealedBrowser || flags.includes('--browser');
const unclaimedColdOffer = flags.includes('--sealed-unclaimed-offer');
if (flags.some(value => !['--permission-only', '--positive-only', '--stale-browser-offer', '--browser', '--sealed-browser', '--sealed-unclaimed-offer'].includes(value))
  || new Set(flags).size !== flags.length || (staleBrowserOffer || browserSet || unclaimedColdOffer) && flags.length !== 1) {
  throw Error('Use --permission-only and/or --positive-only, or --stale-browser-offer or --browser or --sealed-browser or --sealed-unclaimed-offer alone');
}
runJourneys({ types: flags.includes('--permission-only') ? ['permission'] : undefined,
  positiveOnly: flags.includes('--positive-only'), browser: staleBrowserOffer || browserSet || unclaimedColdOffer,
  sealed: sealedBrowser || unclaimedColdOffer, staleBrowserOffer, browserSet, unclaimedColdOffer, output: process.env.RUYI_C2_EVIDENCE_DIR })
  .catch(error => { console.error(error.stack || error); process.exitCode = 1; });
