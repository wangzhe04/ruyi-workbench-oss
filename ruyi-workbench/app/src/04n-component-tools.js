// The last list of tools that every component of the toolbox gave. A component that Ruyi starts is often still starting when the first
// turn begins; the turn then takes this list (04 toolsMeanwhile) and the first call waits for the component (04 keptToolArrives).
// Kept are names, descriptions, schemas and the mark by which a component says that a tool starts work or costs money (04ja): no
// arguments, no results, nothing of the user. A list belongs to the very program that gave it (keyOf). It decides nothing: who may use
// a tool, its level and its price are judged where a live list is judged (04 componentToolList), and that is what the mark is for.
// 04 opens it with what it needs (create = DurableJsonStore.create, folder of the data, whether this process writes), so nothing points out of here.
const openComponentTools = ((fs, path, crypto) => ({ create, folder, mayWrite }) => {
  const COMPONENTS = 20, BYTES = 512 * 1024, MARK = 'ruyi.hyperlink/tool';   // as many as can be registered; a longer list is not kept at all
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const trim = tools => tools.filter(t => plain(t) && typeof t.name === 'string' && t.name).map(t => ({ name: t.name,
    ...(typeof t.description === 'string' ? { description: t.description } : {}), ...(plain(t.inputSchema) ? { inputSchema: t.inputSchema } : {}),
    ...(plain(t._meta) && t._meta[MARK] !== undefined ? { _meta: { [MARK]: t._meta[MARK] } } : {}) }));
  const usable = row => plain(row) && typeof row.key === 'string' && Array.isArray(row.tools) && JSON.stringify(row.tools).length <= BYTES;
  const store = create({ id: 'component-tools', file: () => path.join(folder(), 'component-tools.json'), schemaVersion: 1, quarantine: false,
    defaultValue: () => ({ schema: 1, lists: {} }),
    sanitize: value => ({ schema: 1, lists: Object.fromEntries(Object.entries(plain(value.lists) ? value.lists : {}).filter(([, row]) => usable(row)).map(([id, row]) => [id, { key: row.key, tools: trim(row.tools) }])) }),
    capacity: [{ path: 'lists', max: COMPONENTS }] });
  // Which program: the registration word for word (version, command, variables, declarations), and size and time of the files it
  // starts, for a repair under the same version. Only the digest is kept.
  // The registry hands out the same objects for two seconds, then reads the files again (04 scanToolboxComponents).
  const keys = new WeakMap();
  function keyOf(component) {
    if (!keys.has(component)) keys.set(component, digest(component));
    return keys.get(component);
  }
  function digest(component) {
    const { command, args, cwd } = component.run;
    const stamp = file => { try { const st = fs.statSync(path.resolve(cwd, file)); return st.isFile() ? [st.size, st.mtimeMs] : 0; } catch { return 0; } };
    return crypto.createHash('sha256').update(JSON.stringify([component, [command, ...args].map(stamp)])).digest('hex');
  }
  function of(id, key) {
    const lists = store.readSync().lists, row = Object.hasOwn(lists, id) ? lists[id] : null;
    return key && row?.key === key && row.tools.length ? row.tools : null;
  }
  function keep(id, key, tools) {
    const { [id]: before, ...others } = store.readSync().lists, now = { key, tools: trim(tools) };
    if (!mayWrite() || JSON.stringify(before) === JSON.stringify(now)) return;
    store.write({ schema: 1, lists: { ...others, [id]: now } }).catch(() => {});   // the newest last: the oldest goes when there are too many
  }
  return Object.freeze({ keyOf, of, keep, forget: store.invalidate });
})(require('fs'), require('path'), require('crypto'));
