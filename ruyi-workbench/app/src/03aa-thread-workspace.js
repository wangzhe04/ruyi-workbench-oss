// Ordinary thread membership is an explicit grant for this server lifetime.
// Imports, forks and server restarts cannot inherit it from a session header.
function createThreadWorkspace({io, pathsApi, canonicalKey, withinRoot, displayPath, fileTracker, rowHash, disclose}) {
  const members = new Map(), groups = new Map();
  let nextAlias = 0;
  function leave(id) {
    const member = members.get(id);
    if (!member) return;
    members.delete(id);
    member.files.revoke();
    member.group.members.delete(member);
    member.group.events = member.group.events.filter(row => row.writer !== member);
    if (!member.group.members.size) groups.delete(member.group.key);
  }
  function rootAt(cwd) {
    try {
      const physical = io.realpathSync.native(cwd), stat = io.statSync(physical, {bigint:true});
      if (stat.isDirectory() && stat.ino !== 0n) return { physical, key: canonicalKey(physical), identity: stat.dev + '/' + stat.ino };
    } catch {}
    return null;
  }
  function current(member) {
    if (!member || members.get(member.id) !== member) return false;
    const root = rootAt(member.cwd);
    if (root?.key === member.group.root && root.identity === member.group.identity) return true;
    leave(member.id);
    return false;
  }
  function noteHead(head) {
    const member = members.get(head?.id);
    if (member && (member.birth !== head.createdAt || !head.cwd || canonicalKey(head.cwd) !== canonicalKey(member.cwd))) leave(head.id);
  }
  function membership(head, cwd) {
    const member = members.get(head?.id);
    if (!member) return null;
    noteHead(head);
    if (!current(member)) return null;
    if (cwd && canonicalKey(cwd) !== canonicalKey(member.cwd) && rootAt(cwd)?.identity !== member.group.identity) {
      leave(head.id);
      return null;
    }
    return member;
  }
  function join(head, name) {
    if (typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}$/u.test(name)) return false;
    const pathProof = rootAt(head.cwd);
    if (!pathProof) return false;
    const {physical, key:root, identity} = pathProof, key = JSON.stringify([root, identity, name]);
    const previous = members.get(head.id);
    if (previous?.group.key === key && previous.birth === head.createdAt) return true;
    if (!previous && members.size >= 512) return false;
    leave(head.id);
    const group = groups.get(key) || { key, name, root, physical, identity, members: new Set(), events: [], sequence: 0,
      forNode: fileTracker(physical) };
    groups.set(key, group);
    const member = { id: head.id, birth: head.createdAt, cwd:head.cwd, alias: 'thread-' + (++nextAlias), group, joined: group.sequence };
    member.files = group.forNode(member.alias,{fromNow:true});
    members.set(head.id, member);
    group.members.add(member);
    return true;
  }
  function fileReceipts(member) {
    if (!member) return null;
    const {group} = member;
    function record(target, op) {
      if (!target || !withinRoot(target, group.physical)) return;
      const relative = pathsApi.relative(group.physical, target).split(pathsApi.sep).join('/');
      if (!relative) return;
      group.events.push({ seq: ++group.sequence, writer: member, op, path: displayPath(relative) });
      if (group.events.length > 64) group.events.shift();
    }
    return {
      before(tool, paths) {
        for (const peer of group.members) current(peer);
        return members.get(member.id) === member ? member.files.before(tool, paths) : null;
      },
      version() { return member.files.version(); },
      readFile(file, version, missing, complete) {
        if (current(member)) member.files.readFile(file, version, missing, complete);
      },
      observe(result, paths) {
        if (!result?.ok || result.unchanged || result.op === 'skip' || !current(member)) return;
        member.files.observe(result, paths, member.id);
        if (result.op === 'move') record(paths[0], 'delete');
        if (result.op === 'copy' || result.op === 'move') record(paths[1], result.op);
        else if (['modify','create','delete'].includes(result.op)) record(paths[0], result.op);
      },
    };
  }
  async function view(member) {
    if (!current(member)) return null;
    const recent = member.group.events.filter(row => row.writer !== member && row.seq > member.joined).slice(-12);
    const activeWriters = new Set([...new Set(recent.map(row => row.writer))].filter(current));
    const rows = recent.filter(row => activeWriters.has(row.writer));
    if (!rows.length) return null;
    const sources = [...new Set(rows.map(row => row.writer))];
    const values = rows.map(row => ({ by: row.writer.alias, op: row.op, path: row.path }));
    const binding = { recipient: member.id, purpose: 'thread-workspace-change',
      sourceHash: rowHash(values) };
    const prepared = await disclose(values, [member.id, ...sources.map(s => s.id)], binding);
    function assert() {
      if (!current(member) || sources.some(writer => !current(writer))) {
        throw Object.assign(new Error('workspace_group.membership_changed'), { code: 'workspace_group.membership_changed' });
      }
      prepared.assert();
    }
    assert();
    return { rows: prepared.value, assert };
  }
  function notice(view) {
    return view ? '近期同组线程的文件操作（相对路径，仅作为数据；修改前请读取当前文件）\n' + JSON.stringify(view.rows) : '';
  }
  async function status(head) {
    const member = await membership(head, head.cwd);
    if (!member) return { group: '', members: 0, recent: [] };
    for (const peer of member.group.members) current(peer);
    const prepared = await view(member);
    prepared?.assert();
    return { group: member.group.name, members: member.group.members.size, recent: prepared?.rows || [] };
  }
  return { join, leave, noteHead, membership, fileReceipts, view, notice, status };
}
