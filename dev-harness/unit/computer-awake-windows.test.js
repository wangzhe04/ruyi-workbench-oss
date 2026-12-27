'use strict';
// Plan 170, item 11, the half that speaks to Windows: the real helper of 13bz, started and ended as the server does it. It compiles, it answers, it
// ends with its input. That Windows then really stays awake cannot be read without the rights of an administrator:
//   powercfg /requests   (as administrator, while a thread runs longer than 15 seconds) names powershell.exe under SYSTEM with "Ruyi: threads are working"
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const api = require('../lib/server-internals').loadServerInternals(['ComputerAwakeHooks'], { withEval: true });
const onBattery = () => (require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  "(Add-Type -AssemblyName System.Windows.Forms -PassThru | Out-Null); if ([System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus -eq 'Offline') { 1 } else { 0 }"], { encoding: 'utf8', windowsHide: true }).trim()) === '1';

test('the helper asks Windows, takes it back, and ends when nobody is left to talk to it', { skip: process.platform !== 'win32', timeout: 60000 }, async () => {
  const child = api.ComputerAwakeHooks.startHelper(), answers = [], waiting = []; let text = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { text += chunk; for (let at; (at = text.indexOf('\n')) >= 0; text = text.slice(at + 1)) { const line = text.slice(0, at).trim(); if (waiting.length) waiting.shift()(line); else answers.push(line); } });
  const over = new Promise(resolve => child.once('exit', code => { resolve(code); for (const give of waiting) give('ended'); }));
  const ask = line => { child.stdin.write(line + '\n'); return answers.length ? Promise.resolve(answers.shift()) : new Promise(resolve => waiting.push(resolve)); };
  const held = onBattery() ? '0' : '1';
  assert.deepEqual([await ask('1'), await ask('1'), await ask('0'), await ask('1')], [held, held, '0', held], 'on battery it asks for nothing');
  child.stdin.end();
  assert.equal(await over, 0);
});
