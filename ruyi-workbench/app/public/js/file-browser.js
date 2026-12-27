'use strict';

// EC-D 第59波：工作区文件浏览与安全预览领域。
//
// 模块持有目录懒加载、文件 @ 提及和多格式预览。Markdown 渲染、高亮、工具调用与
// 当前工作区解析由组合根注入；HTML 产物继续使用空 sandbox iframe 隔离。
import { canPlayReference, checkOpenReferences, mountReference } from './reference-player.js';
import { state } from './state.js';
import { $, autoGrow, bindKeyboardClick, el, fileBasename, fmtBytes, parseCsv } from './util.js';
import { api, apiErrText as fallbackApiErrText } from './net.js';
import { getLocale, t, tCount } from './i18n.js';
import { privacyFailure } from './privacy-failure.js';

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|bmp|webp|svg|ico|tiff?)$/i;
// Office 文件的「打开」钮写明用哪个程序打开（键在四份 locale 的 file.office.open*）。
const OFFICE_OPEN_KEYS = Object.freeze({ docx: 'file.office.openWord', xlsx: 'file.office.openExcel', pptx: 'file.office.openPowerPoint' });
// 说了「少动效」的人：预览直接到位，不滑动（与 ask-card.js 一个问法）。
const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
// 一层目录最多向服务端要多少项。file_list 非递归默认只回 500 项(按名字排序后截断),超过 500 项的目录里
// 排在后面的子文件夹会整个消失;服务端没有硬上限(只有 maxVisited 兜底),这里放宽到 5000,仍撞顶就在树里明说。
const DIR_LIST_MAX_FILES = 5000;
// CSV 预览最多画多少行。
const CSV_PREVIEW_MAX_ROWS = 200;
// 目录读不了时服务端回 {ok:true,result:{ok:false,code,error}},error 是服务端中文——不直接上屏,按 code 翻成本地化短句。
const DIR_READ_FAILURE_KEYS = Object.freeze({ not_found: 'file.tree.notFound', 'not-allowed': 'file.tree.notAllowed' });

// 150 U9：文件树读目录走的是 /api/tools/file_list —— 一条不属于任何模型回合的工具调用。隐私保护开着时网关对这种
// 「回合外」的工具调用一律拒绝（privacy.engine_not_supported），修前文件树把那句通用文案原样印出来：
// 「请为本线程选择原生 API 引擎」——而本线程本来就是 API 引擎，用户照做也没用。这里按码说文件树自己的理由
// （码从 privacy-failure.js 的 privacyFailure 只读取，不改隐私模块）；其它隐私码照旧交给通用文案。
export function fileTreeFailureText(error, apiErrText = fallbackApiErrText) {
  const failure = privacyFailure(error);
  if (failure && failure.code === 'privacy.engine_not_supported') return t('file.tree.privacyLocked');
  if (failure && failure.code === 'privacy.policy_unavailable') return t('file.tree.privacyUnavailable');
  return t('file.tree.readFailed', { reason: apiErrText(error) });
}

// 一张表一次只建 50 行：31 张 200×30 的表一起塞进活页面，主线程要卡很久。下面的按钮一次再画 50 行。
const OFFICE_ROWS_AT_ONCE = 50;

function officeTable({ rows, merges = [] }, into, notes = () => {}) {
  const table = el('table'), spans = new Map();
  for (const [top, left, height, width] of merges) {
    for (let r = top; r < Math.min(rows.length, top + height); r++) {
      for (let c = left; c < Math.min(rows[r].length, left + width); c++) spans.set(r + ',' + c, null);
    }
    spans.set(top + ',' + left, [height, width]);
  }
  let drawn = 0, more = null;
  function drawRows() {
    more?.remove();
    const end = Math.min(rows.length, drawn + OFFICE_ROWS_AT_ONCE);
    for (; drawn < end; drawn++) {
      const row = el('tr');
      rows[drawn].forEach((value, c) => {
        const span = spans.get(drawn + ',' + c);
        if (span === null) return;
        const cell = el('td', '', value ?? t('file.office.unsaved'));
        // 一格最多约 40 个字母宽，长了用省略号截断（CSS: .fp-office td）：整段放进 title，鼠标停上去看得到全句。
        if (value) cell.title = value;
        if (span) [cell.rowSpan, cell.colSpan] = span;
        row.appendChild(cell);
      });
      table.appendChild(row);
    }
    if (drawn < rows.length) {
      more = el('button', 'mini', t('file.office.moreRows', { count: Math.min(OFFICE_ROWS_AT_ONCE, rows.length - drawn) }));
      more.onclick = drawRows;
      into.appendChild(more);
    }
  }
  into.appendChild(table);
  notes();
  drawRows();
}

