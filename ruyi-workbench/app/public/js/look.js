'use strict';

import { CONFIRM_TEXT } from './confirm-panel.js';
import { getLocale, setWording } from './i18n.js';
import { placeForLook } from './look-places.js';
import { FOLDERS, STOPS } from './look-words.js';
import { CONFIG_CHANGED_EVENT, toast } from './util.js';

// Which of the two looks the page wears: the new one (青墨; the look since 4.0), or the one before it, as long as both exist. There is ONE page. The new look is a mark on
// <html> (data-look="next") and one more style sheet (css/looks/next.css) whose every rule stands below that mark; the old look is the page without it.
// It is chosen in Settings, Appearance (config.newLook); everybody starts with the new one. index.html carries the mark, and the server takes it away for whoever
// has chosen the old look (01 serveStatic), so nothing is painted in the wrong one. What stands somewhere else in the new page is moved by js/look-places.js. The second look ends with slice 面14; then this file and the mark go.
export const LOOK_EVENT = 'ruyi:look';          // the look has changed: whoever draws differently draws again
// What the texts of today say about a place that is somewhere else in the new page (top line, gear, stop key), and about Esc, which stops nothing there.
const lastOf = question => question.listKeys.at(-1);   // in both questions about the widest rights the last sentence speaks of the stop key
const WORDS = Object.freeze({ 'help.stopOrClose': 'look.escHelp', [lastOf(CONFIRM_TEXT.permissionAuto)]: 'look.canStop', [lastOf(CONFIRM_TEXT.permissionBypass)]: 'look.canStopBypass' });
export { WORDS as LOOK_WORDS };
// The five levels have one name each on the new page: what the sentence below the box says is also said by the shield, by Settings, by the first steps and by the records.
// Who knows that a thread or a new task goes to Claude Code, which asks nobody at 危险的才问, says that instead (js/steward-chips.js judgesItself).
const level = 'stewardShell.permission.';
const NAMES = Object.freeze({
  ...Object.fromEntries(['plan', 'default', 'acceptEdits', 'auto', 'bypass'].flatMap(mode => [[`${level}${mode}.label`, `look.rights.${mode}`], [`${level}${mode}.hint`, `look.rights.${mode}.hint`]])),
  [`${level}confirmTitle`]: 'look.rights.auto.title', [`${level}confirm3`]: 'look.rights.auto.stops', [`${level}confirm4`]: 'look.rights.auto.logged', [`${level}confirmOk`]: 'look.rights.auto.yes', [`${level}confirmCancel`]: 'look.rights.no',
  [`${level}bypassConfirmTitle`]: 'look.rights.bypass.title', [`${level}bypassConfirm2`]: 'look.rights.bypass.floor', [`${level}bypassConfirm3`]: 'look.rights.bypass.undo', [`${level}bypassConfirmOk`]: 'look.rights.bypass.yes',
  ...Object.fromEntries(['plan', 'default', 'acceptEdits', 'auto'].map(mode => [`permission.mode.${mode}.short`, `look.rights.${mode}`])), 'role.permSmart': 'look.rights.auto',
  'settings.steward.auto.exemptDelegationHint': 'look.rights.nodsHint', 'settings.steward.group.autoHint': 'look.level.group', 'settings.workspacePerm.hint': 'look.level.workspaces', 'settings.permissionBridge': 'look.level.bridge', 'error.code.permissionConfirmRequired': 'look.level.sure', 'secondFolder.insideClaude': 'look.level.second',
  'onboarding.drop.description': 'look.level.outside', 'onboarding.wizard.safety.auto.title': 'look.level.first', 'onboarding.wizard.safety.autoConfirm.title': 'look.level.firstSure', 'onboarding.wizard.safety.autoConfirm.ok': 'look.level.firstYes', 'onboarding.wizard.safety.plan.title': 'look.rights.plan', 'onboarding.wizard.safety.default.title': 'look.rights.default', 'onboarding.wizard.safety.acceptEdits.title': 'look.rights.acceptEdits',
});
export { NAMES as LEVEL_WORDS };
// The old look knows one main model, for new threads and for everything else. On the new page a new task has a line of its own (js/model-new-task.js), and what is left of the
// main model is work in the background. Two things never followed it and say so here: helpers follow their thread, a scheduled task begins like any new one.
const MODELS = Object.freeze({
  'settings.newThreadEngine': 'models.new', 'settings.newThreadEngine.lastIs': 'models.new.hint', 'settings.newThreadEngine.lastNone': 'models.new.hint', 'settings.newThreadEngine.global': 'models.background.same',
  'settings.models.row.main': 'models.background', 'settings.mainEngine.hintLast': 'models.background.hint', 'settings.mainEngine.hintGlobal': 'models.background.hintAll', 'settings.mainEngine.toast': 'models.background.saved',
  'settings.steward.providerFollow': 'models.background.same', 'settings.asrFix.followMain': 'models.background.sameAs', 'settings.asrFix.noMain': 'models.background.noFix', 'settings.asrPreset.llmNo': 'models.background.noMerge',
  'stewardShell.chat.engineNeedsOpenAi': 'models.background.stewardNeeds', 'stewardShell.chat.engineUnsupported': 'models.background.stewardCannot',
  'settings.models.row.subagentHint': 'models.helpers.hint', 'settings.advanced.subagentPreferredModel.automatic': 'models.helpers.auto', 'settings.advanced.subagentPreferredProvider.followPrimary': 'models.helpers.follow',
  'settings.steward.schedule.tier.global': 'models.schedule.same', 'settings.steward.schedule.form.tierHint': 'models.schedule.hint',
  'onboarding.wizard.steward.follow': 'models.first.same', 'onboarding.wizard.steward.savedFollow': 'models.first.savedSame', 'onboarding.wizard.steward.hint': 'models.first.hint',
});
export { MODELS as MODEL_WORDS };
const phone = globalThis.matchMedia?.('(max-width: 760px)');
const ALL = Object.freeze({ ...WORDS, ...NAMES, ...MODELS, ...FOLDERS, ...STOPS,
  get 'stewardShell.compose.placeholder'() { return phone?.matches ? 'look.return.boxShort' : 'look.return.box'; },
});
const root = () => globalThis.document?.documentElement || null;

