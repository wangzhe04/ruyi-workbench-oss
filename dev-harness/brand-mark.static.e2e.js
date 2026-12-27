#!/usr/bin/env node
'use strict';
// 如意标与管家只有一个来源：docs/branding/source。别处看到的每一份都由 dev-harness/brand-generate.js 写入，
// 这里逐份核对，并看住三件事：旧图形没有回来、.ico 里每个大小都在且小尺寸用小尺寸的图、
// 窗口与安装包里的程序都从同一个 ruyi.ico 取图。
const fs = require('fs');
const path = require('path');
const { createRunner } = require('./lib/harness.js');
const brand = require('./brand-generate.js');

const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const { ok, done } = createRunner('BRAND MARK STATIC');

const wrong = brand.differing();
ok(wrong.length === 0, `every copy is the one of docs/branding/source (${brand.outputs().size} files)${wrong.length ? `; run node dev-harness/brand-generate.js for: ${wrong.join(', ')}` : ''}`);

// ---- a copy that was changed by hand is found
{
  const file = 'docs/branding/ruyi-mark.svg', full = path.join(ROOT, file), good = fs.readFileSync(full), real = fs.readFileSync;
  fs.readFileSync = (name, ...rest) => path.resolve(String(name)) === full ? Buffer.from(good.toString('utf8').replace('M84.74', 'M85.74')) : real(name, ...rest);
  let found;
  try { found = brand.differing(); } finally { fs.readFileSync = real; }
  ok(found.join() === file, 'one moved point in one copy is enough to be found');
}

// ---- the old drawings are gone
const files = [];
const walk = dir => { for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { const name = `${dir}/${entry.name}`; if (entry.isDirectory()) { if (entry.name !== 'vendor') walk(name); } else if (/\.(js|css|html|cs|ps1|svg)$/.test(entry.name)) files.push(name); } };
['ruyi-workbench/app/public', 'ruyi-workbench/desktop', 'docs/branding'].forEach(walk);
const OLD = { 'the cloud': /M18 10h-1\.26/, 'the sceptre head': /M60(?:%20| )62(?:%20| )?C(?:%20| )?46/, 'the ring': /class="sa-ring"|\.sa-ring/ };
for (const [name, pattern] of Object.entries(OLD)) {
  const left = files.filter(file => pattern.test(read(file)) && !(name === 'the cloud' && file.endsWith('js/icons.js')));   // there it is the plain picture of a cloud
  ok(files.length > 50 && left.length === 0, `${name} of the old marks stands nowhere any more${left.length ? `: ${left.join(', ')}` : ''}`);
}

// ---- the icon file
const icon = brand.icoContents(fs.readFileSync(path.join(ROOT, 'ruyi-workbench/desktop/ruyi.ico'))).map(entry => entry.split(':')[0]);
ok(icon.join() === '16,20,24,32,40,48,64,256', `ruyi.ico holds every size Windows asks for at 100, 125, 150 and 200 % (${icon.join(', ')})`);
{
  // white pixels of the mark in the own drawing for 16 px, against the large one made smaller: they are not the same picture
  const small = brand.coverage(brand.flatten(brand.MARK.tile[16]), 16), shrunk = brand.coverage(brand.flatten(brand.MARK.tile[256], 1 / 16), 16);
  ok(small.reduce((sum, v, i) => sum + Math.abs(v - shrunk[i]), 0) > 10, '16 px has a drawing of its own, not the large one made smaller');
}

// ---- the programs take their picture from that file
const desktop = read('ruyi-workbench/desktop/build-desktop.ps1'), tower = read('ruyi-workbench/desktop/build-tower.ps1'), shell = read('ruyi-workbench/desktop/RuyiDesktop.cs');
for (const [name, text] of [['RuyiDesktop.exe', desktop], ['RuyiTower.exe', tower]]) {
  ok(/\/win32icon:/.test(text) && /\/resource:[^"]*,RuyiIcon/.test(text), `${name} is built with ruyi.ico as its icon and as the picture its windows use`);
}
ok(/GetManifestResourceStream\("RuyiIcon"\)/.test(shell) && !/GetHicon|private static Icon BuildIcon/.test(shell), 'the window, its title line and the tray read ruyi.ico; nothing is drawn a second time in C#');

done();
