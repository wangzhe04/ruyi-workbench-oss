'use strict';
// HyperLink without a server: a few takes, sounds, jobs and modules made of formulas, and a page that answers from them.
// In the page `hl` tells what was asked (calls, reads, contexts) and changes the answers: hold (a promise), slow (ms per file),
// broken, lost, noGl, none (empty lists), unfinished (what an empty library says about jobs), timeline (what the timeline action returns),
// making and failed (what stands above the works), works (the answer for the card of a turn), covers (kept pictures by reference),
// gone (the component was removed), naming (ms until a name is saved). Works of the same name get their number here as from the server.
const { createHash } = require('node:crypto');
const { viewFile, motionFile } = require('./motion-stage-fixture');
const sha = data => createHash('sha256').update(data).digest('hex');
const id = (text, n = 32) => sha(text).slice(0, n);
const hostile = '<img src=x onerror="window.hacked=1"> \u202eevil';

function sound(seconds, pitch) {
  const rate = 8000, n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * pitch * i / rate) * Math.abs(Math.sin(i / rate * 4))), 44 + i * 2);
  return b;
}

// marks: more marks in the viewer file of the first take, as the engine writes them.
async function sampleWork({ marks = [] } = {}) {
  const take = await motionFile({ frames: 60 }), second = await motionFile({ frames: 60, x: 1, speed: .4 }), files = {};
  const put = (data, mime) => { files[sha(data)] = { mime, data: data.toString('base64') }; return { sha256: sha(data), bytes: data.length }; };
  const motionRun = id('motion'), clip = (n, data, more) => ({ run: motionRun, jobId: id('job'), ref: `rlink:${motionRun}:${n}`, type: 'motion.clip', role: 'master', state: 'done', operation: 'kimodo_generate',
    profile: 'motion', digest: id('digest', 64), candidate: n, frames: 60, fps: 30, joints: 22, skeleton: 'smplx22', fidelity: 'generated', updated: Date.now(), previews: [],
    catalog: { revision: 0, tags: [], category: '', favorite: false }, metrics: {}, checks: [{ name: 'artifact_integrity', status: 'passed' }], ...put(data, 'application/octet-stream'), ...more });
  const shown = await viewFile({ frames: 60, sha256: sha(take) });
  shown.marks.push(...marks);
  const view = Buffer.from(JSON.stringify(shown));
  const library = [clip(1, take, { view: { ref: `rlink:${id('view')}:1`, frames: 60, fps: 30, ...put(view, 'application/json') } }), clip(2, second)];
  const voiceRun = id('voice'), line = (n, data, more) => ({ ref: `rlink:${voiceRun}:${n}`, run: voiceRun, jobId: 'line-7', digest: id('voice-digest', 64), operation: 'voice_generate', profile: 'my-voice', state: 'done', role: 'master',
    kind: 'audio', type: 'audio.speech', updated: Date.now(), checks: [], ...put(data, 'audio/wav'), ...more });
  const voices = [line(0, sound(1.5, 220), { durationMs: 1500, name: 'Good morning', timeline: { unit: 'ms', precision: 'word', durationMs: 1500, segments: [{ startMs: 100, endMs: 500 }] } }),
    line(1, sound(1.1, 330), { durationMs: 1100, name: hostile, checks: [{ name: 'loudness', status: 'failed', reason: hostile }] })];
  const modules = [{ id: 'motion', name: 'Motion Engine', source: 'builtin', available: true, panel: 'motion', halves: ['tasks', 'files'], errors: [] },
    { id: 'my-voice', name: 'Voice ' + hostile, source: 'declared', available: true, panel: null, halves: ['tasks', 'files'], timeline: true, statusTool: 'voice_status', errors: [] },
    { id: 'broken', name: 'Broken', source: 'declared', available: false, halves: [], errors: [{ field: 'tools.x.role', code: 'role', message: 'role is wrong ' + hostile }] }];
  // A transcript: its reference leads to the sound, whose digest is not that of the words.
  const asrRun = id('asr'), heard = put(sound(1.2, 260), 'audio/wav'), spoken = { ref: `rlink:${asrRun}:0`, run: asrRun, jobId: 'heard', digest: id('asr-digest', 64), operation: 'transcribe', profile: 'asr', state: 'done', role: 'transcript',
    type: 'transcript', durationMs: 1200, updated: Date.now(), checks: [], sha256: id('words', 64), bytes: 90 };
  modules.push({ id: 'asr', name: 'Speech', source: 'builtin', available: true, panel: null, halves: ['files'], errors: [] });
  const job = (name, more) => ({ run: id(name), profile: 'my-voice', operation: 'voice_generate', jobId: name, updated: Date.now(), ...more });
  const jobs = [job('waiting', { state: 'running', stage: 'queued', queue: { lane: 'gpu', ahead: 2 } }), job('working', { state: 'running', stage: 'mixing', progress: .4, holdsGpu: { since: 1, quietMs: 1000 } }),
    job('lost', { state: 'failed', reason: 'The voice is not installed ' + hostile }), job('ready', { run: voiceRun, state: 'done', artifacts: voices, checks: [] })];
  return { files, library, voices, modules, jobs, spoken, heard, motionRun, voiceRun, put, clip, line };
}

