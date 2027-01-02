#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面6 in a real browser, beside next-look-talk.browser: what is pressed in the two menus, and what somebody is told before and after.
//   K real keys: Enter presses the button on which one stands, not the first line of the menu; every button in and below the box shows where the keyboard is
//   N "new tasks, too" changes threads without a level of their own: it says so; pressing the line with the tick changes nothing
//   C a thread of Claude Code at the level where it asks nobody; a new installation without any service
//   S one level, one name: below the box, on the steward's page, in Settings; the old page keeps its names
//   M the model of the steward stands under his box, with its service, and is chosen there
//   R how much room is left is said only when it is known
//   A what another window changes is said here at once; a thread that goes back to a wider default is asked about first; the steward told to leave a thread alone is not spoken of
//   W what one has written stays in the box when the steward is asked to keep an eye on the thread
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { openNextLookPage, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK MENUS BROWSER');
const { ok } = t;

(async () => {
  let fx = null;
  try {
    const sent = [];
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-look-menus-', config: { newLook: true, permissionMode: 'default' },
      observeRequest: body => { if (body.stream) sent.push(body.reasoning_effort ?? 'omitted'); } });
    fx = page.fx; const { ids, press, wait } = page, on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id); ${body} })()`);
    const go = async title => { await press(title); await fx.waitForEval(`window.state.currentSession?.id === '${ids[title]}' || null`, 200); await sleep(300); };
    const open = async kind => { await fx.evaluate(`document.querySelector('.look-say [data-chip="${kind}"]').click(), true`); await fx.waitForEval(`document.querySelector('.look-say [data-kind="${kind}"]:not([hidden])') ? 1 : null`, 60); };
    const menu = kind => on(`return document.querySelector('.look-say [data-kind="${kind}"]').innerText.replace(/\\s+/g, ' ')`), says = kind => on(`return document.querySelector('.look-say [data-chip="${kind}"]').innerText.trim()`);
    const thread = async title => (await fx.request('GET', '/api/sessions/' + ids[title]))?.json?.session || {}, config = async () => (await fx.request('GET', '/api/status'))?.json?.config || {};
    const level = async title => (await thread(title)).permissionMode || '', toasts = () => on(`return [...document.querySelectorAll('.toast')].map(node => node.innerText).join(' | ')`);
    // With real keys to the button that says these words, then Enter.
    const reach = async (words, back = false) => { for (let i = 0; i < 24; i++) { if (await on(`return document.activeElement.innerText?.trim() === ${JSON.stringify(words)}`)) return true; await fx.tab(back); await sleep(20); } return false; };
    await fx.setLens('classic'); await fx.resize(1440, 900); await fx.reload(); await sleep(1200);

    /* ═════ K the keyboard ═════ */
    await go('旧事一'); const route = JSON.stringify((await thread('旧事一')).engineRoute || null);
    await open('model'); const there = await reach('High');
    await fx.key('ArrowLeft', { keyCode: 37 });
    ok(await on(`return document.activeElement.dataset.level === 'low' && document.activeElement.getAttribute('aria-pressed') === 'false'`), 'K0 arrows move focus without changing the effort');
    await fx.key('ArrowRight', { keyCode: 39 }); await fx.enter();
    const thought = await wait(async () => (await thread('旧事一')).threadEffort === 'high', 50); await sleep(300);
    ok(there && thought && JSON.stringify((await thread('旧事一')).engineRoute || null) === route, `K1 Enter on High: it thinks longer, and the thread keeps its model (${JSON.stringify((await thread('旧事一')).engineRoute || null)})`);
    ok(await on(`return document.activeElement.dataset.level === 'high' && document.activeElement.getAttribute('aria-pressed') === 'true'`), 'K1a the selected button keeps the keyboard');
    const create = async () => (await fx.request('POST', '/api/sessions', { title: '新任务', cwd: fx.work })).json.session;
    const next = await create();
    ok(next.threadEffort === 'high' && (await thread('旧事二')).threadEffort === undefined && !(await config()).providers[0].reasoningEffort, 'K1b new tasks inherit the choice, existing threads and the service stay as they were');
    await fx.escape(); await on(`window.tidied = 0; $('compactBtn').addEventListener('click', event => { window.tidied++; event.stopImmediatePropagation(); }, { capture: true }); return 1`);
    await open('model'); const tidy = await reach(zh['look.room.tidy']); await fx.enter(); await sleep(400);
    ok(tidy && await on(`return window.tidied === 1 && document.querySelector('.look-say [data-kind="model"]').hidden`) && JSON.stringify((await thread('旧事一')).engineRoute || null) === route, 'K2 Enter on 整理一下: it tidies up, once, and nothing else has changed');
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'acceptEdits' }); await go('旧事二'); await go('旧事一');
    await open('permission'); const too = await reach(zh['look.rights.everywhere']); await fx.enter(); await sleep(300);
    ok(too && await level('旧事一') === 'acceptEdits' && (await config()).permissionMode === 'default' && (await menu('permission')).includes(zh['look.rights.everywhere.also']) && await on(`return document.activeElement.dataset.confirm === 'cancel'`), `K3 Enter on 新任务也这样…: it asks first, and says that threads without a level of their own change with it (${await level('旧事一')})`);
    await fx.enter(); await sleep(200); ok((await config()).permissionMode === 'default' && await on(`return document.querySelector('.look-say [data-kind="permission"]').hidden`), 'K3b Enter again is the careful answer: nothing has changed');
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'auto', confirm: true }); await go('旧事二'); await go('旧事一');
    await open('permission'); const change = await reach(zh['look.rights.change']); await fx.enter(); await sleep(500);
    const field = await on(`const node = document.activeElement, r = node.getBoundingClientRect(); return { id: node.id, seen: node.checkVisibility() && r.top >= 0 && r.bottom <= innerHeight }`);
    ok(change && field.id === 'cfgStewardExemptDelegation' && field.seen && await level('旧事一') === 'auto', `K4 Enter on 去改: Settings open at the switch itself, and the level is what it was (${JSON.stringify(field)})`);
    await on(`$('closeSettingsBtn')?.click(); return 1`); await fx.escape(); await sleep(300);
    // Where the keyboard is: a ring on every button in the box and below it, here and at the steward.
    const ringed = async (from, count) => { await on(`${from}.focus(); return 1`); await fx.cdp.send('Input.insertText', { text: '写好了' }); await fx.tab(true); const bare = [], seen = []; for (let i = 0; i < count; i++) { await sleep(180); const now = await on(`const node = document.activeElement, c = getComputedStyle(node); return { name: node.id || node.dataset.chip || node.className, button: node.tagName === 'BUTTON', ring: c.boxShadow.split('rgb').length > 2 || c.outlineStyle !== 'none' }`); if (now.button) { seen.push(now.name); if (!now.ring) bare.push(now.name); } await fx.tab(); } return { bare, seen }; };
    const here = await ringed(`$('promptInput')`, 6);
    ok(!here.bare.length && ['composerMoreBtn', 'sendBtn', 'model', 'permission'].every(name => here.seen.includes(name)), `K5 reached with Tab, every button in the box and below it shows a ring (${JSON.stringify(here)})`);
    await on(`$('promptInput').value = ''; $('promptInput').dispatchEvent(new Event('input', { bubbles: true })); $('lookResultBtn').click(); return 1`); await sleep(300);
    await on(`$('toolPane').querySelector('.look-side-more').focus(); return 1`); await fx.enter();
    await fx.waitForEval("document.activeElement.matches('.look-links button:first-child')", 60);
    await fx.tab(); await fx.enter();
    ok(await fx.waitForEval("document.activeElement.matches('.look-back') && document.getElementById('tab-artifacts').checkVisibility()", 60), 'K6a More opens the original gallery with the keyboard');
    const tabs = await on(`$('toolPane').querySelector('.tool-tabs button:not(.active)'); return 1`) && await (async () => { await fx.tab(); await on(`[...$('toolPane').querySelectorAll('.tool-tabs button')].find(node => node.checkVisibility()).focus(); return 1`); await sleep(180); return on(`return getComputedStyle(document.activeElement).boxShadow !== 'none'`); })();
    ok(tabs, 'K6 and so do the words above the results'); await on(`$('lookShutBtn').click(); return 1`);

    /* ═════ N what else changes ═════ */
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'default' }); await go('旧事二'); const before = await says('permission'); await go('旧事一');
    await open('permission'); await fx.evaluate(`document.querySelector('.look-say [data-permission-mode="bypass"]').click(), true`); await sleep(100);
    ok((await menu('permission')).includes(zh['look.rights.bypass.ask.plain']) && (await menu('permission')).includes('改成「什么都不问」？'), 'N1 before the widest right it is said what cannot be taken back');
    await fx.evaluate(`document.querySelector('.look-say [data-confirm="ok"]').click(), true`); await wait(async () => await level('旧事一') === 'bypass'); await sleep(300);
    await open('permission'); await fx.evaluate(`[...document.querySelectorAll('.look-say .look-act')].find(node => node.textContent === ${JSON.stringify(zh['look.rights.everywhere'])}).click(), true`); await sleep(100); const asked = await menu('permission');
    await fx.evaluate(`document.querySelector('.look-say [data-confirm="ok"]').click(), true`); await wait(async () => (await config()).permissionMode === 'bypass'); await sleep(300); const told = await toasts(); await go('旧事二');
    ok(before === zh['look.rights.default'] && await says('permission') === zh['look.rights.bypass.you'] && await level('旧事二') === '' && asked.includes(zh['look.rights.everywhere.also']) && told.includes(zh['look.rights.everywhereDone']), `N2 another thread nobody touched has changed with it: the question said so before, the note afterwards (${before} → ${await says('permission')}; ${told})`);
    await fx.setLens('steward'); await sleep(400); const shieldNow = await on(`return $('stewardShieldBtn').innerText.trim()`); await fx.setLens('classic');
    ok(shieldNow === zh['look.rights.bypass'], `N2b and the steward's page says it at once: new tasks begin with this level (${shieldNow})`);

    /* ═════ M the steward's own model ═════ */
    const [first] = (await config()).providers, twin = { ...first, id: 'twin', baseUrl: first.baseUrl.replace('127.0.0.1', 'localhost'), apiKey: 'sk-twin', models: first.models };
    await fx.request('POST', '/api/config', { providers: [first, twin] }); await fx.reload(); await sleep(800); await fx.setLens('steward'); await sleep(500);
    const pickOf = () => on(`const pick = document.querySelector('.look-words .look-model-pick'), list = pick.querySelector('select'), line = document.querySelector('.look-words').getBoundingClientRect(), box = pick.getBoundingClientRect();
      return { says: pick.querySelector('.look-model-words').innerText, whole: pick.title, chosen: list.selectedOptions[0].textContent, rows: [...list.options].map(one => one.textContent), name: list.getAttribute('aria-label'), fits: box.right <= line.right + 1 && box.height >= 24,
        hit: document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === list }`);
    const usual = await pickOf(), hosts = ['127.0.0.1', 'localhost'].map(host => `${first.label} (${new URL(first.baseUrl.replace('127.0.0.1', host)).host})`);
    ok(usual.hit && usual.fits && usual.name === zh['settings.steward.model'] && usual.whole.includes(hosts[0]) && usual.chosen.startsWith(zh['models.background.same']) && hosts.every(host => usual.rows.some(row => row.includes(host))), `M1 his model stands under his box with its service, two of one name told apart by the host (${JSON.stringify(usual)})`);
    await on(`const list = document.querySelector('.look-model-pick select'); list.focus(); list.value = [...list.options].find(one => one.textContent.includes(${JSON.stringify(hosts[1])})).value; list.dispatchEvent(new Event('change', { bubbles: true })); return 1`);
    await wait(async () => (await config()).stewardProviderId === 'twin'); await sleep(200); const other = await pickOf();
    const inSettings = await on(`$('openSettingsBtn').click(); const says = $('cfgStewardProviderId').value + ' ' + $('cfgStewardModel').value; document.querySelector('#settingsModal [data-close-modal]').click(); return says`);
    ok((await config()).stewardProviderId === 'twin' && (await config()).stewardModel && other.whole.includes(hosts[1]) && inSettings === 'twin ' + (await config()).stewardModel, `M2 chosen there: saved with its service, and Settings say the same (${other.says} / ${other.whole} / ${inSettings})`);
    await fx.resize(390, 800); await sleep(300); const small = await pickOf(); await fx.resize(1440, 900);
    ok(small.fits && await on(`return document.documentElement.scrollWidth <= innerWidth`), 'M3 it fits beside what new tasks may do, also in a window as narrow as a phone');
    await fx.request('POST', '/api/config', { providers: [first], stewardProviderId: '', stewardModel: '' }); await fx.setLens('classic');
    await fx.request('POST', '/api/config', { permissionMode: 'auto', confirm: true }); await fx.reload(); await sleep(1000); await go('旧事二');
    await open('permission'); const table = await menu('permission'); await fx.evaluate(`document.querySelector('.look-say [aria-checked="true"]').click(), true`); await sleep(500);
    ok(table.includes(zh['look.rights.waits']) && table.includes(zh['look.rights.waits.note']) && await level('旧事二') === '' && !(await toasts()) && await on(`return document.querySelector('.look-say [data-kind="permission"]').hidden`), `N3 the line with the tick is pressed: the menu shuts, nothing is saved, no error (${await toasts()})`);

    /* ═════ A another window ═════ (its changes come over the wire; nobody opens another thread or loads the page again) */
    const until = async (kind, words) => Boolean(await wait(async () => (await says(kind)).includes(words), 60)), line = words => fx.evaluate(`[...document.querySelectorAll('.look-say .look-act')].find(node => node.textContent.startsWith(${JSON.stringify(words)})).click(), true`), follow = level => zh['look.rights.follow'].replace('{{level}}', zh[`look.rights.${level}`]);
    await go('旧事一'); await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'default' }); const mine = await until('permission', zh['look.rights.default']);
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: null, confirm: true }); const back = await until('permission', zh['look.rights.auto.you']); await fx.request('POST', '/api/config', { permissionMode: 'bypass', confirm: true }); const wide = await until('permission', zh['look.rights.bypass.you']);
    ok(mine && back && wide, `A1 a level given elsewhere, taken back elsewhere, another default: the sentence follows each (${mine}, ${back}, ${wide})`);
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'default' }); await until('permission', zh['look.rights.default']); await open('permission'); await line(follow('bypass')); await sleep(100);
    const goes = await menu('permission'), careful = await on(`return document.activeElement.dataset.confirm === 'cancel'`); ok(goes.includes(zh['look.rights.askFollow'].replace('{{level}}', zh['look.rights.bypass'])) && goes.includes(zh['look.rights.bypass.ask.plain']) && careful && await level('旧事一') === 'default', `A2 back to a default that never asks: it is asked about, by its name, and nothing has changed yet (${goes.slice(0, 40)})`);
    await fx.evaluate(`document.querySelector('.look-say [data-confirm="ok"]').click(), true`); ok(await wait(async () => await level('旧事一') === '') && await until('permission', zh['look.rights.bypass.you']), 'A2b after the yes it follows');
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'auto', confirm: true }); await until('permission', zh['look.rights.auto.you']); await open('permission'); const nods = await menu('permission'); await fx.escape();
    const watch = async want => { await on(`$('threadNameBtn').click(); return 1`); await sleep(150); await on(`if ($('threadStewardWatch').checked !== ${want}) $('threadStewardWatch').click(); return 1`); await wait(async () => (await thread('旧事一')).stewardWatch === want); await sleep(300); await fx.escape(); }; await watch(true); await watch(false); await open('permission'); const alone = await menu('permission'); await fx.escape();
    ok(nods.includes(zh['look.rights.nods.what']) && !alone.includes(zh['look.rights.nods.what']) && alone.includes(zh['look.rights.waits.all']), 'A3 the steward is told to leave the thread alone: the menu does not say any longer that he says yes');
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { permissionMode: 'default' }); await fx.request('POST', '/api/config', { permissionMode: 'auto', confirm: true }); await until('permission', zh['look.rights.default']);

    /* Exact levels, another window and the actual request on each thread. */
    await open('model');
    ok(await on(`const group = document.querySelector('.look-levels'), tick = group.querySelector('[aria-pressed=true] .look-picked'); return tick?.checkVisibility() && group.getAttribute('aria-label') === document.querySelector('.look-thinking').innerText.trim()`), 'E1 the active level has a visible mark and the group has a name');
    const exact = await on(`const menu = document.querySelector('.look-say [data-kind="model"]'), pressed = menu.querySelector('[data-level][aria-pressed="true"]').dataset.level; $('promptInput').focus(); return pressed`);
    await fx.request('PATCH', '/api/sessions/' + ids['旧事一'], { threadEffort: 'minimal' });
    ok(exact === 'high' && await until('model', ' · Minimal') && await on(`return document.querySelector('.look-say [data-kind="model"]').hidden`), 'E1 a level this service does not list, chosen elsewhere: it is kept and said by its name');
    await open('model'); ok(await on(`return [...document.querySelectorAll('.look-levels [data-level]')].map(node => node.innerText + (node.getAttribute('aria-pressed') === 'true' ? '*' : '')).join()`) === 'Minimal*,Low,High,Max', `E1a and it stands among the others (${await on(`return [...document.querySelectorAll('.look-levels [data-level]')].map(node => node.innerText + node.getAttribute('aria-pressed')).join()`)})`); await fx.escape();
    const ask = async sessionId => {
      sent.length = 0;
      await fx.request('POST', '/api/chat/stream', { sessionId, message: '说一句', cwd: fx.work }, 60000);
      return sent[0];
    };
    ok(await ask(ids['旧事一']) === 'minimal' && await ask(next.id) === 'high', 'E2 the same service receives two different efforts');
    const address = '/api/sessions/' + ids['旧事一'];
    const service = reasoningEffort => fx.request('POST', '/api/config', { providerChange: { id: 'fake', fields: { reasoningEffort } } });
    await service('medium');
    const follows = [await ask(ids['旧事二']), await ask(next.id)]; ok(follows.join() === 'medium,high', `E2a old threads still follow their service, inherited choices stay put (${follows})`);
    await go('旧事二'); await open('model'); await service('low');
    ok(await until('model', ' · Low') && await on(`return document.querySelector('.look-say [data-kind="model"]').hidden`),
      'E2b a service change in another window closes the stale menu and updates a thread following that service');
    const previousModel = (await config()).providers.find(one => one.id === 'fake').model;
    const changeModel = model => fx.request('POST', '/api/config', { providerChange: { id: 'fake', fields: { model } } });
    await fx.request('PATCH', '/api/sessions/' + ids['旧事二'], { engineRoute: { engine: 'openai', providerId: 'fake', model: '' }, engineRouteScope: 'thread' });
    await fx.waitForEval(`window.state.currentSession?.engineRoute?.model === '' || null`, 60);
    await changeModel('updated-model');
    ok(await until('model', 'updated-model') && (await thread('旧事二')).engineRoute.model === '', 'E2c a new service model reaches a following thread without pinning it');
    await changeModel(previousModel);
    await service('medium'); await go('旧事一');
    await fx.request('PATCH', address, { threadEffort: '' });
    ok(await wait(async () => !(await says('model')).includes(' · '), 60) && (await create()).threadEffort === '' && await ask(ids['旧事一']) === 'omitted', `E3 the explicit default arrives from another window and omits the parameter (${await says('model')}; ${sent.join()})`);
    const bad = await fx.request('PATCH', address, { threadEffort: 'fast' });
    ok(bad.status === 400 && (await fx.request('GET', address + '?view=head')).json.session.threadEffort === '' &&
      (await create()).threadEffort === '', 'E4 a bad level cannot replace the explicit default in the head or in a new task');
    const mixed = await fx.request('PATCH', address, { threadEffort: 'max', permissionMode: 'acceptEdits' });
    ok(mixed.status === 400 && mixed.json.error.code === 'session.effort_with_rights' && await level('旧事一') === 'default' &&
      (await thread('旧事一')).threadEffort === '', 'E4a a combined save changes neither permissions nor effort');
    await fx.request('PATCH', address, { threadEffort: 'high' });
    await fx.request('POST', '/api/config', { newLook: false });
    ok((await create()).threadEffort === undefined && await ask(ids['旧事一']) === 'medium', 'O2 the classic look follows the service again');
    const stale = await fx.request('PATCH', address, { threadEffort: 'low' });
    ok(stale.status === 409 && stale.json.error.code === 'session.effort_unavailable' && (await thread('旧事一')).threadEffort === 'high',
      'O2a a menu left open in another window cannot change the saved choice after switching back');
    await service('');
    await fx.request('POST', '/api/config', { newLook: true });
    await fx.waitForEval(`document.querySelector('.look-say [data-chip="model"]') ? 1 : null`, 100);
    ok(await until('model', ' · High') && await ask(ids['旧事一']) === 'high', 'O2b the saved choice returns with the new look');

    /* ═════ S one name for one level ═════ */
    await fx.setLens('steward'); await sleep(500);
    const shield = await on(`$('stewardShieldBtn').click(); const list = [...document.querySelectorAll('#stewardShieldMenu .steward-shield-option-label')].map(node => node.textContent), all = $('stewardShieldMenu').innerText; return { says: $('stewardShieldBtn').innerText.trim(), list, all }`); await fx.escape();
    const names = ['default', 'acceptEdits', 'plan', 'auto', 'bypass'].map(mode => zh[`look.rights.${mode}`]);
    ok(shield.says === zh['look.rights.auto'] && shield.list.join() === names.join() && shield.all.includes(zh['look.rights.everywhere.also']), `S1 the steward's page calls the levels what the workbench calls them, and says whom a change reaches (${shield.says}: ${shield.list})`);
    await on(`$('stewardShieldBtn').click(); document.querySelector('#stewardShieldMenu [aria-checked="true"]').click(); return 1`); await sleep(200);
    ok(await on(`return $('stewardShieldMenu').hidden`) && (await config()).permissionMode === 'auto', 'S1b there, too, the line one is on already asks nothing');
    ok((await on(`return [...$('cfgStewardDefaultPermission').options].map(node => node.textContent).join()`)) === names.join() && !/智能自动|全自动|只做计划/.test(await on(`return $('settingsModal').textContent`)), 'S2 Settings, too');
    const his = await (async () => { await on(`$('stewardComposerInput').value = ''; return 1`); return ringed(`$('stewardComposerInput')`, 6); })(); ok(!his.bare.length && his.seen.includes('stewardComposerSend'), `S3 and his button to send shows where the keyboard is (${JSON.stringify(his)})`);

    /* ═════ C Claude Code ═════ */
    await fx.setLens('classic'); await fx.request('PATCH', '/api/sessions/' + ids['旧事二'], { engineRoute: { engine: 'agent', agentCliType: 'claude', model: '' }, engineRouteScope: 'thread' }); await go('旧事一'); await go('旧事二');
    const cli = await says('permission'); await open('permission'); const cliMenu = await menu('permission'); await fx.escape();
    ok(cli === zh['look.rights.auto.self'] && cliMenu.includes(zh['look.rights.auto.self.what']) && ['look.rights.waits', 'look.rights.nods', 'look.rights.nodsOn', 'look.rights.auto'].every(key => !cliMenu.includes(zh[key])), `C1 Claude Code asks nobody at this level: the sentence and the menu say so (${cli})`);
    await fx.request('POST', '/api/config', { useClaudeCode: false, permissionMode: 'default' });
    await fx.reload();
    await fx.waitForEval(`window.state.sessions.some(row => row.id === '${ids['旧事二']}' && row.usesClaudeCode) && document.querySelector('#railList li[data-session-id="${ids['旧事一']}"]') ? 1 : null`, 200);
    await go('旧事一'); await fx.setLens('steward');
    const warning = await on(`$('stewardShieldBtn').click(); const menu = $('stewardShieldMenu'), note = menu.innerText; menu.querySelector('[data-permission-mode="auto"]').click(); return [note, menu.innerText]`);
    ok((await config()).useClaudeCode === false && warning[0].includes(zh['look.rights.everywhere.cli']) && warning[1].includes(zh['look.rights.everywhere.self']), 'C1a global permissions still explain the hidden Claude Code thread');
    await fx.escape(); await fx.request('POST', '/api/config', { permissionMode: 'auto', confirm: true });
    const providers = (await config()).providers; await fx.request('POST', '/api/config', { providers: [], activeProvider: 'claude-cli', agentCliType: 'claude' }); await fx.reload(); await sleep(1000); await fx.setLens('steward'); await sleep(400);
    const fresh = await on(`$('stewardShieldBtn').click(); const all = $('stewardShieldMenu').innerText; return { says: $('stewardShieldBtn').innerText.trim(), all }`); await fx.escape();
    ok(fresh.says === zh['look.rights.auto.self'] && fresh.all.includes(zh['look.rights.auto.self.hint']) && !fresh.all.includes(zh['look.rights.auto.hint']), `C2 a new installation, whose tasks go to Claude Code: his page says the same (${fresh.says})`);
    await fx.request('POST', '/api/config', { providers: providers.map(one => ({ ...one, apiKey: undefined })), activeProvider: providers[0].id });

    /* how much room is left, when nobody knows it: the last answer came from another model */
    await fx.setLens('classic'); await fx.reload(); await sleep(1000); await go('独自一条'); await open('model'); const knew = await menu('model'); await fx.escape();
    await fx.request('PATCH', '/api/sessions/' + ids['独自一条'], { engineRoute: { engine: 'openai', providerId: providers[0].id, model: 'second-model' }, engineRouteScope: 'thread' }); await go('旧事一'); await go('独自一条'); await open('model'); const knows = await menu('model'); await fx.escape();
    ok(knew.includes(zh['look.room.wide']) && knows.includes(zh['look.room.unknown']) && !knows.includes(zh['look.room.wide']), 'R1 after the model was changed nobody knows how full the talk is: it does not say that it is roomy');

    /* ═════ W the words in the box ═════ */
    await fx.setLens('classic'); await fx.reload(); await sleep(1000); await go('旧事一'); const eye = async want => { await on(`$('threadNameBtn').click(); return 1`); await sleep(150); if (await on(`return $('threadStewardWatch').checked`) !== want) await on(`$('threadStewardWatch').click(); return 1`); await wait(async () => (await thread('旧事一')).stewardWatch === want); await sleep(300); await fx.escape(); };
    await eye(false); await on(`$('promptInput').focus(); return 1`); await fx.cdp.send('Input.insertText', { text: '写到一半的话' }); await eye(true);
    ok(await on(`return $('promptInput').value`) === '写到一半的话' && !JSON.stringify(await thread('旧事一')).includes('写到一半的话'), 'W1 the steward keeps an eye on it, and what one has written stays where it is');

    /* the page of today */
    await fx.request('POST', '/api/config', { newLook: false }); await fx.reload(); await sleep(1000);
    const old = await on(`$('stewardShieldBtn').click(); const list = [...document.querySelectorAll('#stewardShieldMenu .steward-shield-option-label')].map(node => node.textContent).join(), more = $('stewardShieldMenu').querySelectorAll('.look-note').length; return { look: document.documentElement.getAttribute('data-look'), list, more }`);
    ok(old.look === null && !old.more && old.list === ['default', 'acceptEdits', 'plan', 'auto', 'bypass'].map(mode => zh[`stewardShell.permission.${mode}.label`]).join(), `O1 the page of today keeps its names and its menu (${old.list})`);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
