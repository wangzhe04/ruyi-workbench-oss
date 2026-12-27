// The HyperLink window of a person (155, 3.2). It belongs to one thread and shows the works that exist, which is more than
// what this thread may do:
//   - a thread that was told "use only these MCP servers" may not CALL another component. What that component has already
//     made here is shown all the same. Nothing is asked of it, offered or chosen.
//   - a thread that changed its folder still shows the works it made in the folders it worked in before. Only its own.
// Session, folder and components come from the saved thread, never from the request. A model asks through its tools (04k
// `call`), and nothing in this file is on that path.
const HyperLinkPage = (() => {
  // Actions that only read what was made. Everything else goes on answering as the thread itself: without the component.
  const looking = new Set(['list','library','inspect','compare','observe','timeline','tracks','selected','graph','impact','media','file','export','modules','covers','cover','works']);
  // In an earlier folder: what shows one work. A timeline, a choice or a plan there belongs to the threads that work there.
  const lookingBack = new Set(['list','library','inspect','compare','observe','graph','media','file','covers','works']);
  // A name, and that a failure was seen: labels of the person. What the thread itself may do does not matter for them.
  const labels = body => body.action === 'select' && body.track === 'library' && body.catalog === undefined && (body.work !== undefined || body.putAway === true);
  const homePattern = /^[a-f0-9]{16}$/, runPattern = /^[a-f0-9]{32}$/, maxHomes = 8, patienceMs = 1500;
  const own = message => message?.role === 'assistant' && !message.meta?.imported;
  const worksOf = message => (own(message) && Array.isArray(message.turnSummary?.works) ? message.turnSummary.works : []).filter(work => runPattern.test(work?.run));
  const patient = work => { let timer; return Promise.race([work.catch(() => null), new Promise(done => { timer = setTimeout(() => done(null), patienceMs); })]).finally(() => clearTimeout(timer)); };
  const refRun = ref => /^rlink:([a-f0-9]{32}):/.exec(typeof ref === 'string' ? ref : '')?.[1] || '';

  // The runs this thread named itself. A job can have two records: `family` (04k) adds the job to the names.
  function ownRuns(session) {
    return new Set((session.messages || []).flatMap(worksOf).map(work => work.run));
  }
  // Where the thread worked before, newest first. The head remembers it since 3.2 (02 rememberFormerFolder). Before that only the
  // summary of a turn may know. An imported message says nothing about this computer.
  function formerFolders(session) {
    const seen = new Set([process.platform === 'win32' ? session.cwd.toLowerCase() : session.cwd]), out = [];
    const told = [...(session.messages || [])].reverse().filter(own).map(message => message.turnSummary?.cwd);
    for (const dir of [...(Array.isArray(session.formerCwds) ? session.formerCwds : []), ...told]) {
      if (typeof dir !== 'string' || dir.length > 1024 || !path.isAbsolute(dir)) continue;
      const key = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir);
      if (seen.has(key)) continue;
      seen.add(key);
      if (out.push(path.resolve(dir)) === maxHomes) break;
    }
    return out;
  }
  // An earlier folder that can be looked into: allowed as a path, still there, with a ledger. Nothing is created or renamed.
  async function home(dir, session, config, currentReal) {
    if (await remoteUncDenialResolved([dir], session, config)) return null;
    const real = await patient(fsp.realpath(dir));
    if (!real || real === currentReal) return null;
    const {id, dir: ledger} = RuyiHyperLink.ledger(real), st = await patient(fsp.lstat(ledger));
    return st?.isDirectory() && !st.isSymbolicLink() ? {id, dir, real, ledger} : null;
  }
  async function homesOf(session, config, currentReal) {
    const found = [], seen = new Set();
    if (!ownRuns(session).size) return found;
    for (const dir of formerFolders(session)) {
      const at = await home(dir, session, config, currentReal);
      if (at && !seen.has(at.id) && seen.add(at.id)) found.push(at);
    }
    return found;
  }
  const holds = async (at, run) => !!await patient(fsp.lstat(path.join(at.ledger, run + '.json')));
  async function held(at, runs) {
    const names = new Set(await patient(fsp.readdir(at.ledger)) || []);
    return [...runs].filter(run => names.has(run + '.json'));
  }
  // The earlier folder this request is about: the one it names, or the one that has the record it names. A record in the current
  // folder always wins, in whatever state it is: a damaged one must not be answered with an older copy.
  async function chosen(body, session, config, currentReal) {
    const named = [...new Set([body.run, refRun(body.ref), body.other, refRun(body.otherRef), ...(Array.isArray(body.runs) ? body.runs.slice(0,12) : [])].filter(run => runPattern.test(run)))], runs = ownRuns(session);
    if (body.home === undefined) {
      if (!named.length || !named.every(run => runs.has(run))) return {};
      const here = {ledger: RuyiHyperLink.ledger(currentReal).dir};
      for (const run of named) if (await holds(here, run)) return {};
    } else if (!homePattern.test(body.home)) return {gone: true};
    for (const at of await homesOf(session, config, currentReal)) {
      if (body.home !== undefined ? at.id !== body.home : !(await held(at, named)).length) continue;
      const mine = await held(at, runs);
      if (!body.runs && !named.every(run => mine.includes(run))) return {gone: true};   // the card of a turn may name one that is not there any more
      return {home: {...at, only: await RuyiHyperLink.family(at.ledger, mine)}};
    }
    return {gone: body.home !== undefined};
  }
  // Match receipts to turns, falling back to summaries in this folder. Recheck the file after edits or undo.
  const told = new Map(), mostWords = 2000, wordsOf = message => {
    const content = message.content == null ? message.text : message.content;
    return (Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : part?.text || '').join('\n') : String(content || '')).trim();
  };
  function bookOf(session, terms) {
    const rounds = new Map(), runs = new Map(), more = new Map();
    for (const message of session.messages || []) {
      const round = Number(message?.turnSeq);
      // What was added while the round ran belongs to it.
      if (message?.role === 'user' && round > 0 && !message.meta?.imported && message.meta?.origin !== 'agent_wake' && message.source !== 'mission-driver') {
        const words = wordsOf(message), text = ((rounds.get(round) || '') + '\n' + words).trim();
        rounds.set(round, text.slice(0,mostWords));
        // Keep only matching query terms beyond the naming limit, including words that straddle it.
        if (text.length > mostWords) {
          const lower = terms.length ? words.toLowerCase() : '';
          more.set(round, terms.filter(term => lower.includes(term) || more.get(round)?.includes(term)));
        }
      }
      for (const work of worksOf(message)) if (!runs.has(work.run)) runs.set(work.run, round);
    }
    return {id: session.id, title: session.title, rounds, runs, more};
  }
  async function bookFrom(id, terms) {
    const old = told.get(id), st = await fsp.stat(sessionPath(id)).catch(() => null), stamp = st && st.size + '/' + st.mtimeMs;
    if (!stamp) { told.delete(id); return null; }
    if (old?.stamp === stamp && (!terms.length || !old.more.size)) return old;
    const session = await loadSession(id,0,0,SESSION_LOAD_OMIT_PROVIDER).catch(() => null);
    if (!session) return null;
    const book = {stamp, ...bookOf(session, terms)};
    if (terms.length && book.more.size) return book;
    told.delete(id); told.set(id, book);
    if (told.size > 64) told.delete(told.keys().next().value);
    return book;
  }
  async function said(from, rows, query = '') {
    const session = Array.isArray(from.messages) ? from : await loadSession(from.id,0,0,SESSION_LOAD_OMIT_PROVIDER).catch(() => null) || from;
    const terms = typeof query === 'string' ? query.trim().slice(0,128).toLowerCase().split(/\s+/).filter(Boolean) : [];
    const out = new Map(), own = bookOf(session, terms), take = (row, book, round) => { const words = book?.rounds.get(round); if (book) out.set(row.run, {words: words || '', matches: book.more.get(round), thread: book.id, round, ...(book.id === session.id ? {} : {title: book.title})}); return !!words; };
    const elsewhere = new Map(), unknown = [];
    for (const row of rows) {
      if (row.thread ? row.thread === session.id && take(row, own, row.round) : own.runs.has(row.run) && take(row, own, own.runs.get(row.run))) continue;
      if (row.thread && row.thread !== session.id && safeSessionId(row.thread)) elsewhere.set(row.thread, [...(elsewhere.get(row.thread) || []), row]);
      else if (!row.thread && (row.jobId || row.operation)) unknown.push(row);
    }
    const until = Date.now() + patienceMs, limit = query ? Infinity : 24;
    await patient((async () => {
      for (const [id, mine] of [...elsewhere].slice(0,limit)) {
        if (Date.now() >= until) return;
        const book = await bookFrom(id, terms); for (const row of mine) take(row, book, row.round);
      }
      if (!unknown.length || Date.now() >= until) return;
      const same = dir => process.platform === 'win32' ? path.resolve(dir || '').toLowerCase() : path.resolve(dir || ''), here = same(session.cwd);
      for (const meta of (await listSessions()).filter(meta => meta.id !== session.id && meta.cwd && same(meta.cwd) === here).slice(0,limit)) {
        if (Date.now() >= until) return;
        const left = unknown.filter(row => !out.get(row.run)?.words);
        if (!left.length) break;
        const book = await bookFrom(meta.id, terms);
        for (const row of left) if (book?.runs.has(row.run)) take(row, book, book.runs.get(row.run));
      }
    })());
    return out;
  }
  // Everything one request rests on, read anew before and after the work.
  async function standing(id, body, viewer, media) {
    const session = await loadSession(id,0,0,SESSION_LOAD_OMIT_PROVIDER);
    if (!session?.cwd || session.id !== id || !path.isAbsolute(session.cwd)) return null;
    const config = await readConfig(), real = await fsp.realpath(session.cwd);
    const {home: at, gone} = media || viewer && lookingBack.has(body.action) ? await chosen(body, session, config, real) : {gone: body.home !== undefined};
    const cwd = at ? at.dir : session.cwd;
    const searchNames = body.action==='library' && !!body.query;
    const ctx = {said: rows => said(session, rows, searchNames && body.query), searchNames, workingDir: cwd, session: at ? {...session, cwd} : session, config, ...(viewer || media ? {viewer: true} : {}), ...(at ? {only: at.only} : {})};
    const editAllowed = !at && (labels(body) || nativeToolGate(resolvePermissionMode({session,config}),'edit','hyperlink_select',body) === 'allow');
    return {ctx, config, session, editAllowed, at, gone, real, stamp: RuyiHyperLink.scopeStamp(config,ctx) + (at ? at.id + at.real : '')};
  }
  // What the answer may offer. A record of a component this thread may not call, or one in an earlier folder, is for looking.
  function answer(result, before, body) {
    const limited = RuyiHyperLink.limited(before.config, before.ctx), {shelf, ids} = limited;
    const about = [result.receipt?.profile, result.profile, body.profile, ...(body.action === 'library' && body.profile === undefined ? [shelf] : []),
      ...(Array.isArray(result.items) ? result.items.map(row => row?.profile) : [])];
    // Without its component a work is for looking as well. A folder without works has nothing to say.
    const away = about.some(id => limited.away.has(id)) && (result.total > 0 || !!result.receipt), look = !!before.at || away || about.some(id => ids.has(id));
    const {recheck, nextActions, ...rest} = result;
    return {...(look ? rest : result), editAllowed: before.editAllowed && !look, ...(look ? {looking: true} : {}), ...(away ? {away: true} : {}),
      ...(before.at ? {home: {id: before.at.id, name: path.win32.basename(before.at.dir), path: before.at.dir}} : {})};
  }
  // The earlier folders that have works of this thread, for the window to offer.
  async function homes({session, config, real}) {
    const runs = ownRuns(session), out = [];
    for (const at of await homesOf(session, config, real)) {
      const works = (await held(at, runs)).length;
      if (works) out.push({id: at.id, name: path.win32.basename(at.dir), path: at.dir, works});
    }
    return out;
  }
  // A choice for a record that is on the screen but belongs to a component this thread may not use: say that, not "not found".
  async function onlyShown(id, body, code) {
    if (code !== 'rlink.not_found') return false;
    const seen = await standing(id, {run: body.run || refRun(body.ref), action: 'inspect'}, true, false);
    if (!seen?.stamp || !runPattern.test(body.run || refRun(body.ref))) return false;
    return (await RuyiHyperLink.inspect({action:'inspect', run: body.run || refRun(body.ref)}, seen.ctx, seen.config)).ok === true;
  }
  return Object.freeze({looking, labels, said, standing, answer, homes, onlyShown});
})();

