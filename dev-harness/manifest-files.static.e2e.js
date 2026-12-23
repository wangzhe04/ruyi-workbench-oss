#!/usr/bin/env node
// 静态锁: src/manifest.json 与 src 目录一一对应,且清单里不记产物行号。
// 行号会让「改一个文件」牵动整份清单,并行分支每次合并都冲突;要看行号跑 build.js --ranges(现算)。
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createRunner } = require('./lib/harness');

const APP = path.resolve(__dirname, '..', 'ruyi-workbench', 'app');
const t = createRunner('MANIFEST FILES STATIC');
const { ok } = t;

const man = JSON.parse(fs.readFileSync(path.join(APP, 'src', 'manifest.json'), 'utf8'));
const listed = man.modules.map(m => m.file);
const onDisk = fs.readdirSync(path.join(APP, 'src')).filter(f => f.endsWith('.js'));
ok(listed.length > 0, 'manifest.modules 非空');
ok(new Set(listed).size === listed.length, '清单里没有重复的文件');
ok(onDisk.every(f => listed.includes(f)), '目录里的每个模块都在清单里: ' + onDisk.filter(f => !listed.includes(f)).join(', '));
ok(listed.every(f => onDisk.includes(f)), '清单里的每个模块都在目录里: ' + listed.filter(f => !onDisk.includes(f)).join(', '));
ok(man.modules.every(m => Object.keys(m).every(k => k === 'file' || k === 'note')), '条目只有 file 与 note,不记行号');

// --ranges 现算的区间首尾相接,并覆盖整个产物。
const r = cp.spawnSync(process.execPath, [path.join(APP, 'build.js'), '--ranges'], { encoding: 'utf8', windowsHide: true });
const rows = r.stdout.trim().split('\n').map(line => /^(\d+)-(\d+)\t(.+)$/.exec(line.trim()));
ok(r.status === 0 && rows.length === listed.length && rows.every((m, i) => m && m[3] === listed[i]), '--ranges 按清单顺序列出每个模块');
ok(rows.every((m, i) => Number(m[1]) === (i ? Number(rows[i - 1][2]) + 1 : 1)), '--ranges 的区间首尾相接');
const total = fs.readFileSync(path.join(APP, 'server.js'), 'utf8').split('\n').length;
ok(Math.abs(Number(rows[rows.length - 1][2]) - total) <= 1, '--ranges 覆盖到产物末尾');

t.done({ exit: true });
