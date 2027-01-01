'use strict';

// The search of the settings in the new look knows the words people use (4.0). A walk through the page found nothing for 「第二个文件夹」, 「归档」, 「价格」 or 「字号」, and about half of the
// words below found nothing either. Each of them has to lead somewhere, in both languages; the other names stand in the texts under settings.words.<id>.
const { before, test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openPage } = require('../lib/page-dom');
const page = openPage(), { document } = page, node = id => document.getElementById(id);
const LOCALES = path.join(__dirname, '../../ruyi-workbench/app/public/locales');

const WORDS = {
  'zh-CN': '第二个文件夹 归档 价格 字号 快捷键 记忆 权限 主题 备份 恢复 深色 夜间模式 语言 英文 通知 提醒 声音 勿扰 密钥 token 模型 默认模型 换模型 主模型 服务商 Ollama 本地模型 代理 VPN 证书 搜索引擎 '
    + '联网 浏览器 桌面控制 鼠标 急停 语音 麦克风 听写 技能 模板 提示词 系统提示词 人设 改名 语气 自动批准 不要问我 休眠 定时 闹钟 清理 缓存 磁盘空间 删除历史 聊天记录 导出 导入 换电脑 升级 版本 日志 报错 诊断 '
    + '重置 费用 额度 并发 超时 压缩 上下文 隐私 脱敏 工作区 添加文件夹 数据在哪 MCP 插件 命令行 Claude 子代理 思考强度 画图 视频 登录 帮助 教程 旧界面 缩放 撤销 停止',
  'en-US': 'second folder|archive|price|font size|shortcuts|memory|permission|theme|backup|restore|dark mode|night|language|Chinese|notifications|reminders|sound|do not disturb|API key|token|model|default model|'
    + 'switch model|main model|provider|Ollama|local model|proxy|VPN|certificate|search engine|internet|browser|desktop control|mouse|emergency stop|voice|microphone|dictation|skills|templates|prompt|system prompt|'
    + 'personality|rename|tone|auto approve|don\'t ask|sleep|schedule|alarm|clean up|cache|disk space|delete history|chat history|export|import|new computer|upgrade|version|logs|error|diagnose|reset|cost|limit|parallel|'
    + 'timeout|compact|context|privacy|redact|workspace|add folder|where is my data|MCP|plugin|command line|Claude|subagent|thinking|image generation|video|sign in|help|tutorial|old look|zoom|undo|stop',
};
// Where the most asked for lead: the text key of the name that has to be among them.
const LEADS = {
  'zh-CN': { 第二个文件夹: 'settings.workspacePerm.title', 夜间模式: 'settings.catalog.theme', 不要问我: 'settings.steward.defaultPermission', 系统提示词: 'settings.catalog.appendSystemPrompt', 主模型: 'models.background', 默认模型: 'models.new',
    价格: 'rail.pocket.doctor', 归档: 'session.threadBatch.title', 帮助: 'help.menu.title', 字号: 'look.settings.size', 备份: 'dataBackup.makeTitle', 脱敏: 'look.settings.privacy', 闹钟: 'rail.pocket.schedule' },
  'en-US': { 'dark mode': 'settings.catalog.theme', 'main model': 'models.background', cost: 'rail.pocket.doctor', archive: 'session.threadBatch.title', 'font size': 'look.settings.size', restore: 'dataBackup.makeTitle' },
};
let i18n, t, modal, doors, search, close = () => {};
before(async () => {
  page.fromIndex();
  i18n = await page.load('i18n.js'); ({ t } = i18n);
  const catalog = await page.load('settings-catalog.js'), look = await page.load('look.js'), { FOLDERS, STOPS } = await page.load('look-words.js');
  const { createRailPocket } = await page.load('rail-pocket.js'), { openLookSettings } = await page.load('look-settings.js');
  doors = await page.load('look-settings-doors.js'); search = await page.load('look-settings-search.js');
  document.documentElement.setAttribute('data-look', 'next'); document.documentElement.setAttribute('data-claude-code', 'off');   // as it is for a person without Claude Code: its page is not there to be found
  i18n.setWording({ ...look.LOOK_WORDS, ...look.LEVEL_WORDS, ...look.MODEL_WORDS, ...FOLDERS, ...STOPS });
  await i18n.setLocale('zh-CN');
  catalog.mountSettingsForms({ t }); catalog.mountSettingsCatalog({ t, lang: 'zh-CN', onSave() {} });
  const menu = node('appGearMenu'), pocket = node('railPocket'); pocket.dataset.itemRole = 'menuitem'; menu.prepend(pocket);   // as js/look-places.js puts it
  createRailPocket({ t, api: async () => ({}), documentRef: document }).bind();
  modal = node('settingsModal'); modal.classList.remove('hidden');
  openLookSettings(modal, { config: { newLook: true, providers: [], workspaces: [], theme: 'system', locale: 'zh-CN' }, status: {} }, () => {}, undefined, undefined, undefined, later => close(later));
});
const finds = word => { page.type(node('lookSettingsSearch'), word); return [...modal.querySelector('.look-settings-results').children]; };
const nameOf = row => [...row.childNodes].filter(one => one.nodeType === 3).map(one => one.textContent).join('') || row.textContent;

