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
    // A tool that goes online says that something may leave. Together with "nothing leaves" one of the two is wrong.
    if (plain(said.hyperlink?.tools) && Object.values(said.hyperlink.tools).some(tool => plain(tool) && tool.network === true)) { if (!sendsOut) faults.push('sendsOut'); sendsOut = stated.sendsOut = true; }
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
    for (const row of Array.isArray(said.licences) ? said.licences : []) {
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

// Two recognizers of our own toolbox were published (component-manager-v0.1.0) before the statement existed. They answer on
// this computer only and pass nothing on; that was checked in their code. So these two builds are known by their files:
// the list that every installed package carries (files.json: name, bytes and SHA-256 of each file) has the published digest,
// start.py and app/ on the disk are the listed ones with no other file beside them, and the registration starts exactly that.
// NOT compared: the Python and the libraries of the installation (asr-shim takes torch over from an older one, so the list
// cannot name it). What Python has compiled from app/ is removed before a start (clearCache), so that it is made from the
// compared files. This tells the published program from another one and from a changed
// one. It is no protection against somebody who can write into the folders of the user: they could write the statement itself.
// Everything else, later versions too, has to state it.
const PublishedComponents = ((io, p, cryptoApi) => {
  const STAY = Object.freeze({
    'asr-shim': Object.freeze({ '0.2.1': '4e81b4b787a54d46ee5cd2eb9d73d0249e196d51fac827359dfae6355c448cd4' }),
    'asr-stream': Object.freeze({ '0.2.0': 'e4f9bc85b9d7f42e6496c8bf58c4006052aa6a7295aa5f7d91113ad84c01d3a2' }),
  });
  const sha = bytes => cryptoApi.createHash('sha256').update(bytes).digest('hex');
  const path = (a, b) => process.platform === 'win32' ? p.resolve(a).toLowerCase() === p.resolve(b).toLowerCase() : p.resolve(a) === p.resolve(b);
  // Asked at every look at the components, every few seconds. The files are read again only if one of them has changed.
  const seen = new Map();
  function staysHere({ id, version, run }, table) {
    const digest = Object.hasOwn(table, id) && Object.hasOwn(table[id], version) ? table[id][version] : '', { command, args, cwd, env } = run;
    if (!digest) return false;
    try {
      if (!path(command, p.join(cwd, 'python', 'python.exe')) || args.length !== 1 || !path(args[0], p.join(cwd, 'start.py'))
        || Object.keys(env || {}).some(name => !/^RUYI_ASR_[A-Z_]+$/.test(name))) return false;
      const there = (function walk(dir) { return io.readdirSync(p.join(cwd, dir), { withFileTypes: true }).flatMap(row => row.name === '__pycache__' ? [] : row.isDirectory() ? walk(dir + '/' + row.name) : [dir + '/' + row.name]); })('app');
      const stamp = digest + JSON.stringify(['files.json', 'start.py', ...there].map(name => { const st = io.statSync(p.join(cwd, name)); return [name, st.size, st.mtimeMs, st.ctimeMs]; }));
      if (seen.get(cwd)?.stamp === stamp) return seen.get(cwd).same;
      const files = JSON.parse(io.readFileSync(p.join(cwd, 'files.json'), 'utf8')), own = Object.keys(files).filter(name => name === 'start.py' || name.startsWith('app/'));
      const listed = sha(Object.keys(files).sort().map(name => name + ' ' + files[name][0] + ' ' + files[name][1] + '\n').join('')) === digest;
      const same = listed && there.length === own.length - 1 && there.every(name => Object.hasOwn(files, name)) && own.every(name => { const bytes = io.readFileSync(p.join(cwd, name)); return bytes.length === files[name][0] && sha(bytes) === files[name][1]; });
      seen.set(cwd, { stamp, same }); return same;
    } catch { return false; }
  }
  function clearCache({ run }) {
    const caches = (function walk(dir) {
      let rows; try { rows = io.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
      return rows.flatMap(row => !row.isDirectory() ? [] : row.name === '__pycache__' ? [p.join(dir, row.name)] : walk(p.join(dir, row.name)));
    })(p.join(run.cwd, 'app'));
    try { for (const dir of caches) io.rmSync(dir, { recursive: true, force: true }); return true; } catch { return false; }
  }
  // Only where a component says nothing. Its own word, also an unclear one, counts more.
  function vouched(rules, component, table = STAY) {
    if (rules.stated.sendsOut || rules.faults.includes('sendsOut') || !staysHere(component, table)) return rules;
    return Object.freeze({ ...rules, sendsOut: false, known: true });
  }
  return Object.freeze({ STAY, vouched, clearCache });
})(require('fs'), require('path'), require('crypto'));
