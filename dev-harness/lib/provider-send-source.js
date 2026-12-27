'use strict';
// The source that sends a model request, for tests that run it alone in a vm: 04h providerModelPostOnce with what it needs — the
// rule that a request stays with the address that was entered, the cleaning of error replies, and 01w.
const fs = require('node:fs'), path = require('node:path');
const { constBlock, functionBlock } = require('./source-slice');
const SRC = path.resolve(__dirname, '../../ruyi-workbench/app/src');
const connection = () => fs.readFileSync(path.join(SRC, '01w-provider-connection.js'), 'utf8');
function sendSource(http = fs.readFileSync(path.join(SRC, '04h-provider-http.js'), 'utf8')) {
  const parts = [constBlock(http, 'PROVIDER_PLAIN_HEADERS'), ...['providerCarriesOwn', 'providerRedirected', 'providerFetch', 'providerScrubSecrets', 'providerCleanReply', 'patientDispatcher', 'providerModelPostOnce'].map(name => functionBlock(http, name))];
  if (parts.some(part => !part)) throw new Error('provider-send-source: 04h no longer has one of its parts');
  return [connection(), ...parts].join('\n');
}
module.exports = { sendSource, connection };
