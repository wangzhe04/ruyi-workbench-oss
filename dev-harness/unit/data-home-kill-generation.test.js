'use strict';
// A move back from below the usual place, killed at every step (dev-harness/lib/data-home-world.js). DATA_MOVE_FULL=1 runs all variants and kills
// the second start at every step too: do that by hand after every change of the exchange.
const { test, killModel } = require('../lib/data-home-world');
test('after a kill at any step, also of the following start, data and works are complete and nothing is lost', t => killModel(t, [{ setup: 'generation' }, { setup: 'generation', explicit: true }]));
