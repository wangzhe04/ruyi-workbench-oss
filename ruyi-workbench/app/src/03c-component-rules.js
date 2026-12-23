// What every component says about itself, read in one place (155 号文 §4.3). It says so in its registration; the text for
// authors is "Rules every component states" in docs/architecture/ruyi-hyperlink-components.md (both languages).
//   storesText  does it keep words of the user on the disk of this computer
//   sendsOut    can anything it is given leave this computer
//   needs       {"workbench":"3.2.0","contract":[1,1]}: the oldest workbench, and the HyperLink contracts it can speak
//   licences    [{"part":"code|library|embedded|weights","name":"…","licence":"…"}]
// What is not stated, or not stated properly, counts as the careful answer: it keeps words and may send them. Nobody else
// reads these fields. Who asks: the list of offered components (04), the gate for sound under protection (04f for 03a),
// the settings page (04f statusView). Pure functions without a dependency.
const ComponentRules = (() => {
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const line = (v, max) => typeof v === 'string' ? v.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';
  // A preview of 3.2.0 has what a component needs from 3.2.0, so only the three numbers count.
  const numbers = v => { const m = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:[-+][0-9A-Za-z.+-]{1,40})?$/.exec(typeof v === 'string' ? v.trim() : ''); return m && m.slice(1).map(Number); };
  function older(a, b) {
    const x = numbers(a), y = numbers(b);
    if (!x || !y) return false;
    const at = x.findIndex((n, i) => n !== y[i]);
    return at >= 0 && x[at] < y[at];
  }
  function read(raw) {
    const said = plain(raw) ? raw : {}, faults = [], stated = {};
    const flag = name => {
      if (typeof said[name] === 'boolean') stated[name] = true;
      else { stated[name] = false; if (said[name] !== undefined) faults.push(name); }
      return said[name] !== false;
    };
    const storesText = flag('storesText');
    let sendsOut = flag('sendsOut');
    // A tool that goes online and a component from which nothing leaves cannot both be true.
    if (!sendsOut && plain(said.hyperlink?.tools) && Object.values(said.hyperlink.tools).some(tool => plain(tool) && tool.network === true)) { sendsOut = true; faults.push('sendsOut'); }
    const needs = { workbench: '', contract: null };
    if (said.needs !== undefined && !plain(said.needs)) faults.push('needs');
    if (plain(said.needs)) {
      const { workbench, contract } = said.needs;
      if (numbers(workbench)) needs.workbench = workbench.trim();
      else if (workbench !== undefined) faults.push('needs.workbench');
      if (Array.isArray(contract) && contract.length === 2 && contract.every(n => Number.isInteger(n) && n >= 1 && n <= 999) && contract[0] <= contract[1]) needs.contract = Object.freeze(contract.slice());
      else if (contract !== undefined) faults.push('needs.contract');
    }
    const licences = { code: [], libraries: [], weights: [] };   // the component itself, what it is built from, the model
    if (said.licences !== undefined && !Array.isArray(said.licences)) faults.push('licences');
    for (const row of Array.isArray(said.licences) ? said.licences.slice(0, 64) : []) {
      const name = line(row?.name, 80), licence = line(row?.licence, 160), part = row?.part;
      if (!name || !licence || !['code', 'library', 'embedded', 'weights'].includes(part)) { if (!faults.includes('licences')) faults.push('licences'); continue; }
      licences[part === 'library' || part === 'embedded' ? 'libraries' : part].push(Object.freeze({ name, licence }));
    }
    stated.licences = licences.code.length > 0;
    return Object.freeze({ storesText, sendsOut, stated: Object.freeze(stated), needs: Object.freeze(needs),
      licences: Object.freeze({ code: Object.freeze(licences.code), libraries: Object.freeze(licences.libraries), weights: Object.freeze(licences.weights) }), faults: Object.freeze(faults) });
  }
  // null = they fit. Otherwise which of the two has to be updated first, so the user reads a sentence instead of a failure later.
  // host: {version, contract:[oldest, newest]} of this workbench.
  function update(rules, host) {
    const { workbench, contract } = rules.needs;
    if (workbench && older(host.version, workbench)) return Object.freeze({ first: 'workbench', needs: workbench, have: host.version });
    if (contract && contract[0] > host.contract[1]) return Object.freeze({ first: 'workbench', needs: '', have: host.version });
    if (contract && contract[1] < host.contract[0]) return Object.freeze({ first: 'component', needs: '', have: '' });
    return null;
  }
  return Object.freeze({ read, update, older });
})();
