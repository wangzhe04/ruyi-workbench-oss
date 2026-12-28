'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { fileBasename } from './util.js';
import { healthSummaryText } from './health-i18n.js';
import { permissionLabelKey, resolveEngineRoute, saidForGood, together } from './steward-chips.js';

// Only saved choices belong here. In particular the engine for a new thread can be the last one used,
// the provider editor can hold an entirely different list and a daily limit is counted per currency.
export function settingsLines(config, status, { t, tCount, notification, backup }) {
  const c = config || {}, route = resolveEngineRoute(null, c);
  const provider = c.providers?.find(item => item.id === route.providerId);
  const service = route.engine === 'agent' ? agentCliMeta(route.agentCliType).label : provider?.label || provider?.id;
  const permission = permissionLabelKey(c.permissionMode, route);
  const wait = ms => ms === 0 ? t('settings.security.wait.none') : ms % 60000
    ? tCount('settings.security.wait.seconds', Math.round(ms / 1000)) : tCount('settings.security.wait.minutes', ms / 60000);
  const root = c.defaultWorkspace || c.workspaces?.[0]?.path;
  const folder = fileBasename(root);
  const locale = { 'zh-CN': 'settings.language.zhCN', 'en-US': 'settings.language.enUS', auto: 'settings.language.auto' }[c.locale];
  const loading = t('common.loading');
  return {
    services: !Array.isArray(c.providers) ? loading : !service ? t('modelChoice.noneShort')
      : t('look.settings.engine', { model: [service, route.model !== service && route.model].filter(Boolean).join(' · ') }),
    ask: !permission ? c.permissionMode ? t('settings.steward.permissionSaved', { value: c.permissionMode }) : loading : together([
      t('look.settings.level', { level: t(permission) }),
      Number.isFinite(c.permissionTimeoutMs) && t('look.settings.wait', { time: wait(c.permissionTimeoutMs) }),
      saidForGood(c, route) && t('look.rights.waived'),
    ]),
    steward: typeof c.stewardEnabledV1 !== 'boolean' ? loading : !c.stewardEnabledV1 ? t('look.settings.off')
      : t(c.stewardExemptDelegationV1 === false ? 'look.settings.on' : 'look.settings.delegate'),
    cost: !Number.isFinite(c.stewardMaxCostPerDay) ? loading : c.stewardMaxCostPerDay > 0
      ? t('look.settings.cap', { amount: c.stewardMaxCostPerDay }) : t('look.settings.noCap'),
    reminders: notification || loading,
    style: c.outputStyle ? t(c.outputStyle === 'concise' ? 'settings.outputStyle.concise' : 'settings.outputStyle.detailed') : loading,
    folders: !Array.isArray(c.workspaces) ? loading : !folder ? t('settings.workspacePerm.empty')
      : together([t('look.settings.default', { folder }), c.workspaces.length > 1 && tCount('look.settings.more', c.workspaces.length - 1)]),
    privacy: c.privacyPolicyRecoveryRequiredV1 ? t('privacy.indicatorPaused') : c.privacyModeV1
      ? t('look.settings.protect', { level: t('privacy.level.' + c.privacyModeV1) }) : t('privacy.pill.unknown'),
    appearance: c.theme && locale ? t('look.settings.display', { theme: t('settings.catalog.theme.' + c.theme), language: t(locale) }) : loading,
    backup: backup || loading,
    update: status?.version ? together([t('look.settings.version', { version: status.version }), healthSummaryText(status.health || [], t)?.text]) : loading,
  };
}