// 预览读不了时，每种原因说自己的话；只有真的读不出来（或者不是真正的文档）才说「可能已损坏」。
const OFFICE_FAILURE_KEYS = Object.freeze({
  file_too_large: 'file.office.tooLarge',
  file_unavailable: 'file.office.gone',
  document_encrypted: 'file.office.password',
  reader_unavailable: 'file.office.noReader',
});
// 预览只显示看得见的字和表格。文件里有这些层时，上面先用一句话说清哪部分没显示。
function officeHiddenKeys(hidden) {
  const layers = new Set(Array.isArray(hidden) ? hidden.filter(layer => typeof layer === 'string') : []);
  const marks = [...layers].some(layer => layer === 'comments' || layer.startsWith('tracked-changes'));
  const keys = [];
  if (marks) keys.push('file.office.marks');
  if (layers.has('macros')) keys.push('file.office.macros');
  if (layers.has('drawings')) keys.push('file.office.drawings');
  if ([...layers].some(layer => !['comments', 'macros', 'drawings'].includes(layer) && !layer.startsWith('tracked-changes'))) keys.push('file.office.otherHidden');
  return keys;
}

function renderOffice(body, result) {
  if (result.unavailable) {
    const key = OFFICE_FAILURE_KEYS[result.reason] || (result.tooLarge ? 'file.office.tooLarge' : 'file.office.damaged');
    body.appendChild(el('div', 'fp-placeholder', t(key)));
    return '';
  }
  const content = el('div', 'fp-office');
  for (const key of officeHiddenKeys(result.hidden)) content.appendChild(el('p', 'muted', t(key)));
  const omitted = (into, key, count) => {
    if (count) into.appendChild(el('p', 'muted', tCount(key, count)));
  };
  function draw(block, into, number) {
    if (block.type === 'slide') {
      into.appendChild(el('h3', '', t('file.office.slide', { number: block.number })));
      block.blocks.forEach(child => draw(child, into, block.number));
    } else if (block.type === 'table' || block.type === 'sheet') {
      if (block.type === 'sheet') {
        const name = block.name || t('file.office.sheet', { number });
        into.appendChild(el('h3', '', block.hidden ? t('file.office.hidden', { name }) : name));
      }
      officeTable(block, into, () => {
        omitted(into, 'file.office.rows', block.omittedRows);
        omitted(into, 'file.office.columns', block.omittedColumns);
      });
    } else if (block.type === 'list') {
      const list = el('ul');
      for (const item of block.items) list.appendChild(el('li', '', item));
      into.appendChild(list);
    } else {
      const tag = block.type === 'heading' ? 'h' + Math.min(6, block.level) : 'p';
      into.appendChild(el(tag, '', block.text));
    }
  }
  // 图形里的字（Excel 文本框、SmartArt）服务端排在它的表后面，跟着那一页走。
  const pages = [];
  for (const block of result.blocks) {
    if (block.type === 'paragraph' && pages.at(-1)?.block.type === 'sheet') pages.at(-1).after.push(block);
    else pages.push({ block, after: [] });
  }
  const paged = pages.filter(page => page.block.type === 'sheet' || page.block.type === 'slide');
  const drawPage = (page, into, number) => {
    draw(page.block, into, number);
    page.after.forEach(child => draw(child, into, number));
  };
  if (paged.length < 2) {
    pages.forEach((page, index) => drawPage(page, content, index + 1));
  } else {
    // 只有点开的那一张进页面；换一张时上一张的表从 DOM 里去掉，别让 31 张表一起压在主线程上。
    const tabs = el('div', 'fp-office-tabs'), panel = el('div');
    const label = ({ block }, index) => block.type === 'slide' ? t('file.office.slide', { number: block.number })
      : block.hidden ? t('file.office.hidden', { name: block.name || t('file.office.sheet', { number: index + 1 }) })
      : block.name || t('file.office.sheet', { number: index + 1 });
    const buttons = paged.map((page, index) => {
      const button = el('button', 'mini', label(page, index));
      button.onclick = () => show(index);
      tabs.appendChild(button);
      return button;
    });
    function show(index) {
      buttons.forEach((button, at) => button.setAttribute('aria-pressed', String(at === index)));
      panel.replaceChildren();
      drawPage(paged[index], panel, index + 1);
    }
    pages.filter(page => !paged.includes(page)).forEach((page, index) => drawPage(page, content, index + 1));
    content.append(tabs, panel);
    show(Math.max(0, paged.findIndex(page => !page.block.hidden)));
  }
  omitted(content, 'file.office.paragraphs', result.omittedParagraphs);
  omitted(content, 'file.office.slides', result.omittedSlides);
  body.appendChild(content);
  // 行下那一小段只取标题和第一段：表格格子里的字连在一起（「上海412455+10.4%」）读不成句子，表格本身在预览里看。
  const plain = result.blocks.flatMap(block => (block.type === 'slide' ? block.blocks : [block])).filter(block => !block.hidden);
  const said = [plain.find(block => block.type === 'heading'), plain.find(block => block.type === 'paragraph')].filter(Boolean);
  return said.map(block => block.text).join('\n').slice(0, 160);
}

