'use strict';
// 切视角。公共夹具的 fx.setLens 与不用 startBrowserFixture 的件(自带 cdp 与 waitForEval)都用这一份:交进来两个函数即可。
// 单独成文件:fixture-home.static 把「require 了 lib/browser-fixture」当作「起了夹具、必须 close()」,只要这个函数的件不该算进去。
// 分段钮在 HTML 里就有,接线要等脚本跑完:机器忙时点早了,这一下就丢了,页面随后落在缺省的管家视角。修前这里空等 32 秒、回 null,
// 没人看返回值,整件就在另一个视角里往下跑(rail-session-search 的 S6b／S6c 时红时绿就是它)。现在先等钮接上线;切不过去就当场报错。
async function switchLens({ evaluate, waitForEval }, lens) {
  const button = `document.querySelector('#lensSeg [data-lens="${lens}"]')`;
  if (!await waitForEval(`typeof ${button}?.onclick === 'function' ? 1 : null`)) throw new Error('nobody listens to the switch of the view');
  await evaluate(`${button}.click(), true`);
  if (await waitForEval(`(() => document.documentElement.getAttribute('data-shell-mode') === '${lens}'
    && !document.documentElement.dataset.vt ? 1 : null)()`)) return 1;
  throw new Error('the page did not change to the view "' + lens + '"');
}

module.exports = { switchLens };
