'use strict';
// 组合根 app.js 真的递给某个模块的那一只 deps 对象（在 node 里跑不了整个 app.js：它一求值就要整张页面）。
// 按钮的错常常不在模块里，而在这一层：模块多传了一个参数，app.js 递进去的箭头函数把它丢了。模块自己的测试
// 看不见这种错，所以取 app.js 里那一段对象字面量原样求值：名字先从 scope 里找，再找全局，都没有就是 undefined
// （字面量当场要读它的成员的，例如 drafts.seen，scope 里得给一个）。
//
//   const deps = appWiring('createSessionExperienceDomain', { sendPrompt, drafts: {} });
//   createSessionExperienceDomain(deps) / deps.sendPrompt(…)
const fs = require('node:fs');
const path = require('node:path');
const { bracedBlock } = require('./source-slice');
const APP = path.resolve(__dirname, '../../ruyi-workbench/app/public/app.js');

function appWiring(factory, scope = {}) {
  const start = factory + '(', block = bracedBlock(fs.readFileSync(APP, 'utf8'), start);
  if (!block) throw new Error('app.js does not call ' + factory);
  const names = new Proxy(scope, { has: (target, key) => key in target || !(key in globalThis), get: (target, key) => (typeof key === 'string' ? target[key] : undefined) });
  return new Function('scope', 'with (scope) { return (' + block.slice(start.length) + '); }')(names);
}

module.exports = { appWiring };