function renderCsvTable(text) {
  const wrap = el('div', 'fp-csv-wrap');
  // 按引号切分(带引号的字段里的逗号/换行不拆)、剥 BOM;「只显示前 200 行」只在真的还有更多行时才提示。
  const { rows, truncated } = parseCsv(text, CSV_PREVIEW_MAX_ROWS);
  const table = el('table', 'fp-csv');
  rows.forEach((cells, rowIndex) => {
    const row = el('tr');
    for (const cellText of cells) {
      row.appendChild(el(rowIndex === 0 ? 'th' : 'td', '', cellText));
    }
    table.appendChild(row);
  });
  wrap.appendChild(table);
  if (truncated) wrap.appendChild(el('div', 'fp-trunc', t('chat.first200Lines')));
  return wrap;
}

export function createFileBrowserDomain({
  apiErrText = fallbackApiErrText,
  currentWorkspace = () => '',
  attachReference = null,
  renderMarkdown = () => '',
  highlightIn = () => {},
  runTool = async () => {},
} = {}) {
  const { renderFilePreviewInto, renewFilePreview } = createFilePreviews({ apiErrText, runTool, attachReference, renderMarkdown, highlightIn });

  function pathRelativeToWorkspace(fullPath) {
    const root = currentWorkspace();
    if (!root || !fullPath) return fileBasename(fullPath);
    const normalizedRoot = root.replace(/[\\/]+$/, '');
    const lowerFullPath = fullPath.toLowerCase();
    const lowerRoot = normalizedRoot.toLowerCase();
    if (lowerFullPath === lowerRoot) return '.';
    if (lowerFullPath.startsWith(lowerRoot + '\\') || lowerFullPath.startsWith(lowerRoot + '/')) {
      return fullPath.slice(normalizedRoot.length + 1).replace(/\\/g, '/');
    }
    return fileBasename(fullPath);
  }

  async function fetchDirLevel(directory) {
    const response = await api('/api/tools/file_list', {
      method: 'POST',
      body: JSON.stringify({ root: directory, recursive: false, absolute: true, maxFiles: DIR_LIST_MAX_FILES }),   // file_list 默认只返回相对路径;树节点要绝对 path
    });
    const result = response && response.result;
    // 读不了(不存在/不在允许范围)不是「空文件夹」:抛本地化错误,走调用方已有的 file.tree.readFailed 分支。
    if (result && result.ok === false) {
      const key = DIR_READ_FAILURE_KEYS[result.code];
      throw new Error(key ? t(key) : String(result.code || t('common.unknown')));
    }
    if (!result || !result.ok || !Array.isArray(result.files)) return [];
    // 走查 U10：工作文件夹是整个用户目录时，如意自己的数据目录（.ruyi-workbench）不出现在文件树里 ——
    // 那里面是配置、线程记录，不是用户的文件（工具层对其中敏感部分本来就拒读）。3.0 改名后旧目录名是指回来的联接，一并藏。
    const key = p => String(p || '').replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
    const status = state.status || {};
    const hidden = new Set([status.dataRoot, ...(Array.isArray(status.dataRootAliases) ? status.dataRootAliases : [])].map(key).filter(Boolean));
    const entries = result.files.filter(file => !hidden.has(key(file.path))).map(file => ({
      path: file.path,
      type: file.type === 'directory' ? 'directory' : 'file',
      name: fileBasename(file.path),
    }));
    entries.sort((left, right) => left.type === right.type
      ? left.name.localeCompare(right.name)
      : left.type === 'directory' ? -1 : 1);
    entries.truncated = result.truncated === true;   // 数组上挂一个标记:调用方在末尾补一行「只列了前 N 项」
    // 150 U9：被藏起来的条目要说理由 —— 修前如意数据目录静默消失，用户以为文件夹里就没有它。
    entries.hiddenDataRoot = result.files.length > entries.length;
    return entries;
  }

  // 服务端 maxFiles 撞顶(truncated:true)时,在这一层末尾补一行提示——否则排在后面的项静默消失,用户以为就这么多。
  function appendTruncatedNote(container, entries) {
    if (entries && entries.truncated) {
      container.appendChild(el('div', 'ftree-empty ftree-truncated', t('file.tree.truncated', { count: DIR_LIST_MAX_FILES })));
    }
    if (entries && entries.hiddenDataRoot) container.appendChild(el('div', 'ftree-empty ftree-hidden-note', t('file.tree.hiddenDataRoot')));
  }

  // 屏上这棵树：工作区排第一，后面是展开着的文件夹；值是画出来的那一层，null = 还在路上。
  let shown = new Map();
  const tucked = new Map();   // 收起的文件夹 → 它里面当时还展开着的那几个
  const readLevel = async folder => [folder, await fetchDirLevel(folder).catch(() => null)];
  const drawn = levels => JSON.stringify([getLocale(), [...levels].map(([folder, entries]) => [folder, entries, entries?.truncated, entries?.hiddenDataRoot])]);

  function fillLevel(host, entries, depth) {
    host.textContent = '';
    if (!entries.length) host.appendChild(el('div', 'ftree-empty', t('file.tree.empty')));
    for (const entry of entries) host.appendChild(fileTreeRow(entry, depth));
    appendTruncatedNote(host, entries);   // 150 U9：只剩被藏起来的数据目录时也要说一句
  }

  function fileTreeRow(entry, depth) {
    const row = el('div', 'ftree-row');
    row.style.paddingLeft = (6 + depth * 14) + 'px';
    if (entry.type === 'directory') {
      const caret = el('span', 'ftree-caret', '▸');
      caret.setAttribute('aria-hidden', 'true');
      const icon = el('span', 'ftree-icon', '📁');
      icon.setAttribute('aria-hidden', 'true');
      const label = el('span', 'ftree-name', entry.name);
      label.title = entry.name;   // 名字被省略号截断时悬停看全名
      row.append(caret, icon, label);
      // a11y:行本身就是展开/收起的按钮(目录行里没有别的可操作元素,不会嵌套)。
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      row.setAttribute('aria-expanded', 'false');
      bindKeyboardClick(row);
      const childWrap = el('div', 'ftree-children hidden');
      const show = open => {
        childWrap.classList.toggle('hidden', !open);
        caret.textContent = open ? '▾' : '▸';
        row.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      const known = shown.get(entry.path);
      if (known) { show(true); fillLevel(childWrap, known, depth + 1); }
      row.onclick = async () => {
        const open = childWrap.classList.contains('hidden');
        show(open);
        if (!open) {   // 收起：里面还展开着哪几个记下来，再打开时照样摆着
          const inner = [...shown.keys()].filter(folder => folder.startsWith(entry.path + '\\') || folder.startsWith(entry.path + '/'));
          if (shown.get(entry.path) !== null) tucked.set(entry.path, inner);   // 还没读完就收起：原来记着的那几个照旧
          for (const folder of [entry.path, ...inner]) shown.delete(folder);
          return;
        }
        shown.set(entry.path, null);   // 在路上
        childWrap.textContent = '';
        childWrap.appendChild(el('div', 'ftree-loading', t('file.tree.loading')));
        try {
          const [children, ...inner] = await Promise.all([fetchDirLevel(entry.path), ...(tucked.get(entry.path) || []).map(readLevel)]);
          if (shown.get(entry.path) !== null) return;   // 等的时候又收起了，或者整棵树已经重画过
          shown.set(entry.path, children);
          for (const [folder, entries] of inner) if (entries) shown.set(folder, entries);
          fillLevel(childWrap, children, depth + 1);
        } catch (error) {
          if (shown.get(entry.path) === null) shown.delete(entry.path);
          childWrap.textContent = '';
          childWrap.appendChild(el('div', 'ftree-empty', fileTreeFailureText(error, apiErrText)));   // 150 U9：隐私拦下的说文件树自己的理由
        }
      };
      const fragment = document.createDocumentFragment();
      fragment.append(row, childWrap);
      return fragment;
    }

    // 文件行里还有一枚真按钮(@ 提及),行本身不能再当 role=button(按钮里套按钮,读屏会压平):
    // 把「预览」的可聚焦部分收成行内的 .ftree-main,@ 与它并列。鼠标点行内任何位置照旧预览(row.onclick),
    // 键盘 Enter/空格在 .ftree-main 上触发它的 click,冒泡到同一个处理器。
    const main = el('div', 'ftree-main');
    main.setAttribute('role', 'button');
    main.tabIndex = 0;
    const caret = el('span', 'ftree-caret', '');
    caret.setAttribute('aria-hidden', 'true');
    const icon = el('span', 'ftree-icon', IMAGE_EXTENSION.test(entry.name) ? '🖼' : '📄');
    icon.setAttribute('aria-hidden', 'true');
    const label = el('span', 'ftree-name', entry.name);
    label.title = entry.name;   // 名字被省略号截断时悬停看全名
    main.append(caret, icon, label);
    bindKeyboardClick(main);
    const mention = el('button', 'ftree-at', '@');
    mention.title = t('file.tree.mention.title');
    mention.setAttribute('aria-label', t('file.tree.mention.title'));
    mention.onclick = event => {
      event.stopPropagation();
      mentionFile(entry.path);
    };
    row.append(main, mention);
    row.onclick = () => previewFile(entry.path);
    return row;
  }

  // 目录树加载序号:切工作区时前一次(可能更慢)的读盘结果晚到,不能盖掉新工作区的树。
  let fileTreeLoadSeq = 0;
  // quiet：一轮对话结束时的重读。用户正看着的预览、展开的文件夹和滚到的位置都留着，内容没变就一下都不动。
  async function loadFileTree(quiet = false) {
    if (quiet && shown.size && [...shown.keys()][0] === currentWorkspace()) { void renewFilePreview($('filePreview')); return renewFileTree(); }
    const loadSeq = ++fileTreeLoadSeq;
    const rootElement = $('fileTreeRoot');
    const tree = $('fileTree');
    if (!rootElement || !tree) return;
    const root = currentWorkspace();
    rootElement.textContent = root ? '📂 ' + fileBasename(root) : t('file.tree.rootUnset');
    rootElement.title = root || '';
    { const box = $('filePreview'); box?.replaceChildren(); box?.classList.add('hidden'); }   // 只藏起来的话，放着的声音会一直响下去
    tree.textContent = '';
    shown = new Map(); tucked.clear();
    if (!root) return;
    tree.appendChild(el('div', 'ftree-loading', t('file.tree.loading')));
    try {
      const entries = await fetchDirLevel(root);
      if (loadSeq !== fileTreeLoadSeq) return; // 已有更新的一次加载,丢弃过期结果
      shown.set(root, entries);
      fillLevel(tree, entries, 0);
    } catch (error) {
      if (loadSeq !== fileTreeLoadSeq) return;
      tree.textContent = '';
      tree.appendChild(el('div', 'ftree-empty', fileTreeFailureText(error, apiErrText)));   // 150 U9：同上
    }
  }

  async function renewFileTree() {
    const loadSeq = ++fileTreeLoadSeq, before = drawn(shown), tree = $('fileTree');
    const levels = new Map((await Promise.all([...shown.keys()].map(readLevel))).filter(([, entries]) => entries));
    if (loadSeq !== fileTreeLoadSeq) return;   // 等的时候换了工作区，或者又读了一次
    if (before !== drawn(shown)) return renewFileTree();   // 等的时候用户又展开、收起了：照现在摆着的再读一次
    const root = [...shown.keys()][0];
    if (!levels.has(root)) return loadFileTree();   // 工作区读不到了：照常说原因
    if (drawn(levels) === before) return;
    const place = tree.scrollTop;
    shown = levels;
    fillLevel(tree, levels.get(root), 0);
    tree.scrollTop = place;
  }

  function previewFile(fullPath) {
    return renderFilePreviewInto($('filePreview'), fullPath);
  }

  function mentionFile(fullPath) {
    const relative = pathRelativeToWorkspace(fullPath);
    const input = $('promptInput');
    if (!input) return;
    const insert = '@' + relative + ' ';
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + insert + input.value.slice(end);
    const position = start + insert.length;
    input.setSelectionRange(position, position);
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));   // 高度、发送钮、草稿都听它（app.js、composer-drafts.js）
  }

  function bindFileBrowser() {
    const refresh = $('fileTreeRefreshBtn');
    if (refresh) refresh.onclick = () => loadFileTree();
  }

  return Object.freeze({
    bindFileBrowser,
    loadFileTree,
    renderFilePreviewInto, renewFilePreview,
  });
}

