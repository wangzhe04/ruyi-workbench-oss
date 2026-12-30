'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { chatProviders, fileBasename } from './util.js';
import { healthSummaryText } from './health-i18n.js';
import { activeCliRoute, judgesItself, permissionLabelKey, resolveEngineRoute, saidForGood, together } from './steward-chips.js';

// Only saved choices belong here. In particular the engine for a new thread can be the last one used,
// the provider editor can hold an entirely different list and a daily limit is counted per currency.
function servicesLine(c, route, t) {
  if (!Array.isArray(c.providers)) return t('common.loading');
  const providers = chatProviders(c);
  const describe = (id, model, program) => {
    const provider = id && providers.find(item => item.id === id);
    const service = program || provider?.label || provider?.id;
    const name = model || provider?.model;
    return service && [service, name !== service && name].filter(Boolean).join(' · ');
  };
  const main = describe(route.providerId, route.model, route.engine === 'agent' && agentCliMeta(route.agentCliType).label);
  const slot = c.stewardThreadModels?.fast;
  const fast = main && c.stewardEnabledV1 && describe(slot?.providerId, slot?.model);
  return together([main ? t('look.settings.engine', { model: main }) : t('modelChoice.noneShort'),
    fast && fast !== main && t('look.settings.fast', { model: fast })]);
}

export function settingsLines(config, status, { t, tCount, getLocale, notification, backup, stopped }) {
  const c = config || {}, route = resolveEngineRoute(null, c);
  const permission = permissionLabelKey(c.permissionMode, route);
  const forwardingOff = activeCliRoute(route) && c.permissionBridge === false && ['default', 'acceptEdits', 'plan'].includes(c.permissionMode);
  const wait = ms => ms % 60000
    ? tCount('settings.security.wait.seconds', Math.round(ms / 1000)) : tCount('settings.security.wait.minutes', ms / 60000);
  const root = c.defaultWorkspace || c.workspaces?.[0]?.path;
  const folder = fileBasename(root);
  const language = c.locale === 'auto' ? getLocale?.() : c.locale;
  const locale = { 'zh-CN': 'settings.language.zhCN', 'en-US': 'settings.language.enUS' }[language];
  const loading = t('common.loading');
  const checks = status?.health;
  const health = healthSummaryText(checks, t)?.text || (Array.isArray(checks) && checks.length && checks.every(item => item?.ok === true) && t('look.settings.healthy'));
  return {
    services: servicesLine(c, route, t),
    ask: forwardingOff ? t('look.settings.forwardingOff') : !permission ? c.permissionMode ? t('settings.steward.permissionSaved', { value: c.permissionMode }) : loading : together([
      t('look.settings.level', { level: t(permission) }),
      c.permissionMode !== 'bypass' && !judgesItself(c.permissionMode, route) && Number.isFinite(c.permissionTimeoutMs) && (c.permissionTimeoutMs === 0
        ? t('settings.security.wait.none') : t('look.settings.wait', { time: wait(c.permissionTimeoutMs) })),
      saidForGood(c, route) && t('look.rights.waived'),
    ]),
    steward: typeof c.stewardEnabledV1 !== 'boolean' ? loading : !c.stewardEnabledV1 ? t('look.settings.off')
      : stopped ? t('settings.steward.stateStopped') : t(c.stewardExemptDelegationV1 === false ? 'look.settings.on' : 'look.settings.delegate'),
    cost: !Number.isFinite(c.stewardMaxCostPerDay) ? loading : together([
      c.stewardMaxCostPerDay > 0 ? t('look.settings.cap', { amount: c.stewardMaxCostPerDay }) : t('look.settings.noCap'),
      c.stewardGlobalMaxCostPerDay > 0 && t('look.settings.totalCap', { amount: c.stewardGlobalMaxCostPerDay }),
      (c.stewardMaxCostPerDay > 0 || c.stewardGlobalMaxCostPerDay > 0) && t('look.settings.counted'),
    ]),
    reminders: notification || loading,
    style: c.outputStyle ? t(c.outputStyle === 'concise' ? 'look.settings.concise' : 'look.settings.detailed') : loading,
    folders: !Array.isArray(c.workspaces) ? loading : !folder ? t('settings.workspacePerm.empty')
      : together([t('look.settings.default', { folder }), c.workspaces.length > 1 && tCount('look.settings.more', c.workspaces.length - 1)]),
    privacy: c.privacyPolicyRecoveryRequiredV1 ? t('privacy.indicatorPaused') : c.privacyModeV1
      ? ['basic', 'off'].includes(c.privacyModeV1) ? t('privacy.levelHelp.' + c.privacyModeV1)
        : t('look.settings.protect', { level: t('privacy.level.' + c.privacyModeV1) }) : t('privacy.pill.unknown'),
    appearance: c.theme && locale ? t('look.settings.display', { theme: t(c.theme === 'system' ? 'look.settings.system' : 'settings.catalog.theme.' + c.theme), language: t(locale) }) : loading,
    backup: backup || loading,
    update: status?.version ? together([status.previewChannel === '4.0' && t('app.badge.preview40'), t('look.settings.version', { version: status.version }), health]) : loading,
  };
}
