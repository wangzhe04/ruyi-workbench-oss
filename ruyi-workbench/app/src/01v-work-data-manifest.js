// The list .work-data/active-v1.json: which generation of the data folder is in use. Plain data may also have a manifest. This module only reads it.
// nothing below a generation is looked at.
const WorkDataManifest = ((fsApi, pathApi, cryptoApi) => {
  const SCHEMA = 1, MAX_BYTES = 4096, ID = /^[a-f0-9]{48}$/;
  const error = (suffix, cause) => Object.assign(new Error('work_data_manifest.' + suffix), {
    code: 'work_data_manifest.' + suffix, statusCode: 409,
    ...(cause !== undefined ? { cause } : {}),
  });
  const digest = raw => cryptoApi.createHash('sha256').update(raw, 'utf8').digest('hex');
  const generationValid = value => Number.isSafeInteger(value) && value >= 1;
  const modeValid = value => value === 'plain' || value === 'encrypted';
  const pathKey = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const pointerProof = raw => Object.freeze({ raw, sha256: raw === null ? null : digest(raw) });
  const receipt = (raw, state, root) => Object.freeze({
    schema: SCHEMA, id: state?.id || null, generation: state?.generation || 0,
    mode: state?.mode || 'plain', root,
    proof: pointerProof(raw),
  });
  function parse(raw) {
    let value;
    try { value = JSON.parse(raw); } catch (cause) { throw error('invalid', cause); }
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).sort().join(',') !== 'activeRoot,generation,id,mode,schema'
      || value.schema !== SCHEMA || !generationValid(value.generation) || typeof value.id !== 'string' || !ID.test(value.id)
      || !modeValid(value.mode) || value.activeRoot !== 'generations/' + value.id) throw error('invalid');
    return value;
  }
  // Check every existing ancestor, rather than relying on the leaf realpath alone.
  // Junctions/symlinks anywhere in the control namespace refuse authority access.
  async function directory(target, allowMissing = false) {
    const absolute = pathApi.resolve(target), parsed = pathApi.parse(absolute);
    let cursor = parsed.root;
    const parts = absolute.slice(parsed.root.length).split(pathApi.sep).filter(Boolean);
    for (const part of ['', ...parts]) {
      if (part) cursor = pathApi.join(cursor, part);
      let stat;
      try { stat = await fsApi.lstat(cursor); }
      catch (cause) { if (allowMissing && cause.code === 'ENOENT') return false; throw error('directory_unavailable', cause); }
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw error('directory_invalid');
      let real;
      try { real = await fsApi.realpath(cursor); } catch (cause) { throw error('directory_unavailable', cause); }
      if (pathKey(pathApi.resolve(real)) !== pathKey(pathApi.resolve(cursor))) throw error('directory_invalid');
    }
    return true;
  }
  function create({ base } = {}) {
    if (typeof base !== 'string' || !pathApi.isAbsolute(base)) throw error('base_invalid');
    const root = pathApi.resolve(base), control = pathApi.join(root, '.work-data');
    const generations = pathApi.join(control, 'generations'), active = pathApi.join(control, 'active-v1.json');
    function activeFromBytes(bytes) {
      if (!Buffer.isBuffer(bytes) || bytes.length > MAX_BYTES) throw error('invalid');
      const raw = bytes.toString('utf8');
      if (!Buffer.from(raw, 'utf8').equals(bytes)) throw error('invalid');
      const state = parse(raw);
      return receipt(raw, state, pathApi.join(generations, state.id));
    }
    async function readActive() {
      await directory(root);
      await directory(control, true);
      let stat;
      try { stat = await fsApi.lstat(active); }
      catch (cause) {
        if (cause.code === 'ENOENT') return receipt(null, null, root);
        throw error('read_unavailable', cause);
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES) throw error('invalid');
      let handle, bytes;
      try {
        handle = await fsApi.open(active, 'r');
        // A bounded descriptor read prevents readFile from allocating after a concurrent growth.
        const buffer = Buffer.alloc(MAX_BYTES + 1); let used = 0;
        while (used < buffer.length) {
          const next = await handle.read(buffer, used, buffer.length - used, null);
          if (!next.bytesRead) break;
          used += next.bytesRead;
        }
        if (used > MAX_BYTES) throw error('invalid');
        bytes = buffer.subarray(0, used);
      } catch (cause) {
        if (String(cause.code || '').startsWith('work_data_manifest.')) throw cause;
        throw error('read_unavailable', cause);
      } finally { if (handle) await handle.close(); }
      const selected = activeFromBytes(bytes);
      await directory(selected.root);
      return selected;
    }
    return Object.freeze({ readActive });
  }
  return Object.freeze({ create, SCHEMA });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'));