function createFilePreviews({ apiErrText, runTool, attachReference, renderMarkdown, highlightIn }) {
  // 一轮结束时预览还开着：那个文件要是被这一轮改了，屏上就得是新的内容，看到的位置留着；没变一下都不动。
  // 影片和声音正放着的不打断：播放器自己去问有没有新的，有就说一声、给个按钮。
  const previews = new WeakMap();   // 预览框 → { fullPath, options, load, seen }
  async function renewFilePreview(box) {
    const open = box && previews.get(box);
    if (box && !open) checkOpenReferences(box);
    if (!open || !box.isConnected || box.classList.contains('hidden')) return;
    // 服务答了「没有、不许读」就照实换上；连不上、正忙时留着原来的。读的时候框可能已经收起（换了线程、按了刷新）：那就不再打开它。
    const revision = ++open.revision;
    const result = await open.load().catch(error => (error && [403, 404, 410].includes(error.status) ? { ok: false, errorText: apiErrText(error) } : null));
    if (!result || revision !== open.revision || previews.get(box) !== open || !box.isConnected || box.classList.contains('hidden') || JSON.stringify(result) === open.seen) return;
    const body = box.querySelector('.fp-body-wrap'), place = [box, body, body?.firstElementChild].map(node => node?.scrollTop || 0);
    const focused = document.activeElement === body, left = body?.scrollLeft;
    await renderFilePreviewInto(box, open.fullPath, { ...open.options, load: async () => result, reload: open.load });
    const again = box.querySelector('.fp-body-wrap');
    if (focused) again?.focus({ preventScroll: true });
    if (again && left) again.scrollLeft = left;
    [box, again, again?.firstElementChild].forEach((node, index) => { if (node && place[index]) node.scrollTop = place[index]; });
  }

  async function renderFilePreviewInto(box, fullPath, options = {}) {
    if (!box) return;
    box.classList.remove('hidden');
    box.textContent = '';
    const head = el('div', 'file-preview-head');
    head.append(el('span', 'fp-name', fileBasename(fullPath)));
    const officeKind = (/\.(docx|xlsx|pptx)$/i.exec(fullPath)?.[1] || '').toLowerCase();
    const office = officeKind !== '';
    if (office) {
      head.classList.add('fp-office-head');
      head.appendChild(el('span', 'fp-office-note', t('file.office.note')));
    }
    const open = el('button', 'mini', t(OFFICE_OPEN_KEYS[officeKind] || 'file.open'));
    open.onclick = options.openFile || (() => runTool('office_open', { path: fullPath }));
    if (options.openFile) open.disabled = true;
    if (options.open !== false) head.appendChild(open);
    box.appendChild(head);
    const body = el('div', 'fp-body-wrap');
    if (office) {
      body.tabIndex = 0;
      body.setAttribute('role', 'region');
      body.setAttribute('aria-label', fileBasename(fullPath));
    }
    body.appendChild(el('div', 'fp-loading', t('file.preview.loading')));
    box.appendChild(body);
    const sessionId = options.sessionId || (state.currentSession && state.currentSession.id);
    previews.delete(box);
    try {
      if (!options.load && canPlayReference(fullPath)) {
        body.textContent = '';
        mountReference(body, fullPath, sessionId, { attach: attachReference, thread: options.thread });
        return;
      }
      const query = '?path=' + encodeURIComponent(fullPath)
        + (sessionId ? '&sessionId=' + encodeURIComponent(sessionId) : '');
      const load = typeof options.load === 'function' ? options.load
        : office ? () => api('/api/file/office' + query) : () => api('/api/file/preview' + query);
      const entry = { fullPath, options, load: options.reload || load, revision: 0 };
      previews.set(box, entry);
      const result = await load();
      if (body.parentNode !== box) return;
      entry.seen = JSON.stringify(result);
      body.textContent = '';
      if (!result || result.ok === false) {
        const reason = result && (result.errorText
          || (result.error && (result.error.message || result.error))
          || result.hint);
        body.appendChild(el('div', 'fp-placeholder', t('file.preview.failed', {
          reason: String(reason || t('common.unknown')),
        })));
        return;
      }
      if (office) {
        if (!result.ok || result.kind !== 'office') throw new Error();
        open.disabled = false;
        const summary = renderOffice(body, result);
        options.onSummary?.(summary);
        return;
      }
      if (result.truncated) {
        head.appendChild(el('span', 'fp-trunc', t('file.preview.truncated', {
          size: Math.round(1024) + 'KB',
        })));
      }
      if (result.kind === 'image') {
        const image = el('img', 'fp-image');
        image.src = result.dataUri;
        image.alt = fileBasename(fullPath);
        body.appendChild(image);
      } else if (result.kind === 'image-toobig') {
        body.appendChild(el('div', 'fp-placeholder', t('file.preview.imageTooLarge', {
          size: fmtBytes(result.size),
        })));
      } else if (result.kind === 'html') {
        const frame = document.createElement('iframe');
        frame.className = 'fp-html-frame';
        frame.setAttribute('sandbox', '');
        frame.setAttribute('srcdoc', String(result.content || ''));
        body.appendChild(el('div', 'fp-html-note', t('file.preview.htmlIsolated')));
        body.appendChild(frame);
      } else if (result.kind === 'text') {
        renderTextPreview(body, fullPath, result.content);
      } else if (result.kind === 'binary') {
        body.appendChild(el('div', 'fp-placeholder', t('file.preview.binary', {
          format: (result.ext || '').toUpperCase() || t('common.unknown'),
        })));
      } else {
        body.appendChild(el('div', 'fp-placeholder', t('file.preview.unavailable')));
      }
    } catch (error) {
      body.textContent = '';
      if (office && body.parentNode === box) {
        options.onSummary?.('');
        if (options.openFile) open.remove();
        body.appendChild(el('div', 'fp-placeholder', error.status === 409
          ? t('delivery.filePreviewFailed')
          : t('file.preview.failed', { reason: apiErrText(error) || t('common.unknown') })));
        return;
      }
      body.appendChild(el('div', 'fp-placeholder', t('file.preview.failed', {
        reason: apiErrText(error),
      })));
    } finally {
      // 预览开在清单下面（1440×900 时 y≈540）：开的时候把它带进视线，末尾那条横向滚动条不再落在屏幕外。
      // 重读（renewFilePreview 递进来的 reload）不挪：人可能已经滚到别处看了。
      if (!options.reload) box.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
    }
  }

  function renderTextPreview(body, fullPath, content) {
    const text = String(content || '');
    if (/\.(md|markdown)$/i.test(fullPath)) {
      const markdown = el('div', 'fp-md markdown');
      markdown.innerHTML = renderMarkdown(text);
      highlightIn(markdown);
      body.appendChild(markdown);
    } else if (/\.csv$/i.test(fullPath)) {
      body.appendChild(renderCsvTable(text));
    } else {
      body.appendChild(el('pre', 'fp-body', text));
    }
  }

  return { renderFilePreviewInto, renewFilePreview };
}
