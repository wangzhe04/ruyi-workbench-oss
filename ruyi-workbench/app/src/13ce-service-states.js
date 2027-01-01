// 13ce-service-states.js - 4.0: how each model service did the last time it was asked, for the line of a service in the settings ("works" / "trouble").
//
// Nobody asks a service for this. Three things tell it: the end of a turn that it answered (10b), "test the connection" (13bv) and a change of its
// settings (01), after which what was known of the old address or key is forgotten. A service nobody has heard of has no word.
// data/service-states.json holds the id of the service, yes or no, the class of the failure with the number of the HTTP answer, and the time.
// Nothing refers to this module; it fills ServiceStateHooks (00-boot).
const ServiceStates = (() => {
  // Failures of the service itself. A tool, a plan or a question that the model declined say nothing about it.
  const FAULTS = new Set(['provider_misconfigured', 'provider_error', 'provider_no_credit', 'network_down', 'rate_limited']);
  const KEEP_MS = 60 * 60000;   // the same answer again is written down once an hour at most
  const ID = /^[^\u0000-\u001f]{1,120}$/;
  const row = value => value && typeof value === 'object' && typeof value.ok === 'boolean' ? { ok: value.ok, at: String(value.at || '').slice(0, 40),
    ...(!value.ok && FAULTS.has(value.errorClass) ? { errorClass: value.errorClass } : {}), ...(!value.ok && Number.isInteger(value.status) && value.status > 99 && value.status < 600 ? { status: value.status } : {}) } : null;
  const store = DurableJsonStore.create({
    id: 'service-states', file: () => path.join(paths.data, 'service-states.json'), schemaVersion: 1, quarantine: false,   // damaged: nothing is known
    defaultValue: () => ({ schema: 1, services: {} }),
    sanitize: value => ({ schema: 1, services: Object.fromEntries(Object.entries(Object(value?.services)).filter(([id]) => ID.test(id)).map(([id, one]) => [id, row(one)]).filter(([, one]) => one)) }),
    capacity: [{ path: 'services', max: 200 }],
  });
  // Held by another program for a moment: the store gives an empty one that is not its own. Nothing is written over the file then.
  const write = (from, services) => (store.readSync() === from ? store.write({ schema: 1, services }) : Promise.resolve()).catch(error => logEvent({ kind: 'service_state_not_kept', code: String(error?.code || error?.name || 'error').slice(0, 80) }));
  function told(id, ok, errorClass = '', error = '') {
    if (!id || !ID.test(id) || !ok && !FAULTS.has(errorClass)) return;
    const status = Number(/\bHTTP (\d{3})\b/.exec(String(error || ''))?.[1]), next = row({ ok, at: nowIso(), errorClass, status }), kept = store.readSync(), was = kept.services[id];
    if (was && was.ok === next.ok && was.errorClass === next.errorClass && was.status === next.status && Date.now() - Date.parse(was.at) < KEEP_MS) return;
    return write(kept, { ...kept.services, [id]: next });
  }
  // A person who stopped the turn, a model that declined the question, a loop that was ended and an answer that could not be saved say nothing about
  // the service. Nor does a turn that began before its address or key was changed: it was answered, or not, by what stood there then.
  const changedAt = new Map();   // id -> when what a request is made of was last changed
  function turnEnded(turn, { ok, errorClass, error }) {
    const id = turn.who?.providerId;
    if (turn.stopped || turn.declined || turn.idleMs || ok && errorClass || turn.startedAt <= changedAt.get(id)) return;
    return told(id, ok === true, errorClass, error);
  }

  // What decides whether an answer of before still holds: everything a request is made of, but for the model.
  const asked = service => JSON.stringify([service.baseUrl, service.apiKey, normalizeProviderApiStyle(service.apiStyle), service.connection, service.extraHeaders, service.extraBaseUrls]);
  const drafts = new Map();   // id -> { as, at, ok, errorClass, error }: a test of what is not saved yet. It counts once, with the save
  async function tested(service, result) {
    if (!service?.id || !result || result.code === 'provider.test_needs_model') return;
    const found = { as: asked(service), at: nowIso(), ok: result.ok === true, errorClass: result.errorClass, error: result.detail || result.error };
    const saved = ((await readConfig()).providers || []).find(one => one.id === service.id);
    if (!saved || asked(saved) !== found.as) drafts.set(service.id, found);
    else { drafts.delete(service.id); return told(service.id, found.ok, found.errorClass, found.error); }
  }
  function saved(before, after) {
    const was = new Map((before.providers || []).map(one => [one.id, one])), is = new Map((after.providers || []).map(one => [one.id, one])), kept = store.readSync(), services = { ...kept.services };
    let changed = false;
    for (const [id, old] of was) if (is.has(id) && asked(old) !== asked(is.get(id))) changedAt.set(id, Date.now());
    for (const id of Object.keys(services)) {
      const now = is.get(id), old = was.get(id);
      if (now && (!old || asked(old) === asked(now) && (services[id].ok || old.model === now.model))) continue;
      delete services[id]; changed = true;
    }
    for (const [id, service] of is) {
      const found = drafts.get(id);
      if (!found || found.as !== asked(service) || was.has(id) && asked(was.get(id)) === found.as) continue;
      drafts.delete(id);
      const next = row({ ok: found.ok, at: found.at, errorClass: found.errorClass, status: Number(/\bHTTP (\d{3})\b/.exec(String(found.error || ''))?.[1]) });
      if (next.ok || next.errorClass) { services[id] = next; changed = true; }
    }
    if (changed) return write(kept, services);
  }
  const view = config => { const known = store.readSync().services; return Object.fromEntries((config.providers || []).filter(one => Object.hasOwn(known, one.id)).map(one => [one.id, known[one.id]])); };
  // What is said here is of use, never needed: nothing that goes wrong in it may reach a turn, a test or a save.
  const failed = error => logEvent({ kind: 'service_state_failed', code: String(error?.code || error?.name || 'error').slice(0, 80) });
  const quietly = (work, otherwise) => (...given) => { try { const done = work(...given); return typeof done?.catch === 'function' ? done.catch(failed) : done; } catch (error) { failed(error); return otherwise; } };
  return Object.freeze({ turnEnded: quietly(turnEnded), tested: quietly(tested), saved: quietly(saved), view: quietly(view, {}) });
})();
Object.assign(ServiceStateHooks, ServiceStates);
