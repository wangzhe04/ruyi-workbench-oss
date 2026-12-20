'use strict';

// Process-scoped Windows test instrumentation. Synthetic canaries exercise the
// same socket check as the server and its real, offline model child.
const cp = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const dgram = require('node:dgram');
const log = process.env.SR7_GUARD_LOG;
const phase = process.env.SR7_PROBE_PHASE;
const role = /embeddinggemma2-live-worker\.cjs$/i.test(process.argv[1] || '') ? 'model' : 'service';
function record(event, detail = {}) {
  fs.appendFileSync(log, JSON.stringify({ phase, role, pid:process.pid, event, ...detail }) + '\n');
}
function denied(api, host) {
  const error = Object.assign(Error('SR7 offline probe blocked ' + api), {code:'ERR_SR7_OFFLINE'});
  record('denied',{api,host});
  throw error;
}
function loopback(host) {
  return host === 'localhost' || host === '::1' || (net.isIP(host) === 4 && host.startsWith('127.'));
}
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  let host;
  if (typeof first === 'object' && first !== null && first.port != null) host = first.host || first.hostname || 'localhost';
  else if (typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first))) host = typeof args[1] === 'string' ? args[1] : 'localhost';
  if (host && !loopback(host)) return denied('tcp',host);
  return connect.apply(this,args);
};
dgram.createSocket = () => denied('udp','*');
const dns = require('node:dns');
for (const api of [dns, dns.promises]) {
  for (const key of Object.keys(api).filter(key => key === 'lookup' || key === 'lookupService' || key === 'reverse' || key.startsWith('resolve'))) {
    const resolve = api[key];
    if (typeof resolve === 'function') api[key] = function(host,...args) {
      if (host && !loopback(host)) return denied('dns',host);
      return resolve.call(this,host,...args);
    };
  }
}
try { net.connect({host:'192.0.2.1',port:443}); throw Error('offline canary escaped'); }
catch (error) { if (error.code !== 'ERR_SR7_OFFLINE') throw error; record('canary-blocked'); }
if (role === 'service') {
  const spawn = cp.spawn;
  cp.spawn = function(command,args,options) {
    if (Array.isArray(args) && args.some(arg => /embeddinggemma2-live-worker\.cjs$/i.test(String(arg)))) {
      const env = {...options.env, SR7_GUARD_LOG:log, SR7_PROBE_PHASE:phase, NODE_OPTIONS:process.env.NODE_OPTIONS};
      return spawn.call(this,command,args,{...options,env});
    }
    return spawn.apply(this,arguments);
  };
  // Windows lacks a portable child SIGTERM delivery API. Exercise the app's
  // installed SIGTERM handler through an authenticated local parent IPC pipe.
  process.on('message',message => {
    if (message === 'sr7-graceful-stop') process.emit('SIGTERM');
  });
}