for (const [lang, list] of Object.entries(WORDS)) test(`${lang}: every word of the list leads somewhere, and the most asked for to the right place`, async () => {
  await i18n.setLocale(lang); i18n.applyTranslations(document.body);
  const all = list.split(lang === 'zh-CN' ? ' ' : '|');
  assert.ok(all.length >= 80);
  const index = search.settingsIndex(document, t);   // read once: this page is slow to ask, a browser needs 5 ms for a key
  const missed = all.filter(word => !index.some(one => search.rankOf(word, one.name, one.others, one.beside) >= 0) && !doors.moreDoors(document, t, word).length && !doors.sizeNote(t, word));
  assert.deepEqual(missed.filter(word => !finds(word).length), [], 'found nothing');
  for (const [word, key] of Object.entries(LEADS[lang])) {
    const names = [...finds(word).map(nameOf), ...modal.querySelector('.look-settings-count').textContent.split(' · ')];   // how to enlarge the page is no place to go to: it stands with the number
    assert.ok(names.includes(t(key)), `${word} → ${t(key)}, but found: ${names.join(', ')}`);
  }
  assert.deepEqual(finds('no-such-word-71'), []);
});

test('every other name belongs to something that is there, and is written in both languages', () => {
  const read = lang => JSON.parse(fs.readFileSync(path.join(LOCALES, lang + '.json'), 'utf8')), zh = read('zh-CN'), en = read('en-US');
  const ids = Object.keys(zh).filter(key => key.startsWith('settings.words.')).map(key => key.slice('settings.words.'.length));
  assert.ok(ids.length > 80);
  const there = id => id === 'size' || (id.startsWith('tab.') ? document.querySelector(`#settingsTabs [data-stab="${id.slice(4)}"]`) : id.startsWith('line.') ? modal.querySelector(`[data-line="${id.slice(5)}"]`)
    : node(id) || document.querySelector(`.setcat-row[data-key="${id}"]`) || document.querySelector(`[data-pocket="${id}"]`) || (id === 'railArchivedBtn' && fs.readFileSync(path.join(LOCALES, '../js/look-places.js'), 'utf8').includes("id: 'railArchivedBtn'")));
  assert.deepEqual(ids.filter(id => !there(id)), [], 'nothing has this id any more');
  assert.deepEqual(ids.filter(id => !zh['settings.words.' + id].trim() || !en['settings.words.' + id]?.trim() || /[\u4e00-\u9fff]/.test(en['settings.words.' + id])), []);
});

test('a line of More is opened there, under the hand, once the settings are shut, and never pressed', async () => {
  await i18n.setLocale('zh-CN'); i18n.applyTranslations(document.body);
  const gear = node('appGearBtn'), menu = node('appGearMenu'), clean = node('bulkCleanupBtn'); let then;
  let opened = 0, pressed = 0;
  gear.onclick = () => { opened++; menu.hidden = false; }; clean.onclick = () => { pressed++; };
  close = later => { then = later; return false; };   // navigation-controls.js closeModal(): it asks, and runs this once they are really shut
  const row = finds('删除历史').find(one => nameOf(one) === t('session.bulkCleanup'));
  assert.equal(row.querySelector('span').textContent, t('common.more'));
  row.click(); assert.equal(opened, 0, 'something in the settings is not saved: they ask, and stay');
  modal.classList.add('hidden'); then();
  assert.deepEqual([opened, pressed, document.activeElement === clean], [1, 0, true]);
  assert.ok(clean.classList.contains('is-found'), 'and one sees which line it is'); page.fire(clean, 'blur'); assert.ok(!clean.classList.contains('is-found'));
  modal.classList.remove('hidden'); close = () => { modal.classList.add('hidden'); };
  finds('删除历史').find(one => nameOf(one) === t('session.bulkCleanup')).click(); assert.equal(document.activeElement, clean, 'nothing to ask: at once'); modal.classList.remove('hidden');
  clean.hidden = true; assert.deepEqual(doors.moreDoors(document, t, '删除历史'), [], 'what is not shown there is not offered'); clean.hidden = false;
});