export const wantsNextLook = config => Boolean(config) && config.newLook === true;
export const isNextLook = () => root()?.getAttribute?.('data-look') === 'next';

export function applyLook(next) {
  const html = root();
  if (!html) return false;
  if (isNextLook() === next) return next;
  if (next) html.setAttribute('data-look', 'next'); else html.removeAttribute('data-look');
  setWording(next ? ALL : null); placeForLook(next);
  globalThis.document.dispatchEvent(new CustomEvent(LOOK_EVENT, { detail: { next } }));
  globalThis.dispatchEvent(new CustomEvent('i18n:change', { detail: { locale: getLocale(), changed: false } }));   // whoever has written those sentences writes them again
  return next;
}

// The page came with the mark: put the pieces in their places before anybody sees them jump.
if (isNextLook()) { setWording(ALL); placeForLook(true); root().setAttribute('data-placed', ''); }

// Everything is in its place, with its words and its icons: css/looks/next.css (4b) shows it from now on.
export const lookStands = () => root()?.setAttribute('data-stands', '');

// The configuration decides, also when it changes while the page is open. While Settings are open and it changes, the page says how to go back.
export function bindLook({ state = null, t = key => key } = {}) {
  let known = null;
  const follow = () => {
    const config = state?.config;
    if (typeof config?.newLook !== 'boolean') return;       // not read yet
    const next = wantsNextLook(config), chosen = known !== null && known !== next;
    known = next;
    applyLook(next);
    if (chosen) toast(t(next ? 'look.isNew' : 'look.isOld'), 'ok');
  };
  globalThis.document?.addEventListener(CONFIG_CHANGED_EVENT, follow);
  follow(); lookStands();
  return isNextLook();
}