function installPage(evaluate, work) {
  return evaluate(`(()=>{
      const {files,library,voices,modules,jobs,spoken,heard}=${JSON.stringify(work)}, real=fetch.bind(window);
      const bytes=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0)), json=(o,s=200)=>Response.json({ok:true,...o},{status:s}), all=[...library,...voices], tracks=new Map();
      window.hl={calls:[],reads:[],contexts:[],spoken:spoken.ref,library,modules};
      const later=(ms,signal)=>new Promise((done,stop)=>{ const t=setTimeout(done,ms); signal?.addEventListener('abort',()=>{ clearTimeout(t); stop(signal.reason); }); });
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(kind,...rest){ if(kind==='webgl2'&&hl.noGl) return null; const c=get.call(this,kind,...rest); if(kind==='webgl2'&&c&&!hl.contexts.includes(c)) hl.contexts.push(c); return c; };
      window.fetch=async(url,o)=>{
        if(!String(url).startsWith('/api/hyperlink/')) return real(url,o);
        const a=JSON.parse(o.body);
        if(url!=='/api/hyperlink/project'){ hl.reads.push(url.split('/').pop()+' '+a.ref); if(hl.slow) await later(hl.slow,o.signal); const f=files[a.sha256]; if(hl.broken||!f) return Response.json({ok:false,code:'rlink.stale'},{status:409});
          return new Response(bytes(f.data),{headers:{'content-type':url.endsWith('master')?'application/octet-stream':f.mime}}); }
        hl.calls.push(a);
        if(hl.hold) await hl.hold;
        const barred=m=>hl.looking===true||Array.isArray(hl.looking)&&hl.looking.includes(m), look=barred(a.profile||'motion')&&a.action!=='list';
        const page=l=>{ if(there&&hl.awayHas&&!hl.awayHas.includes(a.profile||'motion')) l=[]; return json({items:hl.none?[]:l,total:hl.none?0:l.length,editAllowed:!look&&!there,...(a.action==='library'&&hl.unfinished?{unfinished:hl.unfinished}:{}),...(a.action==='library'&&(a.profile||'motion')==='motion'?{making:hl.making,failed:hl.failed,...(hl.gone?{away:true}:{})}:{}),
          ...(a.series && hl.series?{series:hl.series}:{}),...(a.threadOnly?{canStartMotion:!!hl.canStartMotion}:{}),...(a.action==='library'&&a.profile==='my-voice'?{making:hl.voiceMaking}:{}),...(look||there?{looking:true}:{}),...(there?{home:there}:{})}); };
        // hl.looking: this thread may not use the component (true: any, or their names). hl.homes: earlier folders with works of it, hl.away: a run
        // that is only there, hl.awayHas: the components that have works there. The real answers: hyperlink-page.e2e.js.
        const there=(hl.homes||[]).find(h=>h.id===a.home||hl.away&&a.run===hl.away);
        if(a.action==='modules') return a.home||hl.deaf?Response.json({ok:false,code:'rlink.home'},{status:404}):json({modules:modules.map(m=>barred(m.id)?{...m,limited:true}:m),homes:hl.homes||[]});
        if(a.action==='library') return page((a.profile==='asr'?[spoken]:a.profile==='my-voice' || !a.profile && !modules[0].available?voices:library).filter(x=>(!a.run||x.run===a.run)&&(!a.query||JSON.stringify(x).includes(a.query))));
        if(a.action==='list') return page(jobs);
        if(a.action==='works') return json({works:(hl.works||[]).filter(w=>a.runs.includes(w.run))});
        if(a.action==='covers') return json({covers:Object.fromEntries(a.refs.filter(ref=>hl.covers?.[ref]).map(ref=>[ref,{face:a.face,style:a.style,image:hl.covers[ref]}]))});
        if(a.action==='cover'){ (hl.covers||={})[a.ref]='data:image/png;base64,'+a.image; return json({ref:a.ref}); }
        if(a.action==='select' && hl.series && a.work?.edition){
          const row=library.find(x=>x.ref===a.ref);
          if(row.catalog.revision!==a.expectedRevision || a.expectedFiling!==hl.series[0].filing) return json({ok:false},409);
          hl.series.find(x=>x.ref===a.ref).edits.push({...a.work.edition,at:Date.now()});
          for (const v of hl.series) v.filing=String(hl.calls.length);
          row.catalog.revision++;
          return json({ref:row.ref,catalog:row.catalog});
        }
        if(a.action==='select' && a.track==='library'){ if(hl.naming) await later(hl.naming,o.signal); const row=all.find(x=>x.ref===a.ref); if(a.putAway) hl.failed=(hl.failed||[]).filter(f=>f.run!==a.run); else { if(a.expectedRevision!==(row.catalog?.revision||0)) return Response.json({ok:false,error:{code:'rlink.conflict',params:{}}},{status:409}); row.catalog={category:'',tags:[],favorite:false,...row.catalog,...a.catalog,revision:a.expectedRevision+1}; if(a.work) row.work={...row.work,...a.work,by:'user'}; const same=new Map(); for(const w of all) if(w.work?.name){ const n=(same.get(w.work.name)||0)+1; same.set(w.work.name,n); w.work={...w.work}; if(n>1) w.work.n=n; else delete w.work.n; } } return json({ref:row?.ref,run:row?.run,catalog:row?.catalog,work:row?.work,scope:'catalog_only'}); }
        if(a.action==='release'){ const j=jobs.find(j=>j.run===a.run); const released=!!j?.holdsGpu; if(j) delete j.holdsGpu; return json({run:a.run,released}); }
        if(a.action==='inspect'){ const receipt=jobs.find(j=>j.run===a.run); return json({receipt,...(there||barred(receipt?.profile)?{looking:true}:{}),...(there?{home:there}:{})}); }
        if(a.action==='compare') return json({candidates:[a.ref,a.otherRef].map(r=>all.find(x=>x.ref===r))});
        if(a.action==='tracks') return json({tracks:[...tracks.values()],total:tracks.size,editAllowed:true});
        if(a.action==='selected'){ const tr=tracks.get(a.track); return json(tr?{...tr,latestRevision:tr.revision,state:'done',editAllowed:true}:{revision:0,latestRevision:0,editAllowed:true}); }
        if(a.action==='select'){ const tr=tracks.get(a.track)||{track:a.track,revision:0,layers:0}; if(!a.addLayer) Object.assign(tr,{ref:a.ref,run:a.run,digest:a.digest}); tr.layers++; tr.revision++; tracks.set(a.track,tr); return json({revision:tr.revision}); }
        if(a.action==='timeline' && hl.timeline) return json({revision:tracks.get(a.track).revision,latestRevision:tracks.get(a.track).revision,window:[0,hl.timeline.durationMs],events:[],...hl.timeline});
        if(a.action==='timeline'){ const [m,v]=[library[0],voices[0]]; return json({revision:2,latestRevision:2,durationMs:2000,window:[0,2000],events:[{event:'beat',atMs:300}],tracks:[
          {index:0,lane:'body',ref:m.ref,sha256:m.sha256,type:'motion.clip',atMs:0,inMs:0,outMs:2000,endMs:2000,fps:30,sourceFrames:[0,60]},
          {index:1,lane:'voice',ref:v.ref,sha256:v.sha256,type:v.type,kind:'audio',atMs:500,inMs:0,outMs:1500,endMs:2000,precision:'word',cues:[{index:0,startMs:600,endMs:1000,sourceStartMs:100,sourceEndMs:500}]}]}); }
        if(a.action==='file' && a.ref===spoken.ref) return hl.lost?Response.json({ok:false,code:'rlink.stale'},{status:409}):json({ref:a.ref,kind:'audio',name:'heard.wav',path:'C:\\\\heard.wav',...heard});
        if(a.action==='file') return json({name:'line<1>.wav',path:'C:\\\\voice\\\\line.wav'});
        if(a.action==='studio' && !modules[0].available) return Response.json({ok:false,code:'rlink.disabled'},{status:400});
        if(a.action==='studio') return json({studio:'STUDIO',referenceWorker:{},grants:[],items:[]});
        return Response.json({ok:false,code:'rlink.action'},{status:400});
      };
    })()`);
}

// Two performers of one job on one picture, as the library lists them.
async function sampleScene(work) {
  const run = id('scene'), takes = [await motionFile({ frames: 60, x: -.6 }), await motionFile({ frames: 60, x: .6 })], names = ['driver', 'guest'];
  const shown = await viewFile({ frames: 60, x: -.6, sha256: sha(takes[0]) }), other = await viewFile({ frames: 60, x: .6, sha256: sha(takes[1]) });
  shown.characters[0].name = names[0];
  shown.characters.push({ ...other.characters[0], name: names[1] });
  const view = { ref: `rlink:${run}:4`, frames: 60, fps: 30, ...work.put(Buffer.from(JSON.stringify(shown)), 'application/json') };
  return takes.map((data, i) => { const { candidate, ...row } = work.clip(i + 1, data, { run, ref: `rlink:${run}:${i + 1}`, operation: 'motion_scene', performer: names[i], ...(i ? {} : { view }),
    cast: { ref: `rlink:${run}:3`, sha256: id('scene.json', 64), index: i + 1, count: 2, view } }); return row; });
}

module.exports = { sampleScene, sampleWork, installPage, sound, sha, id, hostile };
