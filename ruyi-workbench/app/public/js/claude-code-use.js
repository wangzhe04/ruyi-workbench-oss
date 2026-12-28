'use strict';

import { agentCliShown } from './agent-cli-registry.js';
import { applyTranslations, getLocale, setWording } from './i18n.js';
import { CONFIG_CHANGED_EVENT, el } from './util.js';

// Claude Code stays for who uses it, and nobody else meets it (plan 167). The server finds out who does (src/13cc) and keeps the answer in the
// setting useClaudeCode; false = not used here. The menus leave it out by themselves (offeredAgentCliIds). This file does the rest of the page:
//
//   a mark on <html> (data-claude-code="off"): what carries data-claude-only is not shown, and neither are the fields of the settings that are
//      only for Claude Code (css/base.css). Its own page in the settings stays as it is; only the way there is gone
//   WORDS: sentences for everybody that also say how it is with Claude Code. Each has a second one that leaves that out
//
// The switch that brings it back stands in Settings, Models (settings-catalog.js, setcatPrograms), and Ctrl+K finds it by its name.
export const PLAIN_WORDS = Object.freeze({
  'settings.workspacePerm.hint': 'settings.workspacePerm.hint.plain',
  'settings.mainEngine.hintLast': 'settings.mainEngine.hintLast.plain',
  'settings.mainEngine.hintGlobal': 'settings.mainEngine.hintGlobal.plain',
  'settings.models.row.compactHint': 'settings.models.row.compactHint.plain',
  'settings.agentRoles.hint': 'settings.agentRoles.hint.plain',
  'settings.integrations.hint': 'settings.integrations.hint.plain',
  'settings.doctor.hint': 'settings.doctor.hint.plain',
  'settings.advanced.toolLoadingMode.hint': 'settings.advanced.toolLoadingMode.hint.plain',
  'settings.steward.workspaceParallelHint': 'settings.steward.workspaceParallelHint.plain',
  'settings.catalog.folderNewsV1.hint': 'settings.catalog.folderNewsV1.hint.plain',
  'settings.catalog.instructions.hint': 'settings.catalog.instructions.hint.plain',
  'playbook.reuse.providerRequired': 'playbook.reuse.providerRequired.plain',
  'folderWait.togetherCost': 'folderWait.togetherCost.plain',
  'secondFolder.undo': 'secondFolder.undo.plain',
  'acts.scope.asked': 'acts.scope.asked.plain',
  'acts.scope.missing': 'acts.scope.missing.plain',
  'dataBackup.done.outside': 'dataBackup.done.outside.plain',
  'error.code.dataBackupFolderBusy': 'error.code.dataBackupFolderBusy.plain',
  'settings.steward.auto.exemptDelegationHint': 'settings.steward.auto.exemptDelegationHint.plain',
  // the sentences of the new look (3.5) that stand in the place of those
  'look.rights.bypass.ask': 'look.rights.bypass.ask.plain',
  'look.rights.auto.logged': 'look.rights.auto.logged.plain',
  'look.rights.bypass.undo': 'look.rights.bypass.undo.plain',
  'look.rights.nodsHint': 'look.rights.nodsHint.plain',
  'look.level.workspaces': 'look.level.workspaces.plain',
  'onboarding.wizard.engine.cli.summary': 'onboarding.wizard.engine.cli.summary.plain',
  'onboarding.wizard.engine.cli.hint': 'onboarding.wizard.engine.cli.hint.plain',
  'onboarding.wizard.engine.cli.action': 'onboarding.wizard.engine.cli.action.plain',
});
const root = () => globalThis.document?.documentElement || null;
export const claudeCodeHidden = () => root()?.getAttribute?.('data-claude-code') === 'off';

export function showClaudeCode(shown) {
  if (!root() || claudeCodeHidden() === !shown) return;
  if (shown) root().removeAttribute('data-claude-code'); else root().setAttribute('data-claude-code', 'off');
  setWording(shown ? null : PLAIN_WORDS, 'claude'); applyTranslations();
  globalThis.dispatchEvent(new CustomEvent('i18n:change', { detail: { locale: getLocale(), changed: false, claudeCodeChanged: true } }));   // whoever has written those sentences writes them again
}

// Under the switch: is the program there? Looked for when the switch is turned on (the server forgets what it knew, 06k).
export function paintClaudeCodeStatus({ doc = document, t, config, status }) {
  const line = doc.getElementById('setcat_useClaudeCode_status');
  if (!line) return;
  const path = config?.claudePath || status?.detectedClaudePath || '', launcher = status?.health?.find(item => item.id === 'agent-cli');
  if (!agentCliShown(config)) line.textContent = '';
  else if (status?.agentCliSearching || !launcher) line.textContent = t('settings.catalog.useClaudeCode.looking');
  else if (!path) line.textContent = t('settings.catalog.useClaudeCode.missing');
  else line.textContent = t(launcher.ok ? 'settings.catalog.useClaudeCode.found' : 'settings.catalog.useClaudeCode.unusable', { path });
}

// Below it, while it is off: what earlier versions wrote into the folder of Claude Code itself (src/13cc ClaudeLeftBehind), and one button that takes
// it out. Asked anew on every visit of the page; without a click nothing is touched, and where nothing is left there is no line.
let leftAsked = 0;
export async function showClaudeLeftBehind({ doc = document, t, api, toast, config, errText = String }) {
  const mine = ++leftAsked, list = left => ['roles', 'settings', 'connectors'].filter(kind => left?.[kind]?.length).map(kind => t(`settings.catalog.useClaudeCode.left.${kind}`, { count: left[kind].length })).join(' · ');
  let what = ''; if (!agentCliShown(config())) try { what = list((await api('/api/migration/claude-left-behind')).left); } catch { /* the line is an extra: no answer, no line */ }
  if (mine !== leftAsked) return;
  doc.getElementById('claudeLeftBehind')?.remove();
  const row = doc.querySelector('.setcat-row[data-key="useClaudeCode"]'); if (!what || !row) return;
  const line = el('div', 'setcat-row'), text = el('div', 'setcat-text'), cell = el('div', 'setcat-control'), button = el('button', 'secondary', t('settings.catalog.useClaudeCode.takeOut'));
  line.id = 'claudeLeftBehind'; button.type = 'button'; text.append(el('p', 'setcat-hint', t('settings.catalog.useClaudeCode.left', { what }))); cell.append(button); line.append(text, cell); row.after(line);
  button.onclick = async () => {
    button.disabled = true;
    try {
      const done = await api('/api/migration/claude-left-behind', { method: 'POST', body: '{}' }), rest = list(done.left);
      toast(rest ? t('settings.catalog.useClaudeCode.stillThere', { what: rest }) : done.kept ? t('settings.catalog.useClaudeCode.takenOut', { place: done.kept }) : t('settings.catalog.useClaudeCode.takenOutPlain'), rest ? 'warn' : 'ok');
    } catch (error) { toast(errText(error), 'err'); }
    await showClaudeLeftBehind({ doc, t, api, toast, config, errText });
  };
}

export function bindClaudeCodeUse({ state }) {
  const follow = () => { if (state?.config?.configSchema) showClaudeCode(agentCliShown(state.config)); };
  globalThis.document?.addEventListener(CONFIG_CHANGED_EVENT, follow);
  follow();
}
