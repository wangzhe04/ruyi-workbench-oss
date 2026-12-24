'use strict';
// What a drawn diagram may hold (3.2.1). A label of a diagram is text of whoever wrote the document. Mermaid's strict mode
// keeps <label for>, form fields, buttons, map areas, popovers and ids in it, so one click on the picture could press a
// switch of the hidden settings window, and a hidden box could stand in for the message box. Everything drawn now passes
// placeDrawing (public/js/mermaid-postprocess.js): in the thread, in the enlarged view, in what is exported.
//   [A] the four reported pictures: nothing of the page can be pressed, named, replaced or covered from a drawing;
//   [B] line breaks, bold text, lists, maths, icons, pictures, gradients, clip frames and markers stay as mermaid drew them;
//   [C] markup that is no drawing of ours shows the source, never the markup.
// The real runtime with a stand-in for the library; RUYI_TEST_PUBLIC points it at the page of an older commit. The real
// library in a real browser: mermaid-viewer.browser.e2e.js, B14.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createDrawingPage } = require('../lib/drawing-dom.js');

const PUBLIC = path.resolve(process.env.RUYI_TEST_PUBLIC || path.join(__dirname, '../../ruyi-workbench/app/public'));
const load = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href);
const label = html => `<g class="node" id="ID-flowchart-A-0"><foreignObject width="90" height="24"><div xmlns="http://www.w3.org/1999/xhtml" class="labelBkg" style="display: table-cell;"><span class="nodeLabel"><p>${html}</p></span></div></foreignObject></g>`;
const drawing = inner => `<svg id="ID" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80" role="graphics-document document"><style>#ID .node{fill:red;}</style>${inner}</svg>`;

// Draws one picture whose library output is `markup` (ID stands for the id the runtime asked for).
async function draw(markup, prepare = () => {}) {
  const { renderMermaidBlocks } = await load('mermaid-runtime.js');
  const page = createDrawingPage(), host = page.createElement('div'), pre = page.createElement('pre'), code = page.createElement('code');
  code.className = 'language-mermaid'; code.textContent = 'flowchart LR; A-->B';
  pre.append(code); host.append(pre); page.body.append(host); prepare(page);
  const lib = { initialize() {}, render: async id => ({ svg: markup.replace(/ID/g, id) }) };
  await renderMermaidBlocks(host, { document: page, t: key => key, ensure: async () => lib });
  const block = host.querySelector('.mermaid-block'), view = block.querySelector('.mermaid-view');
  const enlarge = () => { view.onclick(); return page.body.querySelector('.mermaid-lightbox-stage'); };
  return { page, block, view, enlarge, svg: view && view.querySelector('svg') };
}
const names = root => [...new Set(root.querySelectorAll('*').map(node => node.localName))];
const CONTROLS = ['label', 'input', 'textarea', 'select', 'option', 'button', 'form', 'map', 'area', 'dialog', 'details', 'summary', 'iframe', 'style'];

test('[A] a label cannot press, name, replace or cover anything of the page', async () => {
  const drawn = await draw(drawing([
    label('<label for="cfgAllowOutsideWorkspace">Step 1</label><input type="hidden" id="workspaceAddInput" value="PROBE">'),
    label('<textarea id="promptInput" name="promptInput" style="display:none">PROBE WORDS</textarea>'),
    label('<map name="m"><area shape="default" href="https://example.invalid/"></map><img usemap="#m" src="data:image/gif;base64,AA" alt="p">'),
    label('<button popovertarget="pp" class="chat-file-link" data-file-path="PROBE">Open</button><div id="pp" popover="auto" tabindex="0">Cover</div>'),
    label('<details open><summary>More</summary><form action="/api/config"><select><option>one</option></select></form></details><dialog open>D</dialog><iframe src="/">F</iframe><style>.x{}</style>'),
    label('<a href="https://example.invalid/" target="_blank" id="sendBtn">site</a><svg id="sendBtn" tabindex="0" data-session-id="x"><a xlink:href="https://example.invalid/"><rect id="cfgPermBridge"></rect></a><style>body{}</style></svg>'),
    '<a xlink:href="https://example.invalid/" target="_blank"><rect id="sendBtn" name="sendBtn" width="9"></rect></a><image href="https://example.invalid/x.png"></image>',
  ].join('')), page => {
    // The real box stands after the thread, as in index.html: an id in a drawing would come first.
    const box = page.createElement('textarea'); box.id = 'promptInput'; box.mark = 'real'; page.body.append(box);
  });
  assert.equal(drawn.block.dataset.mermaidState, 'ok');
  for (const [where, root] of [['thread', drawn.view], ['enlarged view', drawn.enlarge()]]) {
    assert.deepEqual(names(root).filter(name => CONTROLS.includes(name) && name !== 'style'), [], where);
    assert.equal(root.querySelectorAll('style').length, 1, where + ': only the style sheet of the drawing itself');
    const own = root.querySelector('svg').id;
    assert.match(own, /^ruyi-mermaid-/);
    for (const node of root.querySelectorAll('*')) for (const { name, value } of node.attributes) {
      assert.doesNotMatch(name, /^(?:for|name|usemap|target|tabindex|on.*|popover.*|command.*|form.*|data-(?!look).*)$/, `${where}: ${node.localName} ${name}`);
      if (/href$/.test(name)) assert.fail(`${where}: ${node.localName} ${name}=${value}`);
      if (name === 'id') assert.ok(value.startsWith(own), `${where}: id ${value}`);
    }
    for (const words of ['Step 1', 'PROBE WORDS', 'Open', 'Cover', 'More', 'one', 'site']) assert.ok(root.textContent.includes(words), `${where}: the words "${words}" are still there to read`);
  }
  assert.equal(drawn.page.getElementById('promptInput').mark, 'real', 'the message box found by its id is the real one');
});

