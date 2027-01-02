'use strict';
// 给被测服务预载(node -r):记下每一次同步起进程与桌面组件的 Python 探针,并让件能把服务的时钟往后拨。
// 同步起进程会让整个服务停下,「有没有」比「停了几毫秒」更稳:不看机器快慢。
// RUYI_SPAWN_SPY_PYTHON(或之后的消息 { python }):探针由这里代答,不看这台电脑的 Python 里装没装桌面组件要的东西。
//   'none' = 谁都不行;一个程序的路径 = 只有它行。不设 = 真的去问。
const cp = require('child_process');
const fs = require('fs');

const log = process.env.RUYI_SPAWN_SPY_LOG;
if (log) {
  const note = row => fs.appendFileSync(log, JSON.stringify(row) + '\n');
  for (const name of ['spawnSync', 'execFileSync', 'execSync']) {
    const real = cp[name];
    cp[name] = function (command, args, ...rest) {
      note({ kind: 'sync', command: String(command), args: Array.isArray(args) ? args.map(a => String(a).slice(0, 40)) : [] });
      return real.call(this, command, args, ...rest);
    };
  }
  const realExecFile = cp.execFile;
  let python = process.env.RUYI_SPAWN_SPY_PYTHON || '';
  cp.execFile = function (command, args, ...rest) {
    if (Array.isArray(args) && args.includes('-c') && args.includes('utf8')) {
      note({ kind: 'python-probe', command: String(command), cwd: String((rest[0] && rest[0].cwd) || '') });
      if (python) {
        const can = String(command) === python;
        setImmediate(rest[rest.length - 1], can ? null : Object.assign(new Error('no such module'), { code: 1 }), can ? '__RUYI_ACC_FULL__' : '', '');
        return undefined;
      }
    }
    return realExecFile.call(this, command, args, ...rest);
  };
  let offset = 0;
  const realNow = Date.now.bind(Date);
  Date.now = () => realNow() + offset;
  process.on('message', message => {
    if (!message) return;
    if (message.python) python = message.python;
    if (message.advanceMs) offset += message.advanceMs;
    process.send({ advanced: offset });
  });
  if (process.channel) process.channel.unref();
}
