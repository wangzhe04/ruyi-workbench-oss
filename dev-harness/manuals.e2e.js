require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// E2E (v1.0-S8): 双手册离线静态守护。无端口、无 spawn —— 纯文件断言。
//
// 守护对象:
//   ruyi-workbench/docs/manuals/USER-GUIDE_CN.md   (用户手册)
//   ruyi-workbench/docs/manuals/ADMIN-GUIDE_CN.md  (管理员手册)
//
// 断言:
//  (a) 两手册均存在且各 ≥ 4000 字节;
//  (b) USER-GUIDE 含关键词:如意 / 工作文件夹 / 每步都问 / 撤销 / 任务卡;
//      ADMIN-GUIDE 含关键词:overlay / SSRF / 掩码 / 审计 / e2e;
//  (c) 两手册均不含:
//      - 任何 sk-[a-zA-Z0-9]{20,} 形态密钥;
//      - 旧品牌名「Win Claude Workbench」(带空格)——按行判断,含存量兼容标识 `win-claude-workbench`
//        (数据目录 ~/.win-claude-workbench、env、MCP id;v1.0-S9 有意保留)的行豁免;
//      - "TODO" / "待补" 残留;
//  (d) ruyi-workbench/README.md 含两手册的相对链接,且两个目标文件存在。
//
// 判定行(harness 约定,回归 runner grep "E2E:"):精确 `MANUALS E2E: ALL PASS`。
'use strict';
const path = require('path'), fs = require('fs');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..');                        // repo root
const WB = path.resolve(ROOT, 'ruyi-workbench');
const MANUALS_DIR = path.join(WB, 'docs', 'manuals');
const USER_PATH = path.join(MANUALS_DIR, 'USER-GUIDE_CN.md');
const USER_EN_PATH = path.join(MANUALS_DIR, 'USER-GUIDE_EN.md');
const ADMIN_PATH = path.join(MANUALS_DIR, 'ADMIN-GUIDE_CN.md');
const README_PATH = path.join(WB, 'README.md');