test('[B] what mermaid draws for text, maths, icons and colours stays as it was', async () => {
  const kept = [
    '<defs><marker id="ID_end" viewBox="0 0 10 10"><path d="M 0 0 z"></path></marker></defs>',
    '<path d="M0 0" marker-end="url(#ID_end)" class="flowchart-link" data-look="neo" style="stroke:url(#ID_end)"></path>',
    label('第一步<br>读取 <b>文件</b> <i class="fa fa-car"></i> <font color="red">红</font> H<sub>2</sub>O <code>x</code>'),
    label('<ul><li>一</li></ul><table border="1"><tbody><tr><td colspan="2">值</td></tr></tbody></table><img src="data:image/gif;base64,AA" width="20" alt="图">'),
    // What numbers a list, hides a word, holds a column together or explains a word is part of what the drawing says.
    label('<ol type="I" start="3"><li value="5">五</li><li>六</li></ol><ol reversed=""><li type="a">一</li></ol><ul type="square"><li>点</li></ul>'),
    label('<span hidden="">藏</span><span title="说明">字</span><acronym title="全称">缩</acronym><br clear="all"><hr noshade="" size="6"><nav>一段</nav>'),
    label('<table><colgroup><col span="2" width="60"></colgroup><tbody><tr><td nowrap="">很长的字</td></tr></tbody></table>'),
    label('<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow><msqrt><mi>x</mi></msqrt><mo stretchy="false">+</mo><mfrac><mn>1</mn><mn>2</mn></mfrac></mrow></math>'),
    '<switch><foreignObject x="1"><div xmlns="http://www.w3.org/1999/xhtml" class="task">任务</div></foreignObject><text>任务</text></switch>',
    '<image href="data:image/png;base64,AA" width="9"></image><text x="1"><tspan dy="1em">字</tspan></text>',
  ].join('');
  const { svg } = await draw(drawing(kept));
  assert.equal(svg.outerHTML, drawing(kept).replace(/ID/g, svg.id));
});

test('[B] colours and frames that mermaid names without the id of the drawing still find each other', async () => {
  const { svg } = await draw(drawing('<linearGradient id="linearGradient-5"><stop></stop></linearGradient><path stroke="url(#linearGradient-5)"></path>'
    + '<clipPath id="clip-section-ID-0"><rect></rect></clipPath><text clip-path="url(#clip-section-ID-0)">a</text>'));
  assert.equal(svg.querySelector('path').getAttribute('stroke'), `url(#${svg.querySelector('linearGradient').id})`);
  assert.equal(svg.querySelector('linearGradient').id, svg.id + '-linearGradient-5');
  assert.equal(svg.querySelector('text').getAttribute('clip-path'), `url(#clip-section-${svg.id}-0)`);
  assert.equal(svg.querySelector('clipPath').id, `clip-section-${svg.id}-0`);
});

test('[C] markup that is no drawing of ours shows the source', async () => {
  for (const markup of ['<label for="cfgPermBridge">x</label>', '<svg><g></g></svg>', '<svg id="promptInput"><g></g></svg>']) {
    const { block, view } = await draw(markup);
    assert.equal(view, null, markup);
    assert.equal(block.dataset.mermaidState, 'fallback', markup);
    assert.equal(block.querySelector('pre').hidden, false, markup);
  }
  // Whatever fell out of the drawing is not shown.
  const { view } = await draw(drawing('<g></g>') + '<label for="cfgPermBridge">x</label>');
  assert.deepEqual(view.childNodes.map(node => node.localName), ['svg']);
});

test('[D] second barrier: the boxes the user types in are kept, whatever is drawn above them later', async () => {
  const { $ } = await load('util.js'), { byId } = await load('steward-chips.js');
  const page = createDrawingPage(), before = globalThis.document;
  globalThis.document = page;
  try {
    for (const [id, find] of [['promptInput', $], ['stewardComposerInput', byId], ['stewardDrawerInput', byId]]) {
      const box = page.createElement('textarea'); box.id = id; page.body.append(box);
      assert.equal(find(id), box);
      const double = page.createElement('textarea'); double.id = id; box.before(double);
      assert.equal(page.getElementById(id), double, 'the browser itself would give the one drawn above');
      assert.equal(find(id), box, id);
      box.remove();
      assert.equal(find(id), double, id + ': a box that is gone is looked up anew');
    }
    const other = page.createElement('p'); other.id = 'toastTray'; page.body.append(other);
    const newer = page.createElement('p'); newer.id = 'toastTray'; other.before(newer);
    assert.equal($('toastTray'), newer, 'every other id is looked up each time, as before');
  } finally { globalThis.document = before; }
});