// 13b owns the three routes and finds this through the facade, so that the module stays outside the dependency cycle. 04k gets
// the words for the names in the same way.
RuyiHyperLink.said = HyperLinkPage.said;
RuyiHyperLink.page = async function handleHyperLinkProject(req,res,media) {
  const body=await readJsonBody(req);
  const id=typeof body.sessionId==='string' && safeSessionId(body.sessionId);
  if (!id) return send(res,apiSessionIdInvalid());
  const select=!media && body.action==='select';
  if (!media && !['studio','capabilities','list','library','inspect','compare','observe','timeline','tracks','selected',
      'graph','impact','rebuild','plans','plan','select','media','align','suggest','brief','export','rebind','modules','file','release','cover','covers','works'].includes(body.action))
    return send(res,apiFailure('rlink.action',{},'Unsupported project operation.'));
  if (Buffer.byteLength(JSON.stringify(body))>65536) return send(res,apiFailure('rlink.limit',{},'Request too large.',413));
  const viewer=!media && (HyperLinkPage.looking.has(body.action) || HyperLinkPage.labels(body)), state=()=>HyperLinkPage.standing(id,body,viewer,!!media);
  try {
    const before=await state();
    if (!before) return send(res,apiSessionNotFound());
    const {ctx,config,editAllowed,stamp}=before;
    if (!stamp) return send(res,apiFailure('rlink.disabled',{},'Project history unavailable.',403));
    if (before.gone) return send(res,apiFailure('rlink.home',{},'This folder has no works of this thread that can be shown.',404));
    if (select && !editAllowed) return send(res,apiFailure('rlink.denied',{},'Use the authorized selection tool in this session.',403));
    ctx.recheckProject=async()=>{
      const now=await state();
      return !res.destroyed && now?.stamp===stamp && before.real===now.real && before.at?.id===now.at?.id && (!select||now.editAllowed);
    };
    const result=media?await RuyiHyperLink.artifactBytes(body,ctx,config,media==='master'):
      await (['cover','covers','works'].includes(body.action)?RuyiHyperLink.forPage(body,ctx,config):RuyiHyperLink.inspect(body,ctx,config,select));
    if (viewer && result.ok && ['list','inspect'].includes(body.action)) await RuyiHyperLink.forPage({records:body.action==='list'?result.items:[result.receipt]},ctx,config).catch(()=>{});   // a record without its name is still a record
    if (!await ctx.recheckProject()) return send(res,apiFailure('rlink.changed',{},'Project access changed.',403));
    if (media) {
      if (!result) return send(res,apiFailure('rlink.stale',{},'The file could not be verified.',409));
      const master=media==='master',{bytes}=result;
      return send(res,{status:200,headers:{'content-type':master?'application/octet-stream':result.type,'content-length':bytes.length,
        ...(master?{'content-disposition':'attachment; filename="'+result.name+'"'}:{}),
        'cache-control':'no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'},body:bytes});
    }
    if (!result.ok) {
      if (select && await HyperLinkPage.onlyShown(id,body,result.code)) return send(res,apiFailure('rlink.limited',{},'This thread may only look at the works of this component.',403));
      const {revision,latestRevision,precision,toleranceMs,minimumErrorMs,conflicts}=result;
      const suggest=!select && body.action==='suggest';
      const params=suggest && Array.isArray(conflicts) ?
        {revision,latestRevision,precision,toleranceMs,minimumErrorMs,conflicts}:
        suggest && result.code==='rlink.timing' && Number.isInteger(result.beatIndex) ?
          {beatIndex:result.beatIndex,reason:result.reason}:{};
      return send(res,apiFailure(result.code||'rlink.unavailable',params,result.error,
        result.code==='rlink.conflict'?409:400));
    }
    const shown=viewer?HyperLinkPage.answer(result,before,body):{...result,editAllowed};
    return send(res,json(body.action==='modules'?{...shown,homes:await HyperLinkPage.homes(before)}:shown,200,{'cache-control':'no-store'}));
  } catch { return send(res,apiFailure('rlink.unavailable',{},'Project or preview unavailable.',409)); }
};
