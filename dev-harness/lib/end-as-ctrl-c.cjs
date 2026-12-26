'use strict';
// Preload for a test server with an ipc channel (lib/ordinary-end.js): 'ctrl-c' from the test is Ctrl+C to the program. It also ends when the
// test itself is gone, so that nothing is left over.
process.on('message', message => { if (message === 'ctrl-c') process.emit('SIGINT', 'SIGINT'); });
process.on('disconnect', () => process.exit(1));