// The forbidden-token scan runs over both manuals. Kept as top-level constants so the intent is legible.
const SECRET_RE = /sk-[a-zA-Z0-9]{20,}/;                      // real-key shape
const OLD_BRAND = 'Win Claude Workbench';                     // spaced old product name (must be gone)
const PATH_TOKEN = 'win-claude-workbench';                    // 存量兼容标识(数据目录/env/MCP id,v1.0-S9 保留)— 携带此 token 的行豁免旧品牌扫描
const RESIDUE = ['TODO', '待补'];                             // editorial residue

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

  const readIf = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
  const sizeIf = p => { try { return fs.statSync(p).size; } catch { return -1; } };

  // ============ (a) both manuals exist & each ≥ 4000 bytes ============
  const userSize = sizeIf(USER_PATH);
  const adminSize = sizeIf(ADMIN_PATH);
  ok(userSize >= 0, '(a) USER-GUIDE_CN.md exists');
  ok(adminSize >= 0, '(a) ADMIN-GUIDE_CN.md exists');
  ok(userSize >= 4000, '(a) USER-GUIDE_CN.md >= 4000 bytes (got ' + userSize + ')');
  ok(adminSize >= 4000, '(a) ADMIN-GUIDE_CN.md >= 4000 bytes (got ' + adminSize + ')');

  const userText = readIf(USER_PATH) || '';
  const userEnText = readIf(USER_EN_PATH) || '';
  const adminText = readIf(ADMIN_PATH) || '';

  // ============ (b) required keywords ============
  const USER_KW = ['如意', '工作文件夹', '每步都问', '撤销', '任务卡'];
  const ADMIN_KW = ['overlay', 'SSRF', '掩码', '审计', 'e2e'];
  for (const kw of USER_KW) ok(userText.includes(kw), '(b) USER-GUIDE contains keyword: ' + kw);
  // 第二波走查(文档准确性):「交办台 / 新任务台预览 / 经典布局」已在第 121 波整层退役(docs/README.md),手册改写为「一台两视」
  // (管家 / 工作台两个视角)。原先钉着退役文案的三条(任务台布局 / 不是数据迁移 / 返回经典布局)换成现行契约的同一类关键词:
  // 两个视角的名字与切换处、「启动默认视角」那一项设置、换视角不迁移数据的承诺。
  for (const kw of ['One workbench, two views', 'Steward | Workbench', 'Default view on launch', 'Both views read the']) {
    ok(userEnText.includes(kw), '(b) USER-GUIDE_EN contains one-workbench-two-views contract: ' + kw);
  }
  for (const kw of ['一台两视', '管家｜工作台', '启动默认视角', '不迁移、不删除任何东西']) {
    ok(userText.includes(kw), '(b) USER-GUIDE_CN contains one-workbench-two-views contract: ' + kw);
  }
  for (const kw of ['任务台布局', '新任务台预览', '交办台']) {
    ok(!userText.includes(kw), '(b) USER-GUIDE_CN no longer describes the retired task desk: ' + kw);
  }
  for (const kw of ['Task desk layout', 'New task desk preview', 'Dispatch desk']) {
    ok(!userEnText.includes(kw), '(b) USER-GUIDE_EN no longer describes the retired task desk: ' + kw);
  }
  for (const kw of ADMIN_KW) ok(adminText.includes(kw), '(b) ADMIN-GUIDE contains keyword: ' + kw);

  // ============ (c) forbidden content (per-manual, per-line) ============
  // Returns array of "relpath:lineno[reason]" hits.
  function scanForbidden(relName, text) {
    const hits = [];
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      // secret shape
      if (SECRET_RE.test(ln)) hits.push(relName + ':' + (i + 1) + '[secret]');
      // old spaced brand — a line carrying the win-claude-workbench compat token (data dir/env/MCP id) is exempt.
      if (ln.includes(OLD_BRAND) && !ln.includes(PATH_TOKEN)) hits.push(relName + ':' + (i + 1) + '[old-brand]');
      // editorial residue
      for (const r of RESIDUE) if (ln.includes(r)) hits.push(relName + ':' + (i + 1) + '[' + r + ']');
    }
    return hits;
  }
  const userHits = scanForbidden('USER-GUIDE_CN.md', userText);
  const userEnHits = scanForbidden('USER-GUIDE_EN.md', userEnText);
  const adminHits = scanForbidden('ADMIN-GUIDE_CN.md', adminText);
  ok(userHits.length === 0, '(c) USER-GUIDE has no forbidden content' + (userHits.length ? ' — HITS: ' + userHits.join(', ') : ''));
  ok(userEnHits.length === 0, '(c) USER-GUIDE_EN has no forbidden content' + (userEnHits.length ? ' — HITS: ' + userEnHits.join(', ') : ''));
  ok(adminHits.length === 0, '(c) ADMIN-GUIDE has no forbidden content' + (adminHits.length ? ' — HITS: ' + adminHits.join(', ') : ''));

  // ============ (d) README links both manuals; targets exist ============
  const readme = readIf(README_PATH) || '';
  // Relative links from ruyi-workbench/README.md into docs/manuals/.
  const userLink = /docs\/manuals\/USER-GUIDE_CN\.md/.test(readme);
  const adminLink = /docs\/manuals\/ADMIN-GUIDE_CN\.md/.test(readme);
  ok(userLink, '(d) README.md links USER-GUIDE (docs/manuals/USER-GUIDE_CN.md)');
  ok(adminLink, '(d) README.md links ADMIN-GUIDE (docs/manuals/ADMIN-GUIDE_CN.md)');
  ok(fs.existsSync(USER_PATH), '(d) linked USER-GUIDE target file exists');
  ok(fs.existsSync(ADMIN_PATH), '(d) linked ADMIN-GUIDE target file exists');

  // ============ (e) 3.3: what a new installation shows in the right pane ============
  // Simple mode is the factory setting. It hides the tabs for usage and activity (ui-modes.css), renames the workflows tab
  // and offers two links at its top. A document that lists the seven tabs has to say so, with the names of the page.
  const APP = path.join(WB, 'app');
  const [zh, en] = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.join(APP, 'public', 'locales', name + '.json'), 'utf8')));
  const doc = name => readIf(path.join(name.startsWith('README') ? ROOT : MANUALS_DIR, name)) || '';
  const paragraphs = text => text.split(/\r?\n\s*\r?\n/);
  const css = readIf(path.join(APP, 'public', 'css', 'themes', 'ui-modes.css')) || '';
  const hidden = tab => css.includes(':root[data-ui-mode="simple"] .tool-tabs button[data-tab="' + tab + '"]');
  ok(hidden('usage') && hidden('audit'), '(e) Simple mode hides the usage and activity tabs');
  for (const [name, words, mode] of [['USER-GUIDE_CN.md', zh, /精简/], ['ADMIN-GUIDE_CN.md', zh, /精简/], ['README.md', zh, /精简/],
    ['USER-GUIDE_EN.md', en, /Simple/], ['ADMIN-GUIDE_EN.md', en, /Simple/i], ['README_EN.md', en, /Simple/i]]) {
    const names = [words['workflow.simpleTitle'], words['usage.title'], words['audit.miniLinkLabel']];
    ok(paragraphs(doc(name)).some(p => mode.test(p) && names.every(n => p.includes(n))), '(e) ' + name + ' says where Simple mode has usage and activity: ' + names.join(' / '));
    ok(!/都保持\s*7\s*个页签|seven tabs in both/i.test(doc(name)), '(e) ' + name + ' does not promise seven tabs in both modes');
  }

  // ============ (f) the two interface modes carry the names of the page ============
  const modeName = key => en[key].split(':').pop().trim().toLowerCase();
  const modes = modeName('navigation.uiMode.simple') + ' / ' + modeName('navigation.uiMode.expert');
  ok(doc('USER-GUIDE_EN.md').includes('interface (' + modes + ')'), '(f) USER-GUIDE_EN names the two modes of the gear menu: ' + modes);
  for (const name of ['USER-GUIDE_EN.md', 'ADMIN-GUIDE_EN.md', 'README_EN.md']) {
    // lower case only: "SWE-bench Pro" is a product name
    ok(!/(?<![\w-])pro(?![\w-])|[Ss]imple (?:or|\/) Pro\b|\bPro mode\b/.test(doc(name)), '(f) ' + name + ' does not call Expert mode "pro"');
  }

  // ============ (l) the new look (3.5), as long as there are two ============
  // Both guides describe the old page. Whoever tries the new one finds in them how to go back and where things stand now, in the words of the page.
  for (const [name, words] of [['USER-GUIDE_CN.md', zh], ['USER-GUIDE_EN.md', en]]) {
    const at = doc(name).split(/\r?\n(?=### )/).find(part => part.split(/\r?\n/)[0] === '### ' + words['settings.catalog.newLook']) || '';
    const gone = ['settings.catalog.appearance.title', 'navigation.settings', 'common.more', 'rail.stopAll', 'settings.steward.wake', 'look.newTasks', 'rail.open', 'mission.state.review', 'rail.word.wait', 'rail.word.run', 'rail.word.queue', 'rail.word.done', 'rail.word.fail', 'rail.word.stopped']
      .filter(key => !at.toLowerCase().includes(words[key].toLowerCase()));
    ok(Boolean(at) && !gone.length, '(l) ' + name + ' tells how to try the new look, how to go back, and where things stand in it' + (gone.length ? ' — missing: ' + gone.map(key => words[key]).join(', ') : ''));
  }

  // ============ (g) the READMEs say the same thing everywhere ============
  const row = (name, head) => doc(name).split(/\r?\n/).find(line => line.startsWith('| **' + head + '** |')) || '';
  ok(row('README.md', '定时任务').includes('按保存的做法执行'), '(g) README.md overview names all three kinds of scheduled task');
  ok(/run a saved Playbook/.test(row('README_EN.md', 'Scheduled tasks')), '(g) README_EN.md overview names all three kinds of scheduled task');
  // Nothing in the settings window is hidden by mode (ui-modes.css); what Simple mode tucks away are the two tabs of (e).
  const simpleRules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]*data-ui-mode="simple"[^{}]*\{/g) || [];
  ok(simpleRules.length > 0 && !simpleRules.some(rule => /settings|stab-/.test(rule)), '(g) no rule of Simple mode reaches into the settings window');
  for (const [name, head, told] of [['README.md', '- **主题**', ['「用量」「记录」页签', '设置项两种模式一样']],
    ['README_EN.md', '- **Theme**', ['Usage and Activity tabs', 'the settings are the same in both']]]) {
    const line = doc(name).split(/\r?\n/).find(l => l.startsWith(head)) || '';
    ok(told.every(words => line.includes(words)), '(g) ' + name + ' says what Simple mode tucks away: ' + told.join(' / '));
  }

  // ============ (h) the round budget of the technical documents is the one of the program ============
  const budgets = require(path.join(APP, 'server.js')).TOOL_ITERATION_BUDGETS;
  ok(budgets.standardHard === Number.MAX_SAFE_INTEGER && budgets.hard === Number.MAX_SAFE_INTEGER, '(h) the program has no fixed cap on tool rounds');
  for (const name of ['ARCHITECTURE_CN.md', 'ARCHITECTURE_EN.md', 'MODEL-WORKFLOW-SPEC_CN.md', 'MODEL-WORKFLOW-SPEC_EN.md', 'manuals/ADMIN-GUIDE_CN.md', 'manuals/ADMIN-GUIDE_EN.md']) {
    const stale = (readIf(path.join(WB, 'docs', name)) || '').split(/\r?\n/).filter(line => /硬上限|hard[- ]?(?:limit|cap)/i.test(line) && /\b(?:300|1000)\b/.test(line));
    ok(stale.length === 0, '(h) docs/' + name + ' names no cap of 300 or 1000 rounds' + (stale.length ? ' — ' + stale.length + ' line(s)' : ''));
  }

  // ============ (i) who is asked by a connector: not in the rounds a task takes by itself ============
  // 09 hands a connector's question to the window only with `attended: !driverAuto`, so of a task that advances
  // automatically only the round that the user sent can ask. Each place that says when a connector may ask says this too.
  for (const [name, start, told] of [['USER-GUIDE_CN.md', '- **什么时候会问**', /任务自动推进/], ['USER-GUIDE_EN.md', '- **When it can ask**', /advanc\w+ automatically/],
    ['ADMIN-GUIDE_CN.md', '**MCP 协议版本', /任务自动推进/], ['ADMIN-GUIDE_EN.md', '**MCP protocol versions', /advanc\w+ automatically/]]) {
    const said = paragraphs(doc(name)).flatMap(p => p.split(/\r?\n(?=- )/)).find(p => p.startsWith(start)) || '';
    ok(told.test(said.replace(/\s+/g, ' ')), '(i) ' + name + ' says that a task advancing automatically cannot ask');
  }

  // Verdict line (harness convention): exact "MANUALS E2E: ALL PASS".
  console.log('\nMANUALS E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
