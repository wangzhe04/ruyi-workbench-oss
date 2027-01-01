'use strict';

// What a component says about itself, in sentences for the settings page (155 号文 §4.3). The server reads the registration
// (03c ComponentRules) and sends the result with /api/status; nothing is decided here. Pure functions, no DOM.
const WITHHELD = Object.freeze({ privacy: 'settings.toolbox.withheld.privacy',
  place: 'settings.toolbox.withheld.place', declaration: 'settings.toolbox.withheld.declaration' });

// Which of the two has to be updated first. null when they fit.
export function componentUpdateText(component, t) {
  const update = component?.update;
  if (!update) return null;
  if (update.first === 'component') return t('settings.toolbox.update.component');
  return update.needs ? t('settings.toolbox.update.workbench', { needs: update.needs, have: update.have }) : t('settings.toolbox.update.workbenchNewer', { have: update.have });
}

// Chinese sentences follow each other without a space.
const sentences = parts => parts.reduce((all, part) => all + (/[。！？]$/.test(all) ? '' : ' ') + part);
const listed = rows => [...new Set(rows.map(row => row.name + ' (' + row.licence + ')'))];

// All sentences below the name of one component: why it is not offered, what it does with the words of the user, licences.
export function componentLines(component, t) {
  const lines = [], rules = component?.rules;
  if (component?.withheld) lines.push(componentUpdateText(component, t) || t(WITHHELD[component.withheld] || WITHHELD.declaration));
  if (!rules) return lines;
  const words = !rules.stated?.storesText ? 'settings.toolbox.rules.wordsUnknown' : rules.storesText ? 'settings.toolbox.rules.wordsKept' : 'settings.toolbox.rules.wordsNotKept';
  const sends = rules.known ? 'settings.toolbox.rules.sendsKnown' : !rules.stated?.sendsOut ? 'settings.toolbox.rules.sendsUnknown' : rules.sendsOut ? 'settings.toolbox.rules.sendsYes' : 'settings.toolbox.rules.sendsNo';
  lines.push(sentences([t(words), t(sends)]));
  if (rules.sendsOut && (component.provides || []).some(type => type === 'asr' || type === 'asr-stream')) lines.push(t('settings.toolbox.rules.noRecordings'));
  if (unsaid(component)) lines.push(t('settings.toolbox.rules.updateToListen'));
  const { code = [], libraries = [], weights = [] } = rules.licences || {};
  if (!code.length) lines.push(t('settings.toolbox.rules.licenceUnknown'));
  else {
    lines.push(sentences([t('settings.toolbox.rules.licenceCode', { licences: listed(code).join(', ') }),
      ...(libraries.length ? [t('settings.toolbox.rules.licenceLibraries', { count: libraries.length })] : []),
      ...(weights.length ? [t('settings.toolbox.rules.licenceWeights', { licences: listed(weights).join(', ') })] : [])]));
  }
  if (rules.faults?.length) lines.push(t('settings.toolbox.rules.faults', { fields: rules.faults.join(', ') }));
  return lines;
}

// A recognizer that was registered before components had to say whether anything leaves this computer. It counts as one that may send (03c), so the microphone that
// stays open is not for it; updating it once cures that. null: there is none.
const unsaid = component => (component?.provides || []).includes('asr') && component.rules?.sendsOut !== false && component.rules?.stated?.sendsOut === false;
export const oldRecognizer = components => (components || []).find(one => one.kind === 'service' && one.enabled !== false && !one.withheld && unsaid(one)) || null;

// Why it does not run (04f-toolbox-services). The words of the machine come apart, for whoever has to look closer.
const FAILED = Object.freeze({ 'no-free-port': 'noFreePort', 'port-taken': 'portTaken', 'health-timeout': 'healthTimeout' });
export function componentFailure(component, t) {
  const code = String(component?.error || '');
  if (!code) return null;
  return { text: t('settings.toolbox.failed.' + (FAILED[code] || (/^exit\b/.test(code) ? 'exit' : 'start'))), detail: [code, component.stderrTail].filter(Boolean).join('\n') };
}

// What this browser remembers as said. A component that worked and now waits for an update is news again.
export const componentNewsMark = component => component.id + (component.withheld === 'version' ? ':' + (component.update?.first || '') + ':' + (component.update?.needs || '') : '');

// The one sentence when a component is seen for the first time, or when it starts to wait.
export function componentNews(component, name, t) {
  const update = component?.withheld === 'version' ? componentUpdateText(component, t) : null;
  return update ? { text: t('settings.toolbox.discoveredWaiting', { name, reason: update }), kind: 'warn' } : { text: t('settings.toolbox.discovered', { name }), kind: 'ok' };
}
